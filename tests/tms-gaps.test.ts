// What a judge found on 25 Dec by looking at us from the side of the TMS: a slow one, a STOP behind a write that hangs, a parcel
// that the desk settled in the TMS itself, rows that cannot be read, a webhook that keeps the sender waiting, and a new key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCtx } from '../server/src/app.ts';
import { pollOnce, registerWebhook } from '../server/src/ingest.ts';
import { reconcileOnce } from '../server/src/reconcile.ts';
import { reminderTick, retryUnknownWrites } from '../server/src/scheduler.ts';
import { describe } from '../web/src/pages/timeline.ts';
import { answer, faulty, lose, type Fault } from './faulty.ts';
import { until } from './helpers.ts';

const WEDNESDAY = '2026-12-30';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- 1. look before you book, also when the TMS is slow ----------------------------------------------------

test('a TMS that takes 2.5 s for an answer: the run that the desk booked there is still seen, and no second one goes out', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked();
  await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
  r.fake.chaos.latencyMs = 2500;
  assert.match((await r.say(id, 'yes'))[0], /already saved/);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(r.state(id).state, 'WITH_OPS');
  await r.close();
});

test('one 500, one hanging answer or a slow TMS: the booking is still made in the same call', async () => {
  const r = await faulty({ config: { tmsRequestTimeoutMs: 400 } });
  const once = (bad: Fault): Fault => { let n = 0; return (req, real) => (req.method === 'GET' && n++ === 0 ? bad(req, real) : real()); };
  const timeout = async () => { await wait(20); throw new DOMException('too slow', 'TimeoutError'); };
  for (const [what, fault, latencyMs] of [['a 500', once(async () => answer(500)), 0], ['a hanging answer', once(timeout), 0], ['slow', null, 250]] as const) {
    const { id, awb } = await r.asked();
    r.net.fault = fault;
    r.fake.chaos.latencyMs = latencyMs;
    assert.match((await r.say(id, 'yes'))[0], /booked/, what);
    r.net.fault = null;
    r.fake.chaos.latencyMs = 0;
    assert.equal(r.applied(awb).length, 1, what);
    assert.deepEqual(r.events(id, 'tms_look_skipped'), [], what);
  }
  await r.close();
});

test('the TMS never answers the look: nothing is sent, nobody hears "booked", and the retry job looks again before it books', async () => {
  const r = await faulty();
  for (const deskBooked of [false, true]) {
    const { id, awb } = await r.asked();
    r.net.fault = (req, real) => (req.method === 'GET' ? Promise.resolve(answer(500)) : real());
    assert.match((await r.say(id, 'yes'))[0], /noted/);
    assert.deepEqual([r.applied(awb).length, r.rows().at(-1)!.status, r.rows().at(-1)!.attempts], [0, 'unknown', 0]);
    const [held] = r.events(id, 'tms_write_held');
    assert.match(describe('tms_write_held', held).text, /nothing was sent/);
    r.net.fault = null;
    if (deskBooked) await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
    await r.retry();
    assert.equal(r.applied(awb).length, 1, 'one run, ours or theirs');
    assert.equal(r.state(id).state, deskBooked ? 'WITH_OPS' : 'RESOLVED');
    if (!deskBooked) assert.match(r.lastOf(id), /booked for tomorrow/);
    const proof = (await r.fatima('GET', '/' + id)).proofs[0];
    assert.deepEqual([proof.yes, proof.keys], [true, [held.idem_key]], 'the yes keeps its write');
  }
  await r.close();
});

