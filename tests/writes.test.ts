// One outcome, one courier: what the write path does when the TMS loses answers, refuses retries, hangs, already holds
// a plan, or comes back too late.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCtx } from '../server/src/app.ts';
import { pollOnce } from '../server/src/ingest.ts';
import { reconcileOnce } from '../server/src/reconcile.ts';
import { retryUnknownWrites } from '../server/src/scheduler.ts';
import { describe } from '../web/src/pages/timeline.ts';
import { answer, faulty, landsUnheard, lose, never, type Fault } from './faulty.ts';

const TOMORROW = '2026-12-29';

// ---- a lost answer, then a refusal ---------------------------------------------------------------------

test('the first send lands, its answer is lost, the retry is refused: still one booking, and the customer is told the truth', async () => {
  const r = await faulty();
  for (const code of [401, 403, 404, 408, 409]) {
    const c = await r.asked();
    let n = 0;
    r.net.fault = (req, real) => (req.method !== 'POST' ? real() : n++ === 0 ? lose(real) : Promise.resolve(answer(code)));
    assert.match((await r.say(c.id, 'yes'))[0], /booked/, `HTTP ${code}`);
    r.net.fault = null;
    await r.say(c.id, 'yes');
    await r.retry();
    assert.equal(r.applied(c.awb).length, 1, `HTTP ${code}`);
  }
  await r.close();
});

test('refused after a lost answer and the shipment settles nothing: the row keeps its key, so the next yes books once', async () => {
  const r = await faulty();
  // The read-back shows no booking: the first try may still be under way. Or the read-back is refused as well.
  for (const readToo of [false, true])
    for (const next of ['yes', 'retry job']) {
      const c = await r.asked();
      let n = 0;
      let late = async () => {};
      r.net.fault = (req, real) => {
        if (req.method !== 'POST') return readToo && n ? Promise.resolve(answer(401)) : real();
        if (n++ > 0) return Promise.resolve(answer(409, 'IN_PROGRESS'));
        late = async () => void (await (await real()).text());
        return Promise.reject(new TypeError('fetch failed'));
      };
      assert.match((await r.say(c.id, 'yes'))[0], /noted/);
      assert.equal(r.rows().at(-1)!.status, 'unknown');
      await late(); // and now it lands
      r.net.fault = null;
      if (next === 'yes') await r.say(c.id, 'yes');
      else await r.retry();
      assert.equal(r.applied(c.awb).length, 1);
      assert.equal(r.state(c.id).state, 'RESOLVED');
    }
  assert.equal(r.rows().length, 4, 'one row, one key, for each booking');
  await r.close();
});

test('a clean refusal is final, and a later yes is a new write', async () => {
  const r = await faulty();
  const c = await r.asked();
  r.net.fault = (req, real) => (req.method === 'POST' ? Promise.resolve(answer(403)) : real());
  assert.match((await r.say(c.id, 'yes'))[0], /couldn't save that/);
  r.net.fault = null;
  await r.say(c.id, 'yes');
  assert.deepEqual(
    r.rows().map((w) => w.status),
    ['rejected', 'applied'],
  );
  assert.equal(r.applied(c.awb).length, 1);
  await r.close();
});

test('refused for what it asks: the customer hears it, in the same turn or when the retry job finds out', async () => {
  const r = await faulty();
  const home = 'Flat 9, Rose Villa, near City Mall, 411099'; // a pincode that the fake does not serve
  for (const inTheSameTurn of [true, false]) {
    const c = await r.start(await r.newNdr({ reason_code: 'ADDRESS_ISSUE' }));
    r.net.fault = () => Promise.resolve(answer(500)); // so the check of the pincode gets no answer
    await r.say(c.id, `${home}. And please come tomorrow evening`);
    let n = 0;
    if (inTheSameTurn)
      r.net.fault = (req, real) => ((req.method === 'POST' && n++ === 0) || req.url.includes('pincodes') ? Promise.resolve(answer(500)) : real());
    const reply = await r.say(c.id, 'yes');
    r.net.fault = null;
    if (!inTheSameTurn) {
      assert.match(reply[0], /noted/);
      await r.retry();
    }
    assert.match(r.lastOf(c.id), /411099/);
    assert.equal(r.state(c.id).state, 'COLLECTING');
    assert.match((await r.say(c.id, '411001'))[0], /411001.*tomorrow .*evening/, 'the time they named still stands');
  }
  await r.close();
});

test('a 200 that is not the answer of the TMS: nobody hears "booked" until the TMS shows it', async () => {
  const r = await faulty();
  for (const body of ['<html>One moment please</html>', '', '{}']) {
    const c = await r.asked();
    r.net.fault = (req, real) => (req.method === 'POST' ? Promise.resolve(new Response(body, { status: 200 })) : real());
    assert.match((await r.say(c.id, 'yes'))[0], /noted/, body);
    assert.equal(r.rows().at(-1)!.status, 'unknown');
    r.net.fault = null;
    await r.retry();
    assert.match(r.lastOf(c.id), /booked for tomorrow/);
    assert.equal(r.applied(c.awb).length, 1);
  }
  assert.equal(new Set(r.rows().map((w) => w.idem_key)).size, 3, 'one key for each booking');
  await r.close();
});

// ---- look before you book ------------------------------------------------------------------------------

test('the TMS holds the same booking already: nothing is sent and the customer hears that it is booked', async () => {
  const r = await faulty();
  const c = await r.asked();
  await r.inTms(c.awb, 'reattempt', { date: TOMORROW, slot: 'evening' });
  assert.match((await r.say(c.id, 'yes'))[0], /booked for tomorrow/);
  assert.equal(r.applied(c.awb).length, 1);
  assert.equal(r.events(c.id, 'tms_write_skipped_duplicate')[0].found_in, 'tms');
  await r.say(c.id, 'make it the morning');
  assert.equal(r.state(c.id).flag, 'wrote_again', 'a change goes to the desk, as after a booking of our own');
  await r.close();
});

test('the TMS holds another plan, or the parcel is done: nothing is sent and the desk gets the chat', async () => {
  const r = await faulty();
  const cases: [string, (awb: string) => unknown, string][] = [
    ['another slot', (awb) => r.inTms(awb, 'reattempt', { date: '2026-12-30', slot: 'morning' }), 'reattempt'],
    ['a return', (awb) => r.inTms(awb, 'rto', { reason: 'desk' }), 'rto'],
    [
      'delivered',
      (awb) => {
        r.tenant().state.get(awb)!.final = 'DELIVERED';
      },
      'DELIVERED',
    ],
  ];
  for (const [what, happens, recorded] of cases) {
    const c = await r.asked();
    await happens(c.awb);
    const before = r.applied(c.awb).length;
    assert.match((await r.say(c.id, 'yes'))[0], /already recorded/, what);
    assert.equal(r.applied(c.awb).length, before, what);
    assert.equal(r.state(c.id).state, 'WITH_OPS');
    assert.equal(r.events(c.id, 'tms_write_blocked')[0].recorded, recorded);
    await r.retry(60);
    assert.equal(r.applied(c.awb).length, before, 'and the retry job leaves it alone');
  }
  const back = await r.asked('I did not order this, return it', { reason_code: 'CUSTOMER_REFUSED' });
  await r.inTms(back.awb, 'reattempt', { date: TOMORROW, slot: 'evening' });
  await r.say(back.id, 'yes');
  assert.deepEqual(
    r.applied(back.awb).map((w) => w.action),
    ['reattempt'],
    'a return does not undo what the desk has booked',
  );
  await r.close();
});

test('a run that is over is the one that failed: it does not stand in the way of the next', async () => {
  const r = await faulty();
  const c = await r.asked();
  Object.assign(r.tenant().state.get(c.awb)!, { reattempt: { date: '2026-12-26', slot: 'evening', note: '' } });
  await r.say(c.id, 'yes');
  assert.equal(r.tenant().state.get(c.awb)!.reattempt!.date, TOMORROW);
  await r.close();
});

test('no calls left to look, or the TMS will not show the shipment: the TMS is well, so the booking goes out and the timeline says so', async () => {
  const r = await faulty();
  const a = await r.asked();
  r.noTurn();
  await r.say(a.id, 'yes');
  assert.equal(r.net.reads, 0);
  assert.equal(r.applied(a.awb).length, 1);
  assert.deepEqual(r.events(a.id, 'tms_look_skipped'), [{ action: 'reattempt', reason: 'no_call_budget' }]);

  const b = await r.asked();
  r.net.fault = (req, real) => (req.method === 'GET' ? Promise.resolve(answer(403)) : real());
  await r.say(b.id, 'yes');
  assert.equal(r.applied(b.awb).length, 1);
  assert.deepEqual(r.events(b.id, 'tms_look_skipped'), [{ action: 'reattempt', reason: 'refused' }]);
  r.net.fault = null;
  r.net.reads = 0;
  await r.desk(b.id, r.book('2026-12-30', 'morning'));
  assert.equal(r.net.reads, 1, 'the desk is told what the TMS holds, and one look is enough for that');
  await r.close();
});

test('a STOP in the other chat while we look: the booking is not sent', async () => {
  const r = await faulty();
  const [awb, other] = [await r.newNdr(), await r.newNdr()];
  const [a, b] = [await r.live(awb), await r.live(other)];
  await r.say(a.id, 'tomorrow evening');
  r.net.fault = async (req, real) => {
    if (req.method === 'GET') {
      r.net.fault = null;
      await r.say(b.id, 'STOP');
    }
    return real();
  };
  assert.deepEqual(await r.say(a.id, 'yes'), []);
  assert.equal(r.applied(awb).length, 0);
  await r.close();
});

// ---- what the timeline and the desk see ----------------------------------------------------------------

test('the timeline shows every call that a write took, and what went wrong with it', async () => {
  const r = await faulty();
  const c = await r.asked();
  const bad: Fault[] = [
    async () => answer(500),
    async (_, real) => {
      await (await real()).text();
      throw new TypeError('fetch failed');
    },
    async () => {
      throw new DOMException('too slow', 'TimeoutError');
    },
    async () => answer(429, 'RATE_LIMITED', { 'Retry-After': '0.05' }),
  ];
  r.net.fault = (req, real) => (req.method === 'POST' && bad.length ? bad.shift()!(req, real) : real());
  await r.say(c.id, 'yes');
  const result = r.events(c.id, 'tms_write_result')[0];
  assert.equal(result.tries, 5);
  assert.deepEqual(result.failures, ['HTTP 500', 'connection lost', 'timeout', 'HTTP 429']);
  assert.equal(r.rows()[0].attempts, 5);
  assert.equal(r.applied(c.awb).length, 1);
  const easy = await r.asked();
  await r.say(easy.id, 'yes');
  const { tries, failures } = r.events(easy.id, 'tms_write_result')[0];
  assert.deepEqual({ tries, failures }, { tries: 1, failures: [] });
  await r.close();
});

test('no try was answered and the shipment shows the booking: the timeline says that we looked, not that a try was confirmed', async () => {
  const r = await faulty();
  const c = await r.asked();
  r.net.fault = (req, real) => (req.method === 'POST' ? lose(real) : real());
  assert.match((await r.say(c.id, 'yes'))[0], /booked/);
  const event = r.events(c.id, 'tms_write_result')[0];
  assert.match(
    describe('tms_write_result', event).text,
    /^No clear answer in 6 tries \(HTTP 500, .*\), so we looked at the shipment: the TMS has it$/,
  );
  await r.close();
});

test('two runs ahead go on the list, whoever booked them: the TMS cannot cancel, so somebody has to call the courier', async () => {
  const r = await faulty();
  r.ctx.config.ownTmsKey = r.key;
  const awb = await r.newNdr();
  const c = await r.live(awb);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'yes');
  await r.desk(c.id, r.book('2026-12-30', 'morning'));
  r.clock.t += 3 * 60_000;
  assert.equal(r.state(c.id).flag, 'tms_differs', 'the answer to the second booking already shows both');
  await reconcileOnce(r.ctx);
  await r.desk(c.id, r.book('2026-12-30', 'evening'));
  r.tenant().state.get(awb)!.timeline.push({ at: '', event: 'REATTEMPT_SCHEDULED' }); // somebody else's
  r.net.fault = (req, real) => (req.method === 'POST' ? Promise.resolve(answer(422)) : real());
  await r.desk(c.id, { action: 'rto' }); // refused: it changes nothing, so it must not hide the extra run
  r.net.fault = null;
  r.clock.t += 3 * 60_000;
  assert.deepEqual(await reconcileOnce(r.ctx), { checked: 1, differ: 1 });
  assert.deepEqual(r.events(c.id, 'tms_checked').at(-1), { action: 'reattempt', result: 'differs', why: 'bookings', bookings: 4, expected: 3 });
  assert.equal(r.state(c.id).flag, 'tms_differs');
  assert.equal((await reconcileOnce(r.ctx)).checked, 0);
  await r.close();
});

test('a booking from before the last failed delivery is history, not a second run', async () => {
  const r = await faulty();
  r.ctx.config.ownTmsKey = r.key;
  const awb = await r.newNdr();
  r.tenant().state.get(awb)!.timeline.push({ at: '', event: 'REATTEMPT_SCHEDULED' }, { at: '', event: 'DELIVERY_FAILED' });
  const c = await r.live(awb);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'yes');
  r.clock.t += 3 * 60_000;
  assert.deepEqual(await reconcileOnce(r.ctx), { checked: 1, differ: 0 });
  await r.close();
});

// ---- too late, or too slow -----------------------------------------------------------------------------

test('the TMS comes back after the slot: nothing is booked, nobody is told that it is, and the desk gets the chat', async () => {
  const r = await faulty();
  const c = await r.asked('today morning'); // 10:00; the slot ends at 12:00
  r.net.fault = () => Promise.resolve(answer(500));
  await r.say(c.id, 'yes');
  await r.retry(150);
  assert.equal(r.rows()[0].status, 'unknown', 'while the TMS cannot be read we do not know whether it landed');
  r.net.fault = null;
  await r.retry(30);
  assert.equal(r.applied(c.awb).length, 0);
  assert.deepEqual([r.rows()[0].status, r.rows()[0].last_error], ['rejected', 'SLOT_PASSED']);
  assert.equal(r.events(c.id, 'handoff_to_ops').at(-1).reason, 'slot_passed_before_write');
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  assert.match(r.lastOf(c.id), /couldn't save that/);
  // The chat is not stuck: a yes now gets the next day it can have.
  assert.match((await r.say(c.id, 'yes'))[0], /tomorrow .*morning/);
  await r.say(c.id, 'yes');
  assert.deepEqual(
    r.applied(c.awb).map((w) => w.body.date),
    [TOMORROW],
  );
  await r.close();
});

test('a retry is refused while a person has the chat: the desk sees it, and the agent stays silent', async () => {
  const r = await faulty();
  const c = await r.asked();
  r.net.fault = () => Promise.resolve(answer(500));
  const noted = (await r.say(c.id, 'yes'))[0];
  const token = (await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword })).json.token;
  await r.call('POST', `/api/ops/conversations/${c.id}/takeover`, {}, token);
  assert.equal(r.events(c.id, 'human_takeover').length, 1);
  r.net.fault = (req, real) => (req.method === 'POST' ? Promise.resolve(answer(422, 'BAD_DATE')) : real());
  await r.retry();
  assert.equal(r.lastOf(c.id), noted);
  assert.equal(r.events(c.id, 'handoff_to_ops').at(-1).reason, 'write_rejected');
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  await r.close();
});

test('it had landed all along, but we learn it after the slot: recorded, and no late "it is booked"', async () => {
  const r = await faulty();
  const c = await r.asked('today morning');
  r.net.fault = landsUnheard();
  const noted = (await r.say(c.id, 'yes'))[0];
  r.net.fault = null;
  await r.retry(150);
  assert.equal(r.rows()[0].status, 'applied');
  assert.equal(r.applied(c.awb).length, 1);
  assert.equal(r.lastOf(c.id), noted);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  await r.close();
});

test('the TMS hangs: a message is answered in the time one message has, however many calls it needs', async () => {
  const r = await faulty({ config: { tmsDeadlineMs: 2000, tmsRequestTimeoutMs: 700 } });
  const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE' });
  const { id } = await r.start(awb);
  r.fake.chaos.latencyMs = 4000;
  for (const [text, reply] of [
    ['12, Rose Villa, MG Road, near City Mall, 560001. And come tomorrow evening', /Is that right\?/],
    ['yes', /noted/],
  ] as const) {
    const t0 = Date.now();
    assert.match((await r.say(id, text))[0], reply);
    assert.ok(Date.now() - t0 < 2800, `${Date.now() - t0} ms`);
  }
  assert.equal(r.rows()[0].status, 'unknown');
  r.fake.chaos.latencyMs = 0;
  await r.retry();
  assert.deepEqual(
    r.applied(awb).map((w) => w.action),
    ['address', 'reattempt'],
  );
  await r.close();
});

test('the TMS hangs when a chat is opened: the caller gets an error in the time of one message, not after minutes', async () => {
  const r = await faulty({ config: { tmsDeadlineMs: 1000, tmsRequestTimeoutMs: 700, tmsTesterDeadlineMs: 6000 } });
  const awb = await r.newNdr();
  r.fake.chaos.latencyMs = 4000;
  const t0 = Date.now();
  assert.equal((await r.call('POST', '/api/eval/conversations', { awb, tms_api_key: r.key })).status, 502);
  assert.ok(Date.now() - t0 < 2500, `${Date.now() - t0} ms`);
  await r.close();
});

test('opening a chat: a 200 without JSON is asked again, and is never read as "there is no such parcel"', async () => {
  const r = await faulty();
  const awb = await r.newNdr();
  const page = async () => new Response('<html>One moment please</html>', { status: 200 });
  r.net.fault = () => {
    r.net.fault = null;
    return page();
  };
  assert.ok((await r.start(awb)).id);
  r.net.fault = page;
  assert.equal((await r.call('POST', '/api/eval/conversations', { awb: await r.newNdr(), tms_api_key: r.key })).status, 502);
  await r.close();
});

test('polling: an empty record is left out, odd fields are read as missing, and all the others get their chat', async () => {
  const r = await faulty({ ownTenantSeed: 120 });
  r.net.fault = async (req, real) => {
    const res = await real();
    if (!req.url.includes('&page=2')) return res;
    const page = (await res.json()) as { data: Record<string, unknown>[] };
    page.data[0] = null as never;
    page.data[1].cod_amount = 'abc'; // read as 0
    page.data[2].customer = { ...(page.data[2].customer as object), preferred_language: { toString: 1 } }; // read as not known
    return new Response(JSON.stringify(page));
  };
  await pollOnce(r.ctx);
  const count = (table: string) => r.ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
  assert.deepEqual([count('shipments'), count('conversations')], [119, 119]);
  await r.close();
});

test('polling: a page that is gone (4xx) sends the sweep back to page 1', async () => {
  const r = await faulty({ ownTenantSeed: 120 });
  await pollOnce(r.ctx, 2);
  r.net.fault = (req, real) => (/&page=[3-9]/.test(req.url) ? Promise.resolve(answer(422)) : real());
  assert.equal((await pollOnce(r.ctx)).pages, 0);
  assert.equal((await pollOnce(r.ctx, 1)).pages, 1, 'and it goes on from there');
  await r.close();
});

// ---- a restart in the middle ---------------------------------------------------------------------------

test('an address and the booking read back with it, cut off by a restart at any point: each is written once', async () => {
  const isBooking = (url: string) => url.endsWith('/reattempt');
  // Where the retry job of the first process is when it dies. `never` answers never: the process is gone.
  const cuts: [string, Fault | null][] = [
    ['before it starts', null],
    ['the address is sent', (req, real) => (req.url.endsWith('/address') ? never() : real())],
    ['the address is in, no answer', async (req, real) => (req.url.endsWith('/address') ? (await lose(real), never()) : real())],
    ['the address is in, looking for a plan', (req, real) => (req.method === 'GET' ? never() : real())],
    ['the booking is sent', (req, real) => (isBooking(req.url) ? never() : real())],
    ['the booking is in, no answer', async (req, real) => (isBooking(req.url) ? (await lose(real), never()) : real())],
  ];
  for (const [when, cut] of cuts) {
    const r = await faulty({ config: { dbPath: join(mkdtempSync(join(tmpdir(), 'ndr-')), 'app.sqlite') } });
    const c = await r.asked('12, Rose Villa, MG Road, near City Mall, 560001. And please deliver tomorrow evening', {
      reason_code: 'ADDRESS_ISSUE',
      pincode: '560002',
    });
    r.net.fault = () => Promise.resolve(answer(500));
    await r.say(c.id, 'yes');
    if (cut) {
      r.net.fault = cut;
      void r.retry();
      await new Promise((done) => setTimeout(done, 300));
    }
    // A new process on the same database file.
    const second = createCtx(r.ctx.config, { now: () => new Date(r.clock.t), llm: null, sleep: async () => undefined });
    for (let i = 0; i < 4; i++) {
      r.clock.t += 5 * 60_000;
      await retryUnknownWrites(second);
    }
    assert.deepEqual(
      r.applied(c.awb).map((w) => w.action),
      ['address', 'reattempt'],
      when,
    );
    assert.deepEqual([r.state(c.id).state, r.state(c.id).flag], ['RESOLVED', ''], `${when}: nothing is left for the desk`);
    assert.match(r.lastOf(c.id), /booked for tomorrow/, when);
    const said = second.db.all<{ text: string }>("SELECT text FROM messages WHERE template_key LIKE 'done_%'").map((m) => m.text);
    for (const news of [/address is updated/, /booked for tomorrow/])
      assert.equal(said.filter((text) => news.test(text)).length, 1, `${when}: the customer hears each once`);
    await r.close();
  }
});
