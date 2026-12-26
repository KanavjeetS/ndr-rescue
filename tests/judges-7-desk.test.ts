// The desk, after the judges' seventh round: a STOP keeps the outcome, messages are read while a person has the chat, ready replies,
// what a customer wants after a booking, whose chats, and a TMS that gives no test parcels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeLlm, rig } from './helpers.ts';
import { soundsLikePromise } from '../server/src/deskPromise.ts';
import { needOf, noNewParcel, statusOf, trouble } from '../web/src/labels.ts';
import { gist, whoStopped } from '../web/src/pages/timeline.ts';

async function desk(opts: Parameters<typeof rig>[0] = {}) {
  const r = await rig(opts);
  r.ctx.config.ownTmsKey = r.key;
  const login = async (name: string) => (await r.call('POST', '/api/ops/login', { name, password: r.ctx.config.opsPassword })).json.token as string;
  const token = await login('Fatima');
  let phone = 9_800_000_000;
  return {
    ...r,
    token,
    login,
    post: (id: string, what: string, body: object = {}, as = token) => r.call('POST', `/api/ops/conversations/${id}/${what}`, body, as),
    view: async (id: string) => (await r.call('GET', '/api/ops/conversations/' + id, undefined, token)).json,
    list: async (query = '', as = token) => (await r.call('GET', '/api/ops/conversations?' + query, undefined, as)).json.conversations,
    metrics: async () => (await r.call('GET', '/api/ops/metrics', undefined, token)).json,
    /** Each one a customer of their own: one STOP must not silence the next. */
    open: async (ndr: object = {}, ...texts: string[]) => {
      const awb = await r.newNdr({ customer_phone: String(phone++), ...ndr });
      const c = await r.live(awb);
      for (const text of texts) await r.say(c.id, text);
      return { awb, ...c };
    },
  };
}

test('a STOP after the outcome ends the messages, not the rescue: every figure counts it as before', async () => {
  const r = await desk();
  const booked = await r.open({ cod_amount: 1000 }, 'tomorrow evening', 'yes');
  const back = await r.open({ reason_code: 'CUSTOMER_REFUSED' }, 'I do not want it', 'yes');
  await r.open({}, 'STOP');
  const before = await r.metrics();
  assert.deepEqual(before.stages, { open: 0, desk: 0, rescued: 1, returning: 1, stopped: 1 });
  await r.say(booked.id, 'STOP');
  await r.post(back.id, 'actions', { action: 'opt_out' });
  assert.deepEqual([r.state(booked.id).state, r.state(back.id).state], ['OPTED_OUT', 'OPTED_OUT']);
  const after = await r.metrics();
  for (const key of ['stages', 'rescued', 'resolved', 'rto_confirmed', 'by_outcome', 'cost', 'value', 'by_reason', 'median_minutes_to_resolve'])
    assert.deepEqual(after[key], before[key], key);

  // The row and the page say both. The filter finds it where the figure counts it.
  const [row] = await r.list('stage=rescued');
  assert.equal(row.id, booked.id);
  assert.deepEqual(statusOf(row), { text: 'Re-attempt booked, messages stopped', tone: 'green' });
  assert.deepEqual(statusOf((await r.view(back.id)).conversation), { text: 'Returning to the brand, messages stopped', tone: 'pink' });
  assert.deepEqual(statusOf((await r.list('stage=stopped'))[0]), { text: 'Opted out', tone: 'pink' });
  // Who stopped them: the customer, or a colleague.
  assert.equal(whoStopped((await r.view(booked.id)).events), 'This customer said stop');
  assert.equal(whoStopped((await r.view(back.id)).events), 'Fatima stopped all messages to this customer');
  await r.close();
});

test('while a person has the chat, the rules alone say what a message means: no model, no reply, no write, nothing stored', async () => {
  const llm = new FakeLlm(() => ({ intent: 'rto' }));
  const r = await desk({ llm });
  const c = await r.open({ language: 'hi' });
  await r.post(c.id, 'takeover');
  const before = await r.view(c.id);
  for (const text of ['मंगलवार को भेज दो', 'कल शाम को आना', 'शाम को', 'मुझे नहीं चाहिए', 'कूरियर वाला आया ही नहीं', 'हाँ', 'xyz क ख ग'])
    assert.deepEqual(await r.say(c.id, text), []);
  const v = await r.view(c.id);
  assert.deepEqual(v.messages.slice(before.messages.length).map(gist), [
    'Wants it on Tue, 29 Dec',
    'Wants it on Tue, 29 Dec in the evening',
    'Wants it in the evening',
    'Does not want it',
    'Said that nobody came',
    'Yes',
    '',
  ]);
  assert.deepEqual([llm.seen.length, r.applied(c.awb).length, v.writes.length], [0, 0, 0]);
  assert.deepEqual([v.conversation.state, v.conversation.human], [before.conversation.state, true]);
  const added = v.events.slice(before.events.length);
  assert.ok(
    added.every((e: { type: string }) => e.type === 'message_in'),
    'the timeline gets the message and nothing else',
  );
  assert.doesNotMatch(JSON.stringify(added) + r.logs.join(), /[\u0900-\u097F]/);
  await r.close();
});

test('the day in the gist is counted from the day the message was written, also when it is read later', async () => {
  const r = await desk();
  const c = await r.open({ language: 'ta' }, 'நாளை மாலை வாருங்கள்');
  const said = async () => (await r.view(c.id)).messages.filter((m: { sender: string }) => m.sender === 'customer').map(gist);
  assert.deepEqual(await said(), ['Wants it on Tue, 29 Dec in the evening']);
  r.clock.t += 24 * 3600_000;
  assert.deepEqual(await said(), ['Wants it on Tue, 29 Dec in the evening']);
  await r.close();
});

test('ready replies are the agent’s own sentences in the customer’s language, fit the state, and promise nothing', async () => {
  const r = await desk();
  const keys = (v: { ready: { key: string }[] }) => v.ready.map((x) => x.key);
  for (const language of ['en', 'hinglish', 'hi', 'ta']) {
    const c = await r.open();
    r.ctx.db.run('UPDATE conversations SET language = ? WHERE id = ?', language, c.id);
    const v = await r.view(c.id);
    assert.deepEqual(keys(v), ['sorry', 'day', 'hours', 'limits', 'address']);
    for (const { text, en } of v.ready) {
      assert.ok(text && en && !/undefined/.test(text + en), text);
      assert.equal(soundsLikePromise(text), false, text);
      assert.equal(/[\u0900-\u097F]/.test(text), language === 'hi');
      assert.equal(/[\u0B80-\u0BFF]/.test(text), language === 'ta');
    }
  }
  // Once a run or a return is saved we do not ask for a day again.
  const booked = await r.view((await r.open({}, 'tomorrow evening', 'yes')).id);
  assert.equal(booked.ready[1].text, 'Your delivery is booked for tomorrow (Tuesday, 29 Dec), in the evening.');
  assert.equal(keys(await r.view((await r.open({ reason_code: 'CUSTOMER_REFUSED' }, 'I do not want it', 'yes')).id))[1], 'returning');
  await r.close();
});

test('a wish after the outcome is named: from what the agent noted, or from the message while a person has the chat', async () => {
  const r = await desk();
  const why = async (id: string) => {
    const v = await r.view(id);
    const row = (await r.list('needs_ops=1')).find((x: { id: string }) => x.id === id);
    const need = needOf({ ...v.queue, flag: v.conversation.flag, outcome: v.conversation.outcome })!.why;
    assert.equal(needOf(row)!.why, need, 'the list and the page say the same');
    return need;
  };
  const c = await r.open({}, 'tomorrow evening', 'yes', 'please make it Thursday morning');
  assert.equal(await why(c.id), 'Wants another day after it was booked');
  // Answered by a person, the old wish is over. What they write next speaks for itself.
  await r.post(c.id, 'messages', { text: 'Thursday is not possible.' });
  await r.say(c.id, 'then send it back, I do not want it');
  assert.equal(await why(c.id), 'Wants to send it back after "re-attempt booked" was saved');
  await r.post(c.id, 'messages', { text: 'Are you sure?' });
  await r.say(c.id, 'hmm');
  assert.equal(await why(c.id), 'Wrote again after "re-attempt booked" was saved');

  const back = await r.open({ reason_code: 'CUSTOMER_REFUSED' }, 'I do not want it', 'yes', 'bring it tomorrow evening');
  assert.equal(await why(back.id), 'Wants the delivery after all, and the return is recorded');
  await r.close();
});

test('the list for whose chats: mine, nobody’s, or everybody’s', async () => {
  const r = await desk();
  const [mine, theirs, free] = [await r.open(), await r.open(), await r.open()];
  const ravi = await r.login('Ravi');
  await r.post(mine.id, 'takeover');
  await r.post(theirs.id, 'takeover', {}, ravi);
  const ids = async (query: string, as?: string) => (await r.list(query, as)).map((c: { id: string }) => c.id).sort();
  assert.deepEqual(await ids('owner=mine'), [mine.id]);
  assert.deepEqual(await ids('owner=mine', ravi), [theirs.id]);
  assert.deepEqual(await ids('owner=nobody'), [free.id]);
  for (const all of ['', 'owner=nonsense']) assert.deepEqual(await ids(all), [mine.id, theirs.id, free.id].sort());
  // The search field goes by another route, and the same filter holds there.
  const found = await r.call('POST', '/api/ops/conversations/search', { owner: 'mine', find: theirs.awb }, r.token);
  assert.equal(found.json.total, 0);
  await r.close();
});

test('the TMS gives no test parcels: nobody is said to be typing, and the start page knows since when until one comes', async () => {
  const r = await desk();
  const since = r.ctx.now().toISOString();
  const failing = async () => (await r.call('GET', '/api/demo')).json.failing_since;
  const chats = () => r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM conversations')!.n;
  assert.equal(await failing(), undefined);
  r.fake.chaos.errorRate = 1;
  const none = await r.call('POST', '/api/ops/simulate', { count: 3 }, r.token);
  assert.deepEqual([none.status, none.json.started, none.json.failing_since, chats()], [503, undefined, since, 0]);
  r.clock.t += 10 * 60_000;
  assert.equal((await r.call('POST', '/api/demo/chat', {})).status, 503);
  assert.equal(await failing(), since, 'since the first failure, not the last');

  r.fake.chaos.errorRate = 0;
  assert.equal((await r.call('POST', '/api/ops/simulate', { count: 1 }, r.token)).json.started, 1);
  assert.equal(chats(), 1, 'made before the answer');
  assert.equal(await failing(), undefined);
  await r.close();
});

test('"try again in a minute" is said only while that may help', () => {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  assert.match(noNewParcel(ago(1)), /Try again in a minute/);
  assert.doesNotMatch(noNewParcel(ago(10)), /minute/);
  assert.equal(trouble({ message: 'the TMS refused the test NDR', body: { failing_since: ago(10) } }), noNewParcel(ago(10)));
});

test('every answer tells the browser not to guess, not to leak the chat link, and not to be framed', async () => {
  const r = await desk();
  for (const url of ['/health', '/api/demo', '/api/nothing']) {
    const { headers } = await r.app.inject({ url });
    assert.deepEqual(
      [headers['x-content-type-options'], headers['referrer-policy'], headers['x-frame-options']],
      ['nosniff', 'same-origin', 'SAMEORIGIN'],
      url,
    );
  }
  await r.close();
});
