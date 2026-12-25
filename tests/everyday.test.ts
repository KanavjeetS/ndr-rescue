// The conversation as a customer meets it: messages the language critics wrote, what the agent answers once an order is
// settled or with the desk, and that it never offers what the brand has switched off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { questionKind, renderOpener } from '../server/src/agent/templates.ts';
import type { DayRef, Pending } from '../server/src/types.ts';
import { rig } from './helpers.ts';

/** Writes this chat has sent or tried to send. */
const bookings = (r: Awaited<ReturnType<typeof rig>>, id: string) =>
  r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox WHERE conversation_id = ?', id)!.n;
const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const dayOf = (d?: DayRef) =>
  !d ? '' : d.kind === 'offset' ? `+${d.days}` : d.kind === 'weekday' ? `wd${d.weekday}${d.next ? 'n' : ''}` : d.iso.slice(5);

test('the single messages in four languages are read as a person reads them, with rules alone', () => {
  const rows = readFileSync(new URL('./evalsets/everyday.jsonl', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { text: string; reason: string; pending?: Pending; resolved?: boolean; read: string[] });
  const wrong: string[] = [];
  for (const r of rows) {
    const p = r.pending ?? null;
    const open = p && (('awaiting' in p && p.awaiting) || (p.action === 'reattempt' && !p.slot));
    const { u } = ruleUnderstand(r.text, {
      state: r.resolved ? 'RESOLVED' : p ? (open ? 'COLLECTING' : 'AWAITING_CONFIRM') : 'AWAITING_REPLY',
      pending: p,
      reason: r.reason,
      now,
    });
    const got = [u.intent, u.topic, dayOf(u.day), u.slot, u.anySlot && 'any'].filter(Boolean).join(' ');
    if (!r.read.includes(got)) wrong.push(`${r.text}: ${got}, expected ${r.read.join(' or ')}`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(rows.length >= 260);
});

test('the whole answer to a read-back counts as a yes, in the words people use, and only to that read-back', () => {
  const read = (text: string, pending: Pending) =>
    ruleUnderstand(text, { state: 'AWAITING_CONFIRM', pending, reason: 'CUSTOMER_NOT_REACHABLE', now }).u.intent;
  const visit: Pending = { action: 'reattempt', date: '2026-12-29', slot: 'morning' };
  for (const t of ['book it', 'kar do', 'tomorrow morning', 'haan bhej do', 'कर दीजिए', 'பண்ணுங்க', 'chalo theek hai', 'ho jayega'])
    assert.equal(read(t, visit), 'yes', t);
  for (const t of ['wapas bhej do', 'send the payment link', 'tomorrow evening', 'book it for wednesday', 'kar do?', 'tomorrow'])
    assert.notEqual(read(t, visit), 'yes', t);
  for (const t of ['wapas bhej do', 'return it', 'वापस भेज दीजिए']) assert.equal(read(t, { action: 'rto' }), 'yes', t);
  for (const t of ['bhej do', 'haan bhej do', 'send it', 'bring it']) assert.notEqual(read(t, { action: 'rto' }), 'yes', t);
  assert.equal(read('send the link', { action: 'prepaid' }), 'yes');
});

test('"yes, I want it" on a refused order leads straight to the day, and "no" to "which day?" asks whether they want it', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr({ reason_code: 'CUSTOMER_REFUSED', language: 'en', cod_amount: 799 }));
  assert.match((await r.say(a.id, 'who said I refused??'))[0], /^Don't worry, your order is not cancelled\. Which day should we come/);
  assert.match((await r.say(a.id, 'yes I want it'))[0], /which day and time/);
  assert.match((await r.say(a.id, 'tomorrow evening'))[0], /^So that's tomorrow .*evening\. Shall I book it\?$/);

  const b = await r.start(await r.newNdr({ reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'en' }));
  assert.match((await r.say(b.id, 'no'))[0], /^Do you still want the order\?/);
  assert.match((await r.say(b.id, 'no'))[0], /^Shall I cancel the delivery and return the order/);
  assert.equal(bookings(r, b.id), 0, 'nothing is written before a yes');
  await r.close();
});

test('"any time" and "as soon as possible" get an offer, not another question', async () => {
  const r = await rig();
  for (const [language, text, offer] of [
    ['en', 'anytime', /^So that's today .*Shall I book it\?$/],
    ['hi', 'जितनी जल्दी हो सके', /^तो आज .*पक्की कर दें\?$/],
    ['ta', 'எப்போ வேணும்னாலும்', /^இன்று .*வரலாமா\?$/],
  ] as const) {
    const a = await r.start(await r.newNdr({ language }));
    assert.match((await r.say(a.id, text))[0], offer, text);
  }
  await r.close();
});

test('no money today: we ask when, and mention online payment only if the brand allows it', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr({ reason_code: 'COD_NOT_READY', language: 'en', cod_amount: 799 }));
  assert.deepEqual(await r.say(a.id, "I don't have cash right now"), [
    'No problem. When would the cash be ready? You can also pay online, if that is easier.',
  ]);
  assert.match((await r.say(a.id, 'tomorrow evening'))[0], /Shall I book it/);
  await r.close();
});

test('after the booking: questions are answered, thanks are returned, "ok" needs no reply, a change goes to the desk', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr({ language: 'en', cod_amount: 799 }));
  await r.say(a.id, 'tomorrow evening, and please call me before coming');
  assert.match(
    (await r.say(a.id, 'yes'))[0],
    /^Done, your delivery is booked for tomorrow .*₹799 ready in cash.*note for the courier: call you first/,
  );
  assert.match((await r.say(a.id, 'when will it come?'))[0], /^Your delivery is booked for tomorrow .*evening\.$/);
  assert.match((await r.say(a.id, 'how much do I pay?'))[0], /^It's ₹799, in cash, when we deliver\.$/);
  assert.deepEqual(await r.say(a.id, 'ok'), []);
  assert.deepEqual(await r.say(a.id, 'thank you'), ["You're welcome!"]);
  assert.match((await r.say(a.id, 'actually make it wednesday morning'))[0], /delivery is booked for tomorrow .*I can't change it from here/);
  const row = r.ctx.db.get<{ state: string; flag: string }>('SELECT state, flag FROM conversations WHERE id = ?', a.id)!;
  assert.deepEqual([row.state, row.flag], ['RESOLVED', 'wrote_again']);
  assert.equal(bookings(r, a.id), 1, 'one booking, whatever they ask afterwards');
  await r.close();
});

test('while the desk has the chat: one "our team has it", facts still answered, and an "ok" books nothing', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr({ language: 'en', cod_amount: 799 }));
  await r.say(a.id, 'tomorrow evening');
  assert.match((await r.say(a.id, 'I want to talk to a person'))[0], /someone from our team/);
  assert.deepEqual(await r.say(a.id, 'ok'), []);
  assert.match((await r.say(a.id, 'hello?? anyone there'))[0], /^Our team has your chat/);
  assert.deepEqual(await r.say(a.id, 'please check fast'), []);
  assert.match((await r.say(a.id, 'how much is the amount?'))[0], /₹799/);
  assert.equal(bookings(r, a.id), 0);
  await r.close();
});

test('a wrong number, "already received" and "I have paid" go to a person, with a sentence that says so', async () => {
  const r = await rig();
  for (const [text, reason, reply] of [
    ['this is the wrong number', 'customer_wrong_person', /told our team that this is the wrong number/],
    ['I already received the parcel', 'customer_received', /asked our team to check/],
    ['I already paid online yesterday', 'customer_paid', /can't see payments from here/],
  ] as const) {
    const a = await r.start(await r.newNdr({ language: 'en' }));
    assert.match((await r.say(a.id, text)).join(' '), reply, text);
    const e = r.ctx.db.all<{ data: string }>("SELECT data FROM events WHERE conversation_id = ? AND type = 'handoff_to_ops'", a.id);
    assert.deepEqual(
      e.map((x) => JSON.parse(x.data).reason),
      [reason],
      text,
    );
  }
  await r.close();
});

test('the opener greets by first name only, and offers only what the brand allows', () => {
  const open = (name: string, allowed: string[], reason: 'cod' | 'refused_door' = 'cod') =>
    renderOpener(reason, 'en', { name, brand: 'Plum', amount: 799, tone: 'friendly', attempt: 'today', allowed });
  assert.match(open('Asha Rao', ['prepaid', 'rto']), /^Hi Asha, this is Dellivery, the courier for your Plum order\. .*pay online/);
  for (const name of ['Mrs. Rao', 'Dr Asha Rao', 'R. Kumar', '']) assert.match(open(name, []), /^Hello, this is Dellivery/, name);
  assert.doesNotMatch(open('Asha', ['rto']), /online/);
  assert.match(open('Asha', ['prepaid'], 'refused_door'), /our team will take it from there/);
  assert.equal(questionKind('COD_NOT_READY', ['reattempt']), 'when');
});

test('the same sentence is never sent twice in a row', async () => {
  const r = await rig();
  for (const says of [
    ['yes', 'yes', 'yes'],
    ['next week', 'next month'],
    ['hmm', 'k', 'ok'],
    ['tomorrow', 'ok', 'fine'],
  ]) {
    const a = await r.start(await r.newNdr({ language: 'en' }));
    let last = a.messages.at(-1);
    for (const t of says)
      for (const m of await r.say(a.id, t)) {
        assert.notEqual(m, last, `${says.join(' / ')}: ${m}`);
        last = m;
      }
  }
  await r.close();
});
