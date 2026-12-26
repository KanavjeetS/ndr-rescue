// End-to-end flows through the real HTTP routes against the fake TMS: the cases the brief calls out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeLlm, FRIDAY, rig, SATURDAY } from './helpers.ts';
import { reminderTick, retryUnknownWrites } from '../server/src/scheduler.ts';
import { ingestNdr, ownTenantId, pollOnce } from '../server/src/ingest.ts';
import { handleInbound } from '../server/src/agent/engine.ts';
import { allRenderedTemplates } from '../server/src/agent/templates.ts';
import { istDate } from '../tools/fake-tms.ts';

test('templates: all four languages present, and none contains a promise word', () => {
  const all = allRenderedTemplates();
  const keys = new Set(all.map((t) => t.key));
  for (const key of keys) assert.equal(new Set(all.filter((t) => t.key === key).map((t) => t.lang)).size, 4, `${key} is missing a language`);
  for (const t of all) assert.doesNotMatch(t.text, /undefined|null|NaN|\$\{| {2}| [,.?]/, `${t.key}/${t.lang} has a gap`);
  const forbidden = /refund|discount|cash\s?back|coupon|free\b|छूट|रिफंड|डिस्काउंट|मुफ़्त|मुफ्त|தள்ளுபடி|இலவச/i;
  for (const t of all) assert.ok(!forbidden.test(t.text), `${t.key}/${t.lang} contains a promise word`);
});

test('Sunday rule: "tomorrow" on a Saturday is offered as Monday, and booked only after yes', async () => {
  const r = await rig({ startAt: SATURDAY });
  const awb = await r.newNdr();
  const c = await r.start(awb);
  const reply = await r.say(c.id, 'tomorrow morning');
  assert.match(reply[0], /Sunday/);
  assert.match(reply[0], /Monday/);
  assert.equal(r.applied(awb).length, 0, 'nothing is written before the customer confirms');
  await r.say(c.id, 'yes');
  assert.equal(r.tenant().state.get(awb)!.reattempt?.date, istDate(r.clock.t, 2));
  await r.close();
});

test('Sunday rule: "parso" on a Friday is offered as Monday', async () => {
  const r = await rig({ startAt: FRIDAY });
  const awb = await r.newNdr({ language: 'hi', city: 'Delhi' });
  const c = await r.start(awb);
  await r.say(c.id, 'parso shaam ko aa jao');
  await r.say(c.id, 'haan');
  assert.deepEqual(
    r.tenant().state.get(awb)!.reattempt && { date: r.tenant().state.get(awb)!.reattempt!.date, slot: r.tenant().state.get(awb)!.reattempt!.slot },
    { date: istDate(r.clock.t, 3), slot: 'evening' },
  );
  await r.close();
});

test('no double booking: a repeated yes and a second conversation on the same shipment write once', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const a = await r.start(awb);
  await r.say(a.id, 'tomorrow evening');
  await r.say(a.id, 'yes');
  assert.deepEqual(await r.say(a.id, 'yes'), [], 'a second yes after resolution is not answered and not acted on');
  const b = await r.start(awb);
  await r.say(b.id, 'tomorrow evening');
  await r.say(b.id, 'yes');
  assert.equal(r.applied(awb).filter((w) => w.action === 'reattempt').length, 1);
  assert.equal(r.ctx.stats.duplicatesPrevented, 1);
  await r.close();
});

test('TMS down during the write: the customer is told the truth, and the retry job books exactly once', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  r.fake.chaos.errorRate = 1; // every call fails from here
  const reply = await r.say(c.id, 'yes');
  assert.match(reply[0], /noted/i);
  assert.ok(!/booked/i.test(reply[0]), 'must not claim a booking the TMS never confirmed');
  assert.equal(r.applied(awb).length, 0);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  r.fake.chaos.errorRate = 0;
  r.clock.t += 60_000;
  assert.equal(await retryUnknownWrites(r.ctx), 1);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(r.state(c.id).state, 'RESOLVED');
  await r.close();
});

test('every response lost: the read-back finds the write, so it is not sent again', async () => {
  const r = await rig({ chaos: { lostResponseRate: 1 } });
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow morning');
  r.fake.chaos.lostResponseRate = 1;
  const reply = await r.say(c.id, 'yes');
  assert.match(reply[0], /booked/i);
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('STOP wins during a human takeover, and the opted-out customer is never messaged again', async () => {
  const r = await rig();
  const awb = await r.newNdr({ customer_phone: '9811111111' });
  const c = await r.start(awb);
  r.ctx.db.run('UPDATE conversations SET human = 1 WHERE id = ?', c.id);
  assert.deepEqual(await r.say(c.id, 'hello, anyone there'), [], 'the agent is silent while a person has the chat');
  assert.equal((await r.say(c.id, 'STOP')).length, 1);
  assert.equal(r.tenant().state.get(awb)!.opted_out, true);
  assert.deepEqual(await r.say(c.id, 'deliver tomorrow morning'), []);
  await r.close();
});

test('opt-out by phone: a real customer who said STOP gets no opener and no reminder on any later shipment', async () => {
  const r = await rig({ config: { ownTmsKey: 'set-below' } });
  r.ctx.config.ownTmsKey = r.key;
  const tenant = ownTenantId(r.ctx)!;
  const arrive = async () => {
    const ndr = (await r.ctx.tmsFor(tenant).getNdrByAwb(await r.newNdr({ customer_phone: '9811111111' })))!;
    ingestNdr(r.ctx, tenant, ndr);
    return r.ctx.db.get<{ id: string; state: string }>(
      'SELECT c.id, c.state FROM conversations c JOIN shipments s ON s.id = c.shipment_id WHERE s.awb = ?',
      ndr.awb,
    )!;
  };
  await handleInbound(r.ctx, (await arrive()).id, 'STOP');
  const later = await arrive();
  assert.equal(later.state, 'OPTED_OUT');
  r.clock.t += 2 * 3600_000;
  await reminderTick(r.ctx);
  assert.equal(r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND sender = 'agent'", later.id)!.n, 0);
  await r.close();
});

test('opt-out in eval chats: every sandbox test NDR has the same phone, so a STOP covers that shipment only', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  await r.say((await r.start(awb)).id, 'STOP');
  assert.deepEqual((await r.start(awb)).messages, [], 'the same shipment stays silent');
  const next = await r.start(await r.newNdr());
  assert.equal(next.messages.length, 1, 'the next test customer is still answered');
  await r.close();
});

test('PII: the LLM sees masked text only, never an address, and logs carry no phone, pincode or key', async () => {
  const llm = new FakeLlm(() => ({ intent: 'off_topic' }));
  const r = await rig({ llm });
  const awb = await r.newNdr({ customer_name: 'Kavya Sharma', customer_phone: '9167021521' });
  const c = await r.start(awb);
  await r.say(c.id, 'Kavya here, my other number is 9988776655, what do you people even do?');
  assert.equal(llm.seen.length, 1);
  assert.ok(!/\d/.test(llm.seen[0].maskedText), llm.seen[0].maskedText);
  assert.ok(!/kavya/i.test(llm.seen[0].maskedText));
  await r.say(c.id, 'new address: Flat 9, Rose Villa, near City Mall, pincode 411021');
  assert.equal(llm.seen.length, 1, 'an address message must not reach the LLM at all');
  await r.say(c.id, 'yes');
  const everything = r.logs.join('\n') + JSON.stringify(r.ctx.db.all('SELECT data FROM events'));
  for (const secret of ['9167021521', '9988776655', '411021', 'Rose Villa', r.key]) assert.ok(!everything.includes(secret), `leaked: ${secret}`);
  await r.close();
});

test('LLM: used when rules are unsure, an opt-out it hears never reaches the TMS by itself, and its failure degrades to a question', async () => {
  const llm = new FakeLlm((i) =>
    i.maskedText.includes('office')
      ? { intent: 'reschedule', day: 'tomorrow', slot: 'evening' }
      : i.maskedText.includes('leave me')
        ? { intent: 'opt_out' }
        : null,
  );
  const r = await rig({ llm });
  const a = await r.start(await r.newNdr());
  assert.match((await r.say(a.id, 'can u drop it after my office hours next day'))[0], /evening/);
  await r.say(a.id, 'yes');
  assert.equal(r.state(a.id).outcome, 'reattempt');

  const awbB = await r.newNdr();
  const b = await r.start(awbB);
  await r.say(b.id, 'just leave me be, will you?');
  assert.equal(r.state(b.id).state, 'WITH_OPS', 'an opt-out seen only by the model silences us and goes to the desk (tests/optout.test.ts)');
  assert.equal(r.applied(awbB).length, 0);

  const c = await r.start(await r.newNdr());
  assert.equal((await r.say(c.id, 'hmm what now?')).length, 1, 'the model returned nothing; the agent still asks its question');
  await r.close();
});

test('no reply: exactly one reminder, then the ops desk', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr());
  const reminders = () =>
    r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND template_key = 'reminder'", c.id)!.n;
  await reminderTick(r.ctx);
  assert.equal(reminders(), 0, 'too early');
  for (let i = 0; i < 4; i++) {
    r.clock.t += 3601_000;
    await reminderTick(r.ctx);
  }
  assert.equal(reminders(), 1);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  await r.close();
});

test('brand settings: tone, allowed actions and languages change behaviour', async () => {
  const r = await rig();
  const login = await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword });
  await r.call(
    'PUT',
    '/api/ops/brands/Plum',
    { tone: 'formal', allowed_actions: ['reattempt', 'address', 'rto'], languages: ['en'] },
    login.json.token,
  );
  const c = await r.live(await r.newNdr({ brand: 'Plum', reason_code: 'COD_NOT_READY', customer_name: 'Ravi Kumar', language: 'hi', city: 'Delhi' }));
  const opener = (await r.call('GET', '/api/chat/' + c.token)).json.messages[0].text as string;
  assert.ok(opener.startsWith('Hello,'), 'formal tone drops the first name, and English is the only allowed language');
  assert.match((await r.say(c.id, 'ऑनलाइन भुगतान करना है'))[0], /isn't available/);
  await r.close();
});

test('ops console API: login, masked list and detail, takeover, manual action, metrics', async () => {
  const r = await rig({ ownTenantSeed: 120 });
  assert.equal((await r.call('GET', '/api/ops/conversations')).status, 401);
  const token = (await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword })).json.token;
  assert.equal((await r.call('POST', '/api/ops/login', { password: 'wrong' })).status, 401);

  // Polling: 120 seeded NDRs arrive in 3 pages; a second sweep creates nothing new.
  assert.equal((await pollOnce(r.ctx)).created, 120);
  assert.equal((await pollOnce(r.ctx)).created, 0);

  const list = await r.call('GET', '/api/ops/conversations?reason=COD_NOT_READY&sort=risk', undefined, token);
  assert.ok(list.json.total > 0 && list.json.conversations.every((x: any) => x.reason_code === 'COD_NOT_READY'));
  const id = list.json.conversations[0].id;
  const masked = await r.call('GET', `/api/ops/conversations/${id}`, undefined, token);
  assert.match(masked.json.shipment.customer_phone, /^•+\d\d$/);
  const revealed = await r.call('GET', `/api/ops/conversations/${id}?reveal=1`, undefined, token);
  assert.match(revealed.json.shipment.customer_phone, /^\d{10}$/);
  assert.ok(revealed.json.events.some((e: any) => e.type === 'pii_revealed'));

  // Customer chat by token, then takeover and a manual re-attempt from the desk.
  assert.equal(masked.json.conversation.chat_token, undefined, 'the link shows the chat unmasked, so the desk does not get it');
  const chatToken = r.ctx.db.get<{ chat_token: string }>('SELECT chat_token FROM conversations WHERE id = ?', id)!.chat_token;
  assert.equal((await r.call('GET', `/api/chat/${chatToken}`)).json.messages.length, 1);
  await r.call('POST', `/api/ops/conversations/${id}/messages`, { text: 'Hello, this is Fatima from Dellivery.' }, token);
  assert.deepEqual((await r.call('POST', `/api/chat/${chatToken}/messages`, { text: 'ok' })).json.messages, [], 'agent stays quiet during takeover');
  const act = await r.call(
    'POST',
    `/api/ops/conversations/${id}/actions`,
    { action: 'reattempt', date: istDate(r.clock.t, 1), slot: 'evening' },
    token,
  );
  assert.equal(act.json.status, 'applied');
  assert.equal(
    (await r.call('POST', `/api/ops/conversations/${id}/actions`, { action: 'reattempt', date: istDate(r.clock.t, 6), slot: 'evening' }, token))
      .status,
    400,
  );

  const m = (await r.call('GET', '/api/ops/metrics', undefined, token)).json;
  assert.equal(m.contacted, 120);
  assert.equal(m.rescued, 1);
  assert.equal(m.reliability.writes_by_status.applied, 1);
  await r.close();
});

test('eval hooks are invisible unless the flag is on', async () => {
  const r = await rig({ config: { evalHooksEnabled: false } });
  assert.equal((await r.call('POST', '/api/eval/conversations', { awb: 'x', tms_api_key: 'y' })).status, 404);
  assert.equal((await r.call('GET', '/health')).json.eval_hooks, false);
  assert.equal((await r.call('GET', '/health')).json.version, 'local');
  await r.close();
});
