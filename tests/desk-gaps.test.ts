// What two judges missed at the desk on 25 Dec: reading the chat before the details are open, a yes after the takeover, a request
// that a hand-back must not drop, and a customer who comes back after a STOP. The masking itself is tested in privacy-and-strangers.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers.ts';
import { istDate } from '../tools/fake-tms.ts';
import { needOf } from '../web/src/labels.ts';

async function deskRig() {
  const r = await rig();
  const login = async (name: string) => (await r.call('POST', '/api/ops/login', { name, password: r.ctx.config.opsPassword })).json.token as string;
  const [fatima, arjun] = [await login('Fatima'), await login('Arjun')];
  const post = (id: string, what: string, body: object = {}) => r.call('POST', `/api/ops/conversations/${id}/${what}`, body, fatima);
  const view = async (id: string, reveal = '', token = fatima) =>
    (await r.call('GET', `/api/ops/conversations/${id}${reveal && '?reveal=' + reveal}`, undefined, token)).json;
  const chat = async (c: { token: string }, ...texts: string[]) => {
    let replies = [];
    for (const text of texts) replies = (await r.call('POST', `/api/chat/${c.token}/messages`, { text })).json.messages;
    return replies as { text: string }[];
  };
  return {
    ...r,
    fatima,
    arjun,
    post,
    view,
    chat,
    open: async (ndr: object = {}) => {
      const awb = await r.newNdr({ customer_name: 'Asha Rao', ...ndr });
      return { awb, ...(await r.live(awb)) };
    },
  };
}
const ADDRESS = 'Flat 12, Rose Villa, MG Road, near SBI ATM, 411045';

test('while the details are open, new messages come readable, and the timeline has one line for that look', async () => {
  const r = await deskRig();
  const c = await r.open({ reason_code: 'ADDRESS_ISSUE' });
  const looks = async () => (await r.view(c.id)).events.filter((e: any) => e.type === 'pii_revealed').map((e: any) => e.data.by);
  await r.view(c.id, '1');
  for (const text of ['Flat 12, Rose Villa', 'near SBI ATM', '411045']) {
    await r.chat(c, text);
    assert.ok(
      (await r.view(c.id, 'still')).messages.some((m: any) => m.text === text),
      text,
    );
  }
  assert.deepEqual(await looks(), ['Fatima']);
  // Somebody who has not looked yet cannot slip in as a refresh, and neither can yesterday's look.
  await r.view(c.id, 'still', r.arjun);
  assert.deepEqual(await looks(), ['Fatima', 'Arjun']);
  r.clock.t += 13 * 3600_000;
  await r.view(c.id, 'still');
  await r.view(c.id, '1');
  assert.deepEqual(await looks(), ['Fatima', 'Arjun', 'Fatima', 'Fatima']);
  await r.close();
});

test('a yes after the takeover books nothing, and the desk gets what was read back as the start of its form', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening');
  assert.equal((await r.view(c.id)).proofs.at(-1).late, undefined);
  await r.post(c.id, 'takeover');
  await r.chat(c, 'yes');
  assert.equal(r.applied(c.awb).length, 0);
  let v = await r.view(c.id);
  const booking = { action: 'reattempt', date: istDate(r.clock.t, 1), slot: 'evening' };
  assert.deepEqual([v.proofs.at(-1).late, v.proofs.at(-1).yes, v.open], [v.messages.at(-1).id, false, booking]);
  // The last word counts, and what they say after a message of the desk answers that message.
  await r.chat(c, 'no wait');
  assert.equal((await r.view(c.id)).proofs.at(-1).late, undefined);
  await r.chat(c, 'yes');
  assert.ok((await r.view(c.id)).proofs.at(-1).late);
  await r.post(c.id, 'messages', { text: 'Shall we forget about it?' });
  await r.chat(c, 'yes');
  assert.equal((await r.view(c.id)).proofs.at(-1).late, undefined);
  // The person presses the button: one booking, through the same outbox.
  assert.equal((await r.post(c.id, 'actions', booking)).status, 200);
  await r.post(c.id, 'actions', booking);
  v = await r.view(c.id);
  assert.deepEqual([r.applied(c.awb).length, v.open, v.proofs.length, v.proofs.at(-1).by], [1, null, 1, 'Fatima']);
  await r.close();
});

test('an address that was read back starts the form only while the details are shown', async () => {
  const r = await deskRig();
  const c = await r.open({ reason_code: 'ADDRESS_ISSUE' });
  await r.chat(c, ADDRESS);
  await r.post(c.id, 'takeover');
  assert.deepEqual((await r.view(c.id)).open, { action: 'address' });
  assert.deepEqual((await r.view(c.id, '1')).open, {
    action: 'address',
    line1: 'Flat 12, Rose Villa, MG Road',
    landmark: 'SBI ATM',
    pincode: '411045',
  });
  await r.close();
});

test('handing back a chat in which the customer still waits is asked twice, and keeps it on the list', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening', 'yes', 'actually make it Monday');
  assert.equal(r.state(c.id).flag, 'wrote_again');
  await r.post(c.id, 'takeover');
  const no = await r.post(c.id, 'handback');
  assert.deepEqual([no.status, no.json.error], [409, 'customer_waits']);
  assert.equal((await r.view(c.id)).conversation.human, true);
  assert.equal((await r.post(c.id, 'handback', { anyway: true })).status, 200);
  const v = await r.view(c.id);
  assert.deepEqual([v.conversation.human, v.conversation.flag, v.queue.needs], [false, 'wrote_again', 1]);
  // Once the desk has written, nobody waits and nothing is asked.
  await r.post(c.id, 'takeover');
  await r.post(c.id, 'messages', { text: 'We will see to it.' });
  assert.equal((await r.post(c.id, 'handback')).status, 200);
  assert.equal(r.state(c.id).flag, '');
  // A new message after that is a new request.
  await r.post(c.id, 'takeover');
  await r.chat(c, 'so is it Monday now?');
  assert.equal((await r.post(c.id, 'handback')).status, 409);
  await r.close();
});

test('a clear wish after a STOP gets no answer, and goes on the list of the desk', async () => {
  const r = await deskRig();
  for (const wish of [
    'ok please deliver tomorrow morning',
    'actually I want my parcel',
    'I did not mean to stop, please deliver',
    'please pay online link',
    'kal shaam ko bhej do',
    'कल सुबह भेज दो',
    'நாளைக்கு காலை கொண்டு வாங்க',
    'please ask someone to call me',
  ]) {
    const c = await r.open({ customer_phone: '98' + String(r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM shipments')!.n).padStart(8, '0') });
    await r.chat(c, 'STOP');
    for (const text of ['ok', 'thanks', 'STOP', 'stop messaging me', 'why did you message me at all']) assert.deepEqual(await r.chat(c, text), []);
    assert.equal(r.state(c.id).flag, '', 'nothing to phone about yet');
    const before = (await r.view(c.id)).messages.length;
    assert.deepEqual(await r.chat(c, wish, wish), [], 'rule 4: silence');
    const v = await r.view(c.id);
    assert.deepEqual(
      [v.conversation.state, v.conversation.flag, v.queue.needs, v.messages.length],
      ['OPTED_OUT', 'wish_after_stop', 1, before + 2],
      wish,
    );
    assert.match(needOf({ ...v.queue, flag: v.conversation.flag })!.why, /Messages are stopped, and now the customer asks/);
    assert.equal(v.events.filter((e: any) => e.type === 'wish_after_stop').length, 1);
    assert.deepEqual(
      r.applied(c.awb).map((w) => w.action),
      ['opt-out'],
    );
    // The person has phoned: the chat leaves the list and stays stopped.
    assert.equal((await r.post(c.id, 'close', { note: 'settled_elsewhere' })).status, 200);
    assert.deepEqual([r.state(c.id).state, r.state(c.id).flag], ['OPTED_OUT', '']);
    assert.equal((await r.post(c.id, 'close', { note: 'settled_elsewhere' })).status, 409);
  }
  // The same when the STOP came in another chat of the same customer.
  const [a, b] = [await r.open({ customer_phone: '9811111111' }), await r.open({ customer_phone: '9811111111' })];
  await r.chat(a, 'STOP');
  assert.deepEqual(await r.chat(b, 'deliver it tomorrow evening'), []);
  assert.deepEqual([r.state(b.id).state, r.state(b.id).flag], ['OPTED_OUT', 'wish_after_stop']);
  await r.close();
});

test('a new address that the desk saves answers the open request, so the chat leaves the list', async () => {
  const r = await deskRig();
  const c = await r.open();
  await r.chat(c, 'tomorrow evening', 'yes', 'my address is wrong, please change it');
  assert.equal((await r.view(c.id)).conversation.flag, 'wrote_again');
  await r.post(c.id, 'takeover');
  assert.equal(
    (await r.post(c.id, 'actions', { action: 'address', line1: 'Flat 12, Rose Villa', landmark: 'SBI ATM', city: 'Pune', pincode: '411045' })).status,
    200,
  );
  assert.equal((await r.view(c.id)).conversation.flag, '');
  await r.close();
});
