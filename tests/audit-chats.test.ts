// What the audit of 26 December found in the engine, the timers and the write path. Each test is what an auditor proved on commit 40ca864.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleInbound } from '../server/src/agent/engine.ts';
import { reminderTick, retryUnknownWrites } from '../server/src/scheduler.ts';
import { answer, faulty } from './faulty.ts';

type R = Awaited<ReturnType<typeof faulty>>;
/** People do not answer in the same millisecond, and a clock that stands still hides what goes wrong between messages. */
const says = async (r: R, id: string, ...texts: string[]) => {
  let out: string[] = [];
  for (const text of texts) {
    r.clock.t += 10_000;
    out = await r.say(id, text);
  }
  return out;
};
const hours = async (r: R, n: number) => {
  let sum = { reminders: 0, handoffs: 0 };
  for (let i = 0; i < n; i++) {
    r.clock.t += 3601_000;
    const x = await reminderTick(r.ctx);
    sum = { reminders: sum.reminders + x.reminders, handoffs: sum.handoffs + x.handoffs };
  }
  return sum;
};
const token = (r: R, id: string) => r.ctx.db.get<{ t: string }>('SELECT chat_token AS t FROM conversations WHERE id = ?', id)!.t;

test('a chat whose last word is the customer’s gets its one reminder and then the desk', async () => {
  const r = await faulty();
  const { id } = await r.start(await r.newNdr());
  assert.deepEqual(await says(r, id, 'let me think', 'ok'), []);
  assert.deepEqual(await hours(r, 5), { reminders: 1, handoffs: 1 });
  assert.equal(r.state(id).state, 'WITH_OPS');
  await r.close();
});

test('a yes to the reminder books also after the desk has got the chat, and not when a person has written since', async () => {
  const r = await faulty();
  const c = await r.asked();
  await hours(r, 2);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  assert.match((await says(r, c.id, 'yes'))[0], /booked/);
  assert.equal(r.applied(c.awb).length, 1);

  const bare = await r.start(await r.newNdr()); // no day yet: the yes gets the question which one
  await hours(r, 2);
  assert.match((await says(r, bare.id, 'yes I want it'))[0], /day|time/i);

  const taken = await r.asked();
  await hours(r, 2);
  await r.press(taken.id, 'messages', { text: 'Is your office open on Tuesday?' });
  await r.press(taken.id, 'handback', { anyway: true });
  await says(r, taken.id, 'yes');
  assert.equal(r.applied(taken.awb).length, 0);
  await r.close();
});

test('the same message delivered twice is no yes to its own read-back; said twice it is', async () => {
  const r = await faulty();
  for (const text of ['Return it', 'Pay online', 'Tomorrow evening']) {
    const { awb, id } = await r.asked('hello');
    const send = (sent: string) => r.call('POST', `/api/chat/${token(r, id)}/messages`, { text, id: sent });
    const [one, two] = await Promise.all([send('m1'), send('m1')]);
    assert.deepEqual([one.json.messages.length, two.json.messages.length], [1, 0], text);
    await send('m1');
    assert.equal(r.applied(awb).length, 0, text);
    if (text !== 'Tomorrow evening') continue;
    await send('m2');
    assert.equal(r.applied(awb).length, 1);
  }
  await r.close();
});

test('after an insult a call for a person is still heard, and more insults are not', async () => {
  const r = await faulty();
  for (const [text, state] of [
    ['I want to talk to a person', 'WITH_OPS'],
    ['I will go to consumer court', 'WITH_OPS'],
    ['idiots', 'CLOSED'],
  ]) {
    const { id } = await r.asked('hello');
    await says(r, id, 'you are useless idiots');
    assert.equal(r.state(id).state, 'CLOSED');
    await says(r, id, text);
    assert.equal(r.state(id).state, state, text);
  }
  await r.close();
});

test('when the TMS holds another plan we do not say that theirs is saved, nor offer it again', async () => {
  const r = await faulty();
  const c = await r.asked();
  await r.inTms(c.awb, 'rto', { reason: 'by phone' });
  // The hooks of the tests may skip a look, a real chat never does.
  r.ctx.db.run("UPDATE conversations SET source = 'demo' WHERE id = ?", c.id);
  const [said] = await says(r, c.id, 'yes');
  assert.match(said, /couldn't save this.*already recorded/i);
  const [again = ''] = await says(r, c.id, 'come tomorrow evening');
  assert.doesNotMatch(again, /book it/);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  await r.close();
});

test('a question about online payment does not lose half an address', async () => {
  const r = await faulty();
  const c = await r.asked('Flat 12, Rose Villa, MG Road', { reason_code: 'ADDRESS_ISSUE' });
  r.ctx.db.run("UPDATE shipments SET payment_mode = 'PREPAID'");
  assert.match((await says(r, c.id, 'can I pay online?'))[0], /already on online payment.*(landmark|pincode)/i);
  assert.match((await says(r, c.id, 'near Shiva temple, 411001'))[0], /12, Rose Villa.*Shiva temple.*411001/i);
  await r.close();
});

test('a STOP is heard at the end of any message and as the last of too many', async () => {
  const r = await faulty();
  const c = await r.asked('hello');
  await says(r, c.id, 'I have told you all of this before. '.repeat(70) + 'STOP');
  assert.equal(r.state(c.id).state, 'OPTED_OUT');

  const d = await r.asked('hello');
  const send = (text: string) => r.call('POST', `/api/chat/${token(r, d.id)}/messages`, { text });
  const got = [];
  for (let i = 0; i < 31; i++) got.push((await send('hello?')).status);
  assert.equal(got.at(-1), 429);
  assert.equal((await send('STOP')).status, 200);
  assert.equal(r.state(d.id).state, 'OPTED_OUT');
  await r.close();
});

test('whoever takes over while the model thinks has the chat to themselves', async () => {
  let think = async () => {};
  const llm = {
    model: 'x',
    async extract() {
      await think();
      return null;
    },
  };
  const r = await faulty({ llm: llm as never });
  const { id } = await r.asked('hello');
  think = async () => void (await r.press(id, 'takeover'));
  assert.deepEqual(await says(r, id, 'blue kites over the mango river sing'), []);
  await r.close();
});

test('a payment switch that waits for the TMS is not lost when they repeat the time of their booking', async () => {
  for (const [last, reply] of [
    ['ok see you tomorrow evening', /booked for tomorrow.*evening/i],
    ['make it Wednesday evening then', /./],
  ] as const) {
    const r = await faulty();
    const c = await r.asked();
    r.ctx.db.run("UPDATE conversations SET source = 'demo' WHERE id = ?", c.id);
    await says(r, c.id, 'yes');
    assert.match((await says(r, c.id, 'I want to pay online'))[0], /online/i);
    r.net.fault = async () => answer(500);
    assert.match((await says(r, c.id, 'yes'))[0], /noted/i);
    r.net.fault = null;
    assert.match((await says(r, c.id, last))[0], reply);
    await r.retry(2);
    assert.deepEqual(
      r.applied(c.awb).map((w) => w.action),
      ['reattempt', 'payment-mode'],
      last,
    );
    await r.close();
  }
});

test('a retry that waits for its turn lets the customer behind it through', async () => {
  const r = await faulty({ config: { tmsRatePerMin: 28, tmsBackgroundPerMin: 12, tmsTesterDeadlineMs: 180_000 } });
  const c = await r.asked();
  r.net.fault = async () => answer(500);
  await says(r, c.id, 'yes');
  r.clock.t += 61_000;
  r.ctx.limiter.hasRoom = () => true;
  for (let i = r.ctx.limiter.used(r.ctx.db.get<{ id: string }>('SELECT tenant_id AS id FROM conversations WHERE id = ?', c.id)!.id); i < 28; i++)
    await r.ctx.limiter.acquire(
      r.ctx.db.get<{ id: string }>('SELECT tenant_id AS id FROM conversations WHERE id = ?', c.id)!.id,
      'interactive',
      Infinity,
    );
  const retry = retryUnknownWrites(r.ctx);
  await new Promise((done) => setTimeout(done, 100));
  const began = Date.now();
  await handleInbound(r.ctx, c.id, 'how much do I have to pay?');
  assert.ok(Date.now() - began < 2000, `${Date.now() - began} ms`);
  await retry;
  await r.close();
});

test('steady traffic does not keep a waiting booking waiting for ever', async () => {
  const r = await faulty();
  const c = await r.asked();
  r.net.fault = async () => answer(500);
  await says(r, c.id, 'yes');
  r.net.fault = null;
  r.ctx.limiter.hasRoom = () => false;
  assert.equal(await r.retry(2), 0);
  assert.equal(await r.retry(4), 1);
  assert.equal(r.applied(c.awb).length, 1);
  await r.close();
});

test('a booking after a return is one courier, not two', async () => {
  const r = await faulty();
  const { id } = await r.asked('hello');
  await r.desk(id, r.book('2026-12-29', 'morning'));
  await r.desk(id, { action: 'rto' });
  await r.desk(id, { ...r.book('2026-12-30', 'morning'), despite: 'rto' });
  assert.equal(r.applied(r.ctx.db.get<{ awb: string }>('SELECT awb FROM shipments')!.awb).length, 3);
  assert.equal(r.state(id).flag, '');
  await r.close();
});
