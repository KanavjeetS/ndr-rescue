// TMS client: rate limit, retries with backoff, pagination, and idempotent writes when the TMS misbehaves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from '../server/src/tms/rateLimiter.ts';
import { TmsClient, TmsUnavailable, tmsStats } from '../server/src/tms/client.ts';
import { loadConfig } from '../server/src/config.ts';
import { idempotencyKey } from '../server/src/crypto.ts';
import { istDate, seededRandom, startFakeTms } from '../tools/fake-tms.ts';

function fakeClock(startMs: number) {
  const clock = { t: startMs };
  return {
    clock,
    now: () => clock.t,
    sleep: async (ms: number) => {
      clock.t += ms;
    },
  };
}

test('rate limiter: never more than the cap in any 60 seconds, and background work leaves room', async () => {
  const { now, sleep } = fakeClock(1_000_000);
  const limiter = new RateLimiter(28, 12, now, sleep);
  const times: number[] = [];
  for (let i = 0; i < 150; i++) {
    await limiter.acquire('k', 'interactive', Number.MAX_SAFE_INTEGER);
    times.push(now());
  }
  for (let i = 0; i < times.length; i++) {
    const inWindow = times.filter((t) => t > times[i] - 60_000 && t <= times[i]).length;
    assert.ok(inWindow <= 28, `window ending at call ${i} has ${inWindow} calls`);
  }
  // A full minute later the window is empty: background work stops at its own smaller cap.
  await sleep(61_000);
  for (let i = 0; i < 12; i++) await limiter.acquire('k', 'background', now() + 1);
  await assert.rejects(() => limiter.acquire('k', 'background', now() + 1000));
  await limiter.acquire('k', 'interactive', now() + 1); // interactive still has budget
});

test('rate limiter: one key does not slow another (the tester’s key and ours are separate)', async () => {
  const { now, sleep } = fakeClock(5_000_000);
  const limiter = new RateLimiter(5, 2, now, sleep);
  for (let i = 0; i < 5; i++) await limiter.acquire('a', 'interactive', now() + 1);
  await limiter.acquire('b', 'interactive', now() + 1);
  assert.equal(limiter.used('a'), 5);
  assert.equal(limiter.used('b'), 1);
});

async function clientFor(opts: { chaos?: { errorRate?: number; lostResponseRate?: number }; serverRate?: number; seed?: number }) {
  const c = fakeClock(Date.parse('2026-12-28T04:30:00Z'));
  const fake = await startFakeTms({ now: c.now, random: seededRandom(), chaos: opts.chaos, ratePerMin: opts.serverRate ?? 1_000_000 });
  const key = fake.createTenant('t', opts.seed ?? 0);
  const limiter = new RateLimiter(1_000_000, 1_000_000, c.now, c.sleep);
  const tms = new TmsClient({
    baseUrl: fake.url,
    apiKey: key,
    limiter,
    limiterKey: 't',
    requestTimeoutMs: 5000,
    deadlineMs: 600_000,
    now: c.now,
    sleep: c.sleep,
  });
  return { fake, key, tms, ...c };
}

test('retries 5xx with backoff and succeeds; a 4xx is a real answer and is not retried', async () => {
  const { fake, tms, key } = await clientFor({ chaos: { errorRate: 0.3 }, seed: 3 });
  const awb = fake.tenant(key).order[0];
  const before = { ...tmsStats };
  for (let i = 0; i < 20; i++) assert.equal((await tms.getShipment(awb)).status, 200);
  assert.ok(tmsStats.retries > before.retries, 'expected some retries under 30% errors');
  fake.chaos.errorRate = 0;
  const callsBefore = fake.requests;
  const r = await tms.reattempt(awb, { date: '2026-12-27', slot: 'morning', note: '' }, 'k-sunday'); // a Sunday
  assert.equal(r.status, 422);
  assert.equal(fake.requests - callsBefore, 1, 'a 422 must not be retried');
  await fake.close();
});

test('429: waits for Retry-After, then succeeds', async () => {
  const { fake, tms, key, clock } = await clientFor({ serverRate: 5, seed: 1 });
  const awb = fake.tenant(key).order[0];
  const t0 = clock.t;
  for (let i = 0; i < 7; i++) assert.equal((await tms.getShipment(awb)).status, 200);
  assert.ok(clock.t - t0 >= 59_000, 'the client should have waited out the rate-limit window');
  assert.ok(tmsStats.http429 > 0);
  await fake.close();
});

test('429: somebody else keeps using up the same key; we wait our turn as long as the deadline allows', async () => {
  const { fake, tms, key, clock, sleep } = await clientFor({ serverRate: 3, seed: 1 });
  const awb = fake.tenant(key).order[0];
  const steal = async () => {
    for (let i = 0; i < 3; i++) await fetch(fake.url + '/v1/shipments/' + awb, { headers: { Authorization: 'Bearer ' + key } });
  };
  await steal();
  let minutes = 0;
  // Every time we wake up, the other caller has already taken the new minute: 7 refusals, more than the 6 tries a real error gets.
  const greedy = new TmsClient({
    baseUrl: fake.url,
    apiKey: key,
    requestTimeoutMs: 5000,
    deadlineMs: 600_000,
    now: () => clock.t,
    sleep,
    limiter: new RateLimiter(
      1000,
      1000,
      () => clock.t,
      async (ms) => {
        await sleep(ms);
        if (++minutes < 7) await steal();
      },
    ),
    limiterKey: 'x',
  });
  assert.equal((await greedy.getShipment(awb)).status, 200);
  assert.equal(minutes, 7);
  await steal();
  const t0 = clock.t;
  assert.equal((await tms.getShipment(awb)).status, 200);
  assert.ok(clock.t - t0 <= 75_000, 'one used-up minute fits inside the deadline used for a tester’s key');
  await fake.close();
});

test('429: a Retry-After of an hour does not lock the key for an hour', async () => {
  const c = fakeClock(1_000_000);
  let calls = 0;
  const fetchImpl = (async () =>
    calls++ ? new Response('{"awb":"A"}') : new Response('{}', { status: 429, headers: { 'Retry-After': '3600' } })) as typeof fetch;
  const limiter = new RateLimiter(28, 12, c.now, c.sleep);
  const tms = new TmsClient({
    baseUrl: 'http://tms.test',
    apiKey: 'k',
    limiter,
    limiterKey: 'k',
    requestTimeoutMs: 5000,
    deadlineMs: 75_000,
    now: c.now,
    sleep: c.sleep,
    fetchImpl,
  });
  assert.equal((await tms.getShipment('A')).status, 200);
  assert.ok(c.clock.t - 1_000_000 <= 61_000);
});

test('a burst of 70 chats on one tester’s key: every booking gets its turn within the time that we allow', async () => {
  const c = fakeClock(1_000_000);
  const { tmsRatePerMin, tmsBackgroundPerMin, tmsTesterDeadlineMs } = loadConfig({});
  const limiter = new RateLimiter(tmsRatePerMin, tmsBackgroundPerMin, c.now, c.sleep);
  // All at once, and one after the other through the same 28 calls a minute: this is what the last of them waits.
  for (let i = 0; i < 70; i++) await limiter.acquire('k', 'interactive', 1_000_000 + tmsTesterDeadlineMs);
  assert.ok(c.clock.t > 1_000_000 + 75_000, 'more than a minute and a quarter');
});

test('a parcel that failed twice: we talk about the newest failure, wherever it stands in the list', async () => {
  const c = fakeClock(1_000_000);
  const ndr = (id: string, attempted_at: string, attempt_no: number, awb = 'A') => ({ ndr_id: id, awb, attempted_at, attempt_no });
  const read = async (data: object[]) => {
    const tms = new TmsClient({
      baseUrl: 'http://tms.test',
      apiKey: 'k',
      limiter: new RateLimiter(28, 12, c.now, c.sleep),
      limiterKey: 'k',
      requestTimeoutMs: 5000,
      deadlineMs: 20_000,
      now: c.now,
      sleep: c.sleep,
      fetchImpl: (async () => new Response(JSON.stringify({ data }))) as typeof fetch,
    });
    return (await tms.getNdrByAwb('A'))?.ndr_id;
  };
  const [first, second] = [ndr('N1', '2026-12-24T10:00:00Z', 1), ndr('N2', '2026-12-26T10:00:00Z', 2)];
  assert.equal(await read([first, second]), 'N2');
  assert.equal(await read([second, first]), 'N2');
  assert.equal(await read([ndr('N1', '', 1), ndr('N2', '', 2)]), 'N2', 'without a time the number of the attempt decides');
  assert.equal(await read([ndr('X', '2026-12-27T10:00:00Z', 3, 'B'), first]), 'N1', 'another parcel does not count');
});

test('gives up with TmsUnavailable when the TMS stays down', async () => {
  const { fake, tms, key } = await clientFor({ chaos: { errorRate: 1 }, seed: 1 });
  await assert.rejects(() => tms.getShipment(fake.tenant(key).order[0]), TmsUnavailable);
  await fake.close();
});

test('pagination: follows next_page to the end and sees every NDR once', async () => {
  const { fake, tms } = await clientFor({ chaos: { errorRate: 0.2 }, seed: 173 });
  const seen = new Set<string>();
  let page: number | null = 1;
  let pages = 0;
  while (page !== null) {
    const r = await tms.listNdrPage('open', page);
    r.items.forEach((n) => seen.add(n.awb));
    page = r.nextPage;
    pages++;
  }
  assert.equal(pages, 4); // 173 rows at 50 a page
  assert.equal(seen.size, 173);
  await fake.close();
});

test('idempotency: 200 re-attempts under 30% errors and 20% lost responses leave exactly one booking each', async () => {
  const { fake, tms, key, now } = await clientFor({ chaos: { errorRate: 0.3, lostResponseRate: 0.2 }, seed: 200 });
  const t = fake.tenant(key);
  const date = istDate(now(), 1);
  for (const awb of t.order) {
    const idem = idempotencyKey('tenant', awb, 'reattempt', { date, slot: 'evening' });
    // The outbox retry job re-sends with the same key until it gets an answer. Do the same here.
    for (;;) {
      try {
        const r = await tms.reattempt(awb, { date, slot: 'evening', note: 'test' }, idem);
        assert.equal(r.status, 200);
        break;
      } catch (err) {
        assert.ok(err instanceof TmsUnavailable);
      }
    }
  }
  for (const awb of t.order) {
    const n = t.applied.filter((w) => w.awb === awb && w.action === 'reattempt').length;
    assert.equal(n, 1, `${awb} was booked ${n} times`);
  }
  await fake.close();
});

test('without an idempotency key the same failure mode double-books (why the key matters)', async () => {
  const { fake, key, now } = await clientFor({ seed: 1 });
  const t = fake.tenant(key);
  const awb = t.order[0];
  const send = () =>
    fetch(`${fake.url}/v1/shipments/${awb}/reattempt`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: istDate(now(), 1), slot: 'morning' }),
    });
  await (await send()).text(); // read the body, or the open response keeps the process alive
  await (await send()).text(); // a naive retry after a lost response
  assert.equal(t.applied.filter((w) => w.awb === awb).length, 2);
  await fake.close();
});
