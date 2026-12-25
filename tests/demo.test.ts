// The routes that make the pilot easy to try: landing-page chat, test NDR, skipping the wait, the simulated call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers.ts';

async function demoRig(config = {}) {
  const r = await rig({ config: { opsPassword: 'dellivery-demo', ...config } });
  r.ctx.config.ownTmsKey = r.key; // our own sandbox tenant is the fake one
  const token = (await r.call('POST', '/api/ops/login', { name: 'Fatima', password: r.ctx.config.opsPassword })).json.token as string;
  return { ...r, token };
}

test('the landing page opens a chat without a login, a few times a minute', async () => {
  const r = await demoRig();
  assert.deepEqual((await r.call('GET', '/api/demo')).json, { can_create: true, open_console: true });
  const made = await r.call('POST', '/api/demo/chat', { reason_code: 'ADDRESS_ISSUE', language: 'ta' });
  assert.deepEqual(Object.keys(made.json), ['chat_token'], 'a visitor gets their own chat and nothing else');
  const chat = (await r.call('GET', '/api/chat/' + made.json.chat_token)).json;
  assert.equal(chat.language, 'ta');
  assert.match(chat.messages[0].text, /முகவரி/);
  for (let i = 0; i < 3; i++) assert.equal((await r.call('POST', '/api/demo/chat', {})).status, 200);
  assert.equal((await r.call('POST', '/api/demo/chat', {})).status, 429);
  await r.close();
});

test('the public demo lets a visitor in without a password, under the name the browser gives', async () => {
  const r = await demoRig();
  const guest = await r.call('POST', '/api/ops/login', { name: 'Guest 4821' });
  assert.equal(guest.json.user, 'Guest 4821');
  assert.equal((await r.call('GET', '/api/ops/conversations', undefined, guest.json.token)).status, 200);
  assert.equal((await r.call('GET', '/api/ops/conversations')).status, 401, 'the door itself stays');
  await r.close();
});

test('a desk with a password of its own lets nobody in without it, and says so on the landing page', async () => {
  const r = await demoRig({ opsPassword: 'something-private' });
  assert.equal((await r.call('GET', '/api/demo')).json.open_console, false);
  for (const body of [{ name: 'Guest 4821' }, { name: 'Guest 4821', password: '' }, { password: 'dellivery-demo' }]) {
    assert.equal((await r.call('POST', '/api/ops/login', body)).status, 401);
  }
  await r.close();
});

test('skipping the wait sends the one reminder, rings once, then hands over to the desk', async () => {
  const r = await demoRig();
  const made = (await r.call('POST', '/api/ops/test-ndr', { reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'en' }, r.token)).json;
  const skip = () => r.call('POST', `/api/ops/conversations/${made.conversation_id}/skip-wait`, {}, r.token);
  const chat = async () => (await r.call('GET', '/api/chat/' + made.chat_token)).json;
  assert.equal((await chat()).voice_call, null, 'no call before the reminder');
  assert.equal((await skip()).json.did, 'reminder');
  assert.match((await chat()).voice_call, /this is Dellivery, calling/);

  await r.call('POST', `/api/chat/${made.chat_token}/voice`, { event: 'no_answer' }); // what an answered call does: tests/voice.test.ts
  assert.equal((await chat()).voice_call, null, 'it rings once');

  assert.equal((await skip()).json.did, 'handoff');
  assert.equal(r.state(made.conversation_id).state, 'WITH_OPS');
  assert.equal((await skip()).status, 409);
  await r.close();
});

test('only test chats can skip the wait, and only for a logged-in user', async () => {
  const r = await demoRig();
  const live = await r.live(await r.newNdr());
  assert.equal((await r.call('POST', `/api/ops/conversations/${live.id}/skip-wait`, {}, r.token)).status, 409);
  assert.equal((await r.call('POST', `/api/ops/conversations/${live.id}/skip-wait`, {})).status, 401);
  await r.close();
});

test('the desk is offered only dates the TMS will take', async () => {
  const r = await demoRig();
  const live = await r.live(await r.newNdr());
  const { bookable } = (await r.call('GET', '/api/ops/conversations/' + live.id, undefined, r.token)).json;
  assert.deepEqual(
    bookable.map((d: { date: string }) => d.date),
    ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'],
  );
  assert.deepEqual(bookable[0].slots, ['morning', 'afternoon', 'evening']);
  await r.close();
});
