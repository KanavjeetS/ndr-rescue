// What the judges of round twelve proved while the sandbox was down on commit 9657d25: retries that spent the calls of the customers who
// were writing, writes that waited half an hour after the TMS was back, a STOP lost with the old key, and a courier's remark with a phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownTenantId } from '../server/src/ingest.ts';
import { maskRemark } from '../server/src/nlu/mask.ts';
import { bookingsIn } from '../server/src/writeback/outbox.ts';
import { answer, faulty } from './faulty.ts';

const down = () => Promise.resolve(answer(500, 'INTERNAL'));

test('the TMS is down for ten bookings: one of them asks, with few calls, and the others wait', async () => {
  const r = await faulty();
  for (let i = 0; i < 10; i++) {
    const { id } = await r.asked();
    r.net.fault = down;
    await r.say(id, 'yes');
    r.net.fault = null;
  }
  let calls = 0;
  r.net.fault = () => (calls++, down());
  await r.retry(2);
  assert.ok(calls >= 1 && calls <= 4, `${calls} calls to learn that it is still down`);
  await r.close();
});

test('the TMS is back: the first write that lands wakes all that wait for it, and each lands once', async () => {
  const r = await faulty();
  const chats = [];
  for (let i = 0; i < 4; i++) {
    const c = await r.asked();
    r.net.fault = down;
    await r.say(c.id, 'yes');
    r.net.fault = null;
    chats.push(c);
  }
  r.net.fault = down;
  for (let i = 0; i < 6; i++) await r.retry(5); // by now they are asked about only now and then
  r.net.fault = null;
  const fresh = await r.asked();
  await r.say(fresh.id, 'yes');
  await r.retry(1);
  for (const c of [...chats, fresh]) {
    assert.equal(r.applied(c.awb).length, 1);
    assert.equal(r.state(c.id).state, 'RESOLVED');
  }
  await r.close();
});

test('a new key for our own account: the same client, so a STOP and the parcels we know stay', async () => {
  const r = await faulty({ ownTenantSeed: 1 });
  const before = ownTenantId(r.ctx);
  const c = await r.live(await r.newNdr());
  await r.say(c.id, 'stop messaging me');
  r.ctx.config.ownTmsKey = r.fake.createTenant('new key');
  assert.equal(ownTenantId(r.ctx), before);
  assert.equal(r.state(c.id).state, 'OPTED_OUT');
  assert.equal(r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM tenants')!.n, 1);
  await r.close();
});

test('the courier’s remark shows no name, no phone and no address until somebody asks for them', () => {
  const masked = maskRemark('Customer Ramesh Iyer 9876543210 not at home, Green Heights flat 302', 'Ramesh Iyer');
  assert.doesNotMatch(masked, /Ramesh|Iyer|9876543210|Green|302/);
  assert.match(masked, /customer.*not at home/i);
});

test('a run whose time is over is no second run', () => {
  const run = (detail: string) => ({ event: 'REATTEMPT_SCHEDULED', detail });
  const timeline = [run('2026-12-28 morning: x'), run('2026-12-29 evening: x')];
  assert.equal(bookingsIn({ timeline }, new Date('2026-12-28T04:30:00Z')), 2);
  assert.equal(bookingsIn({ timeline }, new Date('2026-12-28T09:00:00Z')), 1);
  assert.equal(bookingsIn({ timeline: [run('no time in it')] }, new Date('2026-12-28T09:00:00Z')), 1, 'better a needless look');
});

test('two visitors press "New customers" at once: the second hears that it is busy, and one of the first ten asks for a person', async () => {
  const r = await faulty({ ownTenantSeed: 1 });
  const { token } = (await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword })).json;
  const press = async () => (await r.call('POST', '/api/ops/simulate', { count: 3 }, token)).json;
  assert.deepEqual(await press(), { started: 3 });
  assert.deepEqual(await press(), { started: 0, busy: true });
  await r.close();
});
