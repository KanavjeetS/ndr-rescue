// The simulated phone call: every key goes through the same engine as a typed message, and nothing is written before
// the customer has heard the read-back and pressed once more.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeLlm, MONDAY, rig, SATURDAY } from './helpers.ts';
import { handleKey } from '../server/src/agent/call.ts';
import { setBrandConfig } from '../server/src/agent/store.ts';
import { reminderTick } from '../server/src/scheduler.ts';
import { istDate } from '../tools/fake-tms.ts';

type Prompt = { language: string; say: string; keys: { key: string; text: string }[]; at: string; over: boolean };
type Rig = Awaited<ReturnType<typeof rig>>;

/** A customer on the phone: `press` answers the sentence they heard last, as the page does. */
async function phone(r: Rig, ndr: Record<string, unknown> = {}) {
  const awb = await r.newNdr(ndr);
  const chat = await r.live(awb);
  const voice = async (body: unknown) => (await r.call('POST', `/api/chat/${chat.token}/voice`, body)).json;
  let heard: Prompt;
  return {
    awb,
    ...chat,
    voice,
    ring: () => voice({ event: 'ring' }) as Promise<{ rings: boolean }>,
    answer: async () => (heard = await voice({ event: 'answer' })),
    press: async (digit: string, at = heard.at): Promise<Prompt> => (heard = await voice({ event: 'key', digit, at })),
    type: (text: string) => r.call('POST', `/api/chat/${chat.token}/messages`, { text }),
    writes: () => r.applied(awb).map((w) => w.action),
    events: (prefix = 'voice_') =>
      r.ctx.db
        .all<{ type: string; data: string }>(
          'SELECT type, data FROM events WHERE conversation_id = ? AND type LIKE ? ORDER BY id',
          chat.id,
          prefix + '%',
        )
        .map((e) => [e.type, JSON.parse(e.data)]),
  };
}
const keysOf = (p: Prompt) => p.keys.map((k) => k.key).join('');

test('call, key 1: a day, a time and the read-back first, and the second 1 books exactly once', async () => {
  const r = await rig({ chaos: { lostResponseRate: 0.5 } });
  const c = await phone(r);
  assert.deepEqual(await c.ring(), { rings: true, stand_in: false });
  const hello = await c.answer();
  assert.match(hello.say, /^Hello, this is Dellivery, calling about your Bewakoof order\. We could not deliver it/);
  assert.equal(keysOf(hello), '123890');

  const days = await c.press('1');
  assert.deepEqual(
    days.keys.slice(0, 4).map((k) => k.text),
    [
      'For today (Monday, 28 Dec), press 1.',
      'For tomorrow (Tuesday, 29 Dec), press 2.',
      'For day after tomorrow (Wednesday, 30 Dec), press 3.',
      'For Thursday, 31 Dec, press 4.',
    ],
  );
  const slots = await c.press('2');
  assert.match(slots.say, /tomorrow \(Tuesday, 29 Dec\)/);
  const readBack = await c.press('3');
  assert.equal(readBack.say, "So that's tomorrow (Tuesday, 29 Dec), in the evening. Shall I book it?");
  assert.deepEqual(c.writes(), [], 'nothing is written before the second key');

  const done = await c.press('1');
  assert.match(done.say, /^Done, your delivery is booked for tomorrow \(Tuesday, 29 Dec\), in the evening/);
  assert.equal(done.over, true);
  await c.press('1', readBack.at); // the same key press sent again
  assert.deepEqual(c.writes(), ['reattempt']);
  assert.deepEqual({ ...r.tenant().state.get(c.awb)!.reattempt, note: '' }, { date: istDate(r.clock.t, 1), slot: 'evening', note: '' });
  assert.equal(r.state(c.id).state, 'RESOLVED');
  await r.close();
});

test('call, key 2: the order goes back only after the second key, and "no" changes nothing', async () => {
  const r = await rig();
  const c = await phone(r);
  await c.answer();
  assert.match((await c.press('2')).say, /return the order to Bewakoof\?$/);
  const menu = await c.press('2');
  assert.match(menu.say, /nothing has been changed/);
  assert.equal(keysOf(menu), '123890', 'the menu again');
  await c.press('2');
  assert.deepEqual(c.writes(), [], 'nothing is written before the second key');
  const done = await c.press('1');
  assert.match(done.say, /is going back to Bewakoof/);
  assert.deepEqual(c.writes(), ['rto']);
  await r.close();
});

test('call, key 3: a person takes over, and an outcome that is already saved stays saved', async () => {
  const r = await rig();
  const c = await phone(r);
  await c.answer();
  const out = await c.press('3');
  assert.match(out.say, /team/);
  assert.equal(out.over, true);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  assert.deepEqual(c.events('handoff_to_ops'), [['handoff_to_ops', { reason: 'voice_call_requested_agent' }]]);

  const d = await phone(r);
  await d.type('tomorrow evening');
  await d.type('yes');
  const later = await d.answer();
  assert.equal(keysOf(later), '3890', 'nothing left to decide by key');
  await d.press('3');
  const { state, outcome, flag } = r.state(d.id);
  assert.deepEqual({ state, outcome, flag }, { state: 'RESOLVED', outcome: 'reattempt', flag: 'wrote_again' });
  assert.deepEqual([c.writes(), d.writes()], [[], ['reattempt']]);
  await r.close();
});

test('call, key 8: the normal opt-out, at any moment, and the phone never rings again', async () => {
  const r = await rig();
  const c = await phone(r);
  const hello = await c.answer();
  await c.press('1');
  const out = await c.press('8', hello.at); // also when the page is a step behind
  assert.match(out.say, /won't get any more/);
  assert.equal(r.state(c.id).state, 'OPTED_OUT');
  assert.deepEqual(c.writes(), ['opt-out']);
  assert.deepEqual(await c.ring(), { rings: false, stand_in: false });
  assert.equal((await c.answer()).over, true);
  assert.equal((await c.press('1')).say, '');
  assert.deepEqual(c.writes(), ['opt-out']);

  // STOP beats a human takeover, as in the chat. By phone number, so this customer has one of their own.
  const d = await phone(r, { customer_phone: '9000000077' });
  r.ctx.db.run('UPDATE conversations SET human = 1 WHERE id = ?', d.id);
  assert.equal(keysOf(await d.answer()), '890', 'a person has the order: no decision by key');
  await d.press('8');
  assert.deepEqual(d.writes(), ['opt-out']);
  await r.close();
});

test('call, keys 9 and 0, and a key that is not offered: nothing reaches the engine', async () => {
  const r = await rig();
  const c = await phone(r);
  const messages = () => r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ?', c.id)!.n;
  await c.answer();
  const days = await c.press('1');
  assert.deepEqual(await c.press('9'), days, 'the same words again');
  assert.match((await c.press('7')).say, /does nothing here\. Which day/);
  const bye = await c.press('0');
  assert.equal(bye.over, true);
  assert.equal(messages(), 1, 'the opener only');
  assert.equal((await r.call('POST', `/api/chat/${c.token}/voice`, { event: 'key', digit: '12', at: '' })).status, 400);
  assert.equal((await r.call('POST', `/api/chat/${c.token}/voice`, {})).status, 400);
  await r.close();
});

test('call: a brand that does not allow returns or deliveries does not offer them and does not make them', async () => {
  const r = await rig();
  setBrandConfig(r.ctx, 'Bewakoof', { allowed_actions: ['reattempt'] }, 'Ritu');
  const c = await phone(r, { reason_code: 'CUSTOMER_REFUSED' });
  assert.equal(keysOf(await c.answer()), '13890');
  assert.match((await c.press('2')).say, /does nothing here/);
  await c.press('1', 'confirm:' + (await c.press('9')).at.split(':')[1]); // a made-up step is not believed either
  assert.equal(r.state(c.id).state, 'AWAITING_REPLY');

  setBrandConfig(r.ctx, 'Bewakoof', { allowed_actions: ['rto'] }, 'Ritu');
  const d = await phone(r);
  assert.equal(keysOf(await d.answer()), '23890');
  await d.press('1');
  assert.deepEqual([c.writes(), d.writes()], [[], []]);
  await r.close();
});

test('call: a 1 never confirms what the customer has not heard', async () => {
  const r = await rig();
  const c = await phone(r);
  await c.answer();
  await c.press('1');
  await c.press('2');
  const readBack = await c.press('3');
  await c.type('no, thursday morning'); // in the chat, while the call is still reading out "tomorrow evening"
  const again = await c.press('1', readBack.at);
  assert.match(again.say, /Thursday, 31 Dec, in the morning/);
  assert.deepEqual(c.writes(), [], 'read out anew, not booked');
  assert.ok(!c.events('voice_key').some(([, d]) => d.means === 'yes'), 'and the desk is not told of a yes');
  // The same check once more under the chat's lock, for a message that lands between the look and the write.
  const heard = Number(again.at.split(':')[1]);
  assert.equal(await handleKey(r.ctx, c.id, 'Yes, correct', heard - 1), null);
  assert.deepEqual(c.writes(), []);
  await c.press('1');
  assert.equal(r.tenant().state.get(c.awb)!.reattempt!.date, istDate(r.clock.t, 3));
  await r.close();
});

test('call: an address is never read out or confirmed by key, it stays in the chat', async () => {
  const r = await rig();
  const c = await phone(r, { reason_code: 'ADDRESS_ISSUE' });
  const hello = await c.answer();
  assert.match(hello.say, /write the correct address in our chat/);
  assert.equal(keysOf(hello), '23890', 'no new run to an address that does not work');
  await c.type('Flat 302, Shanti Residency, 12th Main, near City Mall, Bengaluru 560038');
  assert.equal(r.state(c.id).state, 'AWAITING_CONFIRM');
  const later = await c.answer();
  assert.match(later.say, /asked you something in the chat/);
  assert.doesNotMatch(JSON.stringify(later), /Shanti|560038/);
  await c.press('1');
  assert.deepEqual(c.writes(), []);
  await r.close();
});

test('call: every bookable day and time in all four languages is read back as the one that was offered, without the model', async () => {
  const llm = new FakeLlm(() => null);
  for (const startAt of [MONDAY, '2026-12-24T07:00:00Z', SATURDAY]) {
    const r = await rig({ startAt, llm });
    for (const language of ['en', 'hinglish', 'hi', 'ta']) {
      let count = 1;
      for (let day = 1; day <= count; day++) {
        for (let slot = 1, slots = 1; slot <= slots; slot++) {
          const c = await phone(r, { language });
          const seen = [await c.answer(), await c.press('1')];
          count = seen[1].keys.length - 3; // without 8, 9 and 0
          const offered = seen[1].keys[day - 1].text;
          seen.push(await c.press(String(day)));
          slots = seen[2].keys.length - 3;
          const time = seen[2].keys[slot - 1].text;
          seen.push(await c.press(String(slot)));
          const pending = JSON.parse(r.ctx.db.get<{ pending: string }>('SELECT pending FROM conversations WHERE id = ?', c.id)!.pending);
          const label = /\d{1,2} [\p{L}\p{M}]+/u.exec(offered)![0]; // "29 Dec"
          assert.ok(seen[3].say.includes(label), `${language}: offered "${offered}", read back "${seen[3].say}"`);
          assert.equal(Number(pending.date.slice(-2)), parseInt(label), offered);
          assert.notEqual(new Date(pending.date).getUTCDay(), 0, 'never a Sunday');
          assert.ok(
            time.includes(
              (
                {
                  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
                  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
                  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
                  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
                } as any
              )[language][pending.slot],
            ),
            time,
          );
          for (const p of seen) {
            assert.equal(p.language, language, 'the call keeps its language');
            assert.doesNotMatch(p.say, /\/|undefined/, 'no "(Yes / No)" on the phone');
            // The browser may read this with a voice that runs on somebody's server.
            assert.doesNotMatch(JSON.stringify(p), /Test Customer|9000000001|Old Street|400021|DLV/);
          }
        }
      }
      // The other key phrases: return, yes and no.
      const c = await phone(r, { language });
      await c.answer();
      await c.press('2');
      assert.equal(keysOf(await c.press('2')), '123890');
      await c.press('2');
      await c.press('1');
      assert.deepEqual(c.writes(), ['rto'], language);
    }
    await r.close();
  }
  assert.equal(llm.seen.length, 0);
});

test('call: the desk sees it placed, how it went and each key; a reload is the same call; it rings by itself only once', async () => {
  const r = await rig();
  const c = await phone(r);
  const rings = async () => (await r.call('GET', '/api/chat/' + c.token)).json.voice_call !== null;
  assert.equal(await rings(), false, 'not before the reminder');
  r.clock.t += 3601_000;
  await reminderTick(r.ctx);
  assert.equal(await rings(), true);
  await c.ring();
  await c.ring();
  await c.voice({ event: 'no_answer' });
  assert.equal(await rings(), false);
  await c.ring();
  await c.voice({ event: 'declined' });
  await c.ring();
  await c.answer();
  await c.press('1');
  await c.press('0');
  assert.deepEqual(c.events(), [
    ['voice_call_placed', { after_reminder: true }],
    ['voice_call_offered', { answered: false, result: 'no_answer' }],
    ['voice_call_placed', { after_reminder: false }],
    ['voice_call_offered', { answered: false, result: 'declined' }],
    ['voice_call_placed', { after_reminder: false }],
    ['voice_call_offered', { answered: true, result: 'answered' }],
    ['voice_key_pressed', { key: '1', means: 'deliver' }],
    ['voice_key_pressed', { key: '0', means: 'end' }],
  ]);
  await r.close();
});

test('call: it rings for whoever leaves the reminder unanswered, also after they had written; never after a STOP', async () => {
  const r = await rig();
  const c = await phone(r);
  const rings = async (token = c.token) => (await r.call('GET', '/api/chat/' + token)).json.voice_call !== null;
  const remind = async () => {
    r.clock.t += 3601_000;
    await reminderTick(r.ctx);
  };
  await c.type('tomorrow evening');
  assert.equal(await rings(), false, 'we have just read it back');
  await remind();
  assert.equal(await rings(), true, 'silent at "Shall I book it?"');
  await c.type('wait, how much do I pay?');
  assert.equal(await rings(), false, 'they are writing');
  await remind();
  assert.equal(await rings(), false, 'rule 8: no second reminder, the chat goes to the desk');
  assert.deepEqual([r.state(c.id).state, c.events('reminder_').length], ['WITH_OPS', 1]);

  const stopped = await phone(r);
  await remind();
  assert.equal(await rings(stopped.token), true);
  await c.type('STOP'); // the same customer, in the other chat
  assert.equal(await rings(stopped.token), false);
  await r.close();
});
