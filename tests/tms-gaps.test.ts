// What a judge found on 25 Dec by looking at us from the side of the TMS: a slow one, a STOP behind a write that hangs, a parcel
// that the desk settled in the TMS itself, rows that cannot be read, a webhook that keeps the sender waiting, and a new key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCtx } from '../server/src/app.ts';
import { pollOnce, registerWebhook } from '../server/src/ingest.ts';
import { reconcileOnce } from '../server/src/reconcile.ts';
import { reminderTick, retryUnknownWrites } from '../server/src/scheduler.ts';
import { describe } from '../web/src/pages/timeline.ts';
import { answer, faulty, lose, type Fault } from './faulty.ts';
import { until } from './helpers.ts';

const WEDNESDAY = '2026-12-30';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- 1. look before you book, also when the TMS is slow ----------------------------------------------------

test('a TMS that takes 2.5 s for an answer: the run that the desk booked there is still seen, and no second one goes out', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked();
  await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
  r.fake.chaos.latencyMs = 2500;
  assert.match((await r.say(id, 'yes'))[0], /already recorded/);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(r.state(id).state, 'WITH_OPS');
  await r.close();
});

test('one 500, one hanging answer or a slow TMS: the booking is still made in the same call', async () => {
  const r = await faulty({ config: { tmsRequestTimeoutMs: 400 } });
  const once = (bad: Fault): Fault => {
    let n = 0;
    return (req, real) => (req.method === 'GET' && n++ === 0 ? bad(req, real) : real());
  };
  const timeout = async () => {
    await wait(20);
    throw new DOMException('too slow', 'TimeoutError');
  };
  for (const [what, fault, latencyMs] of [
    ['a 500', once(async () => answer(500)), 0],
    ['a hanging answer', once(timeout), 0],
    ['slow', null, 250],
  ] as const) {
    const { id, awb } = await r.asked();
    r.net.fault = fault;
    r.fake.chaos.latencyMs = latencyMs;
    assert.match((await r.say(id, 'yes'))[0], /booked/, what);
    r.net.fault = null;
    r.fake.chaos.latencyMs = 0;
    assert.equal(r.applied(awb).length, 1, what);
    assert.deepEqual(r.events(id, 'tms_look_skipped'), [], what);
  }
  await r.close();
});

test('the TMS never answers the look: nothing is sent, nobody hears "booked", and the retry job looks again before it books', async () => {
  const r = await faulty();
  for (const deskBooked of [false, true]) {
    const { id, awb } = await r.asked();
    r.net.fault = (req, real) => (req.method === 'GET' ? Promise.resolve(answer(500)) : real());
    assert.match((await r.say(id, 'yes'))[0], /noted/);
    assert.deepEqual([r.applied(awb).length, r.rows().at(-1)!.status, r.rows().at(-1)!.attempts], [0, 'unknown', 0]);
    const [held] = r.events(id, 'tms_write_held');
    assert.match(describe('tms_write_held', held).text, /nothing was sent/);
    r.net.fault = null;
    if (deskBooked) await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
    await r.retry();
    assert.equal(r.applied(awb).length, 1, 'one run, ours or theirs');
    assert.equal(r.state(id).state, deskBooked ? 'WITH_OPS' : 'RESOLVED');
    if (!deskBooked) assert.match(r.lastOf(id), /booked for tomorrow/);
    const proof = (await r.fatima('GET', '/' + id)).proofs[0];
    assert.deepEqual([proof.yes, proof.keys], [true, [held.idem_key]], 'the yes keeps its write');
  }
  await r.close();
});

// ---- 2. STOP does not wait in the queue ------------------------------------------------------------------------

const optOuts = (r: Awaited<ReturnType<typeof faulty>>) => r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM optouts')!.n;

test('a STOP behind a write that hangs is kept at once; then one reply and one write to the TMS', async () => {
  const r = await faulty();
  // Before the booking is sent, it stops it. A booking that is out already is left to finish, and lands once.
  for (const [hangs, wrote] of [
    ['GET', ['opt-out']],
    ['POST', ['reattempt', 'opt-out']],
  ] as const) {
    const { id, awb } = await r.asked();
    let go = () => {};
    let hanging = false;
    r.net.fault = async (req, real) => {
      if (req.method === hangs && !hanging) {
        hanging = true;
        await new Promise<void>((done) => {
          go = done;
        });
        if (hangs === 'POST') return lose(real);
      }
      return real();
    };
    const before = optOuts(r);
    const yes = r.say(id, 'yes');
    await until(() => hanging);
    const chatter = r.say(id, 'please stop at the gate'); // no opt-out, so nothing is kept for it
    await wait(20);
    assert.equal(optOuts(r), before);
    const stop = r.say(id, 'STOP');
    const again = r.say(id, 'stop');
    await until(() => optOuts(r) === before + 1);
    go();
    assert.deepEqual(await yes, [], 'and from now on nobody hears "booked" either');
    assert.deepEqual(await chatter, []);
    assert.match((await stop).join('|'), /^Okay, you won't get any more delivery messages/);
    assert.deepEqual(await again, []);
    r.net.fault = null;
    await r.retry(5);
    assert.deepEqual(
      r.applied(awb).map((w) => w.action),
      wrote,
    );
    assert.equal(r.state(id).state, 'OPTED_OUT');
    assert.equal(r.events(id, 'opted_out').length, 1);
    assert.equal(r.rows().filter((w) => w.action === 'opt_out').length, optOuts(r), 'one row for each');
  }
  await r.close();
});

test('a restart between a STOP and its turn: silent all along, then the retry job confirms it once and tells the TMS', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'ndr-')), 'stop.sqlite');
  const r = await faulty({ config: { dbPath } });
  const awb = await r.newNdr();
  const { id } = await r.live(awb);
  await r.say(id, 'tomorrow evening');
  let hanging = false;
  r.net.fault = () => {
    hanging = true;
    return new Promise<Response>(() => {});
  }; // the old process never gets any further
  void r.say(id, 'yes');
  await until(() => hanging);
  void r.say(id, 'STOP');
  await until(() => optOuts(r) === 1);

  const after = createCtx(r.ctx.config, { now: () => new Date(r.clock.t), llm: null, sleep: async () => undefined });
  r.clock.t += 60_000;
  await retryUnknownWrites(after);
  assert.deepEqual(
    r.applied(awb).map((w) => w.action),
    ['opt-out'],
    'the booking that was not sent stays unsent',
  );
  assert.equal(r.state(id).state, 'OPTED_OUT');
  assert.match(r.lastOf(id), /won't get any more/);
  const said = after.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE template_key = 'optout_done'")!.n;
  assert.equal(said, 1);
  assert.deepEqual(
    (await r.fatima('GET', '/' + id)).proofs.filter((p: { read_back?: number }) => !p.read_back),
    [],
    'the words are lost, so no other message is shown in their place',
  );
  r.clock.t += 5 * 3600_000;
  await retryUnknownWrites(after);
  assert.deepEqual(await reminderTick(after), { reminders: 0, handoffs: 0 });
  assert.equal(r.applied(awb).length, 1);
  after.db.close();
});

// ---- 3. the reminder looks first -------------------------------------------------------------------------------

test('settled in the TMS while the customer was silent: no reminder, and the chat ends in words the desk understands', async () => {
  const r = await faulty();
  const later = async () => {
    r.clock.t += 2 * 3600_000;
    return reminderTick(r.ctx);
  };
  const cases: [string, (awb: string) => unknown, RegExp][] = [
    ['booked', (awb) => r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' }), /re-attempt booked for Wed morning, 30 Dec/],
    ['returned', (awb) => r.inTms(awb, 'rto', { reason: 'desk' }), /returning to the brand/],
    [
      'delivered',
      (awb) => {
        r.tenant().state.get(awb)!.final = 'DELIVERED';
      },
      /delivered/,
    ],
  ];
  for (const [what, happens, words] of cases) {
    const awb = await r.newNdr();
    const { id } = await r.live(awb);
    await happens(awb);
    assert.deepEqual(await later(), { reminders: 0, handoffs: 0 }, what);
    assert.deepEqual(await later(), { reminders: 0, handoffs: 0 }, 'and it is not passed to the desk either');
    assert.equal(r.state(id).state, 'CLOSED');
    assert.equal(await r.onDesk(id, 'live'), false);
    const [event] = r.events(id, 'settled_in_tms');
    assert.match(describe('settled_in_tms', event).text, words);
    assert.deepEqual(
      r.events(id, 'message_out').map((e) => e.template),
      ['opener_not_reachable'],
    );
    // The customer writes after all: the agent listens, and what the TMS holds still stands.
    assert.equal((await r.say(id, 'tomorrow evening')).length, 1, what);
    const before = r.applied(awb).length;
    await r.say(id, 'yes');
    assert.equal(r.applied(awb).length, before);
    assert.equal(r.state(id).state, 'WITH_OPS');
  }
  await r.close();
});

test('the look before the reminder: no answer and we remind as before; a STOP in the TMS binds us; a word that comes meanwhile counts', async () => {
  const r = await faulty();
  const two = [await r.live(await r.newNdr()), await r.live(await r.newNdr())];
  r.clock.t += 2 * 3600_000;
  r.net.fault = () => Promise.resolve(answer(500));
  r.net.reads = 0;
  assert.deepEqual(await reminderTick(r.ctx), { reminders: 2, handoffs: 0 });
  const tries = r.net.reads;
  assert.ok(tries <= 6, `${tries} tries for one silent TMS, not for each customer again`);
  for (const { id } of two) assert.equal(r.events(id, 'reminder_sent').length, 1);

  r.net.fault = null;
  const c = await r.live(await r.newNdr());
  r.clock.t += 90 * 60_000;
  r.net.fault = async (req, real) => {
    if (req.url.includes('/v1/shipments/')) {
      r.net.fault = null;
      await r.say(c.id, 'hello');
    }
    return real();
  };
  await reminderTick(r.ctx);
  assert.equal(r.events(c.id, 'reminder_sent').length, 0);

  const awb = await r.newNdr();
  const d = await r.live(awb);
  await r.inTms(awb, 'opt-out', {});
  r.clock.t += 90 * 60_000;
  await reminderTick(r.ctx);
  assert.equal(r.events(d.id, 'message_out').length, 1, 'the opener only');
  assert.equal(r.state(d.id).state, 'OPTED_OUT');
  await r.close();
});

// ---- 4. the later check gives every row its turn ------------------------------------------------------------------

test('five shipments that cannot be read do not hide a lost booking behind them', async () => {
  const r = await faulty();
  r.ctx.config.ownTmsKey = r.key;
  const made: { awb: string; id: string }[] = [];
  for (let i = 0; i < 8; i++) {
    const awb = await r.newNdr();
    const { id } = await r.live(awb);
    await r.say(id, 'tomorrow evening');
    await r.say(id, 'yes');
    made.push({ awb, id });
  }
  const gone = made.slice(0, 5).map((c) => c.awb);
  r.tenant().state.get(made[7].awb)!.reattempt = null;
  r.clock.t += 3 * 60_000;
  for (const bad of [answer(404), answer(500)].map((x) => x.status)) {
    r.net.fault = (req, real) => (gone.some((awb) => req.url.endsWith(awb)) ? Promise.resolve(answer(bad)) : real());
    for (let i = 0; i < 10; i++) await reconcileOnce(r.ctx);
    assert.equal(r.state(made[7].id).flag, 'tms_differs', String(bad));
    r.ctx.db.run('UPDATE outbox SET checked = NULL');
    r.ctx.db.run("UPDATE conversations SET flag = ''");
  }
  r.net.fault = null;
  for (let i = 0; i < 2; i++) await reconcileOnce(r.ctx);
  assert.equal(
    r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE checked = 'ok'")!.n,
    7,
    'the others get their turn once they can be read',
  );
  await r.close();
});

// ---- 5. and 6. the webhook -----------------------------------------------------------------------------------------

test('the webhook is answered before the TMS is asked; what fails after that is logged, and the poller brings the parcel', async () => {
  const r = await faulty({ ownTenantSeed: 1 });
  const [awb, second] = [await r.newNdr(), await r.newNdr()];
  const chats = () => r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM conversations')!.n;
  let go = () => {};
  r.net.fault = async (_req, real) => {
    await new Promise<void>((done) => {
      go = done;
    });
    return real();
  };
  assert.deepEqual((await r.call('POST', '/api/tms/webhook', { event: 'ndr.created', data: { awb } })).json, { ok: true });
  assert.equal(chats(), 0, 'the TMS has not answered yet, and we have');
  r.net.fault = null; // the look for a STOP that comes next goes through
  go();
  await until(() => chats() === 1);

  r.net.fault = () => Promise.resolve(answer(500));
  assert.equal((await r.call('POST', '/api/tms/webhook', { data: { awb: second } })).status, 200);
  await until(() => r.logs.some((l) => l.includes('webhook handling failed')));
  r.net.fault = null;
  await pollOnce(r.ctx);
  assert.equal(chats(), 3);
  await r.close();
});

test('a new TMS key on the same database gets its webhook, once, and the key itself is not kept', async () => {
  const r = await faulty({ ownTenantSeed: 1, config: { publicUrl: 'https://desk.example' } });
  await registerWebhook(r.ctx);
  await registerWebhook(r.ctx);
  const key = r.fake.createTenant('new');
  r.ctx.config.ownTmsKey = key;
  await registerWebhook(r.ctx);
  await registerWebhook(r.ctx);
  assert.deepEqual([r.tenant().webhooks.length, r.fake.tenant(key).webhooks.length], [1, 1]);
  assert.ok(!JSON.stringify(r.ctx.db.all('SELECT * FROM kv')).includes(key));
  await r.close();
});
