// What the fourth blind round of our own judges found (100 new chats and their probes). Each case was wrong before it was fixed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rig } from './helpers.ts';
import { besideUs } from '../server/src/nlu/landmark.ts';
import { extractDay } from '../server/src/nlu/dates.ts';
import { maskChat } from '../server/src/nlu/mask.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';

const NOW = new Date('2026-12-28T04:30:00Z'); // the rig's clock too: Monday 28 Dec
const HOME = 'Flat 5B, Rose Villa, MG Road, near City Mall, 560001';

async function run(language: string, reason_code: string, says: string[], remark?: string) {
  const r = await rig();
  const awb = await r.newNdr({ language, reason_code, payment_mode: 'COD', courier_remark: remark });
  const { id } = await r.start(awb);
  const replies: string[] = [];
  for (const text of says) replies.push((await r.say(id, text)).join(' | '));
  const out = { replies, last: replies.at(-1)!, writes: r.applied(awb).map((w) => [w.action, w.body]) as [string, any][], state: r.state(id).state };
  await r.close();
  return out;
}
/** All chats of a table at once: each has an app of its own. */
const each = (rows: [string, string, string[]][], check: (c: Awaited<ReturnType<typeof run>>, says: string) => void, remark?: string) =>
  Promise.all(rows.map(async ([lang, reason, says]) => check(await run(lang, reason, says, remark), says.join(' / '))));

test('"wapas aa jao", "yes deliver": after "shall we return it?" that asks for the parcel', async () => {
  await each(
    [
      ['hi', 'CUSTOMER_REFUSED', ['मुझे नहीं चाहिए', 'हाँ वापस आ जाओ', 'हाँ']],
      ['hi', 'CUSTOMER_REFUSED', ['मुझे नहीं चाहिए', 'हाँ वापस डिलीवरी कर दो']],
      ['hinglish', 'CUSTOMER_REFUSED', ['nahi chahiye', 'haan wapas aa jao']],
      ['hinglish', 'CUSTOMER_REFUSED', ['nahi chahiye', 'haan le aao']],
      ['en', 'CUSTOMER_REFUSED', ['dont want it', 'yes deliver', 'yes please deliver it', 'yes']],
      ['ta', 'CUSTOMER_REFUSED', ['வேண்டாம்', 'சரி கொண்டு வாங்க']],
    ],
    (c, says) => assert.deepEqual(c.writes, [], says),
  );
  await each(
    [
      ['hinglish', 'CUSTOMER_REFUSED', ['nahi chahiye', 'haan wapas lauta do']],
      ['hinglish', 'CUSTOMER_REFUSED', ['nahi chahiye', 'haan wapis kar do']],
      ['hi', 'CUSTOMER_REFUSED', ['नहीं चाहिए', 'हाँ ले जाओ']],
      ['ta', 'CUSTOMER_REFUSED', ['வேண்டாம்', 'சரி எடுத்துட்டு போங்க']],
    ],
    (c, says) => assert.equal(c.writes[0]?.[0], 'rto', says),
  );
});

test('"not now, I will tell you later" in Tamil puts it off and refuses nothing', async () => {
  const c = await run('ta', 'FUTURE_DELIVERY_REQUESTED', ['இப்போ வேண்டாம், அப்புறம் சொல்றேன்', 'சரி']);
  assert.deepEqual(c.writes, []);
  assert.doesNotMatch(c.replies[0], /கேன்சல்/);
});

test('"yes, UPI at the door" is not the payment link: it is explained and asked again', async () => {
  await each(
    [
      ['en', 'COD_NOT_READY', ['i want to pay online', 'yes upi at door']],
      ['en', 'COD_NOT_READY', ['i want to pay online', 'yes gpay when he comes']],
      ['hinglish', 'COD_NOT_READY', ['online pay karna hai', 'haan delivery boy ko upi kar dunga']],
    ],
    (c, says) => {
      assert.deepEqual(c.writes, [], says);
      assert.match(c.last, /link/, says);
    },
  );
  assert.equal((await run('en', 'COD_NOT_READY', ['i want to pay online', 'yes i will pay by upi'])).writes[0]?.[0], 'payment-mode');
});

test('a yes with "I have no money" or "I am leaving" beside it books nothing yet', async () => {
  await each(
    [
      ['hinglish', 'CUSTOMER_NOT_REACHABLE', ['kal shaam ko bhej do', 'haan kitna dena hai, paise khatam ho gaye mere']],
      ['en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'yes how much, i am broke this week']],
      ['hi', 'CUSTOMER_NOT_REACHABLE', ['कल शाम', 'हाँ कब आएगा, शाम को ट्रेन है मेरी']],
      ['hinglish', 'CUSTOMER_NOT_REACHABLE', ['kal shaam', 'haan rider kab aayega, main nikal raha hu gaon ke liye']],
    ],
    (c, says) => assert.deepEqual(c.writes, [], says),
  );
});

test('"also cancel the other order" does not return this one', async () => {
  const c = await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'yes and also cancel the other order', 'yes']);
  assert.deepEqual(
    c.writes.map(([action]) => action),
    ['reattempt'],
  );
});

test('"send it to my office instead" and "that was my old address" drop the address we read back', async () => {
  await each(
    [
      ['en', 'ADDRESS_ISSUE', [HOME, 'ok but send to my office instead', 'yes']],
      ['en', 'ADDRESS_ISSUE', [HOME, 'that was my old address', 'yes']],
    ],
    (c, says) => {
      assert.deepEqual(c.writes, [], says);
      assert.match(c.replies[1], /full address/, says);
    },
    'House number missing',
  );
});

test('six more ways to say STOP, and the same words beside a wish for the parcel', () => {
  for (const s of [
    'no need to message me',
    'bas karo messages',
    'pareshan mat karo msg karke',
    'परेशान मत करो मैसेज करके',
    'மெசேஜ் போடாதீங்க',
    'தொல்லை பண்ணாதீங்க மெசேஜ் அனுப்பி',
  ])
    assert.equal(isOptOut(s), true, s);
  for (const s of ['no need to message me, just come tomorrow evening', 'bas message kar dena jab aao, kal shaam'])
    assert.equal(isOptOut(s), false, s);
});

test('dates in Hindi words', () => {
  for (const [s, iso] of [
    ['तीस तारीख को, सुबह सुबह', '2026-12-30'],
    ['उनतीस तारीख शाम', '2026-12-29'],
    ['tees tarikh ko subah', '2026-12-30'],
    ['ikattis tarikh dopahar', '2026-12-31'],
  ]) {
    assert.deepEqual(extractDay(s, NOW), { kind: 'date', iso }, s);
  }
});

test('a gate or a floor beside the yes goes to the courier as a note', async () => {
  await each(
    [
      ['en', 'CUSTOMER_NOT_REACHABLE', ['30th, between 1 and 3', 'yes. and tell him to call before coming, gate no 2']],
      ['hinglish', 'CUSTOMER_NOT_REACHABLE', ['kal shaam', 'haan, gate no 3 se aana']],
      ['en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'yes, flat is on 2nd floor']],
    ],
    (c, says) => assert.match(c.writes[0]?.[1].note ?? '', /gate or a floor/, says),
  );
  await each(
    [
      ['en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'yes gate no 2 but not tomorrow']],
      ['en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'ok gate no 2']],
    ],
    (c, says) => assert.deepEqual(c.writes, [], says),
  );
});

test('ordinary yeses that were asked again', async () => {
  await each(
    [
      ['ta', 'CUSTOMER_NOT_REACHABLE', ['நாளை மாலை', 'ஆமா, போடுங்க']],
      ['en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'sure thing, thanks']],
      ['en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'ok see you tomorrow']],
      ['hinglish', 'CUSTOMER_NOT_REACHABLE', ['kal shaam', 'haan mai ghar pe rahunga']],
      ['hinglish', 'CUSTOMER_NOT_REACHABLE', ['kal shaam', 'han g']],
      ['hi', 'CUSTOMER_NOT_REACHABLE', ['कल शाम', 'रुको ज़रा', 'हाँ ठीक है कर दो']],
    ],
    (c, says) => assert.equal(c.writes[0]?.[0], 'reattempt', says),
  );
  assert.deepEqual(
    (await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'wait', 'ok'])).writes,
    [],
    'a bare "ok" may answer "take your time"',
  );
  assert.deepEqual((await run('en', 'CUSTOMER_REFUSED', ['dont want it', 'ok see you'])).writes, [], '"see you" agrees to a visit, not to a return');
});

test('a polite Tamil no, spoken Tamil landmarks, and a time given with the pincode', async () => {
  assert.match((await run('ta', 'CUSTOMER_NOT_REACHABLE', ['நாளை மாலை', 'இல்லங்க'])).last, /எந்த நாள்/);
  await each(
    [
      ['ta', 'ADDRESS_ISSUE', ['சரவணா ஸ்டோர்ஸ் எதிரில']],
      ['ta', 'ADDRESS_ISSUE', ['ஸ்கூல் பின்னாடி இருக்கு']],
    ],
    (c, says) => assert.equal(c.state, 'AWAITING_CONFIRM', says),
    'Landmark needed',
  );
  const c = await run(
    'hinglish',
    'ADDRESS_ISSUE',
    ['pincode galat hai, 201301 hai, delivery kal shaam', 'metro station ke paas', 'house 7, sector 18', 'haan'],
    'Pincode mismatch',
  );
  assert.deepEqual(
    c.writes.map(([action]) => action),
    ['address', 'reattempt'],
  );
});

test('"बस स्टैंड" keeps its बस, and the desk can read a date but no house number', () => {
  assert.equal(besideUs('घर के सामने बस स्टैंड है'), 'बस स्टैंड');
  const seen = (text: string) =>
    maskChat([{ sender: 'customer', text, template_key: '' }] as never, 'Asha Rao', 'ADDRESS_ISSUE')[0] as { text: string };
  assert.match(seen('call before 29/12').text, /before 29\/12/);
  assert.doesNotMatch(seen('12/4 MG Road').text, /\d/);
});

test('the day we offer is their trouble: we do not offer it again', async () => {
  const away = await run('en', 'CUSTOMER_NOT_REACHABLE', ['we are out of town, back on 10 january', 'no nobody is at home', 'no']);
  assert.match(away.replies.slice(0, 2).join(' '), /somebody else take it/);
  assert.equal(away.state, 'WITH_OPS');
  assert.doesNotMatch((await run('hi', 'CUSTOMER_NOT_REACHABLE', ['कल शाम', 'कल शाम? कल तो मैं बाहर हूँ'])).last, /कल \(/);
  assert.match((await run('hinglish', 'CUSTOMER_NOT_REACHABLE', ['kal shaam', 'kal bahar hu par shaam ko ghar pe rahunga'])).last, /shaam/);
});

test('"I am busy tomorrow evening" rules the evening out, and never books it', async () => {
  const c = await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'i am busy tomorrow evening', 'yes']);
  assert.match(c.replies[1], /morning or afternoon/);
  assert.deepEqual(c.writes, []);
  assert.doesNotMatch((await run('en', 'CUSTOMER_NOT_REACHABLE', ["i'm in office tomorrow morning"])).last, /in the morning/);
  assert.match((await run('en', 'CUSTOMER_NOT_REACHABLE', ['busy today, tomorrow morning is ok'])).last, /tomorrow .*in the morning/);
});

test('two notes joined by "and" stand beside a yes, and both reach the courier', async () => {
  for (const [yes, ...notes] of [
    ["yes, gate no 2, and don't give it to the guard", /only/, /gate/],
    ["yes, call me first and don't give it to the guard", /only/, /call before/],
    ["yes, don't ring the bell and there is a dog", /bell/, /dog/],
  ] as [string, ...RegExp[]][]) {
    const c = await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow morning', yes]);
    assert.equal(c.writes.length, 1, yes);
    for (const note of notes) assert.match(JSON.stringify(c.writes[0]), note);
  }
  assert.deepEqual((await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow morning', 'yes and'])).writes, []);
});

test('"kal ya parso koi bhi", "hold it for now", "I will think and tell you in the evening"', async () => {
  assert.match((await run('hinglish', 'FUTURE_DELIVERY_REQUESTED', ['kal ya parso koi bhi'])).last, /29 Dec/);
  assert.match((await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'just hold it for now'])).last, /take your time/);
  assert.match((await run('hi', 'FUTURE_DELIVERY_REQUESTED', ['अभी नहीं, शाम को सोच के बताऊँगा'])).last, /आराम से/);
});
