// "STOP means stop" can fail in two ways: a STOP we do not hear, and a customer we silence by mistake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { rig } from './helpers.ts';

const stop = (...texts: string[]) => { for (const t of texts) assert.ok(isOptOut(t), `must be an opt-out: ${t}`); };
const noStop = (...texts: string[]) => { for (const t of texts) assert.ok(!isOptOut(t), `must not be an opt-out: ${t}`); };

test('telling us why the delivery failed is no opt-out', () => {
  noStop('haan contact nahi ho paya, kal shaam ko aa jao', 'contact nahi hua kyunki main office me tha', 'sorry contact nahi ho paya, mera phone band tha. Kal subah bhej do', 'message nahi kar paya, busy tha',
    'courier ka message nahi dekha', 'koi message nahi aaya', 'whatsapp nahi karta main, call karo', 'mera whatsapp band hai', 'मैसेज नहीं कर पाया', 'हाँ संपर्क नहीं कर पाए थे, कल शाम को आ जाओ', 'தொடர்பு கொள்ள முடியவில்லையா, நாளை மாலை வாருங்கள்');
});

test('turning down a message is no opt-out while they still ask for the parcel or a call', () => {
  noStop("don't text, call me instead", "don't message on this number, use my other number", 'message mat karo, kal shaam ko aa jao', 'message mat karo, kal shaam ko', 'mujhe message nahi chahiye, parcel chahiye', 'please stop messaging me and deliver tomorrow',
    'call mat karna, message karna', 'बार बार परेशान मत करो, कल सुबह ले आओ', 'मैसेज मत करो, कल शाम को भेज दो', 'மெசேஜ் பண்ணாதீங்க, நாளைக்கு கொண்டு வாங்க', 'do not disturb the baby, leave it at the door', 'ऑर्डर वापस मत भेजो, रोको');
  // The request has to be a request. These ask for nothing.
  stop('your boy did not come, stop messaging me', 'message mat karo. parcel nahi chahiye', 'mat bhejna kuch, message mat karo', 'cancel it and stop messaging me', 'Do not message or call me');
});

test('STOP itself is an opt-out whatever stands beside it', () => {
  stop('STOP', 'STOP. Deliver tomorrow evening', 'stop. kal shaam ko aa jao', 'kal aana. STOP', 'Not interested STOP', 'unsubscribe, and bring my parcel', 'please opt me out');
});

test('STOP as people type it: typos, spaced letters, fillers', () => {
  stop('STOPP', 'Stoppp', 'stpo', 'stp', 'sotp', 'S T O P', 's.t.o.p', 'unsuscribe', 'Actually STOP', 'hi, stop', 'Rehne do, STOP', 'stop kro yr', 'stop pannunga', 'third time I am saying STOP',
    'ab msg mt krna', 'dobara msg mt krna', 'msg krna bnd kro', 'bar bar msg mt kro', 'pareshan mt kro yaar', 'मुझे परेशान मत करो', 'मेसेज भेजना बन्द करो', 'தொந்தரவு பண்ணாதீங்க', 'message anupatheenga',
    'quit messaging me', "I don't want to hear from you again", 'end this chat, never write to me again');
});

test('words that only look like STOP', () => {
  noStop('bus stop', 'stop at the gate', "don't stop by today", 'non-stop', 'nonstop calls aa rahe', 'the next stop', 'shop', 'top floor', 'step out', 'one stop shop', 'stop the return', 'stop at gate and message me', 'stop sending this parcel back',
    'please dont stop trying', 'I want to opt out of COD', 'dukaan band hai kal', 'gate band hota hai 10 baje');
});

// ---- the whole way through the agent ----

test('"contact nahi ho paya, kal shaam ko aa jao" gets its read-back and stays a customer', async () => {
  const r = await rig();
  const awb = await r.newNdr({ language: 'hinglish' });
  const c = await r.start(awb);
  const [reply] = await r.say(c.id, 'haan contact nahi ho paya, kal shaam ko aa jao');
  assert.match(reply, /29 Dec/);
  assert.equal(r.state(c.id).state, 'AWAITING_CONFIRM');
  assert.equal(r.tenant().state.get(awb)!.opted_out, false);
  await r.close();
});
