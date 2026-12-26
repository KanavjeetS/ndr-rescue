// Double-booking, rejections and races: the failures that would put a courier at the wrong door.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeLlm, rig } from './helpers.ts';
import { reminderTick, retryUnknownWrites } from '../server/src/scheduler.ts';
import { shipmentShows } from '../server/src/writeback/outbox.ts';
import { loadConfig } from '../server/src/config.ts';
import { istDate } from '../tools/fake-tms.ts';

const opsToken = async (r: Awaited<ReturnType<typeof rig>>) =>
  (await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword })).json.token as string;

test('gap 1: a second chat that confirms a different slot does not add a second booking', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const a = await r.start(awb);
  await r.say(a.id, 'tomorrow evening');
  await r.say(a.id, 'yes');
  const b = await r.start(awb);
  await r.say(b.id, 'day after tomorrow morning');
  const reply = await r.say(b.id, 'yes');
  assert.match(reply[0], /already recorded/);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(r.tenant().state.get(awb)!.reattempt!.slot, 'evening');
  assert.equal(r.state(b.id).state, 'WITH_OPS', 'the change goes to the desk');
  await r.close();
});

test('gap 1: two chats confirming different slots at the same moment still book once', async () => {
  const r = await rig({ chaos: { latencyMs: 20 } });
  const awb = await r.newNdr();
  const [a, b] = [await r.start(awb), await r.start(awb)];
  await r.say(a.id, 'tomorrow evening');
  await r.say(b.id, 'day after tomorrow morning');
  await Promise.all([r.say(a.id, 'yes'), r.say(b.id, 'yes')]);
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('gap 2: the desk books A, then B, then A again, and the TMS ends on A', async () => {
  const r = await rig();
  const token = await opsToken(r);
  const awb = await r.newNdr();
  const c = await r.start(awb);
  const book = (days: number, slot: string) =>
    r.call('POST', `/api/ops/conversations/${c.id}/actions`, { action: 'reattempt', date: istDate(r.clock.t, days), slot, bookings: 9 }, token);
  for (const [d, s] of [
    [1, 'evening'],
    [2, 'morning'],
    [1, 'evening'],
  ] as const)
    assert.equal((await book(d, s)).json.status, 'applied');
  assert.deepEqual(r.tenant().state.get(awb)!.reattempt!.date, istDate(r.clock.t, 1));
  assert.equal(r.applied(awb).length, 3);
  await book(1, 'evening'); // a double click on the last one adds nothing
  assert.equal(r.applied(awb).length, 3);
  assert.equal(new Set(r.applied(awb).map((w) => w.idemKey)).size, 3);
  await r.close();
});

test('a write overtaken by the desk is never re-sent by the retry job', async () => {
  const r = await rig();
  const token = await opsToken(r);
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  r.fake.chaos.errorRate = 1;
  await r.say(c.id, 'yes'); // result unknown
  r.fake.chaos.errorRate = 0;
  await r.call(
    'POST',
    `/api/ops/conversations/${c.id}/actions`,
    { action: 'reattempt', date: istDate(r.clock.t, 2), slot: 'morning', bookings: 9 },
    token,
  );
  r.clock.t += 3600_000;
  await retryUnknownWrites(r.ctx);
  assert.equal(r.tenant().state.get(awb)!.reattempt!.slot, 'morning');
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('an opt-out is retried until the TMS takes it, however long it is down', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const c = await r.start(awb);
  r.fake.chaos.errorRate = 1;
  await r.say(c.id, 'STOP');
  for (let i = 0; i < 20; i++) {
    r.clock.t += 1800_000;
    await retryUnknownWrites(r.ctx);
  }
  r.fake.chaos.errorRate = 0;
  r.clock.t += 1800_000;
  await retryUnknownWrites(r.ctx);
  assert.equal(r.tenant().state.get(awb)!.opted_out, true);
  await r.close();
});

test('the TMS rejects the pincode at write time: the customer is asked for another, by name', async () => {
  const r = await rig();
  const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE' });
  const c = await r.start(awb);
  await r.say(c.id, 'Flat 9, Rose Villa, near City Mall, pincode 411099');
  // Force the race: our check said yes, the TMS says no when we write.
  r.ctx.db.run(
    'UPDATE conversations SET pending = ?, state = ? WHERE id = ?',
    JSON.stringify({ action: 'address', line1: 'Flat 9', landmark: 'City Mall', pincode: '411099', pinChecked: true }),
    'AWAITING_CONFIRM',
    c.id,
  );
  const reply = await r.say(c.id, 'yes');
  assert.match(reply[0], /411099/);
  assert.equal(r.state(c.id).state, 'COLLECTING');
  const row = r.ctx.db.get<{ last_error: string }>('SELECT last_error FROM outbox ORDER BY id DESC LIMIT 1')!;
  assert.equal(row.last_error, 'NOT_SERVICEABLE');
  await r.close();
});

test('the TMS says the customer opted out elsewhere: we record it and stay silent', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  r.tenant().state.get(awb)!.opted_out = true;
  assert.deepEqual(await r.say(c.id, 'yes'), []);
  assert.equal(r.state(c.id).state, 'OPTED_OUT');
  assert.equal(r.applied(awb).length, 0);
  await r.close();
});

test('read-back: a booking later turned into a return does not count as booked', () => {
  const p = { action: 'reattempt', date: '2026-12-29', slot: 'evening' } as const;
  const next_attempt = { date: '2026-12-29', slot: 'evening' };
  assert.equal(shipmentShows({ status: 'REATTEMPT_SCHEDULED', next_attempt }, p), true);
  assert.equal(shipmentShows({ status: 'RTO_CONFIRMED', next_attempt }, p), false);
  assert.equal(shipmentShows({ status: 'NDR', payment_mode: 'PREPAID_PENDING' }, { action: 'prepaid' }), true);
});

test('takeover pressed while the agent is still working on a message is not lost', async () => {
  let release: (() => void) | undefined;
  const llm = new FakeLlm(() => null);
  llm.extract = () =>
    new Promise((done) => {
      release = () => done(null);
    });
  const r = await rig({ llm });
  const token = await opsToken(r);
  const c = await r.start(await r.newNdr());
  const reply = r.say(c.id, 'who won the match'); // the rules do not know it, so the model is asked
  while (!release) await new Promise((d) => setTimeout(d, 5));
  // The customer has just written, so no reminder may go out while we are still reading it.
  r.clock.t += 2 * 3600_000;
  await reminderTick(r.ctx);
  await r.call('POST', `/api/ops/conversations/${c.id}/takeover`, {}, token);
  release();
  await reply;
  assert.equal(r.ctx.db.get<{ human: number }>('SELECT human FROM conversations WHERE id = ?', c.id)!.human, 1);
  assert.equal(r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE template_key = 'reminder'")!.n, 0);
  assert.deepEqual(await r.say(c.id, 'tomorrow evening'), [], 'the agent is silent from the next message on');
  await r.close();
});

test('sandbox test NDRs carry an unrelated remark: the opener claims nothing the courier did not say', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ reason_code: 'ADDRESS_ISSUE', courier_remark: 'Phone switched off, no answer at door' }));
  assert.ok(!/could not find|no house|pincode on your address/.test(c.messages[0]), c.messages[0]);
  assert.match(c.messages[0], /full address/);
  await r.close();
});

test('login is throttled after repeated wrong passwords; eval traffic is not', async () => {
  const r = await rig();
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await r.call('POST', '/api/ops/login', { password: 'nope' + i })).status;
  assert.equal(last, 429);
  assert.equal((await r.call('POST', '/api/ops/login', { password: r.ctx.config.opsPassword })).status, 429, 'even the right password waits');
  r.clock.t += 61_000;
  assert.equal((await r.call('POST', '/api/ops/login', { password: r.ctx.config.opsPassword })).status, 200);
  const awb = await r.newNdr();
  for (let i = 0; i < 100; i++) assert.equal((await r.call('POST', '/api/eval/conversations', { awb, tms_api_key: r.key })).status, 200);
  await r.close();
});

test('production refuses to start on the default APP_SECRET', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /APP_SECRET/);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', APP_SECRET: 'change-me-to-a-long-random-string' }), /APP_SECRET/);
  assert.ok(loadConfig({ NODE_ENV: 'production', APP_SECRET: 'x'.repeat(40) }));
});

test('the console hides names, addresses and pincodes in the chat until they are revealed, and logs the reveal', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ reason_code: 'ADDRESS_ISSUE', customer_name: 'Lakshmi Iyer' }));
  await r.say(c.id, 'Plot 9, Shivaji Colony, 411045');
  await r.say(c.id, 'SBI ATM');
  const token = (await r.call('POST', '/api/ops/login', { name: 'Fatima', password: r.ctx.config.opsPassword })).json.token;
  const secrets = /Lakshmi|Iyer|Shivaji|Plot 9|411045|SBI/;
  const masked = (await r.call('GET', '/api/ops/conversations/' + c.id, undefined, token)).json;
  assert.doesNotMatch(JSON.stringify({ m: masked.messages, e: masked.proofs, s: masked.shipment, w: masked.writes, t: masked.events }), secrets);
  assert.match(masked.messages.at(-1).text, /^Let me read that back: .*Is that right\?$/);
  assert.doesNotMatch(JSON.stringify(masked.conversation), secrets, 'the pending outcome is part of the conversation');
  const full = (await r.call('GET', '/api/ops/conversations/' + c.id + '?reveal=1', undefined, token)).json;
  assert.match(JSON.stringify(full.messages), /Lakshmi.*Shivaji Colony.*SBI ATM/);
  assert.equal(full.events.at(-1).type, 'pii_revealed');
  await r.close();
});
