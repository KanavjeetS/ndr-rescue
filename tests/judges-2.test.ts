// What the third blind round of our own judges found (120 new chats and their probes). Each case was wrong before it was fixed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rig } from './helpers.ts';
import { getConversation } from '../server/src/agent/store.ts';
import { besideUs } from '../server/src/nlu/landmark.ts';
import { extractDay } from '../server/src/nlu/dates.ts';
import { extractSlot } from '../server/src/nlu/hours.ts';
import { languageAskedFor, detectLanguage } from '../server/src/nlu/language.ts';
import { notesIn } from '../server/src/nlu/notes.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';

const TOMORROW = '2026-12-29',
  THURSDAY = '2026-12-31'; // the rig's clock stands on Monday 28 Dec

async function run(language: string, reason_code: string, says: string[]) {
  const r = await rig();
  const awb = await r.newNdr({
    language,
    reason_code,
    payment_mode: 'COD',
    courier_remark: reason_code === 'ADDRESS_ISSUE' ? 'Landmark needed' : undefined,
  });
  const { id } = await r.start(awb);
  const replies: string[] = [];
  for (const text of says) replies.push((await r.say(id, text)).join(' | '));
  const chips: string[] = (await r.call('GET', `/api/chat/${getConversation(r.ctx, id)!.chat_token}`)).json.quick_replies;
  const out = {
    replies,
    chips,
    last: replies.at(-1)!,
    writes: r.applied(awb).map((w) => [w.action, w.body]) as [string, any][],
    state: r.state(id).state,
  };
  await r.close();
  return out;
}

test('the Tamil "also" on a day does not hide the "not" behind it', async () => {
  for (const s of ['நாளைக்கும் வேண்டாம், புதன்கிழமையும் வேண்டாம்', 'நாளைக்கும் புதன்கிழமையும் வேண்டாம்', 'புதன்கிழமையும் வேண்டாம்']) {
    assert.equal(extractDay(s, new Date('2026-12-28T04:30:00Z')), undefined, s);
    const c = await run('ta', 'CUSTOMER_NOT_REACHABLE', [s, 'ஆமா']);
    assert.match(c.replies[0], /வியாழன்/, 'offers a day that is left');
    assert.deepEqual(c.writes, [], s);
  }
  assert.match((await run('ta', 'CUSTOMER_NOT_REACHABLE', ['நாளைக்கும் வரலாம்'])).last, /செவ்வாய்/, 'without a "not" it is the day');
});

test('two days ruled out: we ask with the days that are left', async () => {
  const c = await run('en', 'CUSTOMER_NOT_REACHABLE', ["I'm away tomorrow and Wednesday"]);
  assert.match(c.last, /today or Thursday\?/);
});

test('"ok Thursday, but not in the morning": the day stays, the time is asked for without the morning', async () => {
  for (const [lang, says, open] of [
    ['en', ['Sunday morning', 'ok thursday, but not morning', 'yes'], /afternoon or evening/],
    ['hinglish', ['sunday subah', 'thik hai guruvar ko, par subah nahi', 'haan'], /dopahar ya shaam/],
    ['hi', ['रविवार सुबह', 'हाँ पर सुबह नहीं', 'हाँ'], /दोपहर या शाम/],
    ['ta', ['ஞாயிறு காலை', 'சரி ஆனா காலை வேண்டாம்', 'ஆமா'], /மதியம் அல்லது மாலை/],
  ] as const) {
    const c = await run(lang, 'CUSTOMER_NOT_REACHABLE', [...says]);
    assert.match(c.replies[1], open, lang);
    assert.match(c.last, open, `${lang}: asked again, still without the morning`);
    assert.equal(c.chips.length, 2, `${lang}: and no button for it`);
    assert.deepEqual(c.writes, [], `${lang}: a yes to an open question writes nothing`);
  }
  const booked = await run('en', 'CUSTOMER_NOT_REACHABLE', ['Sunday morning', 'ok thursday, but not morning', 'afternoon', 'yes']);
  assert.deepEqual([booked.writes[0][1].date, booked.writes[0][1].slot], [THURSDAY, 'afternoon']);
});

test('"ok but not Thursday": the day goes and the time of day stays', async () => {
  const c = await run('en', 'CUSTOMER_NOT_REACHABLE', ['Sunday morning', 'ok but not Thursday', 'tomorrow', 'yes']);
  assert.match(c.replies[1], /morning\. Which day/);
  assert.deepEqual([c.writes[0][1].date, c.writes[0][1].slot], [TOMORROW, 'morning']);
});

test('"not to the guard" is a note of its own, and never "somebody else will take it"', async () => {
  for (const s of [
    "yes but don't give it to the watchman",
    'yes, only give it to me, nobody else',
    'haan, guard ko mat dena',
    'haan, sirf mujhe hi dena kisi aur ko nahi',
    'हाँ, गार्ड को मत देना',
    'हाँ, सिर्फ मुझे ही देना',
    'ஆமா, செக்யூரிட்டிகிட்ட கொடுக்காதீங்க',
    'சரி, செக்யூரிட்டிகிட்ட கொடுக்க வேண்டாம்',
    'ஆமா, வேற யார்கிட்டயும் கொடுக்காதீங்க',
  ]) {
    const lang = /[஀-௿]/.test(s) ? 'ta' : /[ऀ-ॿ]/.test(s) ? 'hi' : s.startsWith('haan') ? 'hinglish' : 'en';
    const c = await run(lang, 'CUSTOMER_NOT_REACHABLE', [{ en: 'tomorrow evening', hinglish: 'kal shaam', hi: 'कल शाम', ta: 'நாளை மாலை' }[lang], s]);
    assert.match(c.writes[0]?.[1].note ?? 'nothing booked', /to the customer only/, s);
  }
  assert.deepEqual(notesIn("don't leave it with security, my wife will take it"), ['receiver'], 'the person they do name counts');
  assert.deepEqual(notesIn('mummy ko de dena'), ['receiver']);
});

test('a dog at the gate is a note for the courier', async () => {
  for (const [lang, day, s] of [
    ['en', 'tomorrow evening', 'yes, just be careful of the dog at the gate'],
    ['hi', 'कल शाम', 'हाँ, गेट पर कुत्ता है ध्यान से आना'],
    ['ta', 'நாளை மாலை', 'ஆமா, வாசல்ல நாய் இருக்கு, ஜாக்கிரதையா வரச் சொல்லுங்க'],
  ]) {
    assert.match((await run(lang, 'CUSTOMER_NOT_REACHABLE', [day, s])).writes[0]?.[1].note ?? 'nothing booked', /a dog/, s);
  }
});

test('a dog that is tied is no refusal, and a note beside a refusal promises nothing', async () => {
  assert.equal(
    (await run('ta', 'CUSTOMER_NOT_REACHABLE', ['naalai maalai', 'aama anupunga, naai katti than irukum bayapada vendam'])).writes[0]?.[0],
    'reattempt',
  );
  assert.doesNotMatch((await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', "there's a dog, i dont want it anymore"])).last, /courier/);
});

test('the landmark is the place beside the gate, not the gate', () => {
  for (const [s, name] of [
    ['gate ke bagal me medical store hai', 'medical store'],
    ['गेट के बगल में बैंक है', 'बैंक'],
    ['near the gate there is a pharmacy', 'pharmacy'],
    ["there's a State Bank ATM right next to the gate", 'State Bank ATM'],
    ['a petrol pump is right beside my building', 'petrol pump'],
    ['there is a big banyan tree in front', 'banyan tree'],
    ['bada peepal ka ped hai samne', 'peepal ka ped'],
    ['सामने सरकारी स्कूल है', 'सरकारी स्कूल'],
    ['the gate is right next to Apollo Pharmacy', 'Apollo Pharmacy'],
    ['पास में ही राम मंदिर पड़ता है', 'राम मंदिर'],
    ["there's a new pharmacy in front of the building and a bank behind", 'new pharmacy'],
    ['கேட்டுக்கு பக்கத்துல மெடிக்கல் ஸ்டோர் இருக்கு', 'மெடிக்கல் ஸ்டோர்'],
    ['near gate no 3', ''],
    ['there is no shop near my house', ''],
    ['ghar ke samne koi dukaan nahi hai', ''],
    ['the gate is behind the building', ''],
  ])
    assert.equal(besideUs(s), name, s);
});

test('a new landmark after the read-back is taken without the words around it, in their language', async () => {
  for (const s of ['haan bas landmark Lucky hotel kar do', 'landmark badal do, Lucky hotel likh do']) {
    const c = await run('hinglish', 'ADDRESS_ISSUE', ['Flat 4A, Rose Villa, Hill Road, Mehboob Studio ke paas, 400050', s, 'haan']);
    assert.equal(c.writes[0][1].landmark, 'Lucky hotel', s);
    assert.match(c.replies[1], /Sahi hai\?/, s);
  }
});

test('"enough, do not disturb" is a STOP, and "tomorrow is enough" is not', () => {
  for (const s of ['போதும், இனி தொந்தரவு பண்ணாதீங்க', 'போதும், தொல்லை பண்ணாதீங்க', 'bas ab pareshan mat karo', 'enough, stop messaging me'])
    assert.ok(isOptOut(s), s);
  for (const s of ['tomorrow evening is enough', 'bas kal shaam theek hai', 'போதும், நாளைக்கு வாங்க']) assert.ok(!isOptOut(s), s);
});

test('"I never ordered this" is a refusal, and the return is read back first', async () => {
  for (const [lang, s, yes] of [
    ['en', 'I never placed this order', 'yes'],
    ['en', "this isn't my order", 'yes'],
    ['hinglish', 'maine order kiya hi nahi', 'haan'],
    ['hi', 'यह ऑर्डर मैंने नहीं किया', 'हाँ'],
    ['ta', 'ரிட்டர்ன் பண்ணிடுங்க', 'ஆமா'],
  ]) {
    const c = await run(lang, 'CUSTOMER_REFUSED', [s, yes]);
    assert.equal(c.writes[0]?.[0], 'rto', s);
  }
  assert.deepEqual((await run('ta', 'CUSTOMER_REFUSED', ['ரிட்டர்ன் பண்ணாதீங்க', 'ஆமா'])).writes, []);
});

test('"is the amount still the same?" gets the amount, and beside a clear yes the booking goes on', async () => {
  assert.match((await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow morning', 'ok but is it the same price?'])).last, /₹/);
  assert.equal((await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow morning', 'yes but is the amount still the same?'])).writes.length, 1);
});

test('three days of waiting get a sorry, and an angry yes books nothing', async () => {
  assert.match((await run('hinglish', 'CUSTOMER_NOT_REACHABLE', ['wah kya service hai, teen din se wait kar raha hu'])).last, /sorry/i);
  assert.deepEqual((await run('hinglish', 'CUSTOMER_NOT_REACHABLE', ['kal shaam', 'haan gussa hu main, teen din se wait kar raha hu'])).writes, []);
});

test('"not after 8" is 8 in the evening: our day starts at 8 in the morning', () => {
  for (const s of ['tomorrow but not after 8', 'yes but before 8', 'haan par 8 baje ke baad nahi', 'हाँ पर 8 बजे के बाद नहीं'])
    assert.equal(extractSlot(s), 'evening', s);
  assert.equal(extractSlot('kal subah 8 baje se pehle'), 'morning');
});

test('days of the week and "likh do" mark Hinglish; "hindi me likho" still asks for a language', () => {
  for (const s of ['guruvar', 'mangalwar', 'landmark badal do, Lucky hotel likh do']) assert.equal(detectLanguage(s), 'hinglish', s);
  assert.equal(languageAskedFor('hindi me likho'), 'hinglish');
});
