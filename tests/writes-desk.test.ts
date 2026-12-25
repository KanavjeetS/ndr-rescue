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
