// What the desk is told before and after it acts: the next question, a repeated write, too many runs, a key instead of words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers.ts';
import { reconcileOnce } from '../server/src/reconcile.ts';
import { TEMPLATES } from '../server/src/agent/templates.ts';
import { istDate } from '../tools/fake-tms.ts';
import { minutes, needOf, notLoaded, rupees } from '../web/src/labels.ts';
import { describe, pressed } from '../web/src/pages/timeline.ts';

async function desk() {
  const r = await rig();
  r.ctx.config.ownTmsKey = r.key;
  const token = (await r.call('POST', '/api/ops/login', { name: 'Fatima', password: r.ctx.config.opsPassword })).json.token as string;
  return {
    ...r,
    post: (id: string, what: string, body: object = {}) => r.call('POST', `/api/ops/conversations/${id}/${what}`, body, token),
    view: async (id: string) => (await r.call('GET', '/api/ops/conversations/' + id, undefined, token)).json,
    list: async (query = '') => (await r.call('GET', '/api/ops/conversations?' + query, undefined, token)).json.conversations,
    chat: async (c: { token: string }, ...texts: string[]) => {
      for (const text of texts) await r.call('POST', `/api/chat/${c.token}/messages`, { text });
    },
    book: (days: number, slot: string) => ({ action: 'reattempt', date: istDate(r.clock.t, days), slot }),
    open: async (ndr: object = {}) => {
      const awb = await r.newNdr({ ...ndr });
      return { awb, ...(await r.live(awb)) };
    },
  };
}

test('before the hand-back the desk reads the very words that the customer will get', async () => {
  const r = await desk();
  const c = await r.open({ reason_code: 'ADDRESS_ISSUE' });
  await r.chat(c, 'I have already received it');
  assert.equal((await r.view(c.id)).after_handback, null, 'nobody has taken it over, so there is nothing to hand back');
  await r.post(c.id, 'takeover');
  const v = await r.view(c.id);
  assert.equal(v.queue.handoff, 'customer_received', 'the page offers to close the chat first');
  await r.post(c.id, 'handback');
  const last = (await r.view(c.id)).messages.at(-1);
  assert.deepEqual([last.template_key, last.text], ['question', v.after_handback]);

  // A finished chat asks nothing, and nor does one whose customer has said STOP elsewhere.
  const done = await r.open({ customer_phone: '+919800000001' });
  await r.post(done.id, 'takeover');
  await r.post(done.id, 'actions', r.book(1, 'evening'));
  assert.equal((await r.view(done.id)).after_handback, null);
  const stopped = await r.open();
  await r.post(stopped.id, 'takeover');
  await r.chat(await r.open(), 'STOP');
  assert.equal((await r.view(stopped.id)).after_handback, null);
  await r.close();
});

test('an outcome that is saved already: the desk hears it, the customer does not, and it stays one outcome with one proof', async () => {
  const r = await desk();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening', 'yes');
  const before = await r.view(c.id);
  r.clock.t += 60 * 60_000;
  const again = await r.post(c.id, 'actions', { ...r.book(1, 'evening'), bookings: 1 });
  assert.deepEqual([again.status, again.json.status, again.json.already], [200, 'applied', true]);
  const after = await r.view(c.id);
  assert.equal(after.messages.length, before.messages.length);
  assert.equal(after.conversation.resolved_at, before.conversation.resolved_at);
  assert.equal(after.events.filter((e: { type: string }) => e.type === 'resolved').length, 1);
  assert.deepEqual(after.proofs, before.proofs, 'the customer’s yes stays the proof');
  assert.equal(r.applied(c.awb).length, 1);
  // Another slot is news, so the customer hears about it as always.
  const other = await r.post(c.id, 'actions', { ...r.book(2, 'morning'), bookings: 1 });
  assert.equal(other.json.already, undefined);
  assert.equal((await r.view(c.id)).messages.length, after.messages.length + 1);
  await r.close();
});

test('one run too many: the desk is told how many the courier has, and never to record one more', async () => {
  const r = await desk();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening', 'yes');
  r.tenant().state.get(c.awb)!.timeline.push({ at: '', event: 'REATTEMPT_SCHEDULED' });
  r.clock.t += 3 * 60_000;
  await reconcileOnce(r.ctx);
  const { queue } = await r.view(c.id);
  assert.equal(queue.runs, 2);
  const [row] = await r.list('needs_ops=1');
  assert.equal(needOf(row)!.why, 'The courier has 2 runs for this parcel');
  // A write that is missing is the other difference, and has no such number.
  const missing = await r.open({ customer_phone: '+919800000001' });
  await r.chat(missing, 'tomorrow evening', 'yes');
  Object.assign(r.tenant().state.get(missing.awb)!, { reattempt: null, timeline: [] });
  r.clock.t += 3 * 60_000;
  await reconcileOnce(r.ctx);
  const v = await r.view(missing.id);
  assert.deepEqual([v.conversation.flag, v.queue.runs], ['tms_differs', null]);
  await r.close();
});

test('a key on the call is shown as a key, not as words that the customer said', async () => {
  const r = await desk();
  const c = await r.open();
  const voice = async (body: object) => (await r.call('POST', `/api/chat/${c.token}/voice`, body)).json;
  await r.chat(c, 'hello');
  let at = (await voice({ event: 'answer' })).at;
  for (const digit of ['1', '1', '1', '1']) at = (await voice({ event: 'key', digit, at })).at;
  const v = await r.view(c.id);
  const of = (id: number) => v.messages.find((m: { id: number }) => m.id === id);
  const [proof] = v.proofs;
  assert.deepEqual(of(proof.answer).pressed, { key: '1', means: 'yes' });
  assert.equal(pressed(of(proof.answer).pressed), 'Pressed 1 on the call (yes)');
  assert.equal(v.messages.find((m: { text: string }) => m.text === 'hello').pressed, undefined, 'typed words stay words');
  assert.ok(v.messages.filter((m: { sender: string }) => m.sender !== 'customer').every((m: { pressed?: unknown }) => !m.pressed));
  await r.close();
});

test('a promise is stopped in Hindi, Tamil and Hinglish too, and ordinary sentences are not', async () => {
  const r = await desk();
  const c = await r.open();
  const answer = async (text: string) => (await r.post(c.id, 'messages', { text })).json.error;
  for (const text of [
    'आपके पैसे वापस मिल जाएंगे',
    'आपको रिफ़ंड मिलेगा',
    'आपको रिफंड मिलेगा',
    'हम कैशबैक देंगे',
    'उचित मुआवज़ा मिलेगा',
    'உங்கள் பணம் திருப்பி தரப்படும்',
    'உங்களுக்கு ரீஃபண்ட் கிடைக்கும்',
    'உங்களுக்கு சலுகை தருகிறோம்',
    'aapke paise wapis mil jayenge',
  ]) {
    assert.equal(await answer(text), 'looks_like_a_promise', text);
  }
  for (const text of [
    'हम कल शाम को आएंगे। पैसे तैयार रखिए।',
    'நாளை மாலை வருவோம். பணம் தயாராக வைத்திருங்கள்.',
    'Kal shaam ko aayenge, paise ready rakhiye.',
    'Please keep the money ready.',
  ]) {
    assert.equal(await answer(text), undefined, text);
  }
  await r.close();
});

test('every sentence of the agent has a name that the desk can read, and small figures read well', () => {
  const said = (template: string) => describe('message_out', { template }).text;
  // The rest is read out on the call, or stands at the head or the end of another message.
  const messages = Object.keys(TEMPLATES).filter((key) => !/^(voice_|lead_|offer_visit$|not_saved_other$)/.test(key));
  assert.deepEqual(
    messages.filter((key) => said(key) === 'Agent sent a message'),
    [],
  );
  assert.equal(said('confirm_reattempt'), 'Agent read the outcome back and asked for a yes');
  assert.equal(said('something_new'), 'Agent sent a message');
  assert.deepEqual([rupees(0.3), rupees(0), rupees(12), rupees(99999)], ['₹0.30', '₹0', '₹12', '₹99,999']);
  assert.deepEqual([minutes(0.4), minutes(1), minutes(90), minutes(null)], ['under 1 min', '1 min', '1.5 h', 'none yet']);
  assert.equal(notLoaded({ message: 'Failed to fetch', body: null }), 'The server did not answer. Check the connection, then load the page again.');
});

test('settled and closed chats are never on top of the list by risk', async () => {
  const r = await desk();
  const closed = await r.open({ cod_amount: 9000, customer_phone: '+919800000001' });
  await r.post(closed.id, 'close', { note: 'nothing_to_do' });
  const open = await r.open({ cod_amount: 100 });
  assert.deepEqual(
    (await r.list('sort=risk')).map((c: { id: string }) => c.id),
    [open.id, closed.id],
  );
  await r.close();
});
