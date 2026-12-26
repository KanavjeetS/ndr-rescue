// Days and hours from the four blind reports. An absence read as an invitation sends the courier to a locked door, so every
// pattern stands here beside a look-alike that must not match.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hourWords } from '../server/src/agent/courier.ts';
import {
  askedForDay,
  daysBetween,
  extractDay,
  firstOpenSlot,
  hoursInside,
  hourWish,
  resolveDay,
  ruledOutDays,
  saysWhenBack,
  slotsOutOn,
} from '../server/src/nlu/dates.ts';
import { extractSlot, ruledOutSlots, saysAnyTime } from '../server/src/nlu/hours.ts';
import { rig } from './helpers.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const TUE = '2026-12-29',
  THU = '2026-12-31';
/** "+1 morning": the day from today and the slot. */
function read(text: string): string {
  const day = extractDay(text, now);
  return [day && `+${daysBetween('2026-12-28', resolveDay(day, now))}`, extractSlot(text)].filter(Boolean).join(' ');
}
const all = (rows: [string, unknown][], got: (text: string) => unknown) =>
  assert.deepEqual(
    rows.map(([t]) => [t, got(t)]),
    rows,
  );

async function chat(language: string, says: string[]) {
  const r = await rig();
  const awb = await r.newNdr({ language, reason_code: 'CUSTOMER_NOT_REACHABLE', payment_mode: 'COD' });
  const { id } = await r.start(awb);
  const replies: string[] = [];
  for (const text of says) replies.push((await r.say(id, text)).join(' | '));
  const writes = r.applied(awb).map((w) => w.body) as { date: string; slot: string; note: string }[];
  await r.close();
  return { replies, writes };
}

test('"until 5 I am home" ends at 5, "until 5 I am not home" begins there', () => {
  all(
    [
      ['tomorrow until 5 i am home', { to: 17 }],
      ['until 5 i am home tomorrow', { to: 17 }],
      ['tomorrow till 5 i am at home', { to: 17 }],
      ['நாளைக்கு 5 மணி வரைக்கும் வீட்ல இருப்பேன்', { to: 17 }],
      ['कल 5 बजे तक घर पर हूँ', { to: 17 }],
      ['i am busy until 5 tomorrow', { from: 17 }],
      ['nobody is home until 5 tomorrow', { from: 17 }],
      ["i won't be home till 6 tomorrow", { from: 18 }],
      ['kal 5 baje tak ghar pe koi nahi hai', { from: 17 }],
      ['kal 5 baje tak ghar aa jaunga', { from: 17 }],
      ['நாளைக்கு 5 மணி வரைக்கும் வீட்ல இருக்க மாட்டேன்', { from: 17 }],
      ['कल 5 बजे तक घर पर नहीं हूँ', { from: 17 }],
    ],
    (t) => hourWish(t, now),
  );
});

test('after an hour they are away or busy: the hour is the end', () => {
  all(
    [
      ['tomorrow i am not there after 3', '+1 afternoon'],
      ["i won't be home after 2 tomorrow", '+1 morning'],
      ['kal 3 baje ke baad busy hu', '+1 afternoon'],
      ['tomorrow after 5 is difficult', '+1 afternoon'],
      ['kal 10 se 6 office me hu', '+1 evening'],
      ['tomorrow 9 to 5 i am at work', '+1 evening'],
      ['until 1 tomorrow i am busy', '+1 afternoon'],
      // the way home, and an office that is the door to come to
      ['kal 6 baje ke baad office se aata hu', '+1 evening'],
      ['after 5 office is closed so i am home, tomorrow', '+1 evening'],
      ['office me 10 se 5 ke beech bhej dena kal', '+1 afternoon'],
    ],
    read,
  );
  // A meeting at 5 is no wish for 5.
  for (const t of ['i have a meeting tomorrow at 5', 'kal 5 baje meeting hai', 'kal 2 se 4 ghar pe nahi hu'])
    assert.equal(hourWish(t, now), undefined, t);
  assert.deepEqual(hourWish('the meeting ends at 5 tomorrow', now), { from: 17, around: true });
});

test('half hours and ranges are said and noted as given', async () => {
  all(
    [
      ['29/12 at 10.30 am', { from: 10.5, around: true }],
      ['tomorrow 12.30', { from: 12.5, around: true }],
      ['कल साढ़े चार बजे', { from: 16.5, around: true }],
      ['kal sade paanch ke baad', { from: 17.5 }],
      ['kal dhai baje', { from: 14.5, around: true }],
      ['कल सवा पाँच बजे के बाद', { from: 17.25 }],
      ['kal paune chhe baje', { from: 17.75, around: true }],
      ['நாளைக்கு ஆறரை மணிக்கு மேல வாங்க', { from: 18.5 }],
      ['tomorrow 11.30 to 12.30', { from: 11.5, to: 12.5 }],
      ['dhai saal se customer hu', undefined],
    ],
    (t) => hourWish(t, now),
  );
  assert.deepEqual(hoursInside('thursday between 2 and 4', 'afternoon', now), { from: 14, to: 16 });
  assert.deepEqual(hoursInside('come by 5 tomorrow', 'afternoon', now), { to: 17 });
  assert.equal(hoursInside('tomorrow 4 to 8 pm', 'evening', now), undefined, 'that is the evening itself');
  assert.equal(hoursInside('after 10', 'evening', now), undefined, 'an evening is after 10 in any case');
  assert.equal(hourWords('en', { from: 17.5 }), 'after 5:30 pm');
  assert.equal(hourWords('en', { from: 12.5, around: true }), 'around 12:30 pm');
  assert.equal(hourWords('hinglish', { from: 8 }), 'subah 8 baje ke baad');
  assert.equal(hourWords('ta', { from: 18.5 }), '6:30 மணிக்கு மேல்');
  for (const [lang, first, yes, note, slot] of [
    ['en', 'tomorrow until 5 i am home', 'yes', 'before 5 pm', 'afternoon'],
    ['en', 'wednesday at 5.30 pm', 'yes', 'around 5:30 pm', 'evening'],
    ['en', 'tomorrow 3 to 5', 'yes', 'between 3 and 5 pm', 'afternoon'],
    ['en', 'tomorrow 4pm', 'yes', 'around 4 pm', 'evening'],
    ['hi', 'कल शाम 4 से 6 के बीच', 'हां', 'between 4 and 6 pm', 'evening'],
    ['hi', 'कल 8 बजे के बाद', 'हां', 'after 8 am', 'morning'],
    ['ta', 'நாளைக்கு 8 மணிக்கு மேல வாங்க', 'சரி', 'after 8 am', 'morning'],
  ] as const) {
    const c = await chat(lang, [first, yes]);
    assert.equal(c.writes.length, 1, first);
    assert.equal(c.writes[0].slot, slot, first);
    assert.ok(c.writes[0].note.includes(`Would like it ${note}.`), `${first}: ${c.writes[0].note}`);
  }
});

test('"after 8" is at night for somebody who is home only then, and in the morning for everybody else', () => {
  all(
    [
      ['8 baje ke baad ghar pe rehta hu', 20],
      ['kal 9 baje ke baad aana, office se late aata hu', 21],
      ['நாளைக்கு 8 மணிக்கு மேல தான் வீட்ல இருப்பேன்', 20],
      ['nalaiku 8 maniku mela dhan iruppen', 20],
      ['कल 8 बजे के बाद घर पर रहता हूँ', 20],
      ['kal 8 baje ke baad bhejna', 8],
      ['8 ke baad aana kal', 8],
      ['subah 8 baje ke baad ghar pe rahunga kal', 8],
      ['kal 8 baje ke baad pura din ghar pe hu', 8],
      ['send it to my office tomorrow after 9', 9],
      ['நாளைக்கு 8 மணிக்கு மேல வாங்க', 8],
    ],
    (t) => hourWish(t, now)?.from,
  );
});

test('a part of a day they are away is never offered, and the day itself stays', () => {
  const morning: string[] = [
    "i won't be home tomorrow morning",
    'i will be out tomorrow morning',
    'kal subah meeting hai',
    'kal subah ghar pe koi nahi hota',
    'कल सुबह ऑफिस जाना है',
    'நாளைக்கு காலைல ஆபீஸ் போயிடுவேன்',
    'நாளைக்கு காலைல வீட்ல இருக்க மாட்டேன்',
    'naalaiku kaalaila irukka matten',
  ];
  for (const t of morning) {
    assert.equal(read(t), '+1', t);
    assert.deepEqual(ruledOutSlots(t), ['morning'], t);
    assert.deepEqual(ruledOutDays(t, now), [], t);
  }
  all(
    [
      ['parso mai busy hu shaam ko', '+2'],
      ['i am away tomorrow evening', '+1'],
      ['kal dopahar mushkil hai', '+1'],
      ['kal dopahar tak office me rahunga', '+1 evening'],
      ['subah to nahi ho payega, dopahar bhi mushkil hai', 'evening'],
      ['na subah na dopahar', 'evening'],
      ['न सुबह न दोपहर, कल', '+1 evening'],
      ['morning no, evening no', 'afternoon'],
      ['நாளைக்கு மதியம் தவிர எப்போ வேணா வாங்க', '+1 morning'],
      ['kal subah chod ke kabhi bhi aa jao', '+1 afternoon'],
      // look-alikes: a request, another day, a word that only sounds like a no
      ['aa jao na subah kal', '+1 morning'],
      ['shaam ko office bhej do kal', '+1 evening'],
      ['காலைல ஆபீஸ்க்கு அனுப்புங்க', 'morning'],
      ['wednesday, not tomorrow evening', '+2'],
      ['kal subah nahi parso shaam', '+2 evening'],
      ['kal main pune me hu, shaam ko aa jao', '+1 evening'],
      ['kal bahar hu par shaam ko ghar pe rahunga', '+1 evening'],
    ],
    read,
  );
  assert.deepEqual(ruledOutDays('kal subah se shaam tak busy hu', now), [TUE]);
  assert.deepEqual(
    [slotsOutOn('kal subah meeting hai', TUE, now), slotsOutOn('kal subah meeting hai', THU, now), slotsOutOn('subah me office rehta hu', THU, now)],
    [['morning'], [], ['morning']],
  );
});

test('away until a day: none of the days before it is offered', () => {
  const out = (t: string) =>
    ruledOutDays(t, now)
      .map((d) => Number(d.slice(8)))
      .join(' ');
  all(
    [
      ['31 வரைக்கும் ஊர்ல இல்ல', '28 29 30 31'],
      ['नही मै 31 तक नही हूं', '28 29 30 31'],
      ['mai out of station hu 2 jan ko aaunga', '28 29 30 31'],
      ['out of town till wednesday', '28 29 30'],
      ['शादी है घर मे 2 जनवरी के बाद', '28 29 30 31'],
      ['wednesday tak salary aayegi', ''],
      ['thursday tak chahiye', ''],
      ['i reach home at 7 tomorrow', ''],
    ],
    out,
  );
  all(
    [
      ['i am travelling, back on wednesday night', '+3'],
      ['wednesday raat ko lautunga', '+3'],
      ['mai out of station hu 2 jan ko aaunga', '+5'],
      ['out of town till wednesday', '+3'],
      ['kal raat ko ghar pe rahunga', '+1 evening'],
      ['kal shaam ko wapas aaunga, parso bhej dena', '+2 evening'],
      ['i will be back home by 7 tomorrow', '+1 evening'],
    ],
    read,
  );
  for (const t of ['i am out of station till 5th january', 'main bahar hu 2 tarikh ko wapas aaunga tab bhejna', 'मैं बाहर हूं शहर से 5 तारीख को आऊंगा'])
    assert.ok(saysWhenBack(t, now), t);
  for (const t of ['come tomorrow', 'kal bahar hu', 'the courier came on friday']) assert.ok(!saysWhenBack(t, now), t);
});

test('"ok but nobody will be home": the day we read back is out', () => {
  const out = (t: string) => ruledOutDays(t, now, TUE).includes(TUE);
  for (const t of [
    'ok but nobody will be home',
    'yes but I am not at home tomorrow',
    'ok but i may not be home',
    'fine but i may not be home',
    'haan bhai kal to main delhi me hu',
    'haan par ghar pe koi nahi hoga',
    'हां लेकिन शायद मै घर पे न रहूं',
    'சரி ஆனா நாளைக்கு வீட்ல யாரும் இருக்க மாட்டாங்க',
    'சரி ஆனா நான் வீட்ல இருக்க மாட்டேன்',
    'ok aana naan irukka matten',
  ])
    assert.ok(out(t), t);
  for (const t of [
    'yes i will be home',
    "ok, i won't be home but my wife will take it",
    'yes, nobody was home today',
    'ok nobody is home now, tomorrow is fine',
    'haan ghar pe hi rahunga',
    'yes if nobody is home leave it with the guard',
    'haan kal main ghar me hu',
    'சரி வீட்ல இருப்பேன்',
    'ok but nobody will be home after 6',
    'i was not home',
    'ok, not in the morning',
  ])
    assert.ok(!out(t), t);
});

test('the day they asked for, any time, dates in words', () => {
  for (const t of ['yes i asked for wednesday', 'wednesday i told him', 'हां मैने बोला था बुधवार को लाना', 'maine bola tha kal lana'])
    assert.ok(askedForDay(t), t);
  for (const t of ['who told you wednesday', 'the boy said wednesday', 'kal aana', 'they asked for my otp']) assert.ok(!askedForDay(t), t);
  all(
    [
      ['मुझे बुधवार शाम को चाहिए था', '+2 evening'],
      ['ஒண்ணாம் தேதி வாங்க', '+4'],
      ['பொங்கலுக்கு அப்புறம் குடுங்க', '+7'],
      ['நாளைக்கு லஞ்ச் டைம்ல வாங்க', '+1 afternoon'],
      ['நாளைக்கு லஞ்ச் முன்னாடி வாங்க', '+1 morning'],
      ['new years eve morning', '+3 morning'],
      ['நாளைக்கு யாரும் இருக்க மாட்டாங்க', ''],
    ],
    read,
  );
  for (const t of ['jab marzi bhej do', 'जब मर्जी आ जाओ', 'जो टाइम आपको सही लगे', 'eppo vena vaanga', 'kabhi bhi']) assert.ok(saysAnyTime(t), t);
  for (const t of ['kabhi bhi mat aana', 'कभी भी मत आना', 'jab marzi hogi bata dunga', 'jo time bola tha usme koi nahi aaya'])
    assert.ok(!saysAnyTime(t), t);
  assert.equal(firstOpenSlot('2026-12-28', now), 'afternoon', 'at 10 the morning has been running for two hours');
  assert.equal(firstOpenSlot('2026-12-28', new Date('2026-12-28T12:30:00Z')), 'evening', 'at 6 pm only the evening is left');
  assert.equal(firstOpenSlot(TUE, now), 'morning');
});

test('absence never ends in a booking of that very time', async () => {
  for (const [lang, ...says] of [
    ['ta', 'நாளைக்கு காலைல வீட்ல இருக்க மாட்டேன்', 'சரி'],
    ['ta', 'naalaiku kaalaila irukka matten', 'seri'],
    ['en', "i won't be home tomorrow morning", 'yes'],
    ['hinglish', 'kal dopahar mushkil hai', 'haan'],
    ['hinglish', 'kal shaam', 'haan bhai kal to main delhi me hu', 'haan'],
    ['ta', 'நாளைக்கு காலைல வாங்க', 'சரி ஆனா நாளைக்கு வீட்ல யாரும் இருக்க மாட்டாங்க', 'சரி'],
  ] as string[][]) {
    assert.deepEqual((await chat(lang, says)).writes, [], says[0]);
  }
});
