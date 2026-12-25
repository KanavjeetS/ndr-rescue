// Unit tests for the deterministic understanding layer: dates, slots, addresses, language, masking, rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDays, checkDate, daysBetween, extractDay, istToday, nearestValidDate, resolveDay } from '../server/src/nlu/dates.ts';
import { extractSlot } from '../server/src/nlu/hours.ts';
import { parseAddress } from '../server/src/nlu/address.ts';
import { detectLanguage, openingLanguage } from '../server/src/nlu/language.ts';
import { looksLikeAddress, maskForLlm } from '../server/src/nlu/mask.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { maskDigits, redact } from '../server/src/log.ts';

const samples = readFileSync(new URL('../fixtures/sample_conversations.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l));
const MON = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const FRI = new Date('2026-12-25T04:30:00Z');
const SAT = new Date('2026-12-26T04:30:00Z');
const ctxAt = (now: Date, reason = 'CUSTOMER_NOT_REACHABLE') => ({ state: 'AWAITING_REPLY' as const, pending: null, reason, now });

test('today is computed in India time, not UTC', () => {
  // 19:00 UTC on the 27th is already 00:30 on the 28th in India.
  assert.equal(istToday(new Date('2026-12-27T19:00:00Z')), '2026-12-28');
  assert.equal(istToday(new Date('2026-12-27T18:00:00Z')), '2026-12-27');
});

test('day words in four languages, longest phrase first', () => {
  const day = (t: string) => resolveDay(extractDay(t, MON)!, MON);
  assert.equal(day('tomorrow evening'), '2026-12-29');
  assert.equal(day('day after tomorrow please'), '2026-12-30');
  assert.equal(day('parso subah'), '2026-12-30');
  assert.equal(day('कल शाम को'), '2026-12-29');
  assert.equal(day('परसों दोपहर'), '2026-12-30');
  assert.equal(day('நாளை மறுநாள் மாலை'), '2026-12-30');
  assert.equal(day('நாளை காலை'), '2026-12-29');
  assert.equal(day('on Wednesday'), '2026-12-30');
  assert.equal(day('30 Dec morning'), '2026-12-30');
});

test('a corrected day uses the last one named', () => {
  assert.equal(resolveDay(extractDay('kal nahi, parso', MON)!, MON), '2026-12-30');
  assert.equal(resolveDay(extractDay('not day after tomorrow, tomorrow', MON)!, MON), '2026-12-29');
});

test('Hindi day words do not match inside other words', () => {
  assert.equal(extractDay('मैं बाहर निकल गया था', MON), undefined);
});

test('slots from words and from clock times', () => {
  assert.equal(extractSlot('shaam ko'), 'evening');
  assert.equal(extractSlot('सुबह'), 'morning');
  assert.equal(extractSlot('மதியம்'), 'afternoon');
  assert.equal(extractSlot('at 6 pm'), 'evening');
  assert.equal(extractSlot('10 baje'), 'morning');
  assert.equal(extractSlot('5 baje'), 'evening');
  assert.equal(extractSlot('Good morning, who is this'), undefined);
});

test('TMS date rules: no Sunday, at most 3 days ahead, not in the past', () => {
  assert.equal(checkDate('2026-12-27', 'morning', SAT), 'sunday');
  assert.equal(checkDate('2026-12-30', 'morning', SAT), 'too_far');
  assert.equal(checkDate('2026-12-25', 'morning', SAT), 'past');
  assert.equal(checkDate('2026-12-28', 'morning', SAT), null);
  // 10:00 IST on Saturday: today's morning slot is still open, at 13:00 it is not.
  assert.equal(checkDate('2026-12-26', 'morning', SAT), null);
  assert.equal(checkDate('2026-12-26', 'morning', new Date('2026-12-26T07:30:00Z')), 'slot_passed');
});

test('the nearest bookable day: Sunday becomes Monday; beyond the window becomes the last valid day', () => {
  assert.equal(nearestValidDate('2026-12-27', 'morning', SAT), '2026-12-28'); // "tomorrow" said on Saturday
  assert.equal(nearestValidDate('2026-12-27', 'evening', FRI), '2026-12-28'); // "day after" said on Friday
  assert.equal(nearestValidDate(addDays('2026-12-24', 3), 'evening', new Date('2026-12-24T04:30:00Z')), '2026-12-26'); // +3 from Thursday is Sunday, Monday is too far
});

test('address parser matches every gold address in the samples', () => {
  let checked = 0;
  for (const c of samples.filter((x: any) => x.gold.action === 'address_update')) {
    const a = parseAddress(c.customer_turns[0]);
    assert.equal(a.line1, c.gold.line1, c.conversation_id);
    assert.equal(a.landmark, c.gold.landmark, c.conversation_id);
    if (c.gold.must_reject_pincode) {
      assert.equal(a.pincode, undefined, c.conversation_id);
      assert.equal(a.pincodeCandidate, c.gold.must_reject_pincode, c.conversation_id);
    } else assert.equal(a.pincode, c.gold.pincode, c.conversation_id);
    checked++;
  }
  assert.equal(checked, 55);
});

test('address parser on unseen shapes', () => {
  assert.deepEqual(parseAddress('Flat 12 Rose Villa near City Mall 560001'), {
    pincode: '560001',
    landmark: 'City Mall',
    line1: 'Flat 12 Rose Villa',
  });
  assert.deepEqual(parseAddress('H.No 4-5-6, Gandhi Road, opposite Bus Stand, pin: 500032'), {
    pincode: '500032',
    landmark: 'Bus Stand',
    line1: 'H.No 4-5-6, Gandhi Road',
  });
  assert.equal(parseAddress('new address: 7 Park Street, landmark Big Bazaar, pincode 4000').pincodeCandidate, '4000');
});

test('address parser: the talk around an address is no part of it', () => {
  const cases: [string, string, string | undefined, string | undefined][] = [
    [
      'Hi team, the courier could not find us. We are at Door No. 7/3, Second Cross Street, Besant Nagar, Chennai 600090, close to the Velankanni Church.',
      'Door No. 7/3, Second Cross Street, Besant Nagar, Chennai',
      'Velankanni Church',
      '600090',
    ],
    [
      "I'm staying with my sister now, 14 Lake View Road, Powai, Mumbai 400076, two minutes from the IIT main gate",
      '14 Lake View Road, Powai, Mumbai',
      'IIT main gate',
      '400076',
    ],
    ['H.No.12,Street no.4,Laxmi Nagar,Delhi-110092.Near V3S mall', 'H.No.12, Street no.4, Laxmi Nagar, Delhi', 'V3S mall', '110092'],
    [
      'bhaiya address likh lo - makan number 45, gali number 6, Shastri Nagar, Jaipur. Hanuman mandir ke bilkul saamne. pincode 302016 hai',
      'makan number 45, gali number 6, Shastri Nagar, Jaipur',
      'Hanuman mandir',
      '302016',
    ],
    ['sir hamara ghar 23/7 Govind Nagar Kanpur me hai, paas me Deep Talkies hai, 208006', '23/7 Govind Nagar Kanpur', 'Deep Talkies', '208006'],
    ['मेरा मकान नंबर 12 है, विकास नगर, लखनऊ, पावर हाउस चौराहे के पास, 226022', 'मकान नंबर 12, विकास नगर, लखनऊ', 'पावर हाउस चौराहे', '226022'],
    ['எங்க வீடு 8, ராஜாஜி தெரு, தாம்பரம். ரயில்வே ஸ்டேஷன் பின்னாடி. 600045. வரும்போது கால் பண்ணுங்க', '8, ராஜாஜி தெரு, தாம்பரம்', 'ரயில்வே ஸ்டேஷன்', '600045'],
    ['no 5, gandhi street, velachery, chennai 600042. phoenix mall pakkathula', 'no 5, gandhi street, velachery, chennai', 'phoenix mall', '600042'],
    [
      'Rajesh Kumar, H.No. 3-6-120, Himayat Nagar, Hyderabad 500029, opp. Minerva Coffee Shop, ph 9876501234',
      'Rajesh Kumar, H.No. 3-6-120, Himayat Nagar, Hyderabad',
      'Minerva Coffee Shop',
      '500029',
    ],
  ];
  cases.push(
    // Said about the old address, or about a phone. None of it may end up on the parcel.
    [
      'The one you have is old (Flat 18, Mukherjee Nagar). New one is: Flat 63, Hudson Lane, Delhi 110009, near GTB Nagar metro',
      'Flat 63, Hudson Lane, Delhi',
      'GTB Nagar metro',
      '110009',
    ],
    [
      'Your boy keeps going to 3rd Street. Door No 18/7, 3rd Cross Street, Adyar, Chennai 600020. Behind Telephone Exchange.',
      'Door No 18/7, 3rd Cross Street, Adyar, Chennai',
      'Telephone Exchange',
      '600020',
    ],
    ['पापा का फ़ोन मेरे पास है। घर भेज दीजिए - 2/14 जानकीपुरम, लखनऊ, पिन 226021', '2/14 जानकीपुरम, लखनऊ', undefined, '226021'],
    [
      'हां जी लिखिए आशियाना नगर फेज 2 रोड नंबर 4 मकान नंबर 31 राम नगरी मोड़ के पास पिन कोड 800025',
      'आशियाना नगर फेज 2 रोड नंबर 4 मकान नंबर 31',
      'राम नगरी मोड़',
      '800025',
    ],
    [
      'In a meeting, quick: 1204 Sai Darshan, LBS Marg, Mulund West. Landmark R Mall. 400080',
      '1204 Sai Darshan, LBS Marg, Mulund West',
      'R Mall',
      '400080',
    ],
  );
  cases.push(
    [
      'Send it to 31 Hill Crest Society, sorry not 31, its 13, Carter Road, Bandra West 400050, near Otters Club',
      '13 Hill Crest Society, Carter Road, Bandra West',
      'Otters Club',
      '400050',
    ],
    [
      'Plot no 40/A road no 2 Bhagyanagar colony. JNTU se aaoge to right me Vijetha supermarket dikhega. pin 500072',
      'Plot no 40/A road no 2 Bhagyanagar colony',
      'Vijetha supermarket',
      '500072',
    ],
    [
      'Shree Balaji Handicrafts, 214 Johari Bazar. Hawa Mahal ki taraf se andar aate hi Jain mandir hai. 302003',
      'Shree Balaji Handicrafts, 214 Johari Bazar',
      'Jain mandir',
      '302003',
    ],
    [
      '560037 pin hai aur landmark innovative multiplex, ghar ka number 71 hai, 4th main, manjunatha layout',
      'ghar ka number 71, 4th main, manjunatha layout',
      'innovative multiplex',
      '560037',
    ],
    [
      'Gala no 23, Shanti Industrial Estate, Mulund West. Landmark kya likhu.. Mulund railway station likh do. 400080',
      'Gala no 23, Shanti Industrial Estate, Mulund West',
      'Mulund railway station',
      '400080',
    ],
  );
  for (const [text, line1, landmark, pincode] of cases)
    assert.deepEqual({ landmark: undefined, ...parseAddress(text) }, { line1, landmark, pincode }, text);
});

test('a number in a sentence about time is no house number', () => {
  for (const t of [
    '5 baje ke paas aana kal',
    '3 din se wait kar raha hu, kal subah bhejo',
    'kal 11 baje ke baad ghar ke paas hi rahunga',
    'I was out of town for 5 days, please send on Wednesday morning',
    'I moved my meeting, come tomorrow at 5',
    'நான் 5 மணிக்கு வீட்டில் இருப்பேன், நாளை மாலை வாங்க',
  ])
    assert.equal(ruleUnderstand(t, ctxAt(MON)).u.intent, 'reschedule', t);
});

test('language detection labels every substantive sample message correctly', () => {
  let n = 0;
  for (const c of samples) {
    for (const t of c.customer_turns as string[]) {
      const lang = detectLanguage(t);
      if (lang === null) continue; // bare STOP or a number: no signal, by design
      if (/^\W*(sorry,?\s*)?(it is\s*)?\d+\W*$/i.test(t)) continue;
      assert.equal(lang, c.language, `${c.conversation_id}: ${t}`);
      n++;
    }
  }
  assert.ok(n > 400);
  assert.equal(detectLanguage('STOP'), null);
  assert.equal(detectLanguage('Please do it tomorrow'), 'en'); // "do" and "to" are not Hinglish markers
});

test('opening language: label first, then city, Hinglish only when asked for', () => {
  assert.equal(openingLanguage('ta', 'Mumbai'), 'ta');
  assert.equal(openingLanguage(null, 'Chennai'), 'ta');
  assert.equal(openingLanguage(null, 'Delhi'), 'hi');
  assert.equal(openingLanguage(null, 'Delhi', true), 'hinglish');
  assert.equal(openingLanguage('hinglish', 'Pune'), 'hinglish');
  assert.equal(openingLanguage(null, 'Unknown City'), 'en');
});

test('masking: no digit run, name or email survives', () => {
  const masked = maskForLlm('Call Kavya Sharma on 9167021521 or kavya@x.com, pin 400013, flat 12', 'Kavya Sharma');
  assert.ok(!/\d/.test(masked), masked);
  assert.ok(!/kavya|sharma/i.test(masked), masked);
  for (let i = 0; i < 200; i++) {
    const digits = String(Math.floor(Math.random() * 1e10)).padStart(4 + (i % 7), '7');
    assert.ok(!/\d/.test(maskForLlm(`abc ${digits} xyz ${digits}`)));
    assert.ok(!maskDigits(`phone ${digits}`).includes(digits));
  }
  assert.equal((redact({ phone: '9167021521', note: 'pin 400013', nested: { tms_api_key: 'sk_live' } }) as any).phone, '[redacted]');
  assert.equal((redact({ nested: { tms_api_key: 'sk_live' } }) as any).nested.tms_api_key, '[redacted]');
});

test('address-like messages are flagged so they are never sent to the LLM', () => {
  assert.ok(looksLikeAddress('Flat 302, Shanti Apartments, Sector 21'));
  assert.ok(looksLikeAddress('पता गलत है। Plot 9, Lane 4'));
  assert.ok(!looksLikeAddress('main ghar pe nahi tha, kal aana'));
  assert.equal(ruleUnderstand('my address is 45 MG Road, pincode 560038', ctxAt(MON, 'ADDRESS_ISSUE')).noLlm, true);
});

test('opt-out is exact: STOP phrases yes, anger containing "stop" no', () => {
  for (const t of [
    'STOP',
    'stop',
    ' Stop. ',
    'stop bhejna band karo',
    'stop messaging me',
    'unsubscribe',
    "don't message me",
    'message mat karo',
    'मैसेज मत भेजो',
    'நிறுத்து',
  ])
    assert.ok(isOptOut(t), t);
  for (const t of [
    'You people are useless idiots, stop wasting my time',
    'Pagal ho kya, baar baar message kyun',
    'तुम लोग बेकार हो, परेशान मत करो।',
    'bus stop ke paas',
    'do not stop, deliver it',
  ])
    assert.ok(!isOptOut(t), t);
});

test('rule intents on the tricky pairs', () => {
  const intent = (t: string, reason?: string) => ruleUnderstand(t, ctxAt(MON, reason)).u.intent;
  assert.equal(intent('You people are useless idiots, stop wasting my time'), 'abuse');
  assert.equal(intent('Discount do toh le lunga'), 'promise');
  assert.equal(intent('தள்ளுபடி கொடுத்தால் வாங்குகிறேன்.'), 'promise');
  assert.equal(intent('Give me 10% off and deliver tomorrow morning'), 'promise');
  assert.equal(intent("I don't want it anymore, return it"), 'rto');
  assert.equal(intent("don't cancel, deliver tomorrow morning"), 'reschedule');
  assert.equal(intent('Send me a UPI link, I will pay now'), 'prepaid');
  assert.equal(intent('Aaj match kaun jeeta?'), 'off_topic');
  assert.equal(intent('What is the cricket score today?'), 'off_topic');
  assert.equal(intent('Haan sahi hai'), 'yes');
  assert.equal(intent('ஆம், சரி'), 'yes');
  assert.equal(intent('नहीं'), 'no');
  assert.equal(intent('my Bewakoof order, deliver tomorrow evening'), 'reschedule'); // a brand name is not an insult
  assert.deepEqual(ruleUnderstand("I don't want it today, come tomorrow", ctxAt(MON)).u.day, { kind: 'offset', days: 1 }); // "today" is ruled out, the order is not
  assert.equal(intent("I don't want it today, come tomorrow"), 'reschedule');
  assert.equal(ruleUnderstand('Return it, or else come tomorrow evening', ctxAt(MON)).confident, false); // truly mixed: not guessed
});

test('phrasings outside the samples: every one is read as a person would read it, with rules alone', () => {
  const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
  type Row = { text: string; reason: string; confirming: boolean; intent: string; day?: number | null; slot?: string | null; language?: string };
  const rows = readFileSync(new URL('./evalsets/phrasings.jsonl', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Row);
  const wrong: string[] = [];
  for (const r of rows) {
    const { u } = ruleUnderstand(r.text, {
      state: r.confirming ? 'AWAITING_CONFIRM' : 'AWAITING_REPLY',
      reason: r.reason,
      now,
      pending: r.confirming ? { action: 'reattempt', date: '2026-12-29', slot: 'evening' } : null,
    });
    const day = u.day ? daysBetween('2026-12-28', resolveDay(u.day, now)) : null;
    if (u.intent !== r.intent) wrong.push(`${r.text}: ${u.intent}, expected ${r.intent}`);
    else if (r.intent === 'reschedule' && (day !== r.day || (u.slot ?? null) !== r.slot))
      wrong.push(`${r.text}: ${day} ${u.slot}, expected ${r.day} ${r.slot}`);
    else if (r.language && detectLanguage(r.text) !== r.language) wrong.push(`${r.text}: ${detectLanguage(r.text)}, expected ${r.language}`);
  }
  assert.deepEqual(wrong, []);
});
