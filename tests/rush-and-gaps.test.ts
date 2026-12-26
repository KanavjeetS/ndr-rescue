// The TMS in a rush, a TMS that knows more than we do, and what the desk and strangers can send us. Each case was wrong before it was fixed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pollOnce } from '../server/src/ingest.ts';
import { reminderTick } from '../server/src/scheduler.ts';
import { TAKES_IT_FURTHER } from '../server/src/nlu/talk.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { answer, faulty } from './faulty.ts';
import { rig } from './helpers.ts';

/** The calls of the last minute, forgotten. The limiter counts in real time, which a test cannot turn on. */
const nextMinute = (r: { ctx: { limiter: unknown } }) => (r.ctx.limiter as { calls: Map<string, number[]> }).calls.clear();

test('twenty real customers say yes in one minute: fourteen are booked, the others in the next minute, and nobody twice', async () => {
  const r = await faulty({ config: { tmsRatePerMin: 28, tmsDeadlineMs: 0 } });
  const chats: { awb: string; id: string }[] = [];
  for (let i = 0; i < 20; i++) {
    nextMinute(r);
    r.ctx.config.tmsDeadlineMs = 20_000;
    const awb = await r.newNdr();
    const { id } = await r.live(awb);
    await r.say(id, 'tomorrow evening');
    chats.push({ awb, id });
  }
  nextMinute(r);
  r.ctx.lookMs = 0; // nobody waits here for a call to come free
  const said = await Promise.all(chats.map((c) => r.say(c.id, 'yes')));
  assert.equal(said.filter(([m]) => /^Done/.test(m)).length, 14);
  assert.equal(said.filter(([m]) => /noted/.test(m)).length, 6, 'the others hear that it is noted, and not that it is booked');
  nextMinute(r);
  await r.retry();
  assert.deepEqual(
    chats.map((c) => r.applied(c.awb).length),
    chats.map(() => 1),
  );
  await r.close();
});

test('somebody else switched the order to online payment: no second link, and no word about cash', async () => {
  const r = await faulty();
  const a = await r.newNdr({ reason_code: 'COD_NOT_READY' });
  const b = await r.newNdr();
  const [payer, booker] = [await r.live(a), await r.live(b)];
  for (const awb of [a, b]) await r.inTms(awb, 'payment-mode', { mode: 'prepaid' });
  await r.say(payer.id, 'pay online');
  await r.say(payer.id, 'yes');
  assert.equal(
    r
      .tenant()
      .state.get(a)!
      .timeline.filter((e: { event: string }) => e.event === 'PAYMENT_LINK_SENT').length,
    1,
  );
  await r.say(booker.id, 'tomorrow evening');
  assert.doesNotMatch((await r.say(booker.id, 'yes'))[0], /cash|₹/);
  await r.close();
});

test('the brand returns a parcel while the customer agrees a time with us: a person looks, and the chat does not just close', async () => {
  const r = await faulty();
  const awb = await r.newNdr();
  const { id } = await r.live(awb);
  await r.say(id, 'tomorrow evening');
  await r.inTms(awb, 'rto', { reason: 'brand' });
  r.clock.t += 3 * 3600_000;
  await reminderTick(r.ctx);
  assert.equal(r.state(id).state, 'WITH_OPS');
  await r.close();
});

test('a new parcel of somebody who said STOP: not a word to them, but the desk sees it and the TMS learns of the STOP', async () => {
  const r = await faulty();
  const phone = '9800000001';
  const first = await r.live(await r.newNdr({ customer_phone: phone }));
  await r.say(first.id, 'STOP');
  const awb = await r.newNdr({ customer_phone: phone });
  const { id } = await r.live(awb);
  assert.deepEqual([r.state(id).state, r.state(id).flag], ['OPTED_OUT', 'stopped_elsewhere']);
  assert.equal(await r.onDesk(id, 'live'), true);
  await r.retry();
  assert.equal(r.tenant().state.get(awb)!.opted_out, true);
  await r.close();
});

test('the desk cannot save an address of spaces, of a hundred thousand letters, or with a pincode that is no text', async () => {
  const r = await faulty();
  const { awb, id } = await r.asked();
  for (const place of [
    { line1: '   ', pincode: '411001' },
    { line1: '12 Road ' + 'x'.repeat(100_000), pincode: '411001' },
    { line1: '12 Road', pincode: 411001 },
  ])
    assert.ok((await r.desk(id, { action: 'address', landmark: '', ...place })).error);
  assert.equal(r.applied(awb).length, 0);
  await r.close();
});

test('the feed: an empty page with more behind it is a gap and not the end', async () => {
  const r = await faulty({ ownTenantSeed: 120 });
  r.net.fault = async (req, real) =>
    req.url.includes('&page=2') ? new Response(JSON.stringify({ data: [], next_page: 3 }), { status: 200 }) : real();
  await pollOnce(r.ctx);
  assert.equal(r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM shipments')!.n, 70, 'pages 1 and 3 of 120 parcels');
  await r.close();
});

test('an error code of the TMS is kept only when it looks like a code', async () => {
  const r = await faulty();
  const { id } = await r.asked();
  r.net.fault = async (req, real) => (req.method === 'POST' ? answer(400, 'call Ravi Kumar, 12 MG Road') : real());
  await r.say(id, 'yes');
  assert.equal(r.events(id, 'tms_write_result')[0].error, 'UNKNOWN_ERROR');
  await r.close();
});

test('a field that is no text gets a 400 and not a crash', async () => {
  const r = await rig();
  const odd = JSON.parse('{"name":{"toString":1},"password":{"toString":1},"reason_code":{"toString":1},"language":{"toString":1}}');
  for (const url of ['/api/ops/login', '/api/demo/chat']) assert.ok((await r.call('POST', url, odd)).status < 500, url);
  await r.close();
});

test('"refund, or I go to the consumer court": the money is declined, and a person sees the threat', async () => {
  const r = await faulty();
  const { id } = await r.asked('I want a refund and compensation or I go to consumer court');
  assert.match(r.lastOf(id), /can't change the price|can’t/i);
  assert.equal(r.state(id).flag, 'complaint');
  for (const text of ['near court road', 'police station ke paas', 'legal heir', 'I will be in court tomorrow'])
    assert.equal(TAKES_IT_FURTHER.test(text), false, text);
  await r.close();
});

test('the pilot’s split: the desk’s share gets no message from the agent, waits at the desk, and is counted beside the agent’s', async () => {
  const r = await faulty({ config: { deskSharePct: 50 } });
  const ids: { awb: string; id: string }[] = [];
  for (let i = 0; i < 12; i++) {
    const awb = await r.newNdr();
    ids.push({ awb, id: (await r.live(awb)).id });
  }
  const told = (id: string) => r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ?', id)!.n;
  for (const { awb, id } of ids) assert.equal(told(id), Number(awb.slice(-2)) < 50 ? 0 : 1, awb);
  const desks = ids.filter(({ awb }) => Number(awb.slice(-2)) < 50);
  assert.ok(desks.length > 0);
  await r.desk(desks[0].id, r.book('2026-12-29', 'evening'));
  const token = (await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword })).json.token;
  const m = (await r.call('GET', '/api/ops/metrics', undefined, token)).json;
  assert.deepEqual([m.sides.desk.failed, m.sides.desk.rescued, m.sides.agent.failed], [desks.length, 1, 12 - desks.length]);
  assert.equal(m.rescued, 0, 'a rescue of the desk’s share is none of the agent’s');
  assert.equal(m.needs_person, desks.length - 1);
  await r.close();
});

test('more ways to say STOP, and messages that only look like one', () => {
  for (const text of [
    'block kar do mujhe',
    'dnd laga do',
    'DND',
    'i dont consent to these messages',
    'not interested in messages',
    'ये सब मत भेजा करो मुझे',
    'मैसेज आना बंद होना चाहिए',
    'आपके मैसेज से परेशान हूँ, मत भेजिए',
    'உங்க மெசேஜ் தொல்லையா இருக்கு, அனுப்பாதீங்க',
    'இனிமே எனக்கு எதுவும் அனுப்பாதீங்க',
  ])
    assert.equal(isOptOut(text), true, text);
  for (const text of [
    'मैसेज मिला, कल मत भेजिए',
    'पार्सल मत भेजिए',
    'பார்சல் அனுப்பாதீங்க',
    'block 4, kar do delivery',
    'B block me ghar hai',
    'block me rehta hu',
    'i dont consent to open the parcel',
    'mujhe parcel ka message mila',
  ])
    assert.equal(isOptOut(text), false, text);
});
