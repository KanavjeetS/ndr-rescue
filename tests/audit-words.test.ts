// The audit of 26 December, the words: messages that were read as something else. Mostly a polite word at the start or the end
// ("please", "ji"), a sign nobody sees, or an emoji that hid what the message said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { maskForLlm } from '../server/src/nlu/mask.ts';
import { extractDay } from '../server/src/nlu/dates.ts';
import { tidy } from '../server/src/nlu/tidy.ts';
import { render } from '../server/src/agent/templates.ts';
import type { Pending, Understanding } from '../server/src/types.ts';

const NOW = new Date('2026-12-28T04:30:00Z'); // Monday, 10:00 in India
const EVENING: Pending = { action: 'reattempt', date: '2026-12-29', slot: 'evening' };
const read = (text: string, pending: Pending | null = null, reason = 'CUSTOMER_NOT_REACHABLE'): Understanding =>
  ruleUnderstand(text, { state: pending ? 'AWAITING_CONFIRM' : 'AWAITING_REPLY', pending, reason, now: NOW }).u;
/** The messages for which `ok` does not hold. */
const wrong = (texts: string[], ok: (text: string) => boolean) =>
  assert.deepEqual(
    texts.filter((t) => !ok(t)),
    [],
  );

test('busy at the time we read back is no yes, busy right now is one', () => {
  wrong(
    ['i am busy tomorrow evening please', 'busy hu kal shaam please', 'meeting me hu kal shaam ko ji', 'busy hu kal shaam ko'],
    (t) => read(t, EVENING).intent !== 'yes',
  );
  wrong(['I am busy now please come tomorrow evening'], (t) => read(t, EVENING).intent === 'yes');
});

test('"sir yes, but I am out tomorrow too" rules the day out, with or without the "sir"', () => {
  wrong(['sir yes today i was out and will be out tomorrow also', 'yes sir will be out tomorrow also'], (t) => read(t, EVENING).not?.day === true);
});

test('a bank in the landmark and a pincode is no secret PIN', () => {
  assert.equal(read('near SBI bank pin 411045', null, 'ADDRESS_ISSUE').address?.pincode, '411045');
  wrong(['my bank pin is 4521', 'atm pin 4521', 'my upi pin is 452198', 'मेरा एटीएम पिन 4521'], (t) => read(t).topic === 'secret');
});

test('a STOP is heard through the polite words around it, and is not a return', () => {
  wrong(['this is spam. dont send again please', 'ye sab mat bheja karo mujhe bhai', 'anna stop panunga', 'sir, stop please'], isOptOut);
  // They end the calls. A message is what they ask for.
  wrong(['stop calling me message is fine', 'call karna band karo whatsapp theek hai', 'कॉल मत करो मैसेज ठीक है'], (t) => !isOptOut(t));
  wrong(
    ['stop calling me and message is not ok', 'dont call or message me', 'call karna band karo, whatsapp theek nahi hai, message mat karo'],
    isOptOut,
  );
});

test('a quote or an invisible sign in front does not turn a question into a yes', () => {
  wrong(
    ['"online me discount hai kya?"', '\u200Eonline me discount hai kya?'],
    (t) => read(t, { action: 'prepaid' }, 'COD_NOT_READY').intent === 'promise',
  );
  assert.notEqual(read('"book karne ka kitna lagega?"', EVENING).intent, 'yes');
  assert.notEqual(read('"return ku cashback kedaikuma?"', { action: 'rto' }, 'CUSTOMER_REFUSED').intent, 'yes');
  assert.equal(read('\u200Eyes', EVENING).intent, 'yes');
});

test('the private signs our own readers use do no harm when a customer sends them', () => {
  for (let c = 0xe000; c <= 0xf8ff; c += 0x11) read(`${String.fromCharCode(c)} tomorrow evening`, EVENING);
  assert.equal(read('\uE000 tomorrow \uF001 evening').slot, 'evening');
});

test('a day that is not in the calendar is no day, and "on 31" is the next 31st there is', () => {
  const day = (text: string, now = NOW) => extractDay(tidy(text), now);
  wrong(['deliver on 30 feb', '29 feb ko aana', '31 nov', '31/11'], (t) => day(t) === undefined);
  assert.deepEqual(day('deliver on 31', new Date('2027-02-03T04:30:00Z')), { kind: 'date', iso: '2027-03-31' });
  wrong(['any time on 31 thanks', 'on 31 sharp please'], (t) => JSON.stringify(day(t)) === '{"kind":"date","iso":"2026-12-31"}');
  wrong(['on 20 floor', 'on 14 main road'], (t) => day(t) === undefined);
});

test('an emoji does not reach the label of the parcel', () => {
  const { address } = read('Flat 14, Rose Villa, MG Road, near SBI bank 411045 🙏', null, 'ADDRESS_ISSUE');
  assert.deepEqual(address, { pincode: '411045', landmark: 'SBI bank', line1: 'Flat 14, Rose Villa, MG Road' });
  const asked: Pending = { action: 'address', line1: 'Flat 14, Rose Villa', awaiting: 'landmark' };
  assert.equal(read('near Vanaz metro 😊🙏🏽', asked, 'ADDRESS_ISSUE').address?.landmark, 'Vanaz metro');
});

test('"nahi chahiye ji" after "shall we send it back?" is asked about, like "nahi chahiye"', () => {
  wrong(['nahi chahiye', 'nahi chahiye ji', 'नहीं चाहिए जी', 'வேண்டாம் சார்'], (t) => read(t, { action: 'rto' }, 'CUSTOMER_REFUSED').either === true);
  assert.equal(read('haan, nahi chahiye', { action: 'rto' }, 'CUSTOMER_REFUSED').intent, 'yes');
});

test('a doubt books nothing', () => {
  wrong(
    ['please pakka aayega na kal? guarantee do', 'haan guarantee do', 'हाँ गारंटी दो', 'you sure', 'u sure', 'are you sure?'],
    (t) => read(t, EVENING).topic === 'sure',
  );
  assert.equal(read('sure', EVENING).intent, 'yes');
});

test('"not evening afternoon" wants the afternoon', () => {
  wrong(['tomorrow, not evening afternoon', 'not evening afternoon'], (t) => read(t).slot === 'afternoon');
  assert.equal(read('tomorrow not morning or afternoon').slot, 'evening');
  assert.notEqual(read('tomorrow not in the evening night').slot, 'evening');
});

test('a name spelled letter by letter does not reach the model', () => {
  assert.equal(maskForLlm('i am r a m e s h'), 'i am [word]');
  assert.equal(maskForLlm('are u ok'), 'are u ok');
});

test('an order without an item name is still a whole sentence', () => {
  for (const lang of ['en', 'hinglish', 'hi', 'ta'] as const) {
    assert.doesNotMatch(render('lead_order', lang, { brand: 'Bewakoof', item: '' }), /:/);
    assert.match(render('lead_order', lang, { brand: 'Bewakoof', item: 'T-shirt' }), /: T-shirt/);
  }
});
