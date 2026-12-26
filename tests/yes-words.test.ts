// The gate in front of every write, message by message: 1,104 answers to a read-back, and 120 wishes about the phone and the bell.
// Behind them, what the chat does when a yes, a no or a wish comes in an everyday form.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { phoneAndBell } from '../server/src/nlu/phoneBell.ts';
import type { Pending } from '../server/src/types.ts';
import { rig } from './helpers.ts';

const rows = <T>(file: string): T[] =>
  readFileSync(new URL(`./evalsets/${file}.jsonl`, import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
const READ_BACK: Record<string, [Pending, string]> = {
  booking: [{ action: 'reattempt', date: '2026-12-29', slot: 'evening' }, 'CUSTOMER_NOT_REACHABLE'],
  return: [{ action: 'rto' }, 'CUSTOMER_REFUSED'],
  address: [{ action: 'address', line1: 'Flat 14, Rose Villa, MG Road', landmark: 'SBI bank', pincode: '411045' }, 'ADDRESS_ISSUE'],
  online: [{ action: 'prepaid' }, 'COD_NOT_READY'],
};

test('a yes in everyday words counts, and a message that only holds a yes-word does not', () => {
  const wrong = rows<{ text: string; after: string; yes: boolean }>('yes-or-not').filter((r) => {
    const [pending, reason] = READ_BACK[r.after];
    const { u } = ruleUnderstand(r.text, { state: 'AWAITING_CONFIRM', pending, reason, now: new Date('2026-12-28T04:30:00Z') });
    return (u.intent === 'yes') !== r.yes;
  });
  assert.deepEqual(wrong, []);
});

test('"bell nahi bajani" is not "ring the bell": phone and bell in four languages, and what is only a complaint', () => {
  const wrong = rows<{ text: string; wishes: string[] }>('phone-and-bell').flatMap((r) => {
    const got = phoneAndBell(r.text).wishes;
    return got.join() === r.wishes.join() ? [] : [`${r.text}: ${got.join(', ') || 'nothing'}, expected ${r.wishes.join(', ') || 'nothing'}`];
  });
  assert.deepEqual(wrong, []);
});

const chat = async (reason_code: string, language = 'en') => {
  const r = await rig();
  const awb = await r.newNdr({ reason_code, language, cod_amount: 799 });
  const c = await r.start(awb);
  return {
    ...r,
    say: async (text: string) => (await r.say(c.id, text)).join(' '),
    written: () => r.applied(awb).map((w) => w.body as Record<string, string>),
  };
};
const HOME = 'Flat 12, Rose Villa, MG Road, near City Mall, 560001. come tomorrow evening';

test('a yes with something we cannot read, twice: we say how to finish and book nothing until then', async () => {
  const r = await chat('CUSTOMER_NOT_REACHABLE');
  await r.say('tomorrow evening');
  assert.match(await r.say('yes but the zorblax thing'), /^Sorry, I didn't follow the last part\. .* Shall I book it\?$/);
  assert.match(await r.say('yes yes the zorblax'), /A simple YES is enough\.$/);
  assert.equal(r.written().length, 0);
  assert.match(await r.say('yes'), /booked/);
  await r.close();
});

test('a "no" to a return that was a misunderstanding goes back to what was open before', async () => {
  const r = await chat('ADDRESS_ISSUE');
  await r.say(HOME);
  assert.match(await r.say('cancel this'), /return the order/);
  assert.match(await r.say('no no'), /nothing is changed\. So, shall I save the address above and book the delivery for tomorrow/);
  await r.say('yes');
  assert.deepEqual(
    r.written().map((w) => w.line1 ?? w.slot),
    ['Flat 12, Rose Villa, MG Road', 'evening'],
  );
  await r.close();
});

test('"address yes, booking no": only the address is saved, and a later yes to "if a day suits you" asks which one', async () => {
  const r = await chat('ADDRESS_ISSUE');
  await r.say(HOME);
  assert.match(await r.say('address yes, booking no'), /^Thank you, your address is updated\./);
  assert.deepEqual(
    r.written().map((w) => w.line1 ?? w.slot),
    ['Flat 12, Rose Villa, MG Road'],
  );
  assert.match(await r.say('yes'), /which day/i);
  await r.close();

  const hindi = await chat('ADDRESS_ISSUE', 'hi');
  await hindi.say('फ्लैट 12, रोज़ विला, एमजी रोड, सिटी मॉल के पास, 560001. कल शाम को आना');
  assert.doesNotMatch(await hindi.say('दिन बाद में बताऊंगा'), /शाम/); // no yes in it: the address alone is read back
  assert.equal(hindi.written().length, 0);
  await hindi.close();
});

test('hours: "around 2" is said as "around 2", a second wish narrows the first, and nobody who wants no call is told to keep the phone on', async () => {
  const r = await chat('CUSTOMER_NOT_REACHABLE');
  assert.match(await r.say('tomorrow around 2'), /around 2 pm/);
  await r.close();
  const h = await chat('CUSTOMER_NOT_REACHABLE', 'hinglish');
  await h.say('kal shaam ko aana 5 se 7');
  await h.say('5 se phle mat aana');
  const done = await h.say('haan, bell nhi bajani h aur call mat karna');
  assert.match(done, /note bhi laga diya hai: 5 se 7 baje ke beech, call na karein, bell na bajayein/);
  assert.doesNotMatch(done, /phone on/i);
  assert.equal(h.written()[0].note, 'Customer confirmed on chat. Would like it between 5 and 7 pm. Asks not to be phoned. Do not ring the bell.');
  await h.close();
});

test('"did you note it?": what we wrote down for the courier is read to them, before the booking and after it', async () => {
  const r = await chat('CUSTOMER_NOT_REACHABLE');
  await r.say('please ring the bell loudly');
  assert.match(await r.say('did you note about the bell?'), /^Yes, it's in the note for the courier: ring the bell loudly\. /);
  await r.say('tomorrow after 5');
  await r.say('yes');
  assert.match(await r.say('What did you note?'), /^Yes, it's in the note for the courier: after 5 pm, ring the bell loudly\.$/);
  await r.close();
  for (const [language, wish, yes, asks, answer] of [
    [
      'hinglish',
      'kal shaam ko',
      'haan aur bell mat bajana',
      'bell wali baat note kr li na?',
      /^Ji, courier ke note mein likha hai: bell na bajayein\.$/,
    ],
    ['hi', 'कल शाम को', 'हा कर दो। पर गेट पे कॉल करने को बोल देना', 'नोट कर लिया ना?', /^जी, कूरियर के नोट में लिखा है: पहले कॉल करें।$/],
    [
      'ta',
      'நாளைக்கு சாயங்காலம்',
      'ஆமா வாங்க. வர்றதுக்கு முன்னாடி call பண்ண சொல்ல மறக்காதீங்க',
      'note பண்ணிட்டீங்களா?',
      /^ஆமாம், கூரியருக்கான குறிப்பில் உள்ளது: முதலில் போன் செய்யவும்\.$/,
    ],
  ] as const) {
    const c = await chat('CUSTOMER_NOT_REACHABLE', language);
    await c.say(wish);
    await c.say(yes);
    assert.match(await c.say(asks), answer);
    await c.close();
  }
});
