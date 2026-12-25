// One yes for an address and a time, a person at the desk, and a TMS that answers late: who hears what, what is written, and
// what the desk gets to see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileOnce } from '../server/src/reconcile.ts';
import { retryUnknownWrites } from '../server/src/scheduler.ts';
import { startConversation } from '../server/src/agent/contact.ts';
import { upsertShipment, upsertTenant } from '../server/src/agent/store.ts';
import { describe } from '../web/src/pages/timeline.ts';
import { answer, faulty, lose, type Fault } from './faulty.ts';

const [TOMORROW, WEDNESDAY] = ['2026-12-29', '2026-12-30'];
const HOME = '12, Rose Villa, MG Road, near City Mall, 560001.';
const BOTH = `${HOME} And please deliver tomorrow evening`;
const ISSUE = { reason_code: 'ADDRESS_ISSUE' };
const NEW_HOME = { action: 'address', line1: '9 New Road', landmark: 'Mall', pincode: '560001' };
const down: Fault = () => Promise.resolve(answer(500));
type Rig = Awaited<ReturnType<typeof faulty>>;
const actions = (r: Rig, awb: string) => r.applied(awb).map((w) => w.action);
const said = (r: Rig, id: string) => r.ctx.db.all<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id", id).map((m) => m.text);

// ---- one yes for two outcomes ------------------------------------------------------------------------------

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
  // Another time is a change of mind, as before.
  const d = await r.asked(BOTH, ISSUE);
  r.net.fault = down;
  await r.say(d.id, 'yes');
  await r.say(d.id, 'no, wednesday morning');
  assert.equal(r.events(d.id, 'handoff_to_ops').at(-1).reason, 'changed_mind_before_answer');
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
  r.net.fault = async (req, real) => (req.method === 'POST' ? lose(real) : answer(500));
  await r.say(d.id, 'yes');
  r.net.fault = null;
  await r.say(d.id, 'STOP');
  await r.retry(); // closes the booking, because nothing is sent after a STOP
  r.clock.t += 3 * 60_000;
  assert.equal((await reconcileOnce(r.ctx)).differ, 2);
  assert.deepEqual(r.events(c.id, 'tms_checked').map((e) => [e.action, e.result]), [['address', 'differs'], ['reattempt', 'ok']]);
  assert.equal(r.events(d.id, 'tms_checked')[0].result, 'differs', 'the booking landed, and the customer has said stop');
  await r.close();
});

// ---- the retry job's own time ------------------------------------------------------------------------------

test('retries: a tester’s key hangs, and a write of our own that becomes due meanwhile goes next', async () => {
  const r = await faulty();
  const theirs: string[] = [];
  const yes = async (id: string) => { r.net.fault = down; await r.say(id, 'yes'); r.net.fault = null; };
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
  assert.deepEqual(order.filter((awb) => awb !== ndr.awb), theirs, 'and each of theirs had its turn');
  await r.close();
});
