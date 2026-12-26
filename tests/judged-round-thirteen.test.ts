// What the judges of round thirteen proved on commit 77dd931: retries that took every call, a booking that waited for ever for a parcel
// nobody knows, a customer who waited behind a retry, a slot booked minutes before its end, and a hand-back over an unread answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleInbound } from '../server/src/agent/engine.ts';
import { retryUnknownWrites } from '../server/src/scheduler.ts';
import { answer, faulty } from './faulty.ts';
import { rig } from './helpers.ts';

/** A yes whose booking the TMS has not confirmed. */
const waiting = async (r: Awaited<ReturnType<typeof faulty>>) => {
  const c = await r.asked();
  r.net.fault = async () => answer(500);
  assert.match((await r.say(c.id, 'yes'))[0], /noted/i);
  r.net.fault = null;
  return c;
};

test('after an outage the retries leave the calls to the customers who write now, and all of them land in turn', async () => {
  const r = await faulty({ config: { tmsRatePerMin: 1000, tmsBackgroundPerMin: 1000 } });
  const chats = [await waiting(r), await waiting(r), await waiting(r)];
  const real = r.ctx.limiter.hasRoom;
  let room = 1; // for one more booking, and then the minute is full
  r.ctx.limiter.hasRoom = () => room-- > 0;
  assert.equal(await r.retry(), 1, 'the second one waits for the next round');
  r.ctx.limiter.hasRoom = real;
  assert.equal(await r.retry(), 2);
  for (const c of chats) assert.equal(r.applied(c.awb).length, 1);
  await r.close();
});

test('a booking whose slot is over, for a parcel the TMS does not know, comes to an end and the desk can close the chat', async () => {
  const r = await faulty();
  const { id } = await waiting(r);
  r.net.fault = async () => answer(404, 'NOT_FOUND');
  await r.retry(40 * 60); // the evening of tomorrow is over
  assert.equal(r.rows()[0].status, 'rejected');
  assert.equal((await r.press(id, 'close', { note: 'nothing_to_do' })).ok ?? true, true);
  assert.deepEqual(await r.retry(60), 0);
  assert.equal(r.rows()[0].status, 'rejected', 'and it does not come round again');
  await r.close();
});

test('one wrong 404 does not end a booking whose day is still ahead when the parcel is there', async () => {
  const r = await faulty();
  const { awb } = await waiting(r);
  r.net.fault = async (q, real) => (q.method === 'POST' ? answer(404, 'NOT_FOUND') : real());
  await r.retry();
  r.net.fault = null;
  await r.retry(5);
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('a customer who writes while the retry job waits for the TMS is answered at once, and the booking still lands once', async () => {
  const r = await faulty({ config: { tmsDeadlineMs: 20_000, tmsRequestTimeoutMs: 8000 } });
  const { id, awb } = await waiting(r);
  r.fake.chaos.latencyMs = 6000;
  r.clock.t += 61_000;
  const retry = retryUnknownWrites(r.ctx);
  await new Promise((done) => setTimeout(done, 200));
  const began = Date.now();
  await handleInbound(r.ctx, id, 'how much do I have to pay?');
  await retry;
  assert.ok(Date.now() - began < 3000, `they waited ${Date.now() - began} ms`);
  assert.match(r.lastOf(id), /₹/);
  r.fake.chaos.latencyMs = 0;
  await r.retry(5);
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('an hour before a slot ends nobody is promised a courier in it any more', async () => {
  for (const [time, says] of [
    ['10:45', /today .*morning.*book it/i],
    ['11:10', /too late for that time today/i],
  ] as const) {
    const r = await rig({ startAt: `2026-12-28T${time}:00+05:30` });
    const c = await r.start(await r.newNdr());
    assert.match((await r.say(c.id, 'today morning')).join(' '), says, time);
    await r.close();
  }
});

test('hand back over an answer of the customer that nobody has read asks first', async () => {
  const r = await faulty();
  const c = await r.asked();
  await r.press(c.id, 'takeover');
  await r.press(c.id, 'messages', { text: 'Which time suits you?' });
  await handleInbound(r.ctx, c.id, 'kal shaam 6 baje');
  assert.equal((await r.press(c.id, 'handback')).error, 'customer_waits');
  await r.press(c.id, 'messages', { text: 'Fine, noted.' });
  assert.equal((await r.press(c.id, 'handback')).ok, true);
  await r.close();
});
