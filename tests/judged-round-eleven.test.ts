// What the technical judge of round eleven proved at the desk on commit 2e52015: a STOP that only the TMS knew, a STOP pressed by the
// desk that did not reach the customer's other parcels, a booking without a look in a busy minute, and one guest with all our calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OPS_PASSWORD } from '../server/src/config.ts';
import { soundsLikePromise } from '../server/src/deskPromise.ts';
import { reminderTick } from '../server/src/scheduler.ts';
import { answer, faulty } from './faulty.ts';

const TUESDAY = '2026-12-29';
type Rig = Awaited<ReturnType<typeof faulty>>;
const open = async (r: Rig, ndr = {}) => {
  const awb = await r.newNdr(ndr);
  return { awb, ...(await r.live(awb)) };
};
const optOuts = (r: Rig, awb: string) => r.applied(awb).filter((w) => w.action === 'opt-out').length;

test('the customer said STOP to somebody else: the desk hears it from the TMS, and nobody writes to them again', async () => {
  for (const how of ['the look shows it', 'the write is refused'] as const) {
    const r = await faulty();
    const [c, other] = [await open(r), await open(r)];
    await r.press(c.id, 'takeover');
    await r.inTms(c.awb, 'opt-out', {});
    // The TMS does not show us the parcel, so only its refusal of the write tells us.
    if (how === 'the write is refused') r.net.fault = async (q, real) => (q.method === 'GET' ? answer(403) : real());
    assert.match((await r.press(c.id, 'actions', r.book(TUESDAY, 'evening'))).error, /opted out/, how);
    r.net.fault = null;
    assert.equal(r.state(c.id).state, 'OPTED_OUT', how);
    assert.match((await r.press(c.id, 'messages', { text: 'Hello, are you there?' })).error, /opted out/, how);
    // Their other parcel is silent too, and the TMS learns of it.
    await r.retry();
    assert.deepEqual([r.state(other.id).state, optOuts(r, other.awb)], ['OPTED_OUT', 1], how);
    // And a new failed delivery opens no chat with a message.
    const next = await open(r);
    assert.equal(r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ?', next.id)!.n, 0, how);
    await r.close();
  }
});

test('"Stop all messages" pressed by the desk reaches the TMS for each open parcel of the customer, once', async () => {
  const r = await faulty();
  const [c, other, stranger] = [await open(r), await open(r), await open(r, { customer_phone: '+919812345678' })];
  await r.press(c.id, 'actions', { action: 'opt_out' });
  await r.retry();
  await r.retry();
  assert.deepEqual([optOuts(r, c.awb), optOuts(r, other.awb), optOuts(r, stranger.awb)], [1, 1, 0]);
  assert.equal(r.state(stranger.id).state, 'AWAITING_REPLY');
  await r.close();
});

test('a STOP that the look before the reminder finds covers the other parcels too', async () => {
  const r = await faulty();
  const [c, other] = [await open(r), await open(r)];
  await r.inTms(c.awb, 'opt-out', {});
  r.clock.t += 61 * 60_000;
  await reminderTick(r.ctx);
  await r.retry();
  assert.deepEqual([r.state(c.id).state, r.state(other.id).state, optOuts(r, other.awb)], ['OPTED_OUT', 'OPTED_OUT', 1]);
  await r.close();
});

test('a busy minute: the desk is told so and nothing is written, because nobody could look first', async () => {
  const r = await faulty({ config: { tmsRatePerMin: 28, tmsBackgroundPerMin: 12 } });
  const c = await open(r);
  while (r.ctx.limiter.used(r.ctx.db.get<{ id: string }>('SELECT id FROM tenants')!.id) < 27)
    await r.ctx.tmsFor(r.ctx.db.get<{ id: string }>('SELECT id FROM tenants')!.id).getShipment(c.awb, 'interactive', 1000);
  assert.equal((await r.press(c.id, 'actions', r.book(TUESDAY, 'evening'))).error, 'tms_busy');
  assert.deepEqual([r.applied(c.awb).length, r.rows().length], [0, 0]);
  (r.ctx.limiter as unknown as { calls: Map<string, number[]> }).calls.clear(); // the minute is over: the limiter goes by the real clock
  const later = await r.press(c.id, 'actions', r.book(TUESDAY, 'evening'));
  assert.equal(later.status, 'applied', JSON.stringify(later));
  assert.equal(r.applied(c.awb).length, 1);
  await r.close();
});

test('one guest of the open desk may not use up the calls that all customers share; a STOP always goes through', async () => {
  const r = await faulty({ config: { opsPassword: DEFAULT_OPS_PASSWORD } });
  const c = await open(r);
  const address = (n: number) => ({ action: 'address', line1: `Flat ${n}, Rose Villa`, landmark: '', pincode: '411045' });
  const errors = [];
  for (let n = 1; n <= 7; n++) errors.push((await r.press(c.id, 'actions', address(n))).error);
  assert.deepEqual(errors, [...Array(6).fill(undefined), 'too_many_writes']);
  await r.press(c.id, 'actions', { action: 'opt_out' });
  assert.equal(optOuts(r, c.awb), 1);
  await r.close();
});

test('a lower price offered by the desk is asked about once more, and plain numbers are not', () => {
  for (const text of [
    'we can settle at 700',
    'I will reduce it by 100',
    'we will lower the price for you',
    '50 rupaye chhod denge',
    '100 kam kar denge',
    '100 रुपये कम कर देंगे',
    '50 ரூபாய் குறைக்கிறோம்',
  ])
    assert.ok(soundsLikePromise(text), text);
  for (const text of [
    'the shop closes at 7',
    'please keep 799 ready',
    'we come between 5 and 8',
    'शाम 5 बजे आएंगे, 799 तैयार रखिए',
    'Flat 302 is correct?',
  ])
    assert.ok(!soundsLikePromise(text), text);
});
