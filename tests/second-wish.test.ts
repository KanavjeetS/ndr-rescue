// An address (or a switch to online payment) and a delivery time are two different things, and customers ask for both:
// "the new address is ..., and come tomorrow evening". One read-back covers both, one yes writes both, and there is
// never more than one booking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryUnknownWrites } from '../server/src/scheduler.ts';
import { rig } from './helpers.ts';

const TOMORROW = '2026-12-29';
const ADDRESS = '12, Rose Villa, MG Road, near City Mall, 560001';

/** A chat about an NDR of this kind. Returns its writes as "address", "reattempt 2026-12-29 evening". */
async function chat(says: string[], ndr: Record<string, unknown> = { reason_code: 'ADDRESS_ISSUE' }) {
  const r = await rig();
  const awb = await r.newNdr({ language: 'en', payment_mode: 'COD', cod_amount: 1499, ...ndr });
  const { id } = await r.start(awb);
  let last: string[] = [];
  for (const text of says) last = await r.say(id, text);
  const writes = r.applied(awb).map((w) => (w.action === 'reattempt' ? `reattempt ${w.body.date} ${w.body.slot}` : w.action));
  const state = r.state(id);
  await r.close();
  return { last, writes, state };
}

test('a time named beside the address is read back with it, and one yes saves both', async () => {
  const first = await chat([`${ADDRESS}. And please deliver tomorrow evening`]);
  assert.match(first.last[0], /Rose Villa.*City Mall.*560001.*come there tomorrow .*evening.*right\?/);
  assert.deepEqual(first.writes, []);

  for (const [text, yes] of [
    [`${ADDRESS}. And please deliver tomorrow evening`, 'yes'],
    ['Makan no 210, Sector 45, Huda market ke paas, pincode 122003. Aur kal shaam ko bhejna', 'haan'],
    ['मकान नंबर 12, गली 4, शिव मंदिर के पास, 110006। कल शाम को भेजिए', 'हाँ'],
    ['9, ராஜாஜி தெரு, தாம்பரம், மார்க்கெட் அருகில், 600045. நாளை மாலை கொண்டு வாங்க', 'ஆம்'],
  ]) {
    const both = await chat([text, yes]);
    assert.deepEqual(both.writes, ['address', `reattempt ${TOMORROW} evening`], text);
    assert.equal(both.state.state, 'RESOLVED');
  }
});

test('a time named only with the yes was not read back, so it gets a read-back of its own', async () => {
  const c = await chat([ADDRESS, 'yes, and come tomorrow evening']);
  assert.deepEqual(c.writes, ['address']);
  assert.match(c.last.at(-1)!, /tomorrow .*evening.*Shall I book it\?/);
  assert.deepEqual((await chat([ADDRESS, 'yes, and come tomorrow evening', 'yes'])).writes, ['address', `reattempt ${TOMORROW} evening`]);
});

test('a time while the address is being agreed belongs to it; "no" and a time replaces it', async () => {
  const joined = await chat([ADDRESS, 'tomorrow evening please']);
  assert.match(joined.last[0], /Rose Villa.*tomorrow .*evening/);
  const instead = await chat([ADDRESS, 'no, the old address is fine. come tomorrow evening', 'yes']);
  assert.deepEqual(instead.writes, [`reattempt ${TOMORROW} evening`]);
});

test('after the address is saved the customer may still name a day, once', async () => {
  const invited = await chat([ADDRESS, 'yes']);
  assert.match(invited.last[0], /address is updated.*day and time/);
  const c = await chat([ADDRESS, 'yes', 'tomorrow morning', 'yes', 'no, make it evening']);
  assert.deepEqual(c.writes, ['address', `reattempt ${TOMORROW} morning`], 'a second booking is for the desk');
  assert.equal(c.state.flag, 'wrote_again');
  assert.deepEqual((await chat([ADDRESS, 'yes', 'thanks'])).writes, ['address']);
});

test('online payment and a time: both are written, and nobody is told to keep cash ready', async () => {
  const c = await chat(['i will pay online, please bring it tomorrow morning', 'yes'], { reason_code: 'COD_NOT_READY' });
  assert.deepEqual(c.writes, ['payment-mode', `reattempt ${TOMORROW} morning`]);
  assert.doesNotMatch(c.last.join(' '), /cash/);
  // Changing from a booking to online payment is a change of mind: only what was read back is written.
  assert.deepEqual((await chat(['tomorrow evening', 'forget it, send me the payment link', 'yes'], { reason_code: 'COD_NOT_READY' })).writes, [
    'payment-mode',
  ]);
});

test('a time the TMS cannot take is settled after the address is saved, not lost', async () => {
  const c = await chat([`${ADDRESS}. come on sunday evening`, 'yes']); // Sunday is six days away
  assert.deepEqual(c.writes, ['address']);
  assert.match(c.last.at(-1)!, /3 days ahead.*Shall I/);
});

test('the answer to the address write is lost: the retry job finishes both, with one booking', async () => {
  const r = await rig();
  const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE', language: 'en' });
  const { id } = await r.start(awb);
  await r.say(id, `${ADDRESS}. And please deliver tomorrow evening`);
  r.fake.chaos.errorRate = 1;
  await r.say(id, 'yes');
  r.fake.chaos.errorRate = 0;
  r.clock.t += 60_000;
  await retryUnknownWrites(r.ctx);
  assert.deepEqual(
    r.applied(awb).map((w) => w.action),
    ['address', 'reattempt'],
  );
  await retryUnknownWrites(r.ctx);
  await r.say(id, 'yes');
  assert.equal(r.applied(awb).length, 2);
  assert.equal(r.state(id).state, 'RESOLVED');
  await r.close();
});
