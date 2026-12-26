// What a judge proved on commit 1f76cf1, on 26 Dec: a read-back that outlives the desk, writes that a restart or a STOP catches half-way,
// two chats about one parcel at the same moment, and what the desk's screen lets through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faulty, answer, never } from './faulty.ts';
import { until } from './helpers.ts';
import { maskChat } from '../server/src/nlu/mask.ts';
import { reminderTick } from '../server/src/scheduler.ts';

const WEDNESDAY = '2026-12-30';
const ADDRESS = 'Flat 9, Rose Villa, MG Road, near City Mall, pincode 411001';
const actions = (writes: { action: string }[]) => writes.map((w) => w.action);

// ---- 1. a hand-back voids every read-back ------------------------------------------------------------------

test('a payment switch read back before the desk took over is not written on a yes that answered the desk', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked();
  await r.say(id, 'yes');
  await r.say(id, 'can I pay online?');
  await r.press(id, 'takeover');
  await r.press(id, 'messages', { text: 'Shall the rider call you before he comes?' });
  await r.press(id, 'handback');
  await r.say(id, 'yes');
  assert.deepEqual(actions(r.applied(awb)), ['reattempt']);
  assert.deepEqual([r.state(id).state, r.state(id).outcome], ['RESOLVED', 'reattempt'], 'the booking stands');
  assert.equal(r.events(id, 'read_back_dropped').length, 1, 'and the timeline says what became of the switch');
  // Whoever still wants it asks again, reads it back again, and gets it.
  assert.match((await r.say(id, 'can I pay online?'))[0], /online/);
  await r.say(id, 'yes');
  assert.deepEqual(actions(r.applied(awb)), ['reattempt', 'payment-mode']);
  await r.close();
});

// ---- 2. a restart while the desk replaces a write ----------------------------------------------------------------

test('a restart while the desk replaces an unanswered booking: the old row is closed, and the desk can close the chat', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked();
  r.net.fault = async () => answer(500);
  await r.say(id, 'yes');
  r.net.fault = async (req) => (req.method === 'GET' ? answer(500) : never());
  void r.desk(id, r.book(WEDNESDAY, 'morning'));
  await until(() => r.rows().length === 2);
  r.ctx.locks.clear(); // the process ends here, and the next one finds two open rows
  r.net.fault = null;
  const before = r.events(id, 'handoff_to_ops').length;
  for (let i = 0; i < 5; i++) await r.retry(31);
  assert.deepEqual(
    r.rows().map((w) => w.status),
    ['superseded', 'applied'],
  );
  assert.deepEqual(
    r.applied(awb).map((w) => (w.body as { date: string }).date),
    [WEDNESDAY],
  );
  assert.ok(r.events(id, 'handoff_to_ops').length - before <= 1, 'the desk hears of it once at most');
  assert.deepEqual([r.state(id).state, r.state(id).flag], ['RESOLVED', '']);
  assert.deepEqual(await r.press(id, 'close', { note: 'nothing_to_do' }), { ok: true });
  await r.close();
});

test('the same when the row of the desk has its turn first: the old one is closed with it, and nobody is called', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked();
  r.net.fault = async () => answer(500);
  await r.say(id, 'yes');
  r.clock.t += 20 * 60_000;
  await r.retry(1); // tried again just now, and so late that the next try is 20 minutes away
  r.net.fault = async (req) => (req.method === 'GET' ? answer(500) : never());
  void r.desk(id, r.book(WEDNESDAY, 'morning'));
  await until(() => r.rows().length === 2);
  r.ctx.locks.clear();
  r.net.fault = null;
  const before = r.events(id, 'handoff_to_ops').length;
  await r.retry(1);
  assert.deepEqual(
    r.rows().map((w) => w.status),
    ['superseded', 'applied'],
  );
  await r.retry(31);
  assert.deepEqual([r.applied(awb).length, r.events(id, 'handoff_to_ops').length, r.state(id).flag], [1, before, '']);
  await r.close();
});

// ---- 3. one parcel, two NDRs --------------------------------------------------------------------------------------

test('two NDRs of one parcel, a yes in both chats at the same moment: one courier run', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked();
  const again = structuredClone(r.tenant().ndrs.get(awb));
  Object.assign(again, { ndr_id: again.ndr_id + 'B', attempt_no: 2, attempted_at: new Date(r.clock.t + 1000).toISOString() });
  r.tenant().ndrs.set(awb, again);
  const second = await r.start(awb);
  await r.say(second.id, 'wednesday morning');
  r.net.fault = async (req, real) => {
    const x = await real();
    if (req.method === 'GET') await new Promise((s) => setTimeout(s, 100));
    return x;
  };
  await Promise.all([r.say(id, 'yes'), r.say(second.id, 'yes')]);
  assert.equal(r.applied(awb).length, 1);
  assert.deepEqual([r.state(id).state, r.state(second.id).state], ['RESOLVED', 'WITH_OPS']);
  assert.equal(r.ctx.locks.size, 0);
  await r.close();
});

// ---- 4. an address or a payment for a parcel that no longer comes ------------------------------------------------------

test('returned or delivered in the TMS: no address and no payment link is written, and nobody hears about a next delivery', async () => {
  const r = await faulty();
  for (const [says, reason] of [
    [ADDRESS, 'ADDRESS_ISSUE'],
    ['I will pay online', 'COD_NOT_READY'],
  ]) {
    for (const over of ['rto', 'DELIVERED']) {
      const { id, awb } = await r.asked(says, { reason_code: reason });
      if (over === 'rto') await r.inTms(awb, 'rto', { reason: 'by phone' });
      else r.tenant().state.get(awb)!.final = over;
      const before = r.applied(awb).length;
      assert.match((await r.say(id, 'yes')).join(), /already recorded/);
      assert.equal(r.applied(awb).length, before);
      assert.equal(r.state(id).state, 'WITH_OPS');
      assert.equal(r.events(id, 'tms_write_blocked')[0].reason, 'tms_holds_another_plan');
    }
    // A run that somebody booked is no reason against either: it goes to the new address.
    const { id, awb } = await r.asked(says, { reason_code: reason });
    await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
    await r.say(id, 'yes');
    assert.equal(r.applied(awb).length, 2);
    assert.equal(r.state(id).state, 'RESOLVED');
  }
  await r.close();
});

test('one yes for an address and a time looks once: the answer to the first write shows the shipment to the second', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked(`${ADDRESS}, and come tomorrow evening`, { reason_code: 'ADDRESS_ISSUE' });
  r.net.reads = 0;
  await r.say(id, 'yes');
  assert.deepEqual(actions(r.applied(awb)), ['address', 'reattempt']);
  assert.equal(r.net.reads, 1);
  // Not kept for the next yes: the desk may have booked in between.
  const b = await r.asked(ADDRESS, { reason_code: 'ADDRESS_ISSUE' });
  await r.say(b.id, 'yes');
  await r.inTms(b.awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
  await r.say(b.id, 'tomorrow evening');
  await r.say(b.id, 'yes');
  assert.deepEqual(actions(r.applied(b.awb)), ['address', 'reattempt']);
  await r.close();
});

test('the answer to the address write shows a run that somebody booked meanwhile: no second one', async () => {
  const r = await faulty();
  const { id, awb } = await r.asked(`${ADDRESS}, and come tomorrow evening`, { reason_code: 'ADDRESS_ISSUE' });
  r.net.fault = async (req, real) => {
    if (req.url.endsWith('/address')) await r.inTms(awb, 'reattempt', { date: WEDNESDAY, slot: 'morning' });
    return real();
  };
  await r.say(id, 'yes');
  assert.deepEqual(actions(r.applied(awb)), ['reattempt', 'address']);
  assert.equal(r.state(id).state, 'WITH_OPS');
  await r.close();
});

// ---- 5. a STOP while a write waits for its turn -------------------------------------------------------------------------

test('a STOP while the booking waits for its turn under the rate limit: the booking is never sent, the opt-out is', async () => {
  const r = await faulty();
  for (const waitsAfter429 of [false, true]) {
    const { id, awb } = await r.asked();
    let go = () => {};
    let waiting = false;
    const gate = new Promise<void>((done) => {
      go = done;
    });
    const real = r.ctx.limiter.acquire;
    let turn = 0;
    // The first turn is for the look, the second for the booking, and the third after the TMS said "too many".
    r.ctx.limiter.acquire = async (...a) => {
      if (++turn === (waitsAfter429 ? 3 : 2)) {
        waiting = true;
        await gate;
      }
      return real.apply(r.ctx.limiter, a);
    };
    if (waitsAfter429) r.net.fault = async (req, send) => (req.method === 'POST' ? answer(429, 'RATE', { 'retry-after': '0.01' }) : send());
    const yes = r.say(id, 'yes');
    await until(() => waiting);
    r.net.fault = null;
    const stop = r.say(id, 'STOP');
    await until(() => r.rows().at(-1)!.action === 'opt_out');
    go();
    assert.deepEqual(await yes, []);
    assert.match((await stop).join(), /won't get any more/);
    r.ctx.limiter.acquire = real;
    await r.retry(31);
    assert.deepEqual(actions(r.applied(awb)), ['opt-out']);
    assert.deepEqual(
      r
        .rows()
        .slice(-2)
        .map((w) => w.status),
      ['cancelled', 'applied'],
    );
    assert.equal(r.events(id, 'tms_write_blocked').at(-1).reason, 'customer_opted_out');
  }
  await r.close();
});

// ---- 10. a reminder after a restart -------------------------------------------------------------------------------------------

test('a yes that a restart cut off is not asked for again: the retry job finishes it, or the desk hears that it cannot', async () => {
  const r = await faulty();
  for (const down of [false, true]) {
    const { id, awb } = await r.asked();
    r.net.fault = () => never();
    const rows = r.rows().length;
    void r.say(id, 'yes');
    await until(() => r.rows().length > rows);
    r.ctx.locks.clear();
    r.clock.t += 61 * 60_000;
    r.net.fault = down ? async () => answer(500) : null;
    assert.deepEqual(await reminderTick(r.ctx), { reminders: 0, handoffs: 0 });
    await r.retry(1);
    assert.equal(r.events(id, 'reminder_sent').length, 0);
    assert.equal(r.applied(awb).length, down ? 0 : 1);
    if (!down) assert.match(r.lastOf(id), /booked for tomorrow/);
    else
      assert.deepEqual(
        [r.state(id).state, r.events(id, 'handoff_to_ops').at(-1)?.reason],
        ['WITH_OPS', 'write_unconfirmed'],
        'nobody would hear of it otherwise',
      );
    r.net.fault = null;
    await r.retry(31);
    assert.deepEqual([r.applied(awb).length, r.state(id).state], [1, 'RESOLVED']);
  }
  await r.close();
});

// ---- 6. a hand-back does not clear what the desk has not settled --------------------------------------------------------------

test('a wish after a STOP, a TMS that differs, a city to check: a hand-back is asked twice and leaves them on the list', async () => {
  const r = await faulty();
  for (const flag of ['wish_after_stop', 'tms_differs', 'pincode_region']) {
    const { id } = await r.asked();
    await r.say(id, 'yes');
    if (flag === 'wish_after_stop') for (const text of ['STOP', 'ok please deliver tomorrow morning']) await r.say(id, text);
    else r.ctx.db.run('UPDATE conversations SET flag = ? WHERE id = ?', flag, id);
    assert.equal(r.state(id).flag, flag);
    await r.press(id, 'takeover');
    // A message to the customer does not call the courier, nor does it say which city is right.
    if (flag !== 'wish_after_stop') await r.press(id, 'messages', { text: 'We are looking into it.' });
    assert.deepEqual(await r.press(id, 'handback'), { error: 'customer_waits' }, flag);
    assert.deepEqual(await r.press(id, 'handback', { anyway: true }), { ok: true });
    assert.deepEqual([r.state(id).flag, await r.onDesk(id)], [flag, true]);
    // The way out: a person says that it is done.
    assert.deepEqual(await r.press(id, 'close', { note: 'nothing_to_do' }), { ok: true });
    assert.deepEqual([r.state(id).flag, await r.onDesk(id)], ['', false]);
    assert.equal(r.state(id).state, flag === 'wish_after_stop' ? 'OPTED_OUT' : 'RESOLVED');
  }
  // The other way out: the right address is recorded, and the hand-back is a plain one.
  const { id } = await r.asked();
  await r.say(id, 'yes');
  r.ctx.db.run("UPDATE conversations SET flag = 'pincode_region' WHERE id = ?", id);
  await r.press(id, 'takeover');
  await r.desk(id, { action: 'address', line1: 'Flat 9, Rose Villa', landmark: 'City Mall', pincode: '411001' });
  assert.deepEqual(await r.press(id, 'handback'), { ok: true });
  assert.equal(await r.onDesk(id), false);
  await r.close();
});

// ---- 7. a phone number in the masked chat, however it is typed --------------------------------------------------------------------

test('phone numbers and UPI ids are hidden whatever stands between the pieces; dates, hours and amounts stay', () => {
  const shown = (text: string, sender = 'customer') => maskChat([{ sender, text, template_key: null }], 'Asha Rao')[0].text;
  for (const t of [
    '987.654.3210',
    '987/654/3210',
    '(987) 654-3210',
    '987,654,3210',
    '987_654_3210',
    '987–654–3210',
    '987*654*3210',
    '[987][654][3210]',
    '98/76/54/32/10',
    '9.8.7.6.5.4.3.2.1.0',
    '98,765 43,210',
    '987 . 654 . 3210',
    '+91 (0) 98765,43210',
    '९८७.६५४.३२१०',
    '987.654.32',
  ]) {
    for (const sender of ['customer', 'ops']) assert.doesNotMatch(shown(`call ${t} please`, sender), /\p{N}/u, `${sender}: ${t}`);
    assert.match(shown(`call ${t} please`), /^call .* please$/);
  }
  for (const t of ['asha.r-okicici', 'asha okaxis', 'asha.r_ybl', 'asha.r[at]oksbi', 'asha [at] gmail.com', 'asha(at)gmail(dot)com', 'asha.r-paytm'])
    assert.match(shown('it is ' + t), /^it is [• ]+$/, t);
  for (const t of [
    '₹1,499',
    'Rs 1,49,999.00 only',
    '29/12/2026',
    '29.12.2026',
    '28-12-2026',
    '29/12, 30/12, 31/12',
    '29/12/2026 10-12',
    '8-12, 12-16, 16-20',
    '16.00-20.00',
    '10:30 - 12:30',
    'at 6:30',
    'at 5, 6 or 7',
    'tomorrow evening 4-6',
    'pay by bhim upi',
    'google pay-upi',
    'my gmail does not open',
  ])
    assert.equal(shown(t), t);
});

// ---- 8. the search is no way to find out a number -----------------------------------------------------------------------------------

test('a phone number is found by its last four digits or as a whole, and cannot be guessed digit by digit', async () => {
  const r = await faulty();
  const awb = await r.newNdr({ customer_phone: '+91 98765-01234' });
  const { id } = await r.start(awb);
  const find = async (text: string) =>
    (await r.fatima('POST', '/search', { find: text, source: 'eval' })).conversations.map((c: { id: string }) => c.id);
  for (const text of ['1234', '9876501234', '98765 01234', '+91 98765-01234', '09876501234', awb, awb.slice(-6)])
    assert.deepEqual(await find(text), [id], text);
  for (const text of ['01234', '501234', '6501234', '876501234', '19876501234', '98765']) assert.deepEqual(await find(text), [], text);
  await r.close();
});

// ---- 9. the login in an address --------------------------------------------------------------------------------------------------------

test('a login in the address opens nothing, the live stream included: addresses end up in logs', async () => {
  const r = await faulty();
  const { token } = (await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword })).json;
  for (const path of ['conversations', 'facets', 'metrics', 'brands']) {
    assert.equal((await r.call('GET', `/api/ops/${path}?token=${token}`)).status, 401, path);
    assert.equal((await r.call('GET', `/api/ops/${path}`, undefined, token)).status, 200, path);
  }
  const base = await r.app.listen({ port: 0 });
  const stop = new AbortController();
  assert.equal((await fetch(`${base}/api/ops/stream?token=${token}`)).status, 401);
  assert.equal((await fetch(`${base}/api/ops/stream`, { signal: stop.signal, headers: { cookie: 'desk_login=' + token } })).status, 200);
  assert.equal((await fetch(`${base}/api/ops/stream`, { headers: { cookie: 'desk_login=nonsense' } })).status, 401);
  stop.abort();
  await r.close();
});

test('the support address of the brand is no secret; an e-mail of the customer is one, also inside our read-back', () => {
  const agent = (text: string) => maskChat([{ sender: 'agent', text, template_key: null }], 'Asha Rao')[0].text;
  assert.match(agent('You can also reach them directly: support@dellivery.example.'), /support@dellivery\.example/);
  assert.doesNotMatch(agent('Let me read that back: Flat 4, asha@okaxis, pincode 411045. Is that right?'), /asha|411045/i);
});
