// One yes for an address and a time, a person at the desk, and a TMS that answers late: who hears what, what is written, and
// what the desk gets to see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileOnce } from '../server/src/reconcile.ts';
import { retryUnknownWrites } from '../server/src/scheduler.ts';
import { startConversation } from '../server/src/agent/contact.ts';
import { upsertShipment, upsertTenant } from '../server/src/agent/store.ts';
import { describe } from '../web/src/pages/timeline.ts';
import { answer, faulty, landsUnheard, type Fault } from './faulty.ts';

const WEDNESDAY = '2026-12-30';
const HOME = '12, Rose Villa, MG Road, near City Mall, 560001.';
const BOTH = `${HOME} And please deliver tomorrow evening`;
const ISSUE = { reason_code: 'ADDRESS_ISSUE' };
const NEW_HOME = { action: 'address', line1: '9 New Road', landmark: 'Mall', pincode: '560001', sure: 'yes' };
const down: Fault = () => Promise.resolve(answer(500));
type Rig = Awaited<ReturnType<typeof faulty>>;
const actions = (r: Rig, awb: string) => r.applied(awb).map((w) => w.action);
const said = (r: Rig, id: string) =>
  r.ctx.db.all<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id", id).map((m) => m.text);

// ---- a write that lands late, after the desk has done something --------------------------------------------

test('the desk saves an address while the booking has no answer: the customer still hears what became of the booking', async () => {
  const r = await faulty();
  for (const refusal of [null, answer(422, 'BAD_DATE'), answer(422, 'OTHER')]) {
    const c = await r.asked();
    r.net.fault = down;
    assert.match((await r.say(c.id, 'yes'))[0], /noted/);
    r.net.fault = null;
    await r.desk(c.id, NEW_HOME);
    assert.deepEqual([r.state(c.id).state, r.state(c.id).flag], ['RESOLVED', ''], 'the booking is still on its way, so nothing is lost');
    if (refusal) r.net.fault = (req, real) => (req.method === 'POST' ? Promise.resolve(refusal.clone()) : real());
    await r.retry();
    r.net.fault = null;
    const last = r.lastOf(c.id);
    if (!refusal) assert.match(last, /booked for tomorrow/);
    else assert.match(last, /Which day|couldn't save that/, 'they were told that we would confirm it');
    assert.equal(r.state(c.id).state, !refusal ? 'RESOLVED' : /Which day/.test(last) ? 'COLLECTING' : 'WITH_OPS');
  }
  await r.close();
});

test('they ask for a change of what the desk saved, and then the old booking lands: the desk still sees the question', async () => {
  const r = await faulty();
  const c = await r.asked();
  r.net.fault = down;
  await r.say(c.id, 'yes');
  r.net.fault = null;
  await r.desk(c.id, NEW_HOME);
  await r.say(c.id, 'make it thursday morning');
  assert.equal(r.state(c.id).flag, 'wrote_again');
  await r.retry();
  assert.match(r.lastOf(c.id), /booked for tomorrow/);
  assert.ok(await r.onDesk(c.id));
  await r.close();
});

test('a booking of the desk lands late: it vouches for no address, and the address stays on the list', async () => {
  const r = await faulty();
  const c = await r.asked(BOTH, ISSUE); // read back, and no yes yet
  r.net.fault = down;
  assert.equal((await r.desk(c.id, r.book(WEDNESDAY, 'morning'))).status, 'unknown');
  r.net.fault = null;
  await r.retry();
  assert.deepEqual(actions(r, c.awb), ['reattempt']);
  assert.match(r.lastOf(c.id), /^Done, your delivery is booked for day after tomorrow/, 'and not "Your address is updated"');
  assert.ok(await r.onDesk(c.id), 'the address was never confirmed, so somebody has to look');
  await r.close();
});

test('a booking of the desk that the TMS refuses late is news for the desk, not for the customer', async () => {
  const r = await faulty();
  const c = await r.asked();
  await r.say(c.id, 'yes');
  r.net.fault = down;
  await r.desk(c.id, r.book(WEDNESDAY, 'morning'));
  const before = said(r, c.id).length;
  r.net.fault = (req, real) => (req.method === 'POST' ? Promise.resolve(answer(422, 'BAD_DATE')) : real());
  await r.retry();
  assert.equal(said(r, c.id).length, before);
  assert.deepEqual([r.state(c.id).state, r.state(c.id).outcome], ['RESOLVED', 'reattempt'], 'the first booking stands');
  assert.ok(await r.onDesk(c.id));
  await r.close();
});

test('an address lands after the desk has returned the parcel: nobody hears that the next delivery goes there', async () => {
  const r = await faulty();
  const c = await r.asked(HOME, ISSUE);
  r.net.fault = down;
  await r.say(c.id, 'yes');
  r.net.fault = null;
  await r.desk(c.id, { action: 'rto' });
  const before = said(r, c.id).length;
  await r.retry();
  assert.equal(said(r, c.id).length, before);
  assert.equal(r.state(c.id).outcome, 'rto');
  await r.close();
});

test('the desk books while the customer is still agreeing an address: their yes finds nothing to confirm, so the desk is told', async () => {
  const r = await faulty();
  const c = await r.asked(BOTH, ISSUE);
  await r.desk(c.id, r.book(WEDNESDAY, 'morning'));
  assert.equal(r.state(c.id).flag, 'wrote_again');
  assert.ok(await r.onDesk(c.id));
  // Nothing was open here, so there is nothing to look at.
  const calm = await r.start(await r.newNdr());
  await r.desk(calm.id, r.book(WEDNESDAY, 'morning'));
  assert.ok(!(await r.onDesk(calm.id)));
  await r.close();
});

// ---- one yes for two outcomes ------------------------------------------------------------------------------

test('two chats about one parcel: the address of the second is saved, and its time is not dropped without a word', async () => {
  const r = await faulty();
  const awb = await r.newNdr(ISSUE);
  const [a, b] = [await r.start(awb), await r.start(awb)];
  await r.say(b.id, BOTH);
  await r.say(a.id, `${HOME} come wednesday morning`);
  await r.say(a.id, 'yes');
  assert.match((await r.say(b.id, 'yes'))[0], /address is updated.*already recorded/);
  assert.deepEqual(actions(r, awb), ['address', 'reattempt'], 'one booking');
  assert.ok(await r.onDesk(b.id));
  await r.close();
});

test('they repeat the time that we have just read back, while the address has no answer: nothing is cancelled', async () => {
  const r = await faulty();
  const c = await r.asked(BOTH, ISSUE);
  r.net.fault = down;
  await r.say(c.id, 'yes');
  await r.say(c.id, 'tomorrow evening please');
  assert.equal(r.rows()[0].status, 'unknown', 'the write is still on its way');
  r.net.fault = null;
  await r.retry();
  assert.deepEqual(actions(r, c.awb), ['address', 'reattempt']);
  // Another time is a change of mind. The first write may have landed, so a person looks.
  const d = await r.asked(BOTH, ISSUE);
  r.net.fault = landsUnheard();
  await r.say(d.id, 'yes');
  await r.say(d.id, 'no, wednesday morning');
  assert.equal(r.events(d.id, 'handoff_to_ops').at(-1).reason, 'changed_mind_before_answer');
  await r.close();
});

// ---- a person takes the chat over --------------------------------------------------------------------------

test('a person takes the chat over while the first of two writes is under way: the agent stops after that one', async () => {
  const r = await faulty();
  const c = await r.asked(BOTH, ISSUE);
  r.net.fault = async (req, real) => {
    if (req.url.endsWith('/address')) await r.press(c.id, 'takeover');
    return real();
  };
  assert.deepEqual(await r.say(c.id, 'yes'), [], 'the person does the talking');
  assert.deepEqual(actions(r, c.awb), ['address'], 'and decides about the time');
  assert.ok(await r.onDesk(c.id));
  const { reason } = r.events(c.id, 'handoff_to_ops').at(-1);
  assert.equal(describe('handoff_to_ops', { reason }).text, 'Passed to the desk: saved, but the delivery time they agreed is not booked yet');
  await r.close();
});

test('the retry job lands a write while a person has the chat: saved, not a word, and nothing booked on top', async () => {
  const r = await faulty();
  for (const [says, ndr, why] of [
    [BOTH, ISSUE, 'saved_but_time_not_booked'],
    ['tomorrow evening', {}, 'saved_but_customer_not_told'],
  ] as const) {
    const c = await r.asked(says, ndr);
    r.net.fault = down;
    const noted = (await r.say(c.id, 'yes'))[0];
    await r.press(c.id, 'takeover');
    r.net.fault = null;
    await r.retry();
    assert.equal(r.applied(c.awb).length, 1);
    assert.equal(r.lastOf(c.id), noted);
    assert.equal(r.events(c.id, 'handoff_to_ops').at(-1).reason, why);
    assert.ok(await r.onDesk(c.id));
  }
  await r.close();
});

// ---- somebody works in the TMS itself ----------------------------------------------------------------------

test('somebody books in the TMS while our own booking waits for an answer: a retry looks first, so there is one courier', async () => {
  const r = await faulty();
  for (const next of ['the retry job', 'another yes']) {
    const c = await r.asked();
    r.net.fault = down;
    await r.say(c.id, 'yes');
    r.net.fault = null;
    await r.inTms(c.awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
    if (next === 'another yes') await r.say(c.id, 'yes');
    else await r.retry();
    assert.deepEqual(
      r.applied(c.awb).map((w) => w.body.date),
      [WEDNESDAY],
      next,
    );
    assert.equal(r.events(c.id, 'handoff_to_ops').at(-1).reason, 'outcome_already_recorded');
    assert.ok(await r.onDesk(c.id));
    await r.retry(60);
    assert.equal(r.applied(c.awb).length, 1, 'and it stays that way');
  }
  await r.close();
});

test('our own first try had landed after all, and then somebody booked another time: the later check counts two runs', async () => {
  const r = await faulty();
  r.ctx.config.ownTmsKey = r.key;
  const awb = await r.newNdr();
  const c = await r.live(awb);
  await r.say(c.id, 'tomorrow evening');
  r.net.fault = landsUnheard();
  await r.say(c.id, 'yes');
  r.net.fault = null;
  await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
  await r.retry();
  r.clock.t += 3 * 60_000;
  await reconcileOnce(r.ctx);
  assert.deepEqual(r.events(c.id, 'tms_checked'), [{ action: 'reattempt', result: 'differs', why: 'bookings', bookings: 2, expected: 1 }]);
  await r.close();
});

// ---- the later check ---------------------------------------------------------------------------------------

test('the later check looks at the address and at the booking of one yes, also at one that a STOP cut off', async () => {
  const r = await faulty();
  r.ctx.config.ownTmsKey = r.key;
  const awb = await r.newNdr(ISSUE);
  const c = await r.live(awb);
  await r.say(c.id, BOTH);
  await r.say(c.id, 'yes');
  r.tenant().state.get(awb)!.address = { line1: 'somewhere else', landmark: '', city: 'Pune', pincode: '411001' };
  const other = await r.newNdr();
  const d = await r.live(other);
  await r.say(d.id, 'tomorrow evening');
  r.net.fault = landsUnheard();
  await r.say(d.id, 'yes');
  r.net.fault = null;
  await r.say(d.id, 'STOP');
  await r.retry(); // closes the booking, because nothing is sent after a STOP
  r.clock.t += 3 * 60_000;
  assert.equal((await reconcileOnce(r.ctx)).differ, 2);
  assert.deepEqual(
    r.events(c.id, 'tms_checked').map((e) => [e.action, e.result]),
    [
      ['address', 'differs'],
      ['reattempt', 'ok'],
    ],
  );
  assert.equal(r.events(d.id, 'tms_checked')[0].result, 'differs', 'the booking landed, and the customer has said stop');
  await r.close();
});

// ---- the retry job's own time ------------------------------------------------------------------------------

test('retries: a tester’s key hangs, and a write of our own that becomes due meanwhile goes next', async () => {
  const r = await faulty();
  const theirs: string[] = [];
  const yes = async (id: string) => {
    r.net.fault = down;
    await r.say(id, 'yes');
    r.net.fault = null;
  };
  for (let i = 0; i < 6; i++) {
    const c = await r.asked();
    await yes(c.id);
    theirs.push(c.awb);
  }
  r.clock.t += 30_000;
  const key = r.fake.createTenant('own', 1);
  const own = upsertTenant(r.ctx, key, true);
  const ndr = (await r.ctx.tmsFor(own).getNdrByAwb(r.fake.tenant(key).order[0]))!;
  const { conv } = startConversation(r.ctx, upsertShipment(r.ctx, own, ndr).shipment, 'eval');
  await r.say(conv.id, 'tomorrow evening');
  await yes(conv.id);

  const order: string[] = [];
  r.net.fault = (req, real) => {
    const awb = [ndr.awb, ...theirs].find((a) => req.url.includes(a))!;
    if (order.at(-1) !== awb) order.push(awb);
    if (awb === ndr.awb) return real();
    r.clock.t += 10_000;
    return Promise.resolve(answer(500));
  };
  r.clock.t += 20_000; // theirs are due now, ours in 20 seconds
  await retryUnknownWrites(r.ctx);
  assert.equal(r.fake.tenant(key).applied.length, 1);
  assert.ok([1, 2].includes(order.indexOf(ndr.awb)), `ours was number ${order.indexOf(ndr.awb) + 1}`);
  assert.deepEqual(
    order.filter((awb) => awb !== ndr.awb),
    theirs.slice(0, 1),
    'their key hangs: one of theirs learns it for all of them, and the others wait for the next round',
  );
  await r.close();
});

test('the TMS refuses the booking and later takes a new address: the parcel still has no courier run, so the chat stays on the desk', async () => {
  const r = await faulty();
  const c = await r.asked();
  r.net.fault = async (req, real) => (req.method === 'POST' ? answer(422, 'OTHER') : real());
  await r.say(c.id, 'yes');
  r.net.fault = null;
  await r.say(c.id, HOME);
  assert.match((await r.say(c.id, 'yes'))[0], /address/);
  assert.deepEqual(actions(r, c.awb), ['address']);
  assert.equal(await r.onDesk(c.id), true);
  await r.close();
});
