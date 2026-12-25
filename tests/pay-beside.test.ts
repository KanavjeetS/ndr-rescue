// "Yes, and I will pay online": a payment wish beside a booking or an address. Both are written, each after its own yes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rig } from './helpers.ts';
import { proofsOf } from '../server/src/desk.ts';
import { reminderTick } from '../server/src/scheduler.ts';

const ADDRESS = '12, Rose Villa, MG Road, near City Mall, 560001';

async function chat(says: string[], language = 'en', reason_code = 'CUSTOMER_UNAVAILABLE') {
  const r = await rig();
  const awb = await r.newNdr({ language, reason_code, payment_mode: 'COD', cod_amount: 1499 });
  const { id } = await r.start(awb);
  let last = '';
  for (const text of says) last = (await r.say(id, text)).join(' | ');
  const events = r.ctx.db.all<{ type: string }>('SELECT type FROM events WHERE conversation_id = ? ORDER BY id', id).map((e) => e.type);
  const conv = r.ctx.db.get<{ state: string; outcome: string; flag: string }>('SELECT state, outcome, flag FROM conversations WHERE id = ?', id)!;
  const writes = r.applied(awb).map((w) => w.action);
  return { r, id, last, writes, events, ...conv };
}
const messagesOf = (c: Awaited<ReturnType<typeof chat>>) =>
  c.r.ctx.db.all<{ id: number; template_key: string; text: string }>(
    'SELECT id, template_key, text FROM messages WHERE conversation_id = ? ORDER BY id',
    c.id,
  );
const eventsOf = (c: Awaited<ReturnType<typeof chat>>) =>
  c.r.ctx.db
    .all<{ type: string; data: string }>('SELECT type, data FROM events WHERE conversation_id = ? ORDER BY id', c.id)
    .map((e) => ({ type: e.type, data: JSON.parse(e.data) }));
const run = async (...a: Parameters<typeof chat>) => {
  const c = await chat(...a);
  await c.r.close();
  return c;
};

test('yes to a booking with a payment wish: the booking is saved at once, the switch is read back after it', async () => {
  for (const [lang, when, yes, ok] of [
    ['en', 'tomorrow evening', 'Yes, and I will pay online', 'yes'],
    ['hinglish', 'kal shaam', 'haan, online pay kar dunga', 'haan'],
    ['hi', 'कल शाम', 'हाँ, और ऑनलाइन पेमेंट कर दूँगा', 'हाँ'],
    ['ta', 'நாளை மாலை', 'ஆமா, ஆன்லைன்ல பே பண்றேன்', 'ஆமா'],
  ]) {
    const first = await run([when, yes], lang);
    assert.deepEqual(first.writes, ['reattempt'], yes);
    assert.equal(first.last.split('1,499').length - 1, 1, 'the amount is named for the switch, not as cash to keep ready');
    const c = await run([when, yes, ok], lang);
    assert.deepEqual([c.writes, c.state, c.outcome], [['reattempt', 'payment-mode'], 'RESOLVED', 'reattempt'], yes);
  }
});

test('yes to an address with a payment wish, or the wish while the address is open: both are saved', async () => {
  for (const says of [
    [ADDRESS, 'Yes, and I will pay online', 'yes'],
    [ADDRESS, 'I want to pay online', 'yes', 'yes'],
    [ADDRESS.slice(0, -8), 'I want to pay online', '560001', 'yes', 'yes'],
    [`New address: ${ADDRESS}. Make it prepaid`, 'yes', 'yes'],
  ]) {
    assert.deepEqual((await run(says, 'en', 'ADDRESS_ISSUE')).writes, ['address', 'payment-mode'], says.join(' / '));
  }
  assert.deepEqual((await run([`${ADDRESS}. Make it prepaid, come tomorrow evening`, 'yes', 'yes'], 'en', 'ADDRESS_ISSUE')).writes, [
    'address',
    'reattempt',
    'payment-mode',
  ]);
});

test('the proof of the switch shows the message in which they asked for it, not the yes to the address', async () => {
  const wish = `${ADDRESS}. I will pay online`;
  const c = await chat([wish, 'yes', 'yes'], 'en', 'ADDRESS_ISSUE');
  const asked = proofsOf(messagesOf(c), eventsOf(c)).map((p) => messagesOf(c).find((m) => m.id === p.asked)?.text);
  await c.r.close();
  assert.deepEqual(asked, [wish, wish]);
});

test('without a clear yes nothing is written, and the time stays in the read-back', async () => {
  for (const said of [
    'I want to pay online',
    'yes if i can pay online',
    'yes, only if I pay online',
    'ok and I will pay online',
    'yes. can I pay online?',
  ]) {
    const c = await run(['tomorrow evening', said]);
    assert.deepEqual(c.writes, [], said);
    assert.match(c.last, /1,499 online.*tomorrow.*evening\. Shall I set this up\?$/, said);
  }
  const both = await run(['tomorrow evening', 'I want to pay online', 'yes']);
  assert.deepEqual(both.writes.sort(), ['payment-mode', 'reattempt']);
});

test('"forget it, send me the link" replaces the booking, and the timeline says so', async () => {
  const c = await run(['tomorrow evening', 'forget it, send me the payment link', 'yes']);
  assert.deepEqual(c.writes, ['payment-mode']);
  assert.ok(c.events.includes('read_back_dropped'));
});

test('online payment after the booking: possible with a yes, and a no, a new wish or silence leaves the booking alone', async () => {
  const booked = ['tomorrow evening', 'yes', 'actually can I pay online?'];
  assert.deepEqual((await run([...booked, 'yes'])).writes, ['reattempt', 'payment-mode']);
  const no = await run([...booked, 'no']);
  assert.deepEqual([no.writes, no.state], [['reattempt'], 'RESOLVED']);
  assert.match(no.last, /nothing is changed\. Your delivery is booked for tomorrow/);
  const other = await run([...booked, 'make it thursday morning', 'yes']);
  assert.deepEqual([other.writes, other.flag], [['reattempt'], 'wrote_again']);

  const c = await chat(booked);
  c.r.clock.t += 48 * 3600_000;
  assert.deepEqual(await reminderTick(c.r.ctx), { reminders: 0, handoffs: 0 });
  assert.equal(c.state, 'RESOLVED');
  await c.r.close();
});

test('a reply we promised from the desk stays promised when something else is saved after it', async () => {
  const c = await run(['tomorrow evening', 'yes', 'make it thursday morning', 'can I pay online?', 'yes']);
  assert.deepEqual([c.writes, c.flag], [['reattempt', 'payment-mode'], 'wrote_again']);
});

test('every pincode that is checked leaves its result on the timeline', async () => {
  assert.ok((await run([ADDRESS], 'en', 'ADDRESS_ISSUE')).events.includes('pincode_checked'));
});
