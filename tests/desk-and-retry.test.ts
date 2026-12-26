// What the technical judge of round ten proved on commit 69d786f: a write of the desk that goes out minutes after the desk had looked,
// "write it all the same" that wrote nothing, plans that outlive a return, and a restart in the middle of an answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, faulty, never } from './faulty.ts';
import { until } from './helpers.ts';
import { drain, withLock } from '../server/src/app.ts';
import { leftUnanswered } from '../server/src/scheduler.ts';

const [TUESDAY, WEDNESDAY] = ['2026-12-29', '2026-12-30'];
const open = async (r: Awaited<ReturnType<typeof faulty>>) => {
  const awb = await r.newNdr({ customer_phone: '9811111111' });
  return { awb, id: (await r.live(awb)).id };
};
const actions = (writes: { action: string }[]) => writes.map((w) => w.action);

// ---- the retry job looks for the desk too -------------------------------------------------------------------------

test('the desk books while the TMS is down, and the brand returns the parcel meanwhile: the retry books nothing', async () => {
  const r = await faulty();
  const { awb, id } = await open(r);
  r.net.fault = async () => answer(500);
  assert.equal((await r.desk(id, r.book(WEDNESDAY, 'evening'))).status, 'unknown');
  r.net.fault = null;
  await r.inTms(awb, 'rto', { reason: 'brand' });
  await r.retry();
  assert.deepEqual(actions(r.applied(awb)), ['rto'], 'no courier for a parcel that goes back');
  assert.equal(r.state(id).outcome, null, 'and the customer is not told that it is booked');
  assert.ok(await r.onDesk(id, 'live'), 'a person decides');
  await r.close();
});

test('the same with a run that the brand books by hand meanwhile: one run, and a person decides on the second', async () => {
  const r = await faulty();
  const { awb, id } = await open(r);
  r.net.fault = async () => answer(500);
  await r.desk(id, r.book(WEDNESDAY, 'evening'));
  r.net.fault = null;
  await r.inTms(awb, 'reattempt', { date: TUESDAY, slot: 'morning' });
  await r.retry();
  assert.equal(r.applied(awb).length, 1);
  assert.ok(await r.onDesk(id, 'live'));
  // They see the other run now, and may still add theirs.
  assert.equal((await r.press(id, 'actions', { ...r.book(WEDNESDAY, 'evening'), bookings: 1 })).status, 'applied');
  assert.equal(r.applied(awb).length, 2);
  await r.close();
});

test('what the desk knew when it decided does not stop the retry: a second run on purpose, and a booking despite a return', async () => {
  for (const other of [
    ['reattempt', { date: TUESDAY, slot: 'morning' }, { bookings: 1 }],
    ['rto', { reason: 'brand' }, { bookings: 0, despite: 'rto' }],
  ] as const) {
    const r = await faulty();
    const { awb, id } = await open(r);
    await r.inTms(awb, other[0], other[1]);
    await r.press(id, 'actions', { ...r.book(WEDNESDAY, 'evening'), bookings: 0 }); // now they have seen it
    r.net.fault = async (q, real) => (q.method === 'POST' ? answer(500) : real());
    await r.press(id, 'actions', { ...r.book(WEDNESDAY, 'evening'), ...other[2] });
    r.net.fault = null;
    await r.retry();
    assert.deepEqual(actions(r.applied(awb)), [other[0], 'reattempt'], other[0]);
    assert.equal(r.state(id).outcome, 'reattempt');
    await r.close();
  }
});

// ---- "write it all the same" ------------------------------------------------------------------------------------------

test('our booking was returned in the TMS by somebody else: booking it again, knowing that, really books', async () => {
  const r = await faulty();
  const { awb, id } = await open(r);
  await r.desk(id, r.book(WEDNESDAY, 'evening'));
  await r.inTms(awb, 'rto', { reason: 'brand' });
  assert.equal((await r.desk(id, r.book(WEDNESDAY, 'evening'))).error, 'delivery_is_over');
  const again = await r.desk(id, { ...r.book(WEDNESDAY, 'evening'), despite: 'rto' });
  assert.deepEqual([again.status, again.already], ['applied', undefined]);
  assert.deepEqual(actions(r.applied(awb)), ['reattempt', 'rto', 'reattempt']);
  await r.close();
});

test('and our return, after which somebody booked a run: returning it again really returns it', async () => {
  const r = await faulty();
  const { awb, id } = await open(r);
  await r.desk(id, { action: 'rto' });
  await r.inTms(awb, 'reattempt', { date: TUESDAY, slot: 'morning' });
  await r.desk(id, { action: 'rto' }); // shows them the run
  const again = await r.desk(id, { action: 'rto', despite: 'reattempt' });
  assert.equal(again.status, 'applied');
  assert.deepEqual(actions(r.applied(awb)), ['rto', 'reattempt', 'rto']);
  // A double click after that is one, and sends nothing.
  assert.equal((await r.desk(id, { action: 'rto' })).already, true);
  assert.equal(r.applied(awb).length, 3);
  await r.close();
});

// ---- what the desk is shown --------------------------------------------------------------------------------------------

test('a run booked while the desk’s own look was on its way is shown before a second one is added', async () => {
  const r = await faulty();
  const { awb, id } = await open(r);
  const { shipment_id, tenant_id } = r.ctx.db.get<any>('SELECT shipment_id, tenant_id FROM conversations WHERE id = ?', id);
  let once = true;
  r.net.fault = (q, real) => {
    if (q.method === 'GET' && once) {
      once = false;
      r.ctx.db.run(
        `INSERT INTO outbox (conversation_id, shipment_id, tenant_id, action, payload, idem_key, status, actor, created_at, updated_at)
         VALUES (?, ?, ?, 'reattempt', ?, 'other-chat', 'applied', 'agent', ?, ?)`,
        id,
        shipment_id,
        tenant_id,
        JSON.stringify(r.book(TUESDAY, 'morning')),
        r.ctx.now().toISOString(),
        r.ctx.now().toISOString(),
      );
    }
    return real();
  };
  assert.equal((await r.press(id, 'actions', { ...r.book(WEDNESDAY, 'evening'), bookings: 0 })).error, 'already_booked');
  assert.equal(r.applied(awb).length, 0);
  await r.close();
});

test('every run made by hand is shown, and a return ends them all', async () => {
  const r = await faulty();
  const { awb, id } = await open(r);
  const runs = async () => (await r.fatima('GET', '/' + id)).bookings.map((b: { date: string }) => b.date);
  for (const [i, date] of [TUESDAY, WEDNESDAY].entries()) {
    await r.inTms(awb, 'reattempt', { date, slot: 'morning' });
    await r.press(id, 'actions', { ...r.book('2026-12-31', 'evening'), bookings: i });
  }
  assert.deepEqual((await runs()).sort(), [TUESDAY, WEDNESDAY]);
  r.clock.t += 60_000;
  await r.desk(id, { action: 'rto' });
  assert.deepEqual(await runs(), []);
  await r.close();
});

test('an old return of ours does not hide a new one by the brand', async () => {
  const r = await faulty();
  const { awb, id } = await open(r);
  await r.desk(id, { action: 'rto' });
  await r.desk(id, { ...r.book(WEDNESDAY, 'evening'), despite: 'rto' });
  await r.inTms(awb, 'rto', { reason: 'brand' });
  assert.equal((await r.desk(id, r.book('2026-12-31', 'evening'))).error, 'delivery_is_over');
  assert.equal(r.applied(awb).length, 3);
  await r.close();
});

test('the TMS refuses the desk’s look: the timeline says "refused" and not "no answer"', async () => {
  const r = await faulty();
  const { id } = await open(r);
  r.net.fault = (q, real) => (q.method === 'GET' ? Promise.resolve(answer(403)) : real());
  await r.desk(id, r.book(WEDNESDAY, 'evening'));
  assert.equal(r.events(id, 'tms_look_skipped')[0].reason, 'refused');
  await r.close();
});

// ---- a restart ------------------------------------------------------------------------------------------------------------

test('a restart waits for the answer that is on its way, and not for ever', async () => {
  const r = await faulty();
  let done = false;
  void withLock(r.ctx, 'conv:a', () => new Promise<void>((ok) => setTimeout(() => ok(void (done = true)), 30)));
  await drain(r.ctx, 5000);
  assert.ok(done);
  void withLock(r.ctx, 'conv:b', () => never());
  const start = Date.now();
  await drain(r.ctx, 50);
  assert.ok(Date.now() - start < 2000);
  r.ctx.locks.clear();
  await r.close();
});

test('a message that the last run saved and never answered goes to the desk at the next start, once', async () => {
  const r = await faulty();
  const [cut, fine] = [await open(r), await open(r)];
  await r.say(fine.id, 'tomorrow evening');
  r.ctx.db.run(
    "INSERT INTO messages (conversation_id, sender, text, created_at) VALUES (?, 'customer', 'kal shaam ko', ?)",
    cut.id,
    r.ctx.now().toISOString(),
  );
  assert.equal(leftUnanswered(r.ctx), 1);
  assert.equal(r.state(cut.id).state, 'WITH_OPS');
  assert.equal(r.state(fine.id).state, 'AWAITING_CONFIRM');
  assert.equal(leftUnanswered(r.ctx), 0);
  await until(() => r.ctx.locks.size === 0);
  await r.close();
});
