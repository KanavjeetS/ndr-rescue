// What an outside reader of the write path proved on 25 Dec: a STOP that the TMS refuses, a run that somebody else booked while
// we were too busy to look, a key that stopped working, and a parcel stored without its chat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastPoll, pollOnce } from '../server/src/ingest.ts';
import { answer, faulty } from './faulty.ts';

test('a STOP that the TMS refuses is sent again until it is taken, and the desk hears of one that never is', async () => {
  const r = await faulty();
  for (const status of [401, 403, 404, 408, 409]) {
    const { id, awb } = await r.asked();
    r.net.fault = (req, real) => (req.method === 'POST' ? Promise.resolve(answer(status)) : real());
    await r.say(id, 'STOP');
    assert.equal(r.state(id).state, 'OPTED_OUT', 'silent at once, whatever the TMS says');
    r.net.fault = null;
    await r.retry(2);
    assert.deepEqual(r.applied(awb).map((w) => w.action), ['opt-out'], String(status));
  }
  const { id } = await r.asked();
  r.net.fault = (req, real) => (req.method === 'POST' ? Promise.resolve(answer(403)) : real());
  await r.say(id, 'STOP');
  await r.retry(5);
  assert.equal(await r.onDesk(id), false, 'a few refusals are nothing to bother the desk with');
  for (let i = 0; i < 6; i++) await r.retry(31);
  assert.equal(await r.onDesk(id), true);
  assert.equal(r.lastOf(id).includes('any more delivery messages'), true, 'and the customer hears nothing further');
  await r.close();
});

test('somebody else booked and we had no call left to look: the answer to our own booking shows both runs', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked();
  await r.inTms(awb, 'reattempt', { date: '2026-12-30', slot: 'morning' });
  // The look is a read, and it fails. The booking itself goes through.
  r.net.fault = (req, real) => (req.method === 'GET' ? Promise.resolve(answer(429)) : real());
  await r.say(id, 'yes');
  assert.equal(r.events(id, 'tms_look_skipped').length, 1);
  assert.deepEqual(r.events(id, 'tms_checked').map((e) => [e.result, e.bookings, e.expected]), [['differs', 2, 1]]);
  assert.equal(r.state(id).flag, 'tms_differs');
  assert.equal(await r.onDesk(id), true);
  await r.close();
});

test('a TMS key that no longer works: the log says it, and the feed shows when it was last read', async () => {
  const r = await faulty({ ownTenantSeed: 5 });
  await pollOnce(r.ctx);
  const read = lastPoll(r.ctx);
  assert.ok(read);
  r.clock.t += 3600_000;
  r.net.fault = () => Promise.resolve(answer(401));
  await pollOnce(r.ctx);
  assert.equal(r.logs.filter((l) => l.includes('NDR feed not read')).length, 1);
  assert.equal((await r.call('GET', '/health')).json.ndr_feed_read, read);
  await r.close();
});

test('a parcel and its chat are stored together or not at all: the next sweep brings the one that failed', async () => {
  const r = await faulty({ ownTenantSeed: 5 });
  const run = r.ctx.db.run.bind(r.ctx.db);
  let failed = false;
  r.ctx.db.run = (sql, ...params) => {
    if (!failed && /INSERT INTO conversations/.test(sql)) { failed = true; throw new Error('disk full'); }
    return run(sql, ...params);
  };
  assert.equal((await pollOnce(r.ctx)).created, 4);
  assert.equal((await pollOnce(r.ctx)).created, 1);
  await r.close();
});

test('asked for one parcel, the TMS lists another: no chat is opened on it', async () => {
  const r = await faulty();
  const [mine, theirs] = [await r.newNdr(), await r.newNdr()];
  r.net.fault = (req, real) => (req.url.includes('awb=' + mine) ? fetch(req.url.replace(mine, theirs), { headers: { Authorization: 'Bearer ' + r.key } }) : real());
  assert.notEqual((await r.call('POST', '/api/eval/conversations', { awb: mine, tms_api_key: r.key })).status, 200);
  assert.equal(r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM conversations')!.n, 0);
  await r.close();
});
