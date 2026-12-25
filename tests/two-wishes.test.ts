// Messages that say more than one thing: a change of mind, a correction to what we read back, an address inside a
// longer sentence. These are the kinds of message on which an independent tester's second set found us weak.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { fixOneNumber } from '../server/src/nlu/addressLine.ts';
import { daysBetween, resolveDay } from '../server/src/nlu/dates.ts';
import type { Pending } from '../server/src/types.ts';
import { rig } from './helpers.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const ECHOED: Record<string, Pending> = {
  reattempt: { action: 'reattempt', date: '2026-12-29', slot: 'evening' },
  rto: { action: 'rto' },
  prepaid: { action: 'prepaid' },
  address: { action: 'address', line1: 'Flat 402, Ganga Apartment, Sector 12', landmark: 'Metro pillar 88', pincode: '110075' },
};

test('one message, two thoughts: the last clear wish counts, and a doubt is never a yes', () => {
  // want: "intent", "reschedule:<days ahead>:<slot>", "address:<line1>#<landmark>#<pincode>", or "!intent" for "anything but".
  type Row = { echo: string | null; reason: string; text: string; want: string };
  const rows = readFileSync(new URL('./evalsets/two-wishes.jsonl', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Row);
  const wrong: string[] = [];
  for (const r of rows) {
    const { u } = ruleUnderstand(r.text, {
      state: r.echo ? 'AWAITING_CONFIRM' : 'AWAITING_REPLY',
      pending: r.echo ? ECHOED[r.echo] : null,
      reason: r.reason,
      now,
    });
    let got: string = u.intent;
    if (r.want.includes(':') && u.intent === 'reschedule')
      got += `:${u.day ? daysBetween('2026-12-28', resolveDay(u.day, now)) : '-'}:${u.slot ?? '-'}`;
    if (r.want.includes(':') && u.intent === 'address')
      got += `:${u.address?.line1 ?? '-'}` + (r.want.includes('#') ? `#${u.address?.landmark ?? '-'}#${u.address?.pincode ?? '-'}` : '');
    if (r.want.startsWith('!') ? got === r.want.slice(1) : got !== r.want) wrong.push(`${r.text}: ${got}, expected ${r.want}`);
  }
  assert.deepEqual(wrong, []);
});

test('a number is swapped in the address only when it is plain which one is wrong', () => {
  assert.equal(fixOneNumber('Flat 402, Ganga Apartment, Sector 12', 'nahi flat 204 hai 402 nahi'), 'Flat 204, Ganga Apartment, Sector 12');
  assert.equal(fixOneNumber('12/4, MG Road', 'not 12/4, it is 14/2'), '14/2, MG Road');
  assert.equal(fixOneNumber('Flat 402, Ganga Apartment, Sector 12', '204 hai'), undefined);
  assert.equal(fixOneNumber('Flat 402, Sector 12', 'pincode 110078'), undefined);
});

test('after "no, I will pay online" the refused slot is not offered again', async () => {
  const r = await rig();
  const awb = await r.newNdr({ reason_code: 'COD_NOT_READY' });
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow morning');
  const reply = await r.say(c.id, 'no no, not that. some other way');
  assert.doesNotMatch(reply.join(' '), /Shall I|right\?/);
  await r.say(c.id, 'yes');
  assert.equal(r.applied(awb).length, 0, 'a yes after a no books nothing');
  await r.close();
});

test('a part the customer called wrong is asked for, never taken from the order', async () => {
  const r = await rig();
  const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE', courier_remark: 'Could not locate, landmark needed' });
  const c = await r.start(awb);
  await r.say(c.id, 'house number is wrong');
  const asked = await r.say(c.id, 'landmark is Hotel Radiant');
  assert.match(asked[0], /house or flat number/);
  const echo = await r.say(c.id, '142/7, Shipra Path');
  assert.match(echo[0], /142\/7, Shipra Path, landmark Hotel Radiant/i);
  await r.say(c.id, 'yes');
  assert.equal(r.applied(awb)[0].body.line1, '142/7, Shipra Path');
  await r.close();
});

test('a day we cannot deliver is answered at once, before asking for a time', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const c = await r.start(awb);
  const reply = await r.say(c.id, 'sunday');
  assert.match(reply[0], /3 days ahead.*the latest I can offer is/);
  await r.say(c.id, 'evening');
  await r.say(c.id, 'yes');
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('a request after the outcome is saved reaches the desk; a goodbye does not', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const c = await r.live(awb);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'yes');
  assert.deepEqual(await r.say(c.id, 'thanks, see you tomorrow evening'), []);
  assert.equal(r.state(c.id).flag, '');
  assert.match((await r.say(c.id, 'please make it wednesday morning'))[0], /delivery is booked for tomorrow .*I can't change it from here/);
  assert.equal(r.state(c.id).flag, 'wrote_again');
  assert.equal(r.applied(awb).length, 1, 'still one booking');
  await r.say(c.id, 'STOP');
  assert.equal(r.state(c.id).flag, '', 'nobody may answer them any more, so nobody is asked to');
  await r.close();
});

test('after a no, naming only another time keeps the day, and it is read back before anything is written', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'kal subah');
  await r.say(c.id, 'nahi');
  const [echo] = await r.say(c.id, 'shaam ko');
  assert.match(echo, /kal .*shaam/);
  assert.equal(r.applied(awb).length, 0);
  await r.say(c.id, 'haan');
  assert.deepEqual(
    r.applied(awb).map((w) => w.body.slot),
    ['evening'],
  );
  await r.close();
});

test('"call before coming" reaches the courier as a fixed note, never in the customer’s own words', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'yes, ask him to call before coming, my number is 98765 43210');
  assert.equal(r.applied(awb).length, 0, 'a new number is not part of what we read back');
  await r.say(c.id, 'yes, just call before coming');
  assert.equal(r.applied(awb)[0].body.note, 'Customer confirmed on chat. Asks for a call before arrival.');
  await r.close();
});

test('a yes is never stored as a house or a landmark', async () => {
  const r = await rig();
  for (const yes of ['haan ekdam sahi', 'yes thats the one', 'ஆமா அதான்', 'ok fine bhai log', 'हाँ यही वाला']) {
    const c = await r.start(await r.newNdr({ reason_code: 'ADDRESS_ISSUE' }));
    await r.say(c.id, '411045 pincode');
    const said = (await r.say(c.id, yes)).join(' ');
    assert.ok(!said.includes(yes), `${yes} -> ${said}`);
  }
  await r.close();
});

test('the part they call wrong is the part we ask for first', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ reason_code: 'ADDRESS_ISSUE' }));
  assert.match((await r.say(c.id, 'the pincode is wrong'))[0], /pincode/);
  assert.match((await r.say(c.id, '411045'))[0], /landmark/);
  assert.match((await r.say(c.id, 'SBI ATM'))[0], /landmark SBI ATM, pincode 411045/);
  await r.close();
});

test('one yes, two outcomes, one message: the address is updated and the delivery is booked', async () => {
  const r = await rig();
  for (const [language, first, yes, reply] of [
    [
      'en',
      '12, Rose Villa, MG Road, near City Mall, 560001. Please deliver tomorrow evening',
      'yes',
      /^Your address is updated\. And your delivery is booked for tomorrow .*Thank you!$/,
    ],
    [
      'hi',
      'सही पता: 12, रोज़ विला, एमजी रोड, सिटी मॉल के पास, 560001. कल शाम को भेज दीजिए',
      'हाँ',
      /^आपका पता अपडेट हो गया है। और डिलीवरी कल .*बुक हो गई है/,
    ],
  ] as const) {
    const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE', language });
    const a = await r.start(awb);
    await r.say(a.id, first);
    const said = await r.say(a.id, yes);
    assert.equal(said.length, 1);
    assert.match(said[0], reply);
    assert.deepEqual(
      r.applied(awb).map((w) => w.action),
      ['address', 'reattempt'],
    );
  }
  await r.close();
});
