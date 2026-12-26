// The stand-in TMS of the public demo: offered only while the sandbox fails, taken only when asked for, labelled everywhere,
// and never in the way of a real parcel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers.ts';
import { createCtx } from '../server/src/app.ts';
import { buildServer } from '../server/src/http/server.ts';
import { DEFAULT_OPS_PASSWORD } from '../server/src/config.ts';
import { upsertTenant } from '../server/src/agent/store.ts';
import { handleInbound } from '../server/src/agent/engine.ts';

async function demo() {
  const r = await rig({ ownTenantSeed: 1, config: { opsPassword: DEFAULT_OPS_PASSWORD } });
  const ask = (body: object) => r.call('POST', '/api/demo/chat', { reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'en', ...body });
  const chat = async (token: string) => (await r.call('GET', `/api/chat/${token}`)).json;
  const idOf = (token: string) => r.ctx.db.get<{ id: string }>('SELECT id FROM conversations WHERE chat_token = ?', token)!.id;
  const standIns = () => r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM tenants WHERE stand_in_url IS NOT NULL')!.n;
  return { ...r, ask, chat, idOf, standIns };
}

test('while the sandbox works nobody gets the stand-in, not even by asking', async () => {
  const r = await demo();
  const { json } = await r.ask({ stand_in: true });
  assert.equal((await r.chat(json.chat_token)).stand_in, false);
  assert.equal(r.standIns(), 0);
  await r.close();
});

test('while it fails, a visitor who asks for the stand-in can book to the end, and both screens say what it is', async () => {
  const r = await demo();
  r.fake.chaos.errorRate = 1;
  const plain = await r.ask({});
  assert.equal(plain.status >= 500, true);
  assert.ok(plain.json.failing_since);
  assert.equal(r.standIns(), 0, 'not without being asked');

  const { status, json } = await r.ask({ stand_in: true });
  assert.equal(status, 200);
  const id = r.idOf(json.chat_token);
  await handleInbound(r.ctx, id, 'tomorrow evening');
  await handleInbound(r.ctx, id, 'yes');
  const chat = await r.chat(json.chat_token);
  assert.deepEqual([chat.state, chat.stand_in], ['RESOLVED', true]);
  assert.equal(r.tenant().applied.length, 0, 'nothing of it reaches the real TMS');

  const login = await r.call('POST', '/api/ops/login', { guest: true, user: 'Guest 1234' });
  const view = await r.call('GET', `/api/ops/conversations/${id}`, undefined, login.json.token);
  assert.equal(view.json.stand_in, true);

  // The notice stays: a chat on the stand-in does not show that the sandbox is back.
  assert.ok((await r.call('GET', '/api/demo')).json.failing_since);
  r.fake.chaos.errorRate = 0;
  const real = await r.ask({});
  assert.equal((await r.chat(real.json.chat_token)).stand_in, false);
  assert.equal((await r.call('GET', '/api/demo')).json.failing_since, undefined);
  await r.close();
});

test('a chat on the stand-in of an earlier process gets a clear no, nothing is claimed, and a person looks', async () => {
  const r = await demo();
  r.fake.chaos.errorRate = 1;
  await r.ask({});
  const { json } = await r.ask({ stand_in: true });
  const id = r.idOf(json.chat_token);
  await handleInbound(r.ctx, id, 'tomorrow evening');
  // The server restarts: the database stays, what the stand-in held does not.
  const restarted = createCtx(r.ctx.config, { db: r.ctx.db, now: r.ctx.now, llm: null, sleep: async () => undefined });
  await handleInbound(restarted, id, 'yes');
  const chat = await r.chat(json.chat_token);
  assert.equal(chat.state, 'WITH_OPS');
  assert.doesNotMatch(chat.messages.at(-1).text, /booked/);
  assert.equal(r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE status IN ('pending', 'unknown')")!.n, 0);
  await r.close();
});

test('a restart does not forget the outage, and the sandbox is still asked first', async () => {
  const r = await demo();
  r.fake.chaos.errorRate = 1;
  await r.ask({});
  const since = (await r.call('GET', '/api/demo')).json.failing_since;
  const again = createCtx(r.ctx.config, { db: r.ctx.db, now: r.ctx.now, llm: null, sleep: async () => undefined });
  const app = await buildServer(again);
  const demoOf = async () => (await app.inject({ url: '/api/demo' })).json().failing_since;
  assert.equal(await demoOf(), since);
  r.fake.chaos.errorRate = 0;
  const { chat_token } = (await app.inject({ method: 'POST', url: '/api/demo/chat', payload: { stand_in: true } })).json();
  assert.equal((await r.chat(chat_token)).stand_in, false, 'it is back, so the visitor gets the real one');
  assert.equal(await demoOf(), undefined);
  await app.close();
  await r.close();
});

test('the desk can fill itself on the stand-in too', async () => {
  const r = await demo();
  r.fake.chaos.errorRate = 1;
  await r.ask({});
  const { token } = (await r.call('POST', '/api/ops/login', { guest: true, user: 'Guest 1234' })).json;
  const { status, json } = await r.call('POST', '/api/ops/simulate', { count: 1, stand_in: true }, token);
  assert.deepEqual([status, json.started, r.standIns()], [200, 1, 1]);
  await r.close();
});

test('the key of the stand-in is never our own key', async () => {
  const r = await demo();
  r.fake.chaos.errorRate = 1;
  await r.ask({});
  await r.ask({ stand_in: true });
  const own = upsertTenant(r.ctx, r.key, true);
  assert.equal(r.ctx.db.get<{ u: string | null }>('SELECT stand_in_url AS u FROM tenants WHERE id = ?', own)!.u, null);
  await r.close();
});
