// The faults of the write path that the last judge found: an old answer taken for a fresh look, a burst of chats on one key,
// a second run from the desk without a warning, and fields that are not text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faulty, landsUnheard } from './faulty.ts';
import { rig } from './helpers.ts';

const TUESDAY = '2026-12-29';
const WEDNESDAY = '2026-12-30';

for (const [what, reason_code, says] of [
  ['address', 'ADDRESS_ISSUE', 'Flat 12, Rose Apartments, MG Road, near SBI bank, 400021, tomorrow evening'],
  ['prepaid', 'COD_NOT_READY', 'I will pay online, come tomorrow evening'],
])
  test(`${what} and a day in one yes, the answer is lost, somebody books by phone: the retry books nothing on top`, async () => {
    const r = await faulty();
    const { awb, id } = await r.asked(says, { reason_code });
    r.net.fault = landsUnheard();
    await r.say(id, 'yes');
    r.net.fault = null;
    await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning', note: 'by phone' });
    // The same key gets its first answer again, and that one is from before the phone call.
    for (let i = 0; i < 4; i++) await r.retry(2);
    const runs = r.applied(awb).filter((w) => w.action === 'reattempt');
    assert.deepEqual(
      runs.map((w) => (w.body as { date: string }).date),
      [WEDNESDAY],
    );
    assert.ok(await r.onDesk(id), 'the customer named another time, so a person decides');
    await r.close();
  });

test('twelve chats at once on one key with 28 calls a minute: every yes is booked within seconds', async () => {
  const r = await rig({ config: { tmsRatePerMin: 28, tmsBackgroundPerMin: 12, tmsTesterDeadlineMs: 180_000 } });
  const awbs = [];
  for (let i = 0; i < 12; i++) awbs.push(await r.newNdr());
  const t0 = Date.now();
  await Promise.all(
    awbs.map(async (awb) => {
      const { id } = await r.start(awb);
      await r.say(id, 'tomorrow evening');
      await r.say(id, 'yes');
    }),
  );
  assert.deepEqual(
    awbs.map((a) => r.applied(a).length),
    awbs.map(() => 1),
  );
  assert.ok(Date.now() - t0 < 20_000, 'nobody waited for the next minute');
  await r.close();
});

test('the look before a write is skipped for a burst of tests only: a real customer keeps it', async () => {
  const r = await faulty({ config: { tmsRatePerMin: 28, tmsBackgroundPerMin: 12 } });
  const awb = await r.newNdr();
  const { id } = await r.live(awb);
  await r.say(id, 'tomorrow evening');
  for (let i = 0; i < 16; i++)
    await r.ctx.limiter.acquire(r.ctx.db.get<{ id: string }>('SELECT id FROM tenants')!.id, 'interactive', Date.now() + 1000);
  await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
  await r.say(id, 'yes');
  assert.equal(r.applied(awb).length, 1, 'somebody had booked, and we saw it');
  await r.close();
});

test('the desk books a second run only after it has seen the first', async () => {
  const r = await faulty();
  const { awb, id } = await r.asked();
  await r.say(id, 'yes');
  const second = { action: 'reattempt', date: WEDNESDAY, slot: 'morning', sure: 'yes' };
  assert.equal((await r.press(id, 'actions', second)).error, 'already_booked', 'no word about the first one');
  assert.equal((await r.desk(id, { ...second, bookings: 0 })).error, 'already_booked');
  assert.equal(r.applied(awb).length, 1);
  await r.desk(id, { ...second, bookings: 1 });
  assert.deepEqual(
    r.applied(awb).map((w) => (w.body as { date: string }).date),
    [TUESDAY, WEDNESDAY],
  );
  await r.close();
});

test('a field that is not text is a mistake of the caller, not of ours', async () => {
  const r = await faulty();
  const { id } = await r.asked();
  for (const bad of [
    { action: 'address', line1: { x: 1 }, landmark: 'Mall', pincode: '560001' },
    { action: 'address', line1: 5, landmark: 'Mall', pincode: '560001' },
    { action: 'reattempt', date: {}, slot: [] },
  ])
    assert.equal((await r.desk(id, bad)).error, 'every field must be plain text', JSON.stringify(bad));
  await r.close();
});
