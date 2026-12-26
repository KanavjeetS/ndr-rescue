// The desk: taking a chat over, giving it back, closing it, booking by hand, and what the console shows about all of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { rig } from './helpers.ts';
import { reminderTick, retryUnknownWrites } from '../server/src/scheduler.ts';
import { reconcileOnce } from '../server/src/reconcile.ts';
import { startConversation } from '../server/src/agent/contact.ts';
import { upsertShipment, upsertTenant } from '../server/src/agent/store.ts';
import { TOPICS } from '../server/src/types.ts';
import { istDate } from '../tools/fake-tms.ts';
import { HANDOFF, needOf, trouble } from '../web/src/labels.ts';
import { outcomes } from '../web/src/pages/Proof.tsx';
import { describe } from '../web/src/pages/timeline.ts';

const HOUR = 3600_000;

async function deskRig() {
  const r = await rig();
  r.ctx.config.ownTmsKey = r.key;
  const login = async (name: string) => (await r.call('POST', '/api/ops/login', { name, password: r.ctx.config.opsPassword })).json.token as string;
  const [fatima, arjun] = [await login('Fatima'), await login('Arjun')];
  const post = (id: string, what: string, body: object = {}, token = fatima) => r.call('POST', `/api/ops/conversations/${id}/${what}`, body, token);
  const view = async (id: string) => (await r.call('GET', '/api/ops/conversations/' + id, undefined, fatima)).json;
  const list = async (query = '') => (await r.call('GET', '/api/ops/conversations?' + query, undefined, fatima)).json;
  /** The customer writes. Returns the agent's answers. */
  const chat = async (c: { token: string }, text: string): Promise<string[]> =>
    (await r.call('POST', `/api/chat/${c.token}/messages`, { text })).json.messages.map((m: { text: string }) => m.text);
  const events = (id: string, type: string) =>
    r.ctx.db
      .all<{ data: string }>('SELECT data FROM events WHERE conversation_id = ? AND type = ? ORDER BY id', id, type)
      .map((e) => JSON.parse(e.data));
  const book = (days: number, slot: string) => ({ action: 'reattempt', date: istDate(r.clock.t, days), slot });
  return {
    ...r,
    fatima,
    arjun,
    post,
    view,
    list,
    chat,
    events,
    book,
    open: async (ndr: object = {}) => {
      const awb = await r.newNdr({ ...ndr });
      return { awb, ...(await r.live(awb)) };
    },
  };
}

// ---- hand-back ------------------------------------------------------------------------------------

test('a "yes" to a person at the desk never books what the agent had read back before the takeover', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'day after tomorrow evening');
  await r.post(c.id, 'takeover');
  await r.chat(c, 'no wait, I am travelling');
  await r.post(c.id, 'messages', { text: 'No problem. Shall we cancel that slot, and you tell us a new day later?' });
  await r.post(c.id, 'handback');
  assert.equal(r.state(c.id).state, 'AWAITING_REPLY');
  const asked = (await r.view(c.id)).messages.at(-1);
  assert.deepEqual([asked.sender, asked.template_key], ['agent', 'question'], 'the agent asks its question again');
  await r.chat(c, 'yes');
  assert.deepEqual(r.applied(c.awb), []);
  // The agent is at work again: a day, a read-back and a yes book as always.
  await r.chat(c, 'tomorrow morning');
  await r.chat(c, 'yes');
  assert.equal(r.applied(c.awb).length, 1);
  await r.close();
});

test('a handed-back chat gets its reminder and then returns to the desk, also when the customer wrote last', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening');
  await r.post(c.id, 'takeover');
  await r.chat(c, 'yes please');
  r.clock.t += 60_000;
  assert.equal((await r.post(c.id, 'handback')).status, 409, 'nobody has answered their yes');
  await r.post(c.id, 'handback', { anyway: true });
  const run = () => {
    r.clock.t += HOUR + 1000;
    return reminderTick(r.ctx);
  };
  assert.deepEqual(
    [await run(), await run()],
    [
      { reminders: 1, handoffs: 0 },
      { reminders: 0, handoffs: 1 },
    ],
  );
  assert.equal((await r.list('needs_ops=1')).total, 1);
  await r.close();
});

test('a chat handed back again and again stays with the agent, and a STOP elsewhere silences the hand-back too', async () => {
  const r = await deskRig();
  const c = await r.open();
  for (let i = 0; i < 4; i++) {
    await r.post(c.id, 'takeover');
    await r.post(c.id, 'handback');
    assert.equal(r.state(c.id).state, 'AWAITING_REPLY', 'round ' + i);
  }
  await r.post(c.id, 'takeover');
  await r.chat(await r.open(), 'STOP'); // the same customer, another order
  const before = (await r.view(c.id)).messages.length;
  await r.post(c.id, 'handback');
  assert.deepEqual([r.state(c.id).state, (await r.view(c.id)).messages.length], ['OPTED_OUT', before]);
  await r.close();
});

test('handing back a finished chat asks nothing, and nobody hands back a chat that the agent has', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.post(c.id, 'takeover');
  await r.post(c.id, 'actions', r.book(1, 'evening'));
  const before = (await r.view(c.id)).messages.length;
  assert.equal((await r.post(c.id, 'handback')).status, 200);
  assert.equal((await r.view(c.id)).messages.length, before);
  assert.equal(r.state(c.id).state, 'RESOLVED');
  assert.equal((await r.post(c.id, 'handback')).status, 409, 'a second click does not ask the customer twice');
  await r.close();
});

// ---- one owner --------------------------------------------------------------------------------------

test('a chat has one owner: a second person must take it over knowingly, and every desk message carries its sender', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.post(c.id, 'messages', { text: 'Hello from the desk.' });
  assert.equal((await r.list()).conversations[0].owner, 'Fatima');
  for (const [what, body] of [
    ['takeover', {}],
    ['messages', { text: 'hi', take: true }],
    ['handback', {}],
    ['close', { note: 'nothing_to_do' }],
    ['actions', r.book(1, 'evening')],
  ] as const) {
    const no = await r.post(c.id, what, body, r.arjun);
    assert.deepEqual([no.status, no.json.error, no.json.owner], [409, 'taken_by_other', 'Fatima'], what);
  }
  assert.equal(r.applied(c.awb).length, 0);
  assert.equal((await r.post(c.id, 'takeover', { take: true }, r.arjun)).status, 200);
  assert.deepEqual(r.events(c.id, 'human_takeover'), [{ by: 'Fatima' }, { by: 'Arjun', from: 'Fatima' }]);
  await r.post(c.id, 'messages', { text: 'Arjun here.' }, r.arjun);
  assert.deepEqual(
    (await r.view(c.id)).messages.slice(-2).map((m: { author: string }) => m.author),
    ['Fatima', 'Arjun'],
  );
  assert.deepEqual(
    r.events(c.id, 'ops_message').map((e) => e.by),
    ['Fatima', 'Arjun'],
  );
  assert.doesNotMatch(
    JSON.stringify((await r.call('GET', '/api/chat/' + c.token)).json),
    /Fatima|"author"|"owner"/,
    'the customer never learns the name',
  );
  await r.close();
});

// ---- promises -----------------------------------------------------------------------------------------

test('a desk message that reads like a promise is stopped once; sent anyway, the timeline has the name and not the text', async () => {
  const r = await deskRig();
  const c = await r.open();
  const text = 'Sorry about that! 10% off and a full refund for you.';
  const stopped = await r.post(c.id, 'messages', { text });
  assert.deepEqual([stopped.status, stopped.json.error], [409, 'looks_like_a_promise']);
  assert.equal((await r.view(c.id)).messages.length, 1, 'nothing went out');
  assert.equal((await r.post(c.id, 'messages', { text, anyway: true })).status, 200);
  assert.deepEqual(r.events(c.id, 'promise_sent_by_desk'), [{ by: 'Fatima' }]);
  assert.equal((await r.post(c.id, 'messages', { text: 'We will come tomorrow evening.' })).status, 200);
  assert.equal(r.events(c.id, 'promise_sent_by_desk').length, 1);
  await r.close();
});

// ---- a booking by hand -----------------------------------------------------------------------------------

test('a second booking is a second courier run: the desk sees both, and never adds one it was not shown', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening');
  await r.chat(c, 'yes');
  // The form was opened before the customer said yes, so it knew of no booking.
  const stale = await r.post(c.id, 'actions', { ...r.book(2, 'morning'), bookings: 0 });
  assert.deepEqual([stale.status, stale.json.error], [409, 'already_booked']);
  assert.equal(r.applied(c.awb).length, 1);
  await r.post(c.id, 'actions', { ...r.book(2, 'morning'), bookings: 1 });
  const v = await r.view(c.id);
  assert.deepEqual(
    v.bookings.map((b: { slot: string }) => b.slot),
    ['evening', 'morning'],
  );
  assert.deepEqual(
    v.writes.map((w: { status: string }) => w.status),
    ['applied', 'applied'],
  );
  assert.deepEqual(r.events(c.id, 'ops_action'), [{ by: 'Fatima', action: 'reattempt', bookings_before: 1 }]);
  // The same day and time again adds no run, so there is nothing to warn about.
  assert.equal((await r.post(c.id, 'actions', { ...r.book(2, 'morning'), bookings: 0 })).status, 200);
  assert.equal(r.applied(c.awb).length, 2);
  // A day that is over, or a return, ends the warning.
  await r.post(c.id, 'actions', { action: 'rto' });
  assert.deepEqual((await r.view(c.id)).bookings, []);
  await r.close();
});

// ---- closing a chat, and the queue ---------------------------------------------------------------------------

test('closing a chat takes it off the queue without a write; a late yes books nothing, a customer who returns is heard', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening');
  await r.post(c.id, 'takeover');
  assert.equal((await r.post(c.id, 'close', { note: 'call 98765 43210' })).status, 400, 'codes only: the timeline holds no free text');
  assert.equal((await r.post(c.id, 'close', { note: 'could_not_reach' })).status, 200);
  assert.deepEqual([r.state(c.id).state, (await r.list('needs_ops=1')).total], ['CLOSED', 0]);
  assert.deepEqual(r.events(c.id, 'closed_by_desk'), [{ by: 'Fatima', note: 'could_not_reach' }]);
  await r.chat(c, 'yes');
  assert.equal(r.applied(c.awb).length, 0);
  assert.equal(r.state(c.id).state, 'COLLECTING', 'they want it: the agent asks for the day again');

  await r.post(c.id, 'takeover');
  await r.post(c.id, 'close', { note: 'could_not_reach' });
  assert.equal((await r.chat(c, 'sorry, I missed your call')).length, 1, 'not left without an answer');
  // Somebody at the desk writes into a closed chat: it is open again, and the customer's reply comes back to them.
  await r.post(c.id, 'close', { note: 'could_not_reach' });
  await r.post(c.id, 'messages', { text: 'Is tomorrow fine after all?' });
  await r.chat(c, 'maybe');
  const [back] = (await r.list('needs_ops=1')).conversations;
  assert.deepEqual([back.id, back.owner, back.handoff, back.turn], [c.id, 'Fatima', null, 0]);
  await r.post(c.id, 'handback', { anyway: true });
  // After abuse the agent stays silent, as before.
  const rude = await r.open();
  await r.chat(rude, 'you are useless idiots');
  assert.deepEqual(await r.chat(rude, 'hello?'), []);
  // A saved outcome is not lost by closing the chat.
  await r.chat(c, 'tomorrow evening');
  await r.chat(c, 'yes');
  await r.chat(c, 'no, make it another day');
  await r.post(c.id, 'close', { note: 'settled_elsewhere' });
  assert.deepEqual({ ...r.state(c.id) }, { state: 'RESOLVED', outcome: 'reattempt', language: 'en', flag: '' });
  await r.close();
});

test('a chat cannot be closed while the TMS still owes us an answer', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening');
  r.fake.chaos.errorRate = 1;
  await r.chat(c, 'yes');
  assert.equal((await r.post(c.id, 'close', { note: 'nothing_to_do' })).json.error, 'write_unanswered');
  r.fake.chaos.errorRate = 0;
  r.clock.t += 120_000;
  await retryUnknownWrites(r.ctx);
  assert.equal(r.state(c.id).state, 'RESOLVED');
  await r.close();
});

test('the queue: who waits longest for a person comes first, then the silent, then the answered, then everybody else', async () => {
  const r = await deskRig();
  const later = (min: number) => {
    r.clock.t += min * 60_000;
  };
  const silent = await r.open();
  later(61);
  await reminderTick(r.ctx);
  later(61);
  await reminderTick(r.ctx);
  const asked = await r.open();
  await r.chat(asked, 'I want to talk to a person');
  later(5);
  const again = await r.open();
  await r.chat(again, 'tomorrow evening');
  await r.chat(again, 'yes');
  await r.chat(again, 'no, make it another day');
  later(5);
  const answered = await r.open();
  await r.chat(answered, 'I want to talk to a person');
  await r.post(answered.id, 'messages', { text: 'Which day suits you?' });
  later(5);
  const talking = await r.open();
  const rows = (await r.list()).conversations;
  assert.ok(
    rows.every((c: any) => c.item_name),
    'the list shows a picture of the product, so it needs its name',
  );
  const name = new Map([
    [silent.id, 'silent'],
    [asked.id, 'asked'],
    [again.id, 'again'],
    [answered.id, 'answered'],
    [talking.id, 'talking'],
  ]);
  assert.deepEqual(
    rows.map((c: any) => [name.get(c.id), c.turn, c.handoff]),
    [
      ['asked', 0, 'customer_asked'],
      ['again', 0, null],
      ['silent', 1, 'no_reply'],
      ['answered', 2, 'customer_asked'],
      ['talking', 3, null],
    ],
  );
  assert.equal(r.clock.t - Date.parse(rows[0].since), 15 * 60_000);
  // The silent one speaks after all: from now on somebody waits.
  await r.chat(silent, 'hello');
  later(1);
  const [, , third] = (await r.list()).conversations;
  assert.deepEqual([name.get(third.id), third.turn, r.clock.t - Date.parse(third.since)], ['silent', 0, 60_000]);
  // The ones we answered reply: they wait again, since that message. Also the one who had been silent before.
  await r.post(silent.id, 'messages', { text: 'Hello! Which day suits you?' });
  assert.equal((await r.view(silent.id)).queue.turn, 2);
  for (const c of [answered, silent]) {
    await r.chat(c, 'monday');
    const { queue } = await r.view(c.id);
    assert.deepEqual([queue.turn, queue.since], [0, new Date(r.clock.t).toISOString()]);
  }
  await r.close();
});

test('a difference that the TMS check finds puts the chat in the queue from that moment', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening');
  await r.chat(c, 'yes');
  Object.assign(r.tenant().state.get(c.awb)!, { reattempt: null, timeline: [] });
  r.clock.t += 3 * 60_000;
  await reconcileOnce(r.ctx);
  const { queue } = await r.view(c.id);
  assert.deepEqual([queue.turn, queue.since], [0, new Date(r.clock.t).toISOString()]);
  await r.close();
});

test('the list gives a page at a time and says how many there are', async () => {
  const r = await deskRig();
  for (let i = 0; i < 4; i++) await r.open();
  const two = await r.list('limit=2');
  assert.deepEqual([two.total, two.conversations.length], [4, 2]);
  assert.equal((await r.list('limit=nonsense')).conversations.length, 4);
  await r.close();
});

// ---- the timeline of the parcel, and the proof ------------------------------------------------------------------

test('the timeline belongs to the parcel: a second failed attempt shows what the first chat did', async () => {
  const r = await deskRig();
  const first = await r.open();
  await r.chat(first, 'tomorrow evening');
  await r.chat(first, 'yes');
  // The same parcel fails again: a new NDR on the same AWB. And another customer of ours has the same AWB in their own system.
  const tenant = upsertTenant(r.ctx, r.key);
  const ndr = (await r.ctx.tmsFor(tenant).getNdrByAwb(first.awb))!;
  const second = startConversation(r.ctx, upsertShipment(r.ctx, tenant, { ...ndr, ndr_id: 'NDR-SECOND', attempt_no: 2 }).shipment, 'live').conv;
  const stranger = startConversation(r.ctx, upsertShipment(r.ctx, upsertTenant(r.ctx, 'another-key'), ndr).shipment, 'live').conv;
  const v = await r.view(second.id);
  assert.deepEqual(
    v.chats.map((c: { id: string }) => c.id),
    [first.id, second.id],
  );
  assert.deepEqual([...new Set(v.events.map((e: { conversation_id: string }) => e.conversation_id))], [first.id, second.id]);
  assert.equal(v.writes.length, 1);
  assert.equal(v.writes[0].conversation_id, first.id);
  assert.equal(v.bookings.length, 1, 'the desk is warned about the booking of the first chat');
  assert.deepEqual(v.messages.length, 1, 'the chat itself stays its own');
  assert.equal((await r.view(stranger.id)).chats.length, 1);
  await r.close();
});

/** The proof slip with texts instead of numbers. */
function slip(v: any) {
  const text = (id?: number) => v.messages.find((m: { id: number }) => m.id === id)?.text ?? null;
  return v.proofs.map((p: any) => ({
    by: p.by,
    read_back: text(p.read_back),
    answer: text(p.answer),
    yes: p.yes,
    writes: p.keys.map((k: string) => v.writes.find((w: { idem_key: string }) => w.idem_key === k)?.action),
  }));
}

test('the proof shows the yes itself and everything that yes covered', async () => {
  const r = await deskRig();
  const c = await r.open({ reason_code: 'COD_NOT_READY' });
  await r.chat(c, 'I will pay online, please bring it tomorrow morning');
  await r.chat(c, 'how much is it?');
  await r.chat(c, 'yes');
  const [one, ...none] = slip(await r.view(c.id));
  assert.match(one.read_back, /tomorrow .*morning/);
  assert.deepEqual([one.answer, one.yes, one.writes, none], ['yes', true, ['prepaid', 'reattempt'], []]);
  await r.close();
});

test('two read-backs, two proofs; and the retry job adds its write to the yes that it belongs to', async () => {
  const r = await deskRig();
  const c = await r.open({ reason_code: 'ADDRESS_ISSUE' });
  await r.chat(c, '12, Rose Villa, MG Road, near City Mall, 560001');
  r.fake.chaos.errorRate = 1;
  await r.chat(c, 'yes, and come tomorrow evening');
  r.fake.chaos.errorRate = 0;
  await r.chat(c, 'hello?');
  r.clock.t += 120_000;
  await retryUnknownWrites(r.ctx);
  await r.chat(c, 'yes');
  assert.deepEqual(
    slip(await r.view(c.id)).map((p: any) => [p.yes, p.writes]),
    [
      [true, ['address']],
      [true, ['reattempt']],
    ],
  );
  await r.close();
});

test('what the desk records is no yes of the customer, and an unanswered read-back is no proof', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening');
  await r.chat(c, 'how much is it?');
  assert.deepEqual(
    slip(await r.view(c.id)).map((p: any) => [p.answer, p.yes, p.writes]),
    [[null, false, []]],
    'a question is not the answer',
  );
  await r.post(c.id, 'actions', r.book(2, 'morning'));
  assert.deepEqual(slip(await r.view(c.id)), [{ by: 'Fatima', read_back: null, answer: null, yes: false, writes: ['reattempt'] }]);
  const stop = await r.open();
  await r.chat(stop, 'STOP');
  assert.deepEqual(
    slip(await r.view(stop.id)).map((p: any) => [p.answer, p.writes]),
    [['STOP', ['opt_out']]],
  );
  await r.close();
});

// ---- the words on the timeline -----------------------------------------------------------------------------------

test('the timeline says how many tries a write took, in words, and copes with events that do not say', () => {
  const say = (d: object) => describe('tms_write_result', { action: 'reattempt', status: 'applied', ...d }).text;
  assert.equal(say({ tries: 3, failures: ['HTTP 500', 'timeout'] }), 'Saved at the 3rd try; the first two got HTTP 500 and no answer');
  assert.equal(say({ tries: 2, failures: ['HTTP 429'] }), 'Saved at the 2nd try; the first got "too many requests"');
  assert.equal(
    say({ tries: 4, failures: ['HTTP 500', 'HTTP 500', 'HTTP 503'] }),
    'Saved at the 4th try; the first three got HTTP 500, HTTP 500 and HTTP 503',
  );
  assert.equal(say({ tries: 1, failures: [] }), 'TMS has it');
  assert.equal(say({}), 'TMS has it');
  assert.match(say({ status: 'unknown', tries: 4, failures: ['timeout', 'timeout', 'timeout', 'HTTP 500'] }), /^TMS did not confirm it in 4 tries/);
  assert.match(say({ status: 'rejected', error: 'NOT_SERVICEABLE' }), /^TMS refused it: the TMS does not deliver to this pincode/);
});

test('an attempt of the desk that the TMS refused does not take the place of the proof', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening');
  await r.chat(c, 'yes');
  const refused = await r.post(c.id, 'actions', { action: 'address', line1: '12 Rose Villa', pincode: '999999' });
  assert.equal(trouble({ message: refused.json.error, body: refused.json }), 'The TMS does not deliver to this pincode. Nothing was written.');
  const v = await r.view(c.id);
  assert.deepEqual([v.proofs.length, outcomes(v).length, outcomes(v)[0].yes], [2, 1, true]);
  await r.close();
});

test('what went wrong, and why a chat waits, in words', () => {
  assert.equal(trouble({ message: 'Failed to fetch', body: null }), 'The server did not answer. Look whether it arrived before you try again.');
  assert.match(
    trouble({ message: 'timeout', body: { status: 'unknown', error: 'timeout' } }),
    /tried again on its own, so do not record it a second time/,
  );
  assert.equal(trouble({ message: 'taken_by_other', body: { owner: 'Fatima' } }), 'Fatima has this chat now. Take it over first.');
  const why = (handoff: string | null, turn: number, flag = '') =>
    needOf({ needs: 1, handoff, flag, owner: 'Fatima', since: new Date().toISOString(), turn })!;
  assert.deepEqual(why('customer_asked', 0), { why: 'The customer asked for a person', wait: 'Waiting for less than a minute' });
  assert.deepEqual(why('no_reply', 1), { why: 'No reply after the reminder', wait: 'At the desk for less than a minute' });
  assert.equal(why('no_reply', 0).why, 'The customer was silent and has written after all');
  assert.equal(why('some_new_reason', 0).why, 'Some new reason', 'a code without words is still readable');
  assert.equal(why(null, 2).why, 'Fatima took it over');
  assert.equal(needOf({ needs: 0, handoff: null, since: null, turn: 3 }), null);
});

test('the desk reads words, not codes, for everything the server can put on a timeline', () => {
  const files = readdirSync('server/src', { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.ts'));
  const source = files.map((f) => readFileSync('server/src/' + f, 'utf8')).join('\n');
  const types = new Set([...source.matchAll(/addEvent\((?:t\.)?ctx, (?:t\.)?conv, '([a-z_]+)'/g)].map((m) => m[1]));
  assert.ok(types.size > 25, 'the pattern still finds them');
  const data = { reason: 'x', action: 'rto', recorded: 'rto', outcome: 'rto', requested: '2026-12-29', key: '1' };
  assert.deepEqual(
    [...types].filter((type) => describe(type, data).text === type.replaceAll('_', ' ')),
    [],
  );

  const reasons = new Set(
    [...source.matchAll(/handoff(?:Silent)?\((?:t|ctx, conv), '([a-z_]+)'\)|'handoff_to_ops', \{ reason: '([a-z_]+)'/g)].map((m) => m[1] ?? m[2]),
  );
  assert.ok(reasons.size > 10);
  assert.deepEqual(
    [...reasons, 'customer_wrong_person', 'customer_received', 'customer_paid', 'write_rejected', 'slot_passed_before_write'].filter(
      (x) => !HANDOFF[x],
    ),
    [],
  );
  assert.deepEqual(
    TOPICS.filter((topic) => /asked a question/.test(describe('question_answered', { topic }).text)),
    [],
  );
});
