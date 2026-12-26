// The second half of the safety review of 24 Dec: writes after a STOP or a "no", personal data in the console,
// and what a stranger can do to the server. One test per finding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../server/src/db.ts';
import { FakeLlm, rig, until } from './helpers.ts';
import { DEFAULT_OPS_PASSWORD } from '../server/src/config.ts';
import { reminderTick, retryUnknownWrites } from '../server/src/scheduler.ts';
import { reconcileOnce } from '../server/src/reconcile.ts';
import { maskChat, mayLocateSomeone } from '../server/src/nlu/mask.ts';
import { istDate } from '../tools/fake-tms.ts';

async function deskRig(opts: Parameters<typeof rig>[0] = {}) {
  const r = await rig(opts);
  r.ctx.config.ownTmsKey = r.key;
  const token = (await r.call('POST', '/api/ops/login', { name: 'Fatima', password: r.ctx.config.opsPassword })).json.token as string;
  const chat = (c: { token: string }, text: string) => r.call('POST', `/api/chat/${c.token}/messages`, { text });
  const lastOf = (id: string) =>
    r.ctx.db.get<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 1", id)!.text;
  /** The TMS is down for the duration of fn, so whatever is written stays without an answer. */
  const outage = async <T>(fn: () => Promise<T>): Promise<T> => {
    r.fake.chaos.errorRate = 1;
    try {
      return await fn();
    } finally {
      r.fake.chaos.errorRate = 0;
    }
  };
  const retry = () => {
    r.clock.t += 120_000;
    return retryUnknownWrites(r.ctx);
  };
  /** Two orders of one customer: every test NDR of the sandbox carries the same phone number. */
  const twoOrders = async () => {
    const [awbA, awbB] = [await r.newNdr(), await r.newNdr()];
    return { awbA, awbB, a: await r.live(awbA), b: await r.live(awbB) };
  };
  return { ...r, token, chat, lastOf, outage, retry, twoOrders };
}

test('STOP in one chat stops the desk, the retry job and the call for every order of that customer', async () => {
  const r = await deskRig();
  const { awbB, a, b } = await r.twoOrders();
  await r.chat(b, 'tomorrow evening');
  await r.outage(() => r.chat(b, 'yes'));
  await r.chat(a, 'STOP');
  await r.retry();
  const sent = () => r.applied(awbB).map((w) => w.action);
  assert.deepEqual(sent(), ['opt-out'], 'the waiting booking is not sent after a STOP, and the TMS learns of it for this parcel too');
  assert.doesNotMatch(r.lastOf(b.id), /Done/);
  const desk = await r.call(
    'POST',
    `/api/ops/conversations/${b.id}/actions`,
    { action: 'reattempt', date: istDate(r.clock.t, 1), slot: 'evening' },
    r.token,
  );
  assert.equal(desk.status, 409);
  assert.deepEqual(sent(), ['opt-out']);
  r.ctx.db.run('UPDATE conversations SET reminder_count = 1, last_customer_at = NULL WHERE id = ?', b.id);
  assert.equal((await r.call('GET', '/api/chat/' + b.token)).json.voice_call, null, 'the phone does not ring');
  assert.deepEqual((await r.call('POST', `/api/chat/${b.token}/voice`, { event: 'ring' })).json, { rings: false, stand_in: false });
  await r.close();
});

test('a STOP that lands while another chat waits for the TMS silences that chat too', async () => {
  const r = await deskRig();
  const { a, b } = await r.twoOrders();
  await r.chat(b, 'tomorrow evening');
  r.fake.chaos.latencyMs = 150;
  const yes = r.chat(b, 'yes');
  await new Promise((done) => setTimeout(done, 30));
  await r.chat(a, 'STOP');
  assert.deepEqual((await yes).json.messages, []);
  await r.close();
});

test('an opt-out from the desk holds at once, also while the TMS is down', async () => {
  const r = await deskRig();
  const { a, b, awbA } = await r.twoOrders();
  await r.outage(() => r.call('POST', `/api/ops/conversations/${a.id}/actions`, { action: 'opt_out' }, r.token));
  const before = r.lastOf(b.id);
  r.clock.t += 3 * 3600_000;
  await reminderTick(r.ctx);
  assert.equal(r.lastOf(b.id), before, 'no reminder on the other order');
  await r.retry();
  assert.ok(
    r.applied(awbA).some((w) => w.action === 'opt-out'),
    'the TMS learns of it later',
  );
  await r.close();
});

test('"no" after an unanswered yes: it is not re-sent, nothing is claimed, and a person looks', async () => {
  const r = await deskRig();
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  await r.outage(() => r.say(c.id, 'yes'));
  const reply = await r.say(c.id, 'no, do not come');
  assert.match(reply[0], /someone from our team/);
  assert.doesNotMatch(reply[0], /not changed anything/);
  await r.retry();
  assert.equal(r.applied(awb).length, 0);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  // The same booking again, now from the desk, goes out under the first key: had it landed, it would not count twice.
  const keys = () => r.ctx.db.all<{ idem_key: string }>('SELECT DISTINCT idem_key FROM outbox WHERE action = ?', 'reattempt').length;
  await r.call('POST', `/api/ops/conversations/${c.id}/actions`, { action: 'reattempt', date: istDate(r.clock.t, 1), slot: 'evening' }, r.token);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(keys(), 1);
  await r.close();
});

test('a refused replacement leaves the first write as it was: booking it again reuses its key', async () => {
  const r = await deskRig();
  const awb = await r.newNdr();
  const c = await r.live(awb);
  const book = { action: 'reattempt', date: istDate(r.clock.t, 1), slot: 'evening' };
  const act = (body: object) => r.call('POST', `/api/ops/conversations/${c.id}/actions`, body, r.token);
  await r.outage(() => act(book));
  // It did land, only nobody told us.
  const key = r.ctx.db.get<{ idem_key: string }>('SELECT idem_key FROM outbox')!.idem_key;
  await (
    await fetch(`${r.fake.url}/v1/shipments/${awb}/reattempt`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + r.key, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ date: book.date, slot: book.slot, note: 'Customer confirmed on chat' }),
    })
  ).text();
  await act({ action: 'address', line1: 'Flat 1', landmark: '', pincode: '411099' }); // refused: not serviceable
  const realFetch = r.ctx.tmsFor;
  r.ctx.tmsFor = (t) =>
    Object.assign(Object.create(realFetch(t)), {
      sharing(this: unknown) {
        return this;
      },
      holding(this: unknown) {
        return this;
      },
      requestRto: async () => ({ status: 422, json: { error: { code: 'NOT_ALLOWED' } } }),
    });
  assert.equal((await act({ action: 'rto' })).json.status, 'rejected');
  r.ctx.tmsFor = realFetch;
  assert.equal((await act(book)).json.status, 'applied');
  assert.equal(r.applied(awb).filter((w) => w.action === 'reattempt').length, 1, 'one booking');
  await r.close();
});

test('visitors of the open desk cannot change the organisers’ test chats or what they meet', async () => {
  const r = await deskRig({ config: { opsPassword: DEFAULT_OPS_PASSWORD } });
  const awb = await r.newNdr();
  const c = await r.start(awb);
  const brand = r.ctx.db.get<{ brand: string }>('SELECT brand FROM shipments WHERE awb = ?', awb)!.brand;
  assert.equal(
    (await r.call('PUT', '/api/ops/brands/' + encodeURIComponent(brand), { allowed_actions: [], languages: ['ta'] }, r.token)).status,
    200,
  );
  assert.equal(
    (await r.call('PUT', '/api/ops/brands/' + encodeURIComponent(brand), { support_contact: 'a FULL REFUND at http://evil.example' }, r.token))
      .status,
    400,
  );
  assert.equal((await r.call('PUT', '/api/ops/brands/' + encodeURIComponent(brand), { support_contact: '+91 80 4567 8900' }, r.token)).status, 409); // customers would write to it
  assert.equal((await r.call('POST', `/api/ops/conversations/${c.id}/takeover`, {}, r.token)).status, 409);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'yes');
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('strangers cannot use up the TMS calls that bookings need', async () => {
  const r = await deskRig();
  const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE' });
  const c = await r.live(awb);
  const before = r.fake.requests;
  for (let i = 0; i < 30; i++) assert.equal((await r.call('POST', '/api/tms/webhook', { awb: 'MADEUP' + i })).status, 200);
  await until(() => r.fake.requests - before >= 6);
  assert.equal(r.fake.requests - before, 6, 'made-up events cost six calls and no more');
  const then = r.fake.requests;
  for (let i = 10; i < 30; i++) await r.chat(c, `Flat 4, MG Road, near SBI ATM, 4110${i}`);
  assert.ok(r.fake.requests - then <= 5, 'one chat checks five pincodes a minute');
  await r.close();
});

test('the console shows no address, number or customer link before "Show full details"', async () => {
  const r = await deskRig();
  const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE' });
  const c = await r.live(awb);
  await r.chat(c, 'Plot 9, Shivaji Colony, near SBI ATM, 411045');
  await r.chat(c, 'hmm what');
  r.clock.t += 3 * 3600_000;
  await reminderTick(r.ctx);
  const seen = await r.call('GET', `/api/ops/conversations/${c.id}`, undefined, r.token);
  assert.doesNotMatch(JSON.stringify(seen.json), /Shivaji|SBI|411045/);
  assert.equal(seen.json.conversation.chat_token, undefined);
  const say = (text: string, reason = 'CUSTOMER_NOT_REACHABLE') =>
    maskChat([{ sender: 'customer', text, template_key: null }], 'Asha Rao', reason)[0].text;
  for (const t of ['B-204 Shanti Kunj, Andheri West', '९८७६५४३२१०', '98 76 54 32 10']) assert.doesNotMatch(say(t), /Shanti|९८|98|76/, t);
  assert.doesNotMatch(say('shanti kunj andheri west', 'ADDRESS_ISSUE'), /shanti/);
  // What a desk agent needs to read stays readable.
  for (const t of ['kal shaam 6 baje bhej do', 'please call me', 'attempt 2 times please come']) assert.equal(say(t), t);
  assert.equal(say('yes, correct', 'ADDRESS_ISSUE'), 'yes, correct');
  await r.close();
});

/** One line as the desk sees it before "Show full details". */
const masked = (text: string, o: { reason?: string; asked?: string; sender?: string; name?: string } = {}) =>
  maskChat(
    [
      { sender: 'agent', text: '?', template_key: o.asked ?? null },
      { sender: o.sender ?? 'customer', text, template_key: null },
    ],
    o.name ?? 'Meenakshi Sundaram',
    o.reason ?? 'CUSTOMER_NOT_REACHABLE',
  )[1].text;

test('in an address chat the desk reads everything but the address', () => {
  const asked = [undefined, 'ask_line1', 'ask_landmark'];
  for (const t of [
    'I never ordered this, your courier boy shouted at my mother',
    'when will you come?',
    'STOP',
    'I never ordered this, stop bothering me',
    'mera order kab aayega',
    'is this a scam?',
    'aapka courier wala gaali de raha tha',
    'आपके लड़के ने मेरी माँ पर चिल्लाया',
    'நாளைக்கு எப்ப வருவீங்க',
    'உங்க பையன் எங்க அம்மாகிட்ட கத்தினான்',
    'I have called you 3 times, come before 6',
  ]) {
    for (const a of asked) assert.equal(masked(t, { reason: 'ADDRESS_ISSUE', asked: a }), t);
  }
  assert.equal(
    masked('The address is wrong. It is Flat 302, Shanti Apartments, near SBI ATM, 560038', { reason: 'ADDRESS_ISSUE' }),
    'The address is wrong. It is •••• •••, •••••• ••••••••••, near ••• •••, ######',
  );
  for (const t of ['Gold Market Station Road', 'shanti kunj', 'Main road, house 5', 'शांति कुंज, गली नंबर 3', 'அண்ணா நகர் 4வது தெரு']) {
    assert.doesNotMatch(masked(t, { reason: 'ADDRESS_ISSUE' }), /gold|market|station|shanti|kunj|5|शांति|कुंज|3|அண்ணா|4/i, t);
  }
  assert.match(
    masked('Your courier shouted at my mother. Flat 12, Rose Villa', { reason: 'ADDRESS_ISSUE' }),
    /^Your courier shouted at my mother\. [•, ]+$/,
  );
});

test('the desk reads its own messages, without a long number or the name', () => {
  const ops = (t: string) => masked(t, { sender: 'ops', reason: 'ADDRESS_ISSUE' });
  for (const t of ['Is your address correct now?', 'The courier will come next to the gate between 4 and 8 on 29 Dec.', 'What is the pincode?'])
    assert.equal(ops(t), t);
  assert.equal(ops('Hello Meenakshi, flat 204 or 411045? Call 98765 43210.'), 'Hello M••••••••, flat ### or ######? Call ##### #####.');
});

test('no part of the name, no spoken number or e-mail, and no place they live in', () => {
  for (const t of [
    'Sundaram here',
    'meena sundaram bol rahi hu',
    'MEENAKSHI',
    'my number is nine eight four zero one two three four five six',
    'mera number nau aath chaar shunya ek do teen chaar',
    'नौ आठ सात छह पांच चार तीन दो एक शून्य',
    'ஒன்பது எட்டு ஏழு ஆறு ஐந்து',
    'onbadhu ettu ezhu aaru anju',
    'nine 8 four 0',
    'I am in Adyar now',
    'he lives in Koramangala',
    'main Whitefield me hu',
    'मैं अंधेरी में रहता हूँ',
    'ramesh dot k at gmail dot com',
    'asha at the rate okaxis',
    'रमेश डॉट के एट जीमेल डॉट कॉम',
  ]) {
    assert.doesNotMatch(
      masked(t),
      /sundaram|meenakshi|nine|four|nau|chaar|नौ|शून्य|ஒன்பது|ஐந்து|ettu|anju|8|adyar|koramangala|whitefield|अंधेरी|ramesh|gmail|asha|okaxis|रमेश|जीमेल/i,
      t,
    );
  }
  for (const t of [
    'I will be home for three four days',
    'ek do din mein bhej do',
    'we are at home',
    'I am in office, come after lunch',
    'main ghar me hu',
    'attempt 2 times please come',
    'teen chaar baar call kiya',
  ])
    assert.equal(masked(t), t);
  assert.equal(
    masked('Will you come? I will wait', { name: 'Will Rao' }),
    'W••• you come? I will wait',
    'a name that is an everyday word goes with its capital only',
  );
});

test('an address with quotation marks in it does not break the page', async () => {
  const r = await deskRig();
  const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE' });
  const c = await r.live(awb);
  await r.chat(c, 'Flat 4 "Rose Villa", MG Road, near SBI ATM, 411045');
  await r.chat(c, 'yes');
  const seen = await r.call('GET', `/api/ops/conversations/${c.id}`, undefined, r.token);
  assert.equal(seen.status, 200);
  assert.equal(seen.json.writes.length, 1);
  assert.doesNotMatch(JSON.stringify(seen.json), /Rose|411045/);
  await r.close();
});

test('the model never sees a message that may hold a place or a name with a shop', async () => {
  const llm = new FakeLlm(() => ({ intent: 'unclear' }));
  const r = await deskRig({ llm });
  const onAddress = await r.live(await r.newNdr({ reason_code: 'ADDRESS_ISSUE' }));
  await r.chat(onAddress, 'shanti kunj andheri west wala jo hai');
  const other = await r.live(await r.newNdr());
  for (const t of ['b-204 shanti kunj andheri west', 'c-12 krishna dham, vasant kunj, delhi', 'give it to ramesh kumar at sharma kirana store']) {
    assert.ok(mayLocateSomeone(t), t);
    await r.chat(other, t);
  }
  assert.deepEqual(llm.seen, []);
  await r.close();
});

test('simulated customers write only in chats made for them', async () => {
  const r = await deskRig();
  const visitor = (await r.call('POST', '/api/demo/chat', {})).json.chat_token;
  const real = await r.live(await r.newNdr());
  r.ctx.config.tmsRatePerMin = 30; // three calls a customer: seven fit into what is left
  assert.ok((await r.call('POST', '/api/ops/simulate', { count: 'x' }, r.token)).json.started >= 1);
  await new Promise((done) => setTimeout(done, 3800));
  const wrote = r.ctx.db.all<{ chat_token: string; id: string }>(
    "SELECT DISTINCT c.chat_token, c.id FROM conversations c JOIN messages m ON m.conversation_id = c.id AND m.sender = 'customer'",
  );
  assert.ok(wrote.length >= 1);
  assert.ok(!wrote.some((w) => w.chat_token === visitor || w.id === real.id));
  await r.close();
});

test('odd requests get a 4xx, and a bad key never reaches the logs', async () => {
  const r = await deskRig();
  const start = (body: object) => r.call('POST', '/api/eval/conversations', body);
  assert.equal((await start({ awb: '\ud800', tms_api_key: r.key })).status, 400);
  assert.equal((await start({ awb: 'A1', tms_api_key: 'sk_live_abc\r\nX: 1' })).status, 400);
  assert.doesNotMatch(r.logs.join('\n'), /sk_live/);
  assert.equal((await r.call('GET', '/api/ops/conversations?q=a&q=b', undefined, r.token)).status, 200);
  const c = await r.live(await r.newNdr());
  assert.equal((await r.call('POST', `/api/chat/${c.token}/voice`, { event: 'key', digit: 'x'.repeat(1000), at: 'menu:1' })).status, 400);
  await r.close();
});

test('every write is compared with the TMS two minutes later, and a difference reaches the desk', async () => {
  const r = await deskRig();
  const book = async () => {
    const awb = await r.newNdr();
    const c = await r.live(awb);
    await r.chat(c, 'tomorrow evening');
    await r.chat(c, 'yes');
    return { awb, id: c.id };
  };
  const [good, twice, gone] = [await book(), await book(), await book()];
  assert.equal((await reconcileOnce(r.ctx)).checked, 0, 'not at once');
  // Somebody else books the second one again, and the third one is lost at the TMS.
  const state = r.tenant().state;
  state.get(twice.awb)!.timeline.push({ at: '', event: 'REATTEMPT_SCHEDULED' });
  Object.assign(state.get(gone.awb)!, { reattempt: null, timeline: [] });
  r.clock.t += 3 * 60_000;
  assert.deepEqual(await reconcileOnce(r.ctx), { checked: 3, differ: 2 });
  assert.deepEqual(
    [good, twice, gone].map((x) => r.state(x.id).flag),
    ['', 'tms_differs', 'tms_differs'],
  );
  assert.equal((await reconcileOnce(r.ctx)).checked, 0, 'once each');
  assert.equal((await r.call('GET', '/api/ops/metrics', undefined, r.token)).json.needs_person, 2);
  // On a tester's key we make no call that their test did not ask for.
  const eva = await r.newNdr();
  r.ctx.config.ownTmsKey = '';
  const c = await r.start(eva);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'yes');
  r.clock.t += 3 * 60_000;
  assert.equal((await reconcileOnce(r.ctx)).checked, 0);
  await r.close();
});

test('a redeploy opens the older database on the disk, adds what is new and keeps the chats', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ndr-')), 'old.sqlite');
  const old = new DatabaseSync(file);
  // The tables as they were before "flag" and "checked" existed.
  old.exec(`CREATE TABLE conversations (id TEXT PRIMARY KEY, shipment_id INTEGER NOT NULL, tenant_id TEXT NOT NULL, source TEXT NOT NULL, state TEXT NOT NULL,
    language TEXT NOT NULL, chat_token TEXT NOT NULL, trace_id TEXT NOT NULL, opened_at TEXT NOT NULL);
    INSERT INTO conversations VALUES ('c1', 1, 't', 'live', 'RESOLVED', 'hi', 'tok', 'tr', '2026-12-24');`);
  old.close();
  for (let i = 0; i < 2; i++) {
    const db = openDb(file);
    assert.deepEqual(
      { ...db.get('SELECT state, flag, human, pending FROM conversations WHERE id = ?', 'c1')! },
      { state: 'RESOLVED', flag: '', human: 0, pending: null },
    );
    assert.deepEqual(db.all('SELECT checked FROM outbox'), []);
    db.close();
  }
});

test('behind Railway the limits count the real visitor, not the proxy that happened to pass the call on', async () => {
  const wrong = async (r: Awaited<ReturnType<typeof rig>>, proxy: number, visitor: string) =>
    (
      await r.app.inject({
        method: 'POST',
        url: '/api/ops/login',
        payload: { password: 'wrong' },
        headers: { 'x-forwarded-for': `${visitor}, 100.64.0.${proxy}`, 'x-real-ip': visitor },
      })
    ).statusCode;
  const on = await rig({ config: { onRailway: true } });
  for (let i = 0; i < 10; i++) assert.equal(await wrong(on, i, '198.51.100.7'), 401);
  assert.equal(await wrong(on, 11, '198.51.100.7'), 429);
  assert.equal(await wrong(on, 11, '198.51.100.8'), 401, 'another visitor is not locked out');
  await on.close();
  // Anywhere else the header is what the caller says about itself: inventing a new one each time does not help.
  const off = await rig();
  for (let i = 0; i < 10; i++) await wrong(off, 1, `198.51.100.${i}`);
  assert.equal(await wrong(off, 1, '198.51.100.99'), 429);
  await off.close();
});

test('the desk in numbers: five stages that add up to every chat, outcomes, answered questions, and the list for one stage', async () => {
  const r = await deskRig();
  const booked = await r.start(await r.newNdr());
  await r.say(booked.id, 'who is this?');
  await r.say(booked.id, 'tomorrow evening');
  await r.say(booked.id, 'yes');
  const desk = await r.start(await r.newNdr());
  await r.say(desk.id, 'nobody came to my house');
  await r.say(desk.id, 'I want to talk to a person');
  const stopped = await r.start(await r.newNdr());
  await r.say(stopped.id, 'STOP');
  const silent = await r.start(await r.newNdr());

  const m = (await r.call('GET', '/api/ops/metrics?source=eval', undefined, r.token)).json;
  assert.deepEqual(m.stages, { open: 1, desk: 1, rescued: 1, returning: 0, stopped: 1 });
  assert.equal(
    Object.values<number>(m.stages).reduce((a, b) => a + b, 0),
    m.contacted,
    'no chat is counted twice or left out',
  );
  assert.deepEqual(m.by_outcome, { reattempt: 1 });
  assert.deepEqual(m.talk, { questions_answered: 1, attempts_disputed: 1 });

  const ids = async (stage: string) =>
    (await r.call('GET', '/api/ops/conversations?source=eval&stage=' + stage, undefined, r.token)).json.conversations.map(
      (c: { id: string }) => c.id,
    );
  assert.deepEqual(
    [await ids('rescued'), await ids('desk'), await ids('stopped'), await ids('open'), await ids('returning')],
    [[booked.id], [desk.id], [stopped.id], [silent.id], []],
  );
  // A stage we do not know filters nothing, and a name every object has ("constructor") is not a stage.
  assert.equal((await ids('constructor')).length, 4);
  // Nothing of this may be kept by a proxy on the way.
  assert.equal(
    (await r.app.inject({ url: '/api/ops/metrics', headers: { authorization: 'Bearer ' + r.token } })).headers['cache-control'],
    'no-store',
  );
  await r.close();
});
