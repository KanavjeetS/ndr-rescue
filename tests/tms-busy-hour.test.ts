// What the fifth round of judges found around the TMS and at the desk: a busy hour that kept the feed from being read, a STOP that
// the TMS learned for one parcel only, a change of mind after a write that never went out, and three gaps of the desk's screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEED_SHARE, RateLimiter } from '../server/src/tms/rateLimiter.ts';
import { pauseIn, TmsClient } from '../server/src/tms/client.ts';
import { answer, faulty } from './faulty.ts';

test('rate limiter: the feed has a few calls of its own when customers use up the rest, and never lifts the cap', async () => {
  let t = 1_000_000;
  const limiter = new RateLimiter(
    28,
    12,
    () => t,
    async (ms) => void (t += ms),
  );
  for (let i = 0; i < 20; i++) await limiter.acquire('k', 'interactive', t + 1);
  await assert.rejects(() => limiter.acquire('k', 'background', t + 1));
  for (let i = 0; i < FEED_SHARE; i++) await limiter.acquire('k', 'feed', t + 1);
  await assert.rejects(() => limiter.acquire('k', 'feed', t + 1), 'its share of this minute is used up');
  assert.equal(limiter.used('k'), 20 + FEED_SHARE);
  for (let i = 0; i < 28 - 20 - FEED_SHARE; i++) await limiter.acquire('k', 'interactive', t + 1);
  t += 30_000;
  await assert.rejects(() => limiter.acquire('k', 'feed', t + 1), 'the cap of 28 holds for the feed too');
});

test('Retry-After: seconds, a date, and nothing that we can use', () => {
  const now = Date.parse('2026-12-28T04:30:00Z');
  assert.equal(pauseIn('7', now), 7000);
  assert.equal(pauseIn('Mon, 28 Dec 2026 04:30:30 GMT', now), 30_000);
  for (const header of [null, '', '0', '-5', 'abc', 'Mon, 28 Dec 2026 04:29:00 GMT']) assert.equal(pauseIn(header, now), undefined, String(header));
});

test('429 without a pause that we can read: our own doubles, so a TMS that is full is not asked every two seconds', async () => {
  let t = 1_000_000;
  const now = () => t;
  const sleep = async (ms: number) => void (t += ms);
  let calls = 0;
  const tms = new TmsClient({
    baseUrl: 'http://tms.test',
    apiKey: 'k',
    limiter: new RateLimiter(28, 12, now, sleep),
    limiterKey: 'k',
    requestTimeoutMs: 5000,
    deadlineMs: 75_000,
    now,
    sleep,
    fetchImpl: (async () => (calls++, answer(429, 'RATE_LIMITED', { 'retry-after': 'abc' }))) as typeof fetch,
  });
  await assert.rejects(() => tms.getShipment('A'));
  assert.ok(calls > 2 && calls <= 6, `${calls} calls in 75 seconds`);
});

test('STOP in one chat: the TMS learns of it for every open parcel of this customer, and nobody hears it twice', async () => {
  const r = await faulty();
  const awbs = [await r.newNdr(), await r.newNdr(), await r.newNdr()];
  const chats: string[] = [];
  for (const awb of awbs) chats.push((await r.live(awb)).id);
  await r.say(chats[1], 'tomorrow evening');
  const said = (id: string) =>
    r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND sender = 'agent'", id)!.n;
  const before = chats.slice(1).map(said);
  await r.say(chats[0], 'STOP');
  assert.deepEqual(await r.say(chats[1], 'yes'), [], 'silent, and nothing is booked');
  await r.retry();
  for (const awb of awbs)
    assert.deepEqual(
      r.applied(awb).map((w) => w.action),
      ['opt-out'],
    );
  assert.deepEqual(
    chats.map((id) => r.state(id).state),
    ['OPTED_OUT', 'OPTED_OUT', 'OPTED_OUT'],
  );
  assert.deepEqual(chats.slice(1).map(said), before);
  // Their parcels have no outcome and the agent may not write, so a person decides.
  assert.deepEqual([await r.onDesk(chats[0], 'live'), await r.onDesk(chats[1], 'live'), await r.onDesk(chats[2], 'live')], [false, true, true]);
  await r.close();
});

test('two customers without a phone number are two customers: the STOP of one does not silence the other', async () => {
  const r = await faulty();
  const [a, b] = [await r.newNdr({ phone: '' }), await r.newNdr({ phone: '' })];
  const [A, B] = [(await r.live(a)).id, (await r.live(b)).id];
  r.ctx.db.run("UPDATE shipments SET customer_phone = ''");
  await r.say(A, 'STOP');
  assert.notDeepEqual(await r.say(B, 'tomorrow evening'), []);
  await r.close();
});

test('"no, make it Wednesday" after a write that never went out: it is free to go, and no person is needed', async () => {
  const r = await faulty();
  const { awb, id } = await r.asked();
  r.net.fault = async (q, real) => (q.method === 'GET' && q.url.includes('/v1/shipments/') ? answer(500) : real());
  await r.say(id, 'yes');
  assert.deepEqual([r.rows()[0].last_error, r.applied(awb).length], ['NOT_LOOKED', 0]);
  r.net.fault = null;
  await r.say(id, 'no make it wednesday morning');
  assert.equal(r.state(id).state, 'AWAITING_CONFIRM');
  await r.say(id, 'yes');
  await r.retry(5);
  assert.deepEqual(
    r.applied(awb).map((w) => w.body.date),
    ['2026-12-30'],
  );
  await r.close();
});

test('the same after a write that may have landed: it still goes to a person', async () => {
  const r = await faulty();
  const { id } = await r.asked();
  let sent = false;
  r.net.fault = async (q, real) => ((sent ||= q.method === 'POST') ? answer(500) : real());
  await r.say(id, 'yes');
  r.net.fault = null;
  await r.say(id, 'no make it wednesday morning');
  assert.equal(r.state(id).state, 'WITH_OPS');
  await r.close();
});

test('desk: who asked for a person and got no answer is not handed back without a question', async () => {
  const r = await faulty();
  const { id } = await r.start(await r.newNdr());
  await r.say(id, 'agent please');
  await r.press(id, 'takeover');
  assert.equal((await r.press(id, 'handback')).error, 'customer_waits');
  await r.press(id, 'messages', { text: 'Hello, this is Fatima. How can I help?' });
  assert.equal((await r.press(id, 'handback')).ok, true);
  await r.close();
});

test('desk: what the customer has said of the address fills the form, and the next chat that waits is one click away', async () => {
  const r = await faulty();
  const { id } = await r.start(await r.newNdr({ reason_code: 'ADDRESS_ISSUE' }));
  await r.say(id, 'House 12, near SBI bank, Anna Nagar');
  const seen = await r.fatima('GET', `/${id}?reveal=1`);
  assert.match(seen.heard.line1, /12/);
  assert.match(seen.heard.landmark, /SBI/i);
  assert.equal((await r.fatima('GET', `/${id}`)).heard, null, 'not while the details are hidden');
  // Asking for a person does not lose it, and an "ok" books nothing.
  await r.say(id, 'agent please');
  await r.say(id, 'ok');
  assert.match((await r.fatima('GET', `/${id}?reveal=1`)).heard.line1, /12/);
  assert.deepEqual(r.rows(), []);
  await r.press(id, 'takeover');
  await r.press(id, 'messages', { text: 'Hello, this is Fatima.' });
  // Back with the agent, it asks for the part that is missing and not for all of it.
  assert.match((await r.fatima('GET', `/${id}`)).after_handback, /pincode/);
  assert.doesNotMatch((await r.fatima('GET', `/${id}`)).after_handback, /street/);
  const { id: waits } = await r.start(await r.newNdr());
  await r.say(waits, 'agent');
  assert.equal((await r.fatima('GET', `/${id}`)).next, waits);
  await r.close();
});

test('the sandbox makes no test parcels: the visitor hears that the TMS is down, and not "internal error"', async () => {
  const r = await faulty();
  r.ctx.config.ownTmsKey = r.key;
  r.net.fault = async () => answer(500, 'INTERNAL');
  const a = await r.call('POST', '/api/demo/chat', {});
  assert.equal(a.status, 503);
  assert.match(a.json.error, /TMS does not answer/);
  await r.close();
});
