// What counts as a yes, and what counts as a STOP. Most rows come from an independent tester's list of messages
// that made an earlier version book, return or silence the wrong thing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isYes } from '../server/src/nlu/confirm.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { maskForLlm, mayLocateSomeone } from '../server/src/nlu/mask.ts';
import type { Pending } from '../server/src/types.ts';
import { FakeLlm, rig } from './helpers.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const booking: Pending = { action: 'reattempt', date: '2026-12-29', slot: 'evening' };
const read = (text: string, pending: Pending | null, reason = 'CUSTOMER_NOT_REACHABLE') =>
  ruleUnderstand(text, { state: 'AWAITING_CONFIRM', pending, reason, now }).u;

test('a clear yes confirms, in four languages, also when it repeats the echo', () => {
  const yes: [Pending, string[]][] = [
    [booking, ['yes', 'Yes, correct', 'yess', 'okkk', 'ok', 'Yes tomorrow evening', 'yes tomorrow evening is fine', 'yes please deliver', 'sure, go ahead', 'no problem', 'haan sahi hai', 'ji haan', 'haan kal shaam ko bhej do', 'theek hai bhaiya', 'हाँ, सही है', 'जी हाँ बिल्कुल', 'हाँ कल शाम को भेज दीजिए', 'ஆம், சரி', 'ஆமாங்க', 'சரி, நாளை மாலை அனுப்புங்க', '👍']],
    [{ action: 'rto' }, ['yes', 'yes, return it', 'yes cancel it', 'yes please cancel the order', 'haan wapas le jao', 'haan cancel kar do', 'haan nahi chahiye', 'हाँ वापस ले जाओ', 'हाँ रद्द कर दो', 'ஆம், ரத்து செய்யுங்கள்', 'ஆம் வேண்டாம்']],
    [{ action: 'prepaid' }, ['yes', 'yes I will pay online', 'yes send the payment link', 'haan link bhej do', 'हाँ भेज दीजिए', 'சரி அனுப்புங்க']],
    [{ action: 'address', line1: 'Flat 5', landmark: 'SBI ATM', pincode: '411045' }, ['yes', 'yes the address is correct', 'haan address sahi hai', 'हाँ पता सही है', 'ஆம், முகவரி சரி']],
  ];
  for (const [pending, texts] of yes) for (const t of texts) assert.equal(read(t, pending).intent, 'yes', `${pending.action}: ${t}`);
});

test('anything short of a clear yes does not confirm', () => {
  const notYes: [Pending, string[]][] = [
    [booking, ['ok wait', 'yes but not now', 'ok but I need to ask my husband first', 'is that right?', 'sahi hai kya?', 'haan ruko', 'theek nahi hai', 'ठीक नहीं है', 'சரி இல்லை', 'yes, Wednesday morning', 'haan parso', 'yes 411046', 'ok I will think about it', 'yes if my brother is home', 'thank you']],
    [{ action: 'rto' }, ['yes I want it', 'ok I will keep it', 'haan chahiye', 'haan bhej do', 'हाँ चाहिए', 'ஆம் வேண்டும்', "yes, don't return it", 'haan wapas mat karo', 'yes tomorrow evening']],
    [{ action: 'prepaid' }, ['yes I will pay cash', 'ok but is it safe?', 'yes cancel it']],
    [{ action: 'address', line1: 'Flat 5', landmark: 'SBI ATM', pincode: '411045' }, ['yes but pincode is 411046', 'address sahi nahi hai', 'yes 411046']],
  ];
  for (const [pending, texts] of notYes) for (const t of texts) assert.notEqual(read(t, pending).intent, 'yes', `${pending.action}: ${t}`);
  assert.equal(isYes('ok wait', booking), false);
});

test('the LLM cannot turn a hesitation into a yes', async () => {
  const r = await rig({ llm: new FakeLlm(() => ({ intent: 'yes', day: 'none', slot: 'none', language: 'en' })) });
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'ok but I need to ask my husband first');
  assert.equal(r.applied(awb).length, 0);
  await r.say(c.id, 'sounds like a plan, all good on my side'); // a yes-word and nothing against it: here the model may decide
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('STOP in many forms, and messages that only look like one', () => {
  for (const t of ['STOP', 'Stop!!! Enough', 'STOP all this', 'stop kar do yaar', 'stop bothering me', "I don't want any messages from you", "I don’t want to receive these messages", 'no more messages please', 'leave me alone',
    'mujhe message nahi chahiye', 'aage se contact mat karna', 'message mat bhejo', 'मुझे मैसेज नहीं चाहिए', 'मुझसे संपर्क मत करो', 'स्टॉप करो', 'मेरा नंबर हटा दो',
    'மெசேஜ் பண்ணாதீங்க', 'இனிமேல் தொடர்பு கொள்ள வேண்டாம்', 'என்னை தொடர்பு கொள்ளாதீர்கள்', 'செய்தி அனுப்புவதை நிறுத்துங்கள்']) assert.ok(isOptOut(t), t);
  for (const t of ['near the bus stop', 'bus stop ke paas', 'Flat 5, Rose Villa, near the bus stop, contact me on arrival, 411045', 'बस स्टॉप के पास', 'பஸ் ஸ்டாப் அருகில்', 'message dekha, ghar band tha', 'मैसेज देखा, घर बंद था',
    'stop wasting my time', 'stop the delivery', 'stop calling, just come tomorrow morning', 'I did not get any message', "don't text my wife, come tomorrow", 'திருப்பி அனுப்ப வேண்டாம்', 'பார்சலை அனுப்ப வேண்டாம்']) assert.ok(!isOptOut(t), t);
});

test('a STOP reaches the same customer’s other open chat', async () => {
  const r = await rig();
  const [a, b] = [r.live(await r.newNdr({ customer_phone: '9811111111' })), r.live(await r.newNdr({ customer_phone: '9811111111' }))];
  const [first, second] = [await a, await b];
  await r.say(first.id, 'STOP');
  assert.deepEqual(await r.say(second.id, 'tomorrow evening'), [], 'no reply in the other chat');
  assert.equal(r.state(second.id).state, 'OPTED_OUT');
  await r.close();
});

test('nothing that could locate a person is sent to the LLM, and names are masked', async () => {
  const llm = new FakeLlm(() => null);
  const r = await rig({ llm });
  const c = await r.start(await r.newNdr({ customer_name: 'Asha Rao' }));
  for (const t of ['I now stay at Prestige Shantiniketan Whitefield opposite Forum Mall', 'फ्लैट 12, शांति विहार', 'we shifted to my mother’s place', 'hum Laxmi Nagar mein rehte hain']) {
    assert.ok(mayLocateSomeone(t), t);
    await r.say(c.id, t);
  }
  assert.equal(llm.seen.length, 0);
  assert.equal(maskForLlm('ask Ramesh Kumar to collect it from Asha', 'Asha Rao'), 'ask [NAME] [NAME] to collect it from [NAME]');
  await r.close();
});

test('the same question is asked twice, not three times', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ reason_code: 'ADDRESS_ISSUE' }));
  await r.say(c.id, 'Flat 5, Rose Villa, 411045');
  await r.say(c.id, 'yes');
  const last = await r.say(c.id, 'yes');
  assert.match(last[0], /member of our team/);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  await r.close();
});

test('a customer who asks for a person gets one', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr());
  await r.say(c.id, 'I want to talk to a person');
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  await r.close();
});
