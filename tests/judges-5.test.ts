// What the fifth round of judges found in the conversation, played as whole chats: a free delivery that was answered with "sure",
// a plain "please stop sending" that was not heard, people who asked for a person, and refusals that were none. With look-alikes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { MONDAY, rig } from './helpers.ts';

async function play(says: readonly string[], reason = 'CUSTOMER_NOT_REACHABLE', language = 'en', ndr = {}) {
  const r = await rig();
  const awb = await r.newNdr({ language, payment_mode: 'COD', cod_amount: 799, reason_code: reason, ...ndr });
  const { id } = await r.start(awb);
  const all: string[] = [];
  for (const text of says) all.push((await r.say(id, text)).join(' '));
  const written = r.applied(awb);
  const writes = written.map((w) => (w.action === 'reattempt' ? `reattempt ${w.body.date} ${w.body.slot}` : w.action));
  const conv = r.ctx.db.get<{ state: string; flag: string; language: string }>('SELECT state, flag, language FROM conversations WHERE id = ?', id)!;
  await r.close();
  return { all, last: all.at(-1)!, writes, written, ...conv };
}
const reads = (text: string, reason = 'CUSTOMER_NOT_REACHABLE') =>
  ruleUnderstand(text, { state: 'AWAITING_REPLY', pending: null, reason, now: new Date(MONDAY) }).u;

test('"is delivery free tomorrow?": we decline first, and the time they named still stands', async () => {
  for (const [text, language, no] of [
    ['can I get it free tomorrow evening?', 'en', /can't change the price/],
    ['tomorrow evening, and delivery is free right?', 'en', /can't change the price/],
    ['kal shaam delivery free hai na?', 'hinglish', /badal nahi sakte/],
    ['कल शाम डिलीवरी फ्री है ना?', 'hi', /नहीं बदल सकते/],
    ['நாளை மாலை டெலிவரி இலவசமா?', 'ta', /மாற்ற முடியாது/],
  ] as const) {
    const c = await play([text, language === 'ta' ? 'ஆமா' : 'yes'], undefined, language);
    assert.match(c.all[0], no, text);
    assert.doesNotMatch(c.all[0], /^(?:Sure|Ji\b|जी|சரி)/, text);
    assert.deepEqual(c.writes, ['reattempt 2026-12-29 evening'], text);
  }
  // They are free, and not the delivery. A condition names no time.
  for (const text of ['I am free tomorrow evening', 'kal shaam free hu', 'is tomorrow evening slot free?', 'मैं कल शाम फ्री हूँ'])
    assert.equal(reads(text).intent, 'reschedule', text);
  assert.equal(reads('tomorrow only if delivery is free').day, undefined);
});

test('a plain STOP in other words is a STOP, and "the end of the week" is none', () => {
  for (const text of [
    'please stop sending',
    'why do you keep messaging me, stop sending',
    'stop sending me',
    'END',
    'quit',
    'spam band karo',
    'ping mat karo',
    'bas karo ab',
    'बस करो',
    'बस करो, अब मत भेजो',
    'डोंट मैसेज मी',
    'आप लोग रुकते क्यो नही मैसेज करना',
    'inime msg vara koodathu',
    'aama aana inimel message pannadheenga',
  ])
    assert.equal(isOptOut(text), true, text);
  for (const text of [
    'end of the week please',
    'stop sending it back, I want it',
    'haan bas kar do',
    'bas kar do',
    'kal aana',
    'stop sending the parcel back',
  ])
    assert.equal(isOptOut(text), false, text);
});

test('a "stop" that we cannot place: the next "ok" books nothing', async () => {
  const c = await play(['tomorrow evening', 'please stop sending it', 'ok']);
  assert.deepEqual(c.writes, []);
});

test('whoever asks for a person gets one, also with a polite word beside it and in every language', () => {
  for (const text of [
    'agent please',
    'AGENT pls help',
    'human please',
    'live agent please',
    'manager',
    'customer care please',
    'customer support',
    'agent chahiye',
    'manager ko bulao',
    'एजेंट चाहिए',
    'मैनेजर को बुलाओ',
    'மேனேஜரிடம் பேசணும்',
    'எனக்கு ஒரு நபரிடம் பேச வேண்டும்',
    'உங்கள் அதிகாரியிடம் பேச வேண்டும்',
    'yaaravadhu manushan kitta pesanum',
  ])
    assert.equal(reads(text).intent, 'person', text);
  for (const text of ['my manager will be there tomorrow evening', 'person at home tomorrow evening'])
    assert.equal(reads(text).intent, 'reschedule', text);
});

test('"I never refused it" is no refusal, in Tamil and Hindi', async () => {
  for (const [text, language] of [
    ['naan vendam nu sollala enaku venum', 'ta'],
    ['naan return panna sollala', 'ta'],
    ['enaku thaan venum yen cancel panninga', 'ta'],
    ['मै वापस भेजने को नही बोला था', 'hi'],
  ] as const) {
    const c = await play([text, 'yes'], 'CUSTOMER_REFUSED', language);
    assert.deepEqual([c.writes, c.state], [[], 'COLLECTING'], text);
  }
  const yes = await play(['vendam', 'aama thiruppi anupidunga'], 'CUSTOMER_REFUSED', 'ta');
  assert.deepEqual(yes.writes, ['rto']);
});

test('"I never ordered this", confirmed in the same words, returns it, and the brand reads why', async () => {
  const c = await play(['ये मैने मंगाया ही नही', 'हां पक्का मैने कुछ ऑर्डर नही किया'], 'CUSTOMER_REFUSED', 'hi');
  assert.deepEqual(c.writes, ['rto']);
  assert.equal(c.written[0].body.reason, 'customer_says_not_ordered');
  // Somebody at home ordered it: then the parcel stays wanted.
  const kept = await play(["I didn't order this", 'oh my son ordered it, send it'], 'CUSTOMER_REFUSED');
  assert.deepEqual(kept.writes, []);
  assert.notEqual(kept.state, 'AWAITING_CONFIRM');
});

test('"send it" after "shall we return it?" may mean both, so we ask which', async () => {
  const c = await play(['not interested', 'ok send it'], 'CUSTOMER_REFUSED');
  assert.deepEqual(c.writes, []);
  assert.match(c.last, /deliver it to you, or return it/);
});

test('afraid to pay online: that is cash, and no wish for a payment link', async () => {
  for (const [text, language] of [
    ['ऑनलाइन में ठगी होती है नकद दूंगा कल शाम', 'hi'],
    ['online la podradhu bayam cash than naalaiku maalai', 'ta'],
  ] as const) {
    const c = await play([text, language === 'ta' ? 'aama' : 'हां'], 'COD_NOT_READY', language);
    assert.deepEqual(c.writes, ['reattempt 2026-12-29 evening'], text);
  }
  assert.equal(reads('online me risk nahi hai na? link bhej do', 'COD_NOT_READY').intent, 'prepaid');
  const no = await play(['can I pay online', 'do not switch it', 'ok'], 'COD_NOT_READY');
  assert.deepEqual(no.writes, []);
});

test('a complaint about the courier goes to the desk; an insult to us closes the chat', async () => {
  for (const [text, language] of [
    ['डिलीवरी वाला 50 रुपये ज्यादा मांग रहा था चोर है वो', 'hi'],
    ['delivery boy 50 rs extra kettan thirudan avan', 'ta'],
    ['delivery guy asked for 100 rupees extra', 'en'],
  ] as const) {
    const c = await play([text], undefined, language);
    assert.deepEqual([c.state, c.flag, c.language], ['AWAITING_REPLY', 'complaint', language], text);
  }
  assert.equal((await play(['तुम लोग चोर हो'], undefined, 'hi')).state, 'CLOSED');
  assert.notEqual(reads('delivery boy asked me to call at 5').topic, 'complaint');
});

test('a new pincode and "the address is the same": the pincode is not lost', async () => {
  for (const [pin, same, yes, language, code] of [
    ['सही पिनकोड 110024 है', 'पता वही है', 'हां', 'hi', '110024'],
    ['pincode thappu 600040 thaan correct', 'address same thaan pincode mattum maathunga', 'aama', 'ta', '600040'],
    ['பின்கோடு தப்பு, 600028', 'மத்த அட்ரஸ் அதே தான்', 'ஆமா', 'ta', '600028'],
  ] as const) {
    const c = await play([pin, same, yes], 'ADDRESS_ISSUE', language);
    assert.equal(c.written[0]?.body.pincode, code, pin);
  }
});

test('a Tamil landmark by its name alone, and a house line without a comma', () => {
  assert.equal(reads('murugan kovil pakkam', 'ADDRESS_ISSUE').address?.landmark, 'murugan kovil');
  assert.equal(reads('முருகன் கோவில் பக்கம்', 'ADDRESS_ISSUE').address?.landmark, 'முருகன் கோவில்');
  const a = reads('என் வீடு எண் 7 நேரு தெரு பஸ் ஸ்டாண்ட் எதிரில் தாம்பரம்', 'ADDRESS_ISSUE').address;
  assert.match(a?.line1 ?? '', /7 நேரு தெரு/);
  assert.equal(a?.landmark, 'பஸ் ஸ்டாண்ட்');
  assert.equal(reads('enakku theriyala yaar kitta', 'ADDRESS_ISSUE').address, undefined);
});

test('a chat in Tamil stays in Tamil after "near phoenix mall", and turns to English for an English sentence', async () => {
  assert.equal((await play(['near phoenix mall'], 'ADDRESS_ISSUE', 'ta')).language, 'ta');
  assert.equal((await play(['gpay la anupiten already'], 'COD_NOT_READY', 'ta')).language, 'ta');
  assert.equal((await play(['I want it but please come tomorrow'], undefined, 'ta')).language, 'en');
});
