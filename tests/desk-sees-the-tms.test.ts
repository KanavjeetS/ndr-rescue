// What the desk is told before it writes: a booking, a return or a delivery that somebody else put into the TMS.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answer, faulty } from './faulty.ts';

const EVENING = { action: 'reattempt', date: '2026-12-30', slot: 'evening' };

test('somebody booked it in the TMS itself: the desk sees that run before it adds one, and may still add it', async () => {
  const f = await faulty();
  const awb = await f.newNdr({ customer_phone: '9811111111' });
  const c = await f.live(awb);
  await f.inTms(awb, 'reattempt', { date: '2026-12-29', slot: 'morning' });

  const first = await f.press(c.id, 'actions', { ...EVENING, bookings: 0 });
  assert.equal(first.error, 'already_booked');
  assert.equal(f.applied(awb).length, 1, 'nothing was added');

  const seen = await f.fatima('GET', '/' + c.id);
  assert.deepEqual(seen.bookings, [{ date: '2026-12-29', slot: 'morning', sure: true, newest: false }]);

  // They call the courier and book on top of it: two runs, and the chat stays on the list until somebody has sorted it out.
  const second = await f.press(c.id, 'actions', { ...EVENING, bookings: 1 });
  assert.equal(second.status, 'applied');
  assert.equal(f.applied(awb).length, 2);
  assert.equal(f.state(c.id).flag, 'tms_differs');
  await f.close();
});

test('the agent found the other booking and passed the chat on: the desk sees it at once', async () => {
  const f = await faulty();
  const awb = await f.newNdr({ customer_phone: '9811111111' });
  const c = await f.live(awb);
  await f.say(c.id, 'tomorrow evening');
  await f.inTms(awb, 'reattempt', { date: '2026-12-29', slot: 'morning' });
  await f.say(c.id, 'yes');
  assert.equal(f.state(c.id).state, 'WITH_OPS');
  assert.equal((await f.fatima('GET', '/' + c.id)).bookings.length, 1);
  assert.equal((await f.press(c.id, 'actions', { ...EVENING, bookings: 0 })).error, 'already_booked');
  assert.equal(f.applied(awb).length, 1);
  await f.close();
});

test('the desk books what is in the TMS already: recorded and told, not sent again', async () => {
  const f = await faulty();
  const awb = await f.newNdr({ customer_phone: '9811111111' });
  const c = await f.live(awb);
  await f.inTms(awb, 'reattempt', { date: '2026-12-30', slot: 'evening' });
  const r = await f.press(c.id, 'actions', { ...EVENING, bookings: 0 });
  assert.equal(r.status, 'applied');
  assert.equal(f.applied(awb).length, 1);
  assert.equal(f.state(c.id).state, 'RESOLVED');

  const paid = await f.newNdr({ customer_phone: '9811111112' });
  const d = await f.live(paid);
  await f.inTms(paid, 'payment-mode', { mode: 'prepaid' });
  assert.equal((await f.press(d.id, 'actions', { action: 'prepaid' })).status, 'applied');
  assert.equal(f.applied(paid).length, 1, 'no second payment link');
  await f.close();
});

test('returned in the TMS by somebody else: no address and no booking without a second look', async () => {
  const f = await faulty();
  const awb = await f.newNdr({ customer_phone: '9811111111' });
  const c = await f.live(awb);
  await f.inTms(awb, 'rto', { reason: 'brand' });
  const address = { action: 'address', line1: '1 A Road', landmark: 'bank', pincode: '400001', sure: 'yes' };
  for (const a of [address, { ...EVENING, bookings: 0 }, { action: 'prepaid' }]) {
    assert.deepEqual(await f.press(c.id, 'actions', a), { error: 'delivery_is_over', parcel: 'rto' });
  }
  assert.equal(f.applied(awb).length, 1);
  assert.equal((await f.press(c.id, 'actions', { ...EVENING, bookings: 0, despite: 'rto' })).status, 'applied');
  await f.close();
});

test('the TMS does not answer the look: the desk’s booking still goes its way, once', async () => {
  const f = await faulty();
  const awb = await f.newNdr({ customer_phone: '9811111111' });
  const c = await f.live(awb);
  f.net.fault = (q, real) => (q.method === 'GET' ? Promise.resolve(answer(500)) : real());
  const r = await f.press(c.id, 'actions', { ...EVENING, bookings: 0 });
  f.net.fault = null;
  assert.equal(r.status, 'applied');
  assert.equal(f.applied(awb).length, 1);
  await f.close();
});
