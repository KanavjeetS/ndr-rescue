// The figures that go to finance, on a few fixed chats, to the digit. A wrong formula here would still look plausible on screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MONDAY, rig } from './helpers.ts';
import { computeMetrics } from '../server/src/metrics.ts';
import { reminderTick } from '../server/src/scheduler.ts';
import { addEvent, getConversation } from '../server/src/agent/store.ts';
import { istDate } from '../tools/fake-tms.ts';

const MIN = 60_000;

/** Prices that make the sums easy to do by hand: 0.50 for each message we start, and 2.00 for the one model call below. */
async function deskRig() {
  const r = await rig({ config: { channelCostInr: 0.5, usdToInr: 100, llmInputUsdPerMTok: 10, llmOutputUsdPerMTok: 100, rtoCostInr: 175 } });
  r.ctx.config.ownTmsKey = r.key;
  const token = (await r.call('POST', '/api/ops/login', { name: 'Ritu', password: r.ctx.config.opsPassword })).json.token as string;
  return {
    ...r,
    at: (minutes: number) => {
      r.clock.t = Date.parse(MONDAY) + minutes * MIN;
    },
    open: async (ndr: object = {}) => r.live(await r.newNdr({ ...ndr })),
    /** A chat made with the button "Create a test chat". */
    demo: async () => {
      const m = (await r.call('POST', '/api/ops/test-ndr', {}, token)).json;
      return { id: m.conversation_id as string, token: m.chat_token as string };
    },
    chat: async (c: { token: string }, ...texts: string[]) => {
      for (const text of texts) await r.call('POST', `/api/chat/${c.token}/messages`, { text });
    },
    desk: (id: string, action: object) => r.call('POST', `/api/ops/conversations/${id}/actions`, { bookings: 9, ...action }, token),
    metrics: async (query = '') => (await r.call('GET', '/api/ops/metrics?' + query, undefined, token)).json,
    list: async (query = '') => (await r.call('GET', '/api/ops/conversations?' + query, undefined, token)).json,
  };
}

/** Six chats, all opened at 10:00. Three rescues after 10, 20 and 90 minutes, a return after 30, one open, one silent. */
async function sixChats(r: Awaited<ReturnType<typeof deskRig>>) {
  const later = await r.open({ cod_amount: 1000 });
  const online = await r.open({ cod_amount: 500, reason_code: 'COD_NOT_READY' });
  const moved = await r.open({ cod_amount: 250, reason_code: 'ADDRESS_ISSUE' });
  const back = await r.open({ cod_amount: 9999, reason_code: 'CUSTOMER_REFUSED' });
  const asks = await r.open();
  await r.open(); // says nothing, so it gets the one reminder
  r.at(10);
  await r.chat(later, 'tomorrow evening', 'yes');
  r.at(20);
  await r.chat(online, 'I will pay online', 'yes');
  await r.chat(moved, '12, Rose Villa, MG Road, near City Mall, 560001');
  r.at(30);
  await r.chat(back, 'I do not want it', 'yes');
  r.at(60);
  await r.chat(asks, 'how much do I pay?');
  r.at(70);
  await reminderTick(r.ctx);
  r.at(90);
  await r.chat(moved, 'yes');
  r.ctx.db.run(
    'INSERT INTO llm_usage (conversation_id, model, input_tokens, output_tokens, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    asks.id,
    'fake',
    1000,
    100,
    5,
    r.ctx.now().toISOString(),
  );
}

test('contacted, replied, rescued, time and cost, to the digit', async () => {
  const r = await deskRig();
  await sixChats(r);
  const check = async () => {
    const m = await r.metrics();
    assert.deepEqual([m.contacted, m.replied, m.resolved, m.rescued, m.rto_confirmed], [6, 5, 4, 3, 1]);
    assert.deepEqual([m.reply_rate_pct, m.rescued_pct], [83.3, 50], 'a return is an end, not a rescue');
    assert.deepEqual(m.by_outcome, { reattempt: 1, prepaid: 1, address: 1, rto: 1 });
    assert.equal(m.median_minutes_to_resolve, 25, 'the middle of 10, 20, 30 and 90');
    // Six openers and one reminder at 0.50, and one model call at 2.00: 5.50 for three rescues.
    assert.deepEqual(m.cost, { llm_calls: 1, llm_inr: 2, paid_messages: 7, channel_inr: 3.5, total_inr: 5.5, per_rescue_inr: 1.83, target_inr: 10 });
    assert.deepEqual(m.value, { cod_value_rescued_inr: 1750, cash_to_collect_inr: 1250, rto_cost_avoided_inr: 525 });
  };
  await check();

  // Test chats and the organisers' chats change none of it, however well they go.
  const mine = await r.demo();
  await r.chat(mine, 'tomorrow evening', 'yes');
  const evals = await r.start(await r.newNdr());
  await r.say(evals.id, 'tomorrow evening');
  await r.say(evals.id, 'yes');
  await check();
  assert.deepEqual((await r.metrics()).sources, { live: 6, demo: 1, eval: 1 });
  assert.deepEqual(
    [(await r.metrics('source=demo')).rescued, (await r.metrics('source=eval')).rescued, (await r.metrics('source=all')).rescued],
    [1, 1, 5],
  );
  await r.close();
});

test('time to resolve starts at the failed attempt, not at our first message', async () => {
  const r = await deskRig();
  const awb = await r.newNdr(); // failed at 10:00
  r.at(45);
  const c = await r.live(awb); // the TMS told us 45 minutes later
  r.at(60);
  await r.chat(c, 'tomorrow evening', 'yes');
  assert.equal((await r.metrics()).median_minutes_to_resolve, 60);
  await r.close();
});

test('double bookings: every run beyond the first of a failed delivery, ours, the desk’s, or one that the check found in the TMS', async () => {
  const r = await deskRig();
  const [once, twice] = [await r.open(), await r.open()];
  await r.chat(once, 'tomorrow evening', 'yes');
  await r.chat(twice, 'tomorrow evening', 'yes');
  assert.equal((await r.metrics()).double_bookings, 0);
  await r.desk(twice.id, { action: 'reattempt', date: istDate(r.clock.t, 2), slot: 'morning' });
  assert.equal((await r.metrics()).double_bookings, 1);
  addEvent(r.ctx, getConversation(r.ctx, once.id)!, 'tms_checked', {
    action: 'reattempt',
    result: 'differs',
    why: 'bookings',
    bookings: 3,
    expected: 1,
  });
  assert.equal((await r.metrics()).double_bookings, 3, 'two more for the first chat');
  assert.equal((await r.metrics('source=demo')).double_bookings, 0);
  await r.close();
});

test('who rescued it: the outcome that stands counts, whoever talked before', async () => {
  const r = await deskRig();
  const [agent, desk, both] = [await r.open(), await r.open(), await r.open()];
  const record = (c: { id: string }, days: number) => r.desk(c.id, { action: 'reattempt', date: istDate(r.clock.t, days), slot: 'morning' });
  await r.chat(agent, 'tomorrow evening', 'yes');
  await record(desk, 1);
  await r.chat(both, 'tomorrow evening', 'yes');
  await record(both, 2);
  const m = await r.metrics();
  assert.deepEqual([m.rescued, m.rescued_by_desk], [3, 2]);
  await r.close();
});

test('the figures of one kind of traffic say how many chats of the other kind need a person', async () => {
  const r = await deskRig();
  await r.chat(await r.demo(), 'I want to talk to a person');
  await r.chat(await r.demo(), 'tomorrow evening');
  await r.chat(await r.open(), 'I want to talk to a person');
  r.clock.t += 24 * 60 * MIN;
  await r.chat(await r.open({ customer_phone: '+919800000001' }), 'I want to talk to a person');
  for (const source of ['live', 'demo', 'all']) assert.deepEqual((await r.metrics('source=' + source)).need_in, { live: 2, demo: 1 }, source);
  assert.deepEqual((await r.metrics('period=today')).need_in, { live: 1, demo: 0 }, 'the days that are chosen hold for both');
  await r.close();
});

test('no rescue yet: no cost per rescue and no median, instead of a zero that looks like a result', async () => {
  const r = await deskRig();
  await r.open();
  const m = await r.metrics();
  assert.deepEqual([m.cost.per_rescue_inr, m.median_minutes_to_resolve, m.cost.total_inr], [null, null, 0.5]);
  await r.close();
});

test('the breakdown counts like the tiles: a customer who had opted out was not contacted', async () => {
  const r = await deskRig();
  await r.chat(await r.open(), 'STOP');
  const second = await r.open(); // the same customer, so nothing is sent
  assert.equal(r.state(second.id).state, 'OPTED_OUT');
  const m = await r.metrics();
  assert.deepEqual([m.contacted, m.by_reason.reduce((n: number, g: { contacted: number }) => n + g.contacted, 0)], [1, 1]);
  await r.close();
});

test('the list and the figures above it always speak of the same chats: traffic, days in India, and the list’s filters', async () => {
  const r = await deskRig();
  const open = async (time: string, how: 'open' | 'demo' = 'open', ndr: object = {}) => {
    r.clock.t = Date.parse(time);
    await (how === 'demo' ? r.demo() : r.open(ndr));
  };
  await open('2026-12-21T18:29:00Z'); // 23:59 on Monday in India, seven days ago
  await open('2026-12-21T18:31:00Z'); // 00:01 on Tuesday, the first of the seven days
  await open('2026-12-27T18:29:00Z', 'open', { reason_code: 'ADDRESS_ISSUE' }); // 23:59 on Sunday
  await open('2026-12-27T18:31:00Z', 'open', { city: 'Chennai' }); // 00:01 on Monday in India, still Sunday in London
  await open('2026-12-27T18:32:00Z', 'demo');
  r.clock.t = Date.parse(MONDAY);
  for (const [query, n] of [
    ['', 4],
    ['source=live', 4],
    ['source=demo', 1],
    ['source=all', 5],
    ['source=eval', 0],
    ['source=nonsense', 4],
    ['period=today', 1],
    ['period=7d', 3],
    ['period=today&source=all', 2],
    ['period=nonsense', 4],
    ['reason=ADDRESS_ISSUE', 1],
    ['city=Chennai&period=today', 1],
    ['city=Chennai&reason=ADDRESS_ISSUE', 0],
  ] as const) {
    const [m, l] = [await r.metrics(query), await r.list(query)];
    assert.deepEqual([m.contacted, l.total], [n, n], query || 'no filter');
    assert.equal(
      Object.values(m.stages as Record<string, number>).reduce((a, b) => a + b, 0),
      n,
      'the stages hold every chat: ' + query,
    );
  }
  await r.close();
});

test('the figures stay quick with the chats of a week: nothing is read once per chat and once more per event', async () => {
  const r = await rig();
  const { id } = await r.live(await r.newNdr());
  const { db } = r.ctx;
  const copy = (table: string, row: Record<string, unknown>) =>
    Number(db.run(`INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`, ...Object.values(row)).lastInsertRowid);
  const chat = db.get<Record<string, unknown>>('SELECT * FROM conversations WHERE id = ?', id)!;
  const { id: _, ...parcel } = db.get<Record<string, unknown>>('SELECT * FROM shipments WHERE id = ?', chat.shipment_id)!;
  db.run('BEGIN');
  for (let i = 0; i < 1500; i++) {
    const shipment_id = copy('shipments', { ...parcel, awb: 'A' + i, ndr_id: 'N' + i });
    copy('conversations', { ...chat, id: 'c' + i, chat_token: 't' + i, shipment_id });
    for (const type of ['handoff_to_ops', 'message_in', 'message_out'])
      copy('events', { conversation_id: 'c' + i, trace_id: 't', type, data: '{}', created_at: chat.opened_at });
  }
  db.run('COMMIT');
  const before = performance.now();
  assert.equal(computeMetrics(r.ctx).contacted, 1501);
  const took = performance.now() - before;
  assert.ok(took < 1500, `${Math.round(took)} ms`); // about 40 ms with the index events_conv_type, 9 s without
  await r.close();
});
