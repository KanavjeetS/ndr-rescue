// "STOP means stop" can fail in two ways: a STOP we do not hear, and a customer we silence by mistake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { FakeLlm, rig } from './helpers.ts';

type Rig = Awaited<ReturnType<typeof rig>>;
const stop = (...texts: string[]) => {
  for (const t of texts) assert.ok(isOptOut(t), `must be an opt-out: ${t}`);
};
const noStop = (...texts: string[]) => {
  for (const t of texts) assert.ok(!isOptOut(t), `must not be an opt-out: ${t}`);
};

test('telling us why the delivery failed is no opt-out', () => {
  noStop(
    'haan contact nahi ho paya, kal shaam ko aa jao',
    'contact nahi hua kyunki main office me tha',
    'sorry contact nahi ho paya, mera phone band tha. Kal subah bhej do',
    'message nahi kar paya, busy tha',
    'courier ka message nahi dekha',
    'koi message nahi aaya',
    'whatsapp nahi karta main, call karo',
    'mera whatsapp band hai',
    'मैसेज नहीं कर पाया',
    'हाँ संपर्क नहीं कर पाए थे, कल शाम को आ जाओ',
    'தொடர்பு கொள்ள முடியவில்லையா, நாளை மாலை வாருங்கள்',
  );
});

test('turning down a message is no opt-out while they still ask for the parcel or a call', () => {
  noStop(
    "don't text, call me instead",
    "don't message on this number, use my other number",
    'stop calling me, just bring it tomorrow',
    'phone pannadhinga, message pannunga podhum',
    'மெசேஜ் போதும், போன் வேண்டாம்',
    'oru message podhum, varumbodhu',
    'tell him dont call me again and again',
    'call mat karna, message karna',
    'बार बार परेशान मत करो, कल सुबह ले आओ',
    'do not disturb the baby, leave it at the door',
    'ऑर्डर वापस मत भेजो, रोको',
  );
  // They turn down every message by name. The wish beside it goes to the desk, who may phone.
  stop(
    'message mat karo, kal shaam ko aa jao',
    'message mat karo, kal shaam ko',
    'mujhe message nahi chahiye, parcel chahiye',
    'please stop messaging me and deliver tomorrow',
    'stop these messages. bring it tomorrow evening',
    'dont send me any more messages. i will be home tomorrow evening',
    'मैसेज मत करो, कल शाम को भेज दो',
    'மெசேஜ் பண்ணாதீங்க, நாளைக்கு கொண்டு வாங்க',
    'बस करो यार बहुत हो गए मैसेज',
    'message anupunadhu podhum, niruthunga',
  );
  // The request has to be a request. These ask for nothing.
  stop(
    'your boy did not come, stop messaging me',
    'message mat karo. parcel nahi chahiye',
    'mat bhejna kuch, message mat karo',
    'cancel it and stop messaging me',
    'Do not message or call me',
  );
});

test('STOP itself is an opt-out whatever stands beside it', () => {
  stop(
    'STOP',
    'STOP. Deliver tomorrow evening',
    'stop. kal shaam ko aa jao',
    'kal aana. STOP',
    'Not interested STOP',
    'unsubscribe, and bring my parcel',
    'please opt me out',
  );
});

test('STOP as people type it: typos, spaced letters, fillers', () => {
  stop(
    'STOPP',
    'Stoppp',
    'stpo',
    'stp',
    'sotp',
    'S T O P',
    's.t.o.p',
    'unsuscribe',
    'Actually STOP',
    'hi, stop',
    'Rehne do, STOP',
    'stop kro yr',
    'stop pannunga',
    'third time I am saying STOP',
    'ab msg mt krna',
    'dobara msg mt krna',
    'msg krna bnd kro',
    'bar bar msg mt kro',
    'pareshan mt kro yaar',
    'मुझे परेशान मत करो',
    'मेसेज भेजना बन्द करो',
    'தொந்தரவு பண்ணாதீங்க',
    'message anupatheenga',
    'quit messaging me',
    "I don't want to hear from you again",
    'end this chat, never write to me again',
  );
});

test('words that only look like STOP', () => {
  noStop(
    'bus stop',
    'stop at the gate',
    "don't stop by today",
    'non-stop',
    'nonstop calls aa rahe',
    'the next stop',
    'shop',
    'top floor',
    'step out',
    'one stop shop',
    'stop the return',
    'stop at gate and message me',
    'stop sending this parcel back',
    'please dont stop trying',
    'I want to opt out of COD',
    'dukaan band hai kal',
    'gate band hota hai 10 baje',
  );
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

const PHONE = '9822222222';
const events = (r: Rig, id: string) =>
  r.ctx.db.all<{ type: string; data: string }>('SELECT type, data FROM events WHERE conversation_id = ? ORDER BY id', id);
const guesses = (r: Rig) => r.ctx.db.all<{ guessed: number }>('SELECT guessed FROM optouts').map((o) => o.guessed);
const write = (r: Rig, chat: { token: string }, text: string) =>
  r.call('POST', `/api/chat/${chat.token}/messages`, { text }).then((x) => x.json.messages as { text: string }[]);

/** A live chat in which only the model hears an opt-out. */
async function guessedStop() {
  const r = await rig({ llm: new FakeLlm((i) => (i.maskedText.includes('leave me') ? { intent: 'opt_out' } : null)) });
  const token = (await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword })).json.token as string;
  const awb = await r.newNdr({ customer_phone: PHONE });
  const chat = await r.live(awb);
  const said = await write(r, chat, 'just leave me be, will you?');
  const desk = (action: string, body: object = {}) => r.call('POST', `/api/ops/conversations/${chat.id}/${action}`, body, token);
  return { r, awb, chat, said, desk };
}

test('an opt-out that only the model hears is kept, and the desk is told', async () => {
  const { r, awb, chat, said } = await guessedStop();
  assert.equal(said.length, 1);
  assert.match(said[0].text, /won't message you about this order again/);
  assert.deepEqual(guesses(r), [1]);
  assert.equal(r.state(chat.id).state, 'WITH_OPS');
  assert.ok(events(r, chat.id).some((e) => e.type === 'handoff_to_ops' && e.data.includes('stop_heard_by_the_model_only')));
  assert.equal(r.tenant().state.get(awb)!.opted_out, false, 'the TMS never takes an opt-out back, so a guess is not written there');

  // We said that we stop. The next failed delivery of the same phone sends nothing, and the desk can see that chat too.
  const next = await r.live(await r.newNdr({ customer_phone: PHONE }));
  assert.equal(r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND sender = 'agent'", next.id)!.n, 0);
  assert.equal(r.state(next.id).state, 'WITH_OPS');
  assert.deepEqual(await write(r, chat, 'hello?'), []);
  assert.equal(r.state(chat.id).state, 'WITH_OPS', 'still on the list of the desk');
  assert.deepEqual((await r.call('GET', `/api/chat/${chat.token}`)).json.quick_replies, [], 'no buttons that nobody answers');
  await r.close();
});

test('a person can undo the guess, and a STOP after it makes it final', async () => {
  const { r, chat, desk } = await guessedStop();
  await desk('takeover');
  await desk('handback');
  assert.deepEqual(guesses(r), []);
  assert.ok(events(r, chat.id).some((e) => e.type === 'opt_out_lifted'));
  assert.equal((await write(r, chat, 'tomorrow evening')).length, 1, 'the agent answers again');
  await r.close();

  const second = await guessedStop();
  await write(second.r, second.chat, 'STOP');
  assert.deepEqual(guesses(second.r), [0]);
  assert.equal(second.r.state(second.chat.id).state, 'OPTED_OUT');
  assert.equal(second.r.tenant().state.get(second.awb)!.opted_out, true);
  await second.desk('takeover');
  await second.desk('handback');
  assert.deepEqual(guesses(second.r), [0], 'nobody can hand back a STOP');
  await second.r.close();

  const third = await guessedStop();
  assert.equal((await third.desk('actions', { action: 'opt_out' })).json.status, 'applied');
  assert.deepEqual(guesses(third.r), [0]);
  assert.equal(third.r.tenant().state.get(third.awb)!.opted_out, true, 'the desk agreed: now the TMS knows');
  await third.r.close();
});

test('the model cannot silence a customer who asks for the parcel, nor undo what is booked', async () => {
  const llm = new FakeLlm(() => ({ intent: 'opt_out' }));
  const r = await rig({ llm });
  const a = await r.start(await r.newNdr());
  await r.say(a.id, 'please bhejo na yaar itna kya');
  assert.equal(llm.seen.length, 1, 'the model was asked');
  assert.deepEqual(guesses(r), []);

  const awb = await r.newNdr();
  const b = await r.start(awb);
  await r.say(b.id, 'tomorrow evening');
  await r.say(b.id, 'yes');
  await r.say(b.id, 'just leave me be, will you?');
  assert.deepEqual({ ...r.state(b.id), language: '' }, { state: 'RESOLVED', outcome: 'reattempt', language: '', flag: 'wrote_again' });
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});
