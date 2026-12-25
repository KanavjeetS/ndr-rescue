// What a judge proved on commit 1f76cf1, on 26 Dec: a read-back that outlives the desk, writes that a restart or a STOP catches half-way,
// two chats about one parcel at the same moment, and what the desk's screen lets through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faulty, answer, never } from './faulty.ts';
import { until } from './helpers.ts';
import { reminderTick } from '../server/src/scheduler.ts';
import { describe } from '../web/src/pages/timeline.ts';

const WEDNESDAY = '2026-12-30';
const ADDRESS = 'Flat 9, Rose Villa, MG Road, near City Mall, pincode 411001';
const actions = (writes: { action: string }[]) => writes.map((w) => w.action);

// ---- 1. a hand-back voids every read-back ------------------------------------------------------------------

test('a payment switch read back before the desk took over is not written on a yes that answered the desk', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked();
  await r.say(id, 'yes');
  await r.say(id, 'can I pay online?');
  await r.press(id, 'takeover');
  await r.press(id, 'messages', { text: 'Shall the rider call you before he comes?' });
  await r.press(id, 'handback');
  await r.say(id, 'yes');
  assert.deepEqual(actions(r.applied(awb)), ['reattempt']);
  assert.deepEqual([r.state(id).state, r.state(id).outcome], ['RESOLVED', 'reattempt'], 'the booking stands');
  assert.equal(r.events(id, 'read_back_dropped').length, 1, 'and the timeline says what became of the switch');
  // Whoever still wants it asks again, reads it back again, and gets it.
  assert.match((await r.say(id, 'can I pay online?'))[0], /online/);
  await r.say(id, 'yes');
  assert.deepEqual(actions(r.applied(awb)), ['reattempt', 'payment-mode']);
  await r.close();
});

