// What the four judges of the evening of 26 December found on version aa0467f, and what is to hold from now on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers.ts';
import { faulty } from './faulty.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { hourWish } from '../server/src/nlu/dates.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { topicOf } from '../server/src/nlu/talk.ts';
import { pollOnce } from '../server/src/ingest.ts';
import { reconcileOnce } from '../server/src/reconcile.ts';

const NOW = new Date('2026-12-28T04:30:00Z'); // Monday, 10:00 in India
const read = (text: string, reason = 'CUSTOMER_NOT_REACHABLE') =>
  ruleUnderstand(text, { state: 'AWAITING_REPLY', pending: null, reason, now: NOW }).u;

/** Plays a chat and returns what the TMS holds and the state at the end. */
async function play(language: string, reason_code: string, says: string[], remark?: string) {
  const r = await rig();
  try {
    const awb = await r.newNdr({ language, reason_code, ...(remark ? { courier_remark: remark } : {}) });
    const c = await r.start(awb);
    for (const m of says) await r.say(c.id, m);
    return { state: r.state(c.id).state, writes: r.applied(awb).map((x: any) => x.body) };
  } finally {
    await r.close();
  }
}

test('"home only till 10, after that office" is before 10, and "office till 5, then home" is after 5', () => {
  for (const x of [
    'कल सुबह 10 बजे तक ही घर पर हूं उसके बाद ऑफिस',
    'kal subah 10 baje tak hi ghar par hoon uske baad office',
    'naalaiku kaalaila 10 mani varaikum dhaan veetla irupen apram office',
  ])
    assert.deepEqual(hourWish(x, NOW), { to: 10 }, x);
  assert.deepEqual(hourWish('office till 5 tomorrow, then home', NOW), { from: 17 });
  assert.deepEqual(hourWish('kal 5 baje tak office me hu uske baad ghar', NOW), { from: 17 });
});

test('"before I go to college at 9" is a deadline in the morning, and rules no morning out', () => {
  for (const x of ['कल सुबह 9 बजे कॉलेज जाने से पहले', 'kal subah 9 baje office jaane se pehle', 'naalaiku kaalaila 9 manikku college poradhuku munnadi']) {
    const u = read(x);
    assert.equal(u.slot, 'morning', x);
    assert.deepEqual(hourWish(x, NOW), { to: 9 }, x);
  }
  assert.equal(read('நாளை காலை ஆபீஸ் கிளம்புறதுக்கு முன்னாடி').slot, 'morning');
});

test('"I never ordered it", said again after our question, returns the parcel with that reason', async () => {
  for (const [lang, says] of [
    ['hi', ['मैंने ऑर्डर नहीं किया', 'बोला ना नहीं मंगाया, वापस ले जाओ']],
    ['hinglish', ['maine order nahi kiya', 'bola na nahi kiya order']],
    ['ta', ['naan order pannala', 'eduthutu ponga']],
    ['en', ['I never ordered this', "I don't want it"]],
  ] as const)
    assert.deepEqual((await play(lang, 'CUSTOMER_REFUSED', [...says])).writes, [{ reason: 'customer_says_not_ordered' }], says.join(' | '));
  // A bare "no" may mean "do not send it back". It is asked, and nothing is written.
  assert.deepEqual((await play('en', 'CUSTOMER_REFUSED', ['I never ordered this', 'no'])).writes, []);
});

test('"I don\'t want it" four times is a return, and no endless question', async () => {
  const no = 'नहीं चाहिए';
  assert.deepEqual((await play('hi', 'CUSTOMER_REFUSED', [no, no, no])).writes, []);
  assert.deepEqual((await play('hi', 'CUSTOMER_REFUSED', [no, no, no, no])).writes, [{ reason: 'customer_refused' }]);
});

test('a landmark and a day in one message are both kept, wherever the day stands', async () => {
  const lost = 'Could not locate, landmark needed';
  for (const [lang, text, landmark, date, slot] of [
    ['en', 'opposite the water tank, tomorrow evening', 'water tank', '2026-12-29', 'evening'],
    ['en', 'we are behind gupta medical store. wed evening pls', 'gupta medical store', '2026-12-30', 'evening'],
    ['hinglish', 'landmark nehru park kal shaam aana', 'nehru park', '2026-12-29', 'evening'],
    ['hinglish', 'shiv mandir kal subah', 'shiv mandir', '2026-12-29', 'morning'],
  ] as const) {
    const { writes } = await play(lang, 'ADDRESS_ISSUE', [text, 'yes'], lost);
    assert.equal(writes[0]?.landmark, landmark, text);
    assert.deepEqual([writes[1]?.date, writes[1]?.slot], [date, slot], text);
  }
  const { writes } = await play('en', 'ADDRESS_ISSUE', ['22 anand nagar kothrud tomorrow evening near depot 411038', 'yes']);
  assert.deepEqual([writes[0]?.line1, writes[0]?.landmark, writes[0]?.pincode], ['22 anand nagar kothrud', 'depot', '411038']);
  assert.equal(writes[1]?.slot, 'evening');
});

test('"yes, sorry about today" does not move the booking to today', async () => {
  const { writes } = await play('hi', 'CUSTOMER_NOT_REACHABLE', ['कल शाम', 'हां, सॉरी आज के लिए']);
  assert.deepEqual([writes[0]?.date, writes[0]?.slot], ['2026-12-29', 'evening']);
});

test('"I have paid already" goes to a person, in Tamil too, and "I will pay" does not', () => {
  for (const x of ['நான் ஏற்கனவே பணம் கட்டிவிட்டேன்', 'பணம் ஏற்கனவே கட்டியாச்சு', 'already online-la pay panniten', 'ஆன்லைனில் பணம் செலுத்திவிட்டேன், ஏன் கேஷ்?'])
    assert.equal(topicOf(x), 'paid', x);
  for (const x of ['பணம் கட்டுறேன்', 'online la pay panren', 'already cancel panniten']) assert.notEqual(topicOf(x), 'paid', x);
});

test('insults close the chat; a "because" and a lost parcel do not', () => {
  for (const x of ['bc kyu msg kar rahe ho', 'get lost', 'nikal yaha se', 'dafa ho jao', 'wtf is wrong with u people', 'tere baap ka naukar hu kya'])
    assert.equal(read(x).intent, 'abuse', x);
  for (const x of ['tomorrow evening bc i work', 'did my parcel get lost?', 'bc i was at work']) assert.notEqual(read(x).intent, 'abuse', x);
});

test('"stop calling my old number, use this one" is no STOP', () => {
  assert.equal(isOptOut('stop calling my old number, use this one'), false);
  assert.equal(isOptOut('stop calling my old number'), true);
});

test('odd endless messages are read in a moment', () => {
  read('warm up');
  for (const x of ['९'.repeat(600), 'का '.repeat(200), 'நாளை'.repeat(150), 'क'.repeat(600), '9'.repeat(600)]) {
    const t = performance.now();
    read(x);
    assert.ok(performance.now() - t < 1500, `${x.slice(0, 6)}… took ${Math.round(performance.now() - t)} ms`);
  }
});

test('a customer who told only the TMS to stop gets no first message, and the desk sees the parcel', async () => {
  const r = await faulty();
  try {
    r.ctx.config.ownTmsKey = r.key;
    const awb = await r.newNdr({});
    await r.inTms(awb, 'opt-out', {});
    await pollOnce(r.ctx);
    assert.equal(r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE sender = 'agent'")!.n, 0);
    const conv = r.ctx.db.get<{ state: string; flag: string }>('SELECT state, flag FROM conversations')!;
    assert.deepEqual([conv.state, conv.flag], ['OPTED_OUT', 'stopped_elsewhere']);
  } finally {
    await r.close();
  }
});

test('"the TMS differs" goes away when a newer write of the same kind is there', async () => {
  const r = await rig();
  try {
    r.ctx.config.ownTmsKey = r.key;
    await r.newNdr({});
    await pollOnce(r.ctx);
    const c = r.ctx.db.get<{ id: string; shipment_id: number; tenant_id: string }>('SELECT id, shipment_id, tenant_id FROM conversations')!;
    const row = (action: string, checked: string | null) =>
      r.ctx.db.run(
        `INSERT INTO outbox (conversation_id, shipment_id, tenant_id, action, payload, idem_key, status, checked, created_at, updated_at, actor)
         VALUES (?, ?, ?, ?, '{}', ?, 'applied', ?, '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z', 'agent')`,
        c.id,
        c.shipment_id,
        c.tenant_id,
        action,
        action + checked + Math.random(),
        checked,
      );
    const flag = () => r.ctx.db.get<{ flag: string }>('SELECT flag FROM conversations')!.flag;
    r.ctx.db.run("UPDATE conversations SET flag = 'tms_differs'");
    row('reattempt', 'differs');
    row('address', 'ok');
    await reconcileOnce(r.ctx);
    assert.equal(flag(), 'tms_differs'); // the address is right, the booking is still not
    row('reattempt', null);
    await reconcileOnce(r.ctx);
    assert.equal(flag(), 'tms_differs'); // the newest write has not been looked at yet
    row('reattempt', 'ok');
    await reconcileOnce(r.ctx);
    assert.equal(flag(), '');
  } finally {
    await r.close();
  }
});
