// What keeps the service quick, whole and closed: packed answers, one calculation for all who look, the desk's login and its roles,
// the daily copy of the database, the model's rest, and the time our own answers take.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { brotliDecompressSync } from 'node:zlib';
import { backupIfDue, lastBackup } from '../server/src/backup.ts';
import { openDb } from '../server/src/db.ts';
import { listChats } from '../server/src/desk.ts';
import { ONLY_OURS } from '../server/src/http/server.ts';
import { Latency } from '../server/src/http/latency.ts';
import { computeMetrics } from '../server/src/metrics.ts';
import { GroqIntentModel } from '../server/src/nlu/llm.ts';
import { rig } from './helpers.ts';

const PASSWORD = 'a-password-of-our-own';
type Rig = Awaited<ReturnType<typeof rig>>;
/** What the browser keeps after a login: "desk_login=...". And everything the server said about it. */
async function login(r: Rig, password = PASSWORD, headers = {}) {
  const res = await r.app.inject({ method: 'POST', url: '/api/ops/login', payload: { name: 'Fatima', password }, headers });
  const line = String(res.headers['set-cookie'] ?? '');
  return { line, cookie: line.split(';')[0], json: res.json() };
}

test('a long answer is packed for a browser that can read it, and only for that one', async () => {
  const r = await rig();
  for (let i = 0; i < 6; i++) await r.live(await r.newNdr({ customer_phone: '981111111' + i }));
  const { cookie } = await login(r);
  const get = (headers = {}) => r.app.inject({ url: '/api/ops/conversations', headers: { cookie, ...headers } });
  const plain = await get();
  const packed = await get({ 'accept-encoding': 'gzip, br' });
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(packed.headers['content-encoding'], 'br');
  assert.equal(brotliDecompressSync(packed.rawPayload).toString(), plain.payload);
  assert.ok(packed.rawPayload.length < plain.rawPayload.length / 2);
  // A short one goes out as it is.
  assert.equal((await r.app.inject({ url: '/health', headers: { 'accept-encoding': 'br' } })).headers['content-encoding'], undefined);
  await r.close();
});

test('both addresses tell the browser the same: run only our own scripts', async () => {
  const r = await rig();
  assert.equal((await r.app.inject('/health')).headers['content-security-policy'], ONLY_OURS);
  assert.ok(readFileSync('vercel.json', 'utf8').includes(ONLY_OURS));
  assert.equal((await r.app.inject('/assets/of-an-older-version.js')).statusCode, 404);
  await r.close();
});

test('the login is a cookie that no script can read and no other site can use', async () => {
  const r = await rig();
  const { line, cookie } = await login(r);
  assert.match(line, /HttpOnly; SameSite=Strict/);
  assert.doesNotMatch(line, /Secure/, 'http on the own machine');
  assert.match((await login(r, PASSWORD, { 'x-forwarded-proto': 'https' })).line, /; Secure$/);
  const status = async (headers: Record<string, string>) => (await r.app.inject({ url: '/api/ops/facets', headers })).statusCode;
  assert.equal(await status({}), 401);
  assert.equal(await status({ cookie }), 200);
  assert.equal(await status({ cookie: 'other=1; ' + cookie + '; more=2', 'sec-fetch-site': 'same-origin' }), 200);
  assert.equal(await status({ cookie, 'sec-fetch-site': 'cross-site' }), 401);
  assert.equal(await status({ cookie, 'sec-fetch-site': 'same-site' }), 401);
  const out = await r.app.inject({ method: 'POST', url: '/api/ops/logout', headers: { cookie } });
  assert.match(String(out.headers['set-cookie']), /^desk_login=; .*Max-Age=0/);
  await r.close();
});

test('only a lead changes what the agent may do, once there is a password for leads', async () => {
  const r = await rig({ config: { opsLeadPassword: 'for-leads-only' } });
  await r.live(await r.newNdr());
  const { brand } = r.ctx.db.get<{ brand: string }>('SELECT brand FROM shipments')!;
  const as = async (password: string) => {
    const { cookie } = await login(r, password);
    const save = await r.app.inject({ method: 'PUT', url: '/api/ops/brands/' + brand, headers: { cookie }, payload: { tone: 'formal' } });
    const seen = (await r.app.inject({ url: '/api/ops/brands', headers: { cookie } })).json();
    const list = await r.app.inject({ url: '/api/ops/conversations', headers: { cookie } });
    return { save: save.statusCode, may: seen.may_change, tone: seen.brands[0].config.tone, list: list.statusCode };
  };
  assert.deepEqual(await as(PASSWORD), { save: 403, may: false, tone: 'friendly', list: 200 });
  assert.deepEqual(await as('for-leads-only'), { save: 200, may: true, tone: 'formal', list: 200 });
  assert.equal((await login(r, 'wrong')).line, '');
  // Nobody makes themselves a lead: the role is inside the signature.
  const [, signature] = (await login(r)).cookie.replace('desk_login=', '').split('.');
  const forged = Buffer.from(`Fatima|${Date.now() + 1e6}|lead`).toString('base64url') + '.' + signature;
  assert.equal((await r.app.inject({ url: '/api/ops/brands', headers: { cookie: 'desk_login=' + forged } })).statusCode, 401);
  await r.close();
  // Without that password the desk works as before.
  const plain = await rig();
  const { cookie } = await login(plain);
  assert.equal((await plain.app.inject({ url: '/api/ops/brands', headers: { cookie } })).json().may_change, true);
  await plain.close();
});

/** How many questions the database gets while `work` runs. */
function asked(r: Rig, work: () => unknown): number {
  const { db } = r.ctx;
  const { all, get } = db;
  let n = 0;
  Object.assign(db, { all: (...a: [string]) => (n++, all(...a)), get: (...a: [string]) => (n++, get(...a)) });
  work();
  Object.assign(db, { all, get });
  return n;
}

test('ten people at the desk cost one calculation, and nobody sees an old figure', async () => {
  const r = await rig();
  const { id } = await r.live(await r.newNdr());
  const first = asked(r, () => computeMetrics(r.ctx));
  const second = asked(r, () => computeMetrics(r.ctx));
  assert.ok(second <= 5 && first > second * 4, `${first}, then ${second}`);
  assert.equal(computeMetrics(r.ctx).replied, 0);
  await r.say(id, 'tomorrow evening');
  assert.equal(computeMetrics(r.ctx).replied, 1, 'a write makes it calculate again');
  assert.equal(computeMetrics(r.ctx, { period: 'today' }).contacted, 1);
  r.clock.t += 24 * 3600_000;
  assert.equal(computeMetrics(r.ctx, { period: 'today' }).contacted, 0, 'midnight does too, without a write');
  await r.close();
});

test('the queue asks the database as often for eight chats as for one', async () => {
  const r = await rig();
  const say = ['tomorrow evening', 'hello', 'please connect me to customer care', 'flat 12, MG road, near the temple'];
  const count: number[] = [];
  for (let i = 0; i < 8; i++) {
    const { id } = await r.live(await r.newNdr({ customer_phone: '981111111' + i }));
    if (i < 4) await r.say(id, say[i]);
    count.push(asked(r, () => listChats(r.ctx, {})));
  }
  assert.equal(count.at(-1), count[0], count.join(', '));
  const said = listChats(r.ctx, {}).conversations.map((c) => c.said?.text ?? null);
  assert.equal(said.filter(Boolean).length, 4);
  assert.ok(said.includes('tomorrow evening') && said.includes('hello'), 'each chat has its own words');
  await r.close();
});

test('a copy of the database every day, complete, and never more than three', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ndr-backup-'));
  const dbPath = join(dir, 'ndr.sqlite');
  const db = openDb(dbPath);
  const r = await rig();
  let t = Date.parse('2026-12-28T04:30:00Z');
  const ctx = { ...r.ctx, db, now: () => new Date(t), config: { ...r.ctx.config, dbPath } };
  assert.equal(lastBackup(ctx), null);
  db.run("INSERT INTO optouts VALUES ('t', 'h', '2026-12-28', 0)");
  const path = (await backupIfDue(ctx))!;
  assert.equal(lastBackup(ctx), '2026-12-28T04:30:00.000Z');
  // The row was still in the second file of SQLite when we copied. A plain copy of the first one would have lost it.
  const copy = new DatabaseSync(path, { readOnly: true });
  assert.equal((copy.prepare('SELECT COUNT(*) AS n FROM optouts').get() as { n: number }).n, 1);
  copy.close();
  assert.equal(await backupIfDue(ctx), null, 'not twice a day');
  for (let day = 0; day < 4; day++) {
    t += 24 * 3600_000;
    assert.ok(await backupIfDue(ctx));
  }
  const files = readdirSync(join(dir, 'backups'));
  assert.equal(files.length, 3, files.join(', '));
  assert.ok(!existsSync(path), 'the oldest went first');
  assert.equal(await backupIfDue(r.ctx), null, 'a database in memory has nothing to copy');
  db.close();
  rmSync(dir, { recursive: true });
  await r.close();
});

test('a model that hangs three times rests for a minute; one that only refuses is asked again', async () => {
  const r = await rig(); // catches the log lines
  const input = { maskedText: 'hm', reason: 'X', state: 'AWAITING_REPLY', lastQuestion: '' } as never;
  let calls = 0;
  let answer: () => Response = () => {
    throw new Error('hangs');
  };
  const model = new GroqIntentModel('key', 'model', 1000, (async () => (calls++, answer())) as typeof fetch);
  for (let i = 0; i < 5; i++) assert.equal(await model.extract(input), null);
  assert.equal(calls, 3, 'the fourth customer does not wait for it');
  const { now } = Date;
  Date.now = () => now() + 61_000;
  try {
    answer = () => new Response('', { status: 429 });
    for (let i = 0; i < 5; i++) assert.equal(await model.extract(input), null);
    assert.equal(calls, 8, 'after the minute it is asked again, and a refusal costs no time');
  } finally {
    Date.now = now;
  }
  await r.close();
});

test('the time that 95 of 100 answers stay under shows the slow ones that an average hides', async () => {
  const latency = new Latency();
  for (let i = 0; i < 90; i++) latency.add('desk', 20);
  for (let i = 0; i < 10; i++) latency.add('desk', 12_000);
  assert.deepEqual(latency.report(), { desk: { answers: 100, p50: 20, p95: 12_000 } });
  for (let i = 0; i < 600; i++) latency.add('desk', 30);
  assert.deepEqual(latency.report().desk, { answers: 500, p50: 30, p95: 30 }, 'only the latest count');
  const r = await rig();
  const { token } = await r.live(await r.newNdr());
  await r.call('GET', '/api/chat/' + token);
  const seen = await r.app.inject('/health');
  assert.match(String(seen.headers['x-request-id']), /^[\da-f-]{36}$/);
  assert.equal(computeMetrics(r.ctx).reliability.answer_times.customer.answers, 1);
  assert.ok(!r.logs.join().includes(token));
  await r.close();
});
