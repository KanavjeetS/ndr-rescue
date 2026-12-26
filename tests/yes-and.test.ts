// "Yes. And when will he come?": what may stand beside a yes, what may not, and what happens to it afterwards.
// Most lines are what blind testers wrote to the running agent on 25 Dec, word for word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { notesIn } from '../server/src/nlu/notes.ts';
import { isOptOut, wantsFewerMessages } from '../server/src/nlu/optout.ts';
import type { Pending } from '../server/src/types.ts';
import { FakeLlm, rig } from './helpers.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const booking: Pending = { action: 'reattempt', date: '2026-12-29', slot: 'evening' };
const address: Pending = { action: 'address', line1: 'Flat 402, Ganga Apartment', landmark: 'HDFC bank', pincode: '411045' };
const read = (text: string, pending: Pending | null, reason = 'CUSTOMER_NOT_REACHABLE') => {
  const { u } = ruleUnderstand(text, { state: pending ? 'AWAITING_CONFIRM' : 'AWAITING_REPLY', pending, reason, now });
  return [u.intent, u.topic, u.yesHeard && 'heard'].filter(Boolean).join(' ');
};
const check = (pending: Pending | null, reason: string | undefined, rows: Record<string, string[]>) => {
  const wrong = Object.entries(rows)
    .flatMap(([want, lines]) => lines.map((t) => [t, read(t, pending, reason), want]))
    .filter(([, got, want]) => got !== want);
  assert.deepEqual(wrong, []);
};

test('a yes with a wish for the courier, a question or a courtesy beside it is a yes, in four languages', () => {
  check(booking, undefined, {
    'yes note': [
      'yes. and send some other boy',
      'yes beta that is correct. and tell the boy to ring bell loudly, i dont hear so well',
      'ya book. her name is ritu she will take it',
      'हां कर दो और अबकी बार फोन करके आना',
      'haan bhai kal shaam, bell mat bajana baby so raha hai',
      'yes, my neighbour Ramesh will take it',
      'ஆமா சரி. அண்ணன் பேரு யூசுப், cash அவர்கிட்ட இருக்கும்',
      'aama pannunga. vara munnadi call panna sollunga',
      'சரி, வர்றதுக்கு முன்னாடி கால் பண்ணுங்க',
      'yes and tell him my number changed 9812345678',
      'ok, call before coming please',
    ],
    yes: [
      'yes i said na its correct',
      'yes fast',
      'haan par is baar sach me aana',
      'are haan bola na',
      'हाँ बाबा हाँ',
      'haan be, kitni baar bolu',
      'ஆமாப்பா வாங்க',
      'yes but if nobody comes this time i will cancel',
      'haan bhai jaldi aana',
      'हां ला और अब ये मैसेज बंद कर',
      'ok deliver it but no more messages',
    ],
    'yes status': [
      'yes correct. when will it come',
      'Yes right. So when will you come?',
      'ஆமா இப்ப சரி. எப்ப கொண்டு வருவீங்க?',
      'yes. how much time will it take',
    ],
    'yes amount': ['yes. and i dont hav to pay anything na'],
    'yes receiver': ['हां सही है. बेटी पैसे देगी, वो ले सकती है ना'],
    'yes rider': ['हां ठीक है पर नंबर तो दो लड़के का'],
  });
  check(address, 'ADDRESS_ISSUE', {
    'yes status': ['yes correct. when will it come', 'ஆமா சரி. எப்ப வருவீங்க'],
    'yes note': ['haan sahi hai. bell zor se bajana', 'yes. her name is ritu she will take it', 'हाँ सही है, गार्ड को दे देना'],
  });
  check({ action: 'prepaid' }, 'COD_NOT_READY', {
    'yes link': ['haan. par link kaha ayega', 'हां कर दो. लिंक कितनी देर मे आएगा'],
    yes: ['haan kar do, link whatsapp pe bhejna'],
  });
});

test('a condition, a doubt, a place, half a sentence or words nobody knows beside the yes: asked once more', () => {
  check(booking, undefined, {
    'unclear heard': [
      'yes and',
      'yes my order',
      'haan agar kal nahi aaye to cancel kar dena',
      'yes but if its late then cancel it',
      'ok yes. but the delivery boy should show me the label first',
      'yes, unless it rains',
    ],
    'talk who': ['yes who is this'],
    'talk safe': ['yes but is this genuine?'],
  });
  for (const t of [
    'yes give it to my brother in Pune',
    'ok but call me first',
    'haan lekin 500 kam karo',
    'yes if you give discount',
    'ok, how much is it?',
  ])
    assert.ok(!read(t, booking).startsWith('yes'), t);
  assert.ok(!read('yes and my mother will be home near temple', address, 'ADDRESS_ISSUE').startsWith('yes'), 'it may name another landmark');
});

test('a return is final: only a yes to exactly that counts, and "cancel the return" is a no', () => {
  check({ action: 'rto' }, 'CUSTOMER_REFUSED', {
    no: ['cancel the return', 'send it back to me', 'haan, return nahi chahiye', 'yes I want it'],
    'unclear heard': ['हां भेज दो', 'ஆமா அனுப்பிடுங்க', 'yes, do i have to pay anything'],
    'yes upset': ['yes. your service is pathetic'],
    yes: ['yes return it', 'haan wapas bhej do'],
  });
  for (const t of [
    'theek hai mat bhejo',
    'haan mat bhejo',
    'haan mat bhejo wapas',
    'हाँ मत भेजो वापस',
    'seri cancel pannadhinga',
    'no problem',
    'koi baat nahi',
    'ok so',
    'good for you',
    'பரவாயில்லை',
  ])
    assert.ok(!read(t, { action: 'rto' }, 'CUSTOMER_REFUSED').startsWith('yes'), t);
});

test('what they ask of the courier is heard as one of our fixed notes, and "do not call" is not "call first"', () => {
  const rows: [string, string][] = [
    ["don't call me before coming, baby sleeps", 'no_call'],
    ['call me before coming', 'call_first'],
    ['rider should phone me first', 'call_first'],
    ['aane se pehle call mat karna', 'no_call'],
    ['bell mat bajana', 'no_bell'],
    ['घंटी ज़ोर से बजाना', 'bell'],
    ['can he handle it carefully, it is glass', 'care'],
    ['us haramkhor ko mat bhejna', 'other_rider'],
    ['kisi aur ko bhejo', 'other_rider'],
    ['mummy le lengi', 'receiver'],
    ['mera naya number hai 9812345678', 'new_number'],
    ['us order ko mat bhejna', ''],
    ['tomorrow evening', ''],
  ];
  for (const [t, note] of rows) assert.equal(notesIn(t).join('+'), note, t);
});

test('notes travel with the booking, in our own words, and the last word counts', async () => {
  const r = await rig();
  const awb = await r.newNdr({ language: 'en', cod_amount: 799 });
  const c = await r.start(awb);
  assert.match((await r.say(c.id, 'call me before coming on 9812345678'))[0], /^Sure, I'll put it in the note for the courier: call you first\. /);
  await r.say(c.id, 'tomorrow evening. and send some other boy, not that Ramesh');
  const [done] = await r.say(c.id, "yes. and don't call me before coming, baby sleeps. ring the bell loudly");
  assert.match(done, /^Done, .*I've added a note for the courier: no phone call, ring the bell loudly, send someone else if possible\./);
  const [write] = r.applied(awb);
  assert.equal(
    (write.body as { note: string }).note,
    'Customer confirmed on chat. Asks not to be phoned. Ring the bell loudly. Asks for a different delivery person.',
  );
  assert.doesNotMatch(JSON.stringify(r.ctx.db.all('SELECT data FROM events')), /Ramesh|9812345678/, 'the timeline holds codes, not words');
  await r.close();
});

test('a note without a booking to carry it goes to the desk, and the customer is told so', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ language: 'en', reason_code: 'ADDRESS_ISSUE' }));
  await r.say(c.id, 'Flat 9, Rose Villa, MG Road, near HDFC bank, 411045');
  const [done] = await r.say(c.id, 'yes correct. ring the bell loudly');
  assert.match(done, /^Thank you, your address is updated.*passed your note to our team: ring the bell loudly\. If a particular day suits you/);
  assert.equal(r.state(c.id).flag, 'note');
  // A day after all: now the booking carries it, and the desk has nothing left to do.
  await r.say(c.id, 'tomorrow morning');
  assert.match((await r.say(c.id, 'yes'))[0], /note for the courier: ring the bell loudly/);
  assert.equal(r.state(c.id).flag, '');
  await r.close();
});

test('the question beside the yes is answered in the message that says it is booked', async () => {
  const r = await rig();
  const say = async (language: string, first: string, yes: string) => {
    const c = await r.start(await r.newNdr({ language, cod_amount: 799 }));
    await r.say(c.id, first);
    return (await r.say(c.id, yes))[0];
  };
  assert.match(
    await say('en', 'tomorrow evening', 'yes correct. when will it come'),
    /^Done, .* You can expect us between 4 and 8 pm\. I can't fix an exact time\.$/,
  );
  assert.match(await say('hinglish', 'kal subah aana', 'haan sahi hai. kab tak aaoge?'), /dopahar 12 baje se pehle aayegi/);
  assert.match(await say('en', 'tomorrow evening', 'yes. can my wife take it?'), /^Done, .* Yes, someone else can take it at your address\./);
  await r.close();
});

test('the model never says yes for the customer, and a yes we could not read in full is said to be heard', async () => {
  const r = await rig({ llm: new FakeLlm(() => ({ intent: 'yes' })) });
  const awb = await r.newNdr({ language: 'en' });
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  assert.match((await r.say(c.id, 'yes, unless it rains cats and dogs'))[0], /^Sorry, I didn't follow the last part\. .*Shall I book it\?/);
  assert.equal(r.applied(awb).length, 0);
  await r.close();
});

test('"let me think", then "ok": read back once more before anything is written', async () => {
  const r = await rig();
  const awb = await r.newNdr({ language: 'en', reason_code: 'CUSTOMER_REFUSED' });
  const c = await r.start(awb);
  await r.say(c.id, 'cancel it');
  await r.say(c.id, 'let me think');
  assert.match((await r.say(c.id, 'ok'))[0], /shall I cancel it and send the order back/);
  assert.equal(r.applied(awb).length, 0, 'the ok answered "take your time"');
  await r.say(c.id, 'yes');
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('a stranger with the wrong number cannot cancel the order, a parcel that has arrived is not sent back', async () => {
  const r = await rig();
  for (const [text, reason] of [
    ['This is not my order, you have the wrong number', 'customer_wrong_person'],
    ["already received it, don't send it", 'customer_received'],
  ]) {
    const awb = await r.newNdr({ language: 'en' });
    const c = await r.start(awb);
    await r.say(c.id, text);
    await r.say(c.id, 'yes');
    assert.equal(r.applied(awb).length, 0, text);
    assert.equal(r.state(c.id).state, 'WITH_OPS');
    assert.ok(r.ctx.db.get('SELECT 1 FROM events WHERE conversation_id = ? AND data LIKE ?', c.id, `%${reason}%`), reason);
  }
  await r.close();
});

test('a day beyond the limit: offered the last one, asked for somebody else, then a person. Never the same offer twice', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ language: 'en' }));
  assert.match((await r.say(c.id, 'come on 5 january evening'))[0], /31 Dec/);
  assert.match((await r.say(c.id, 'no, only after 4 january'))[0], /Could somebody else take it by then\?/);
  assert.match((await r.say(c.id, 'nobody is there. 5 january please'))[0], /asked someone from our team to look at the day you want/);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  assert.deepEqual(await r.say(c.id, 'ok'), [], 'and the 31st is not offered again');

  const d = await r.start(await r.newNdr({ language: 'en' }));
  await r.say(d.id, '5 january');
  await r.say(d.id, 'only after 4 january');
  assert.match((await r.say(d.id, 'no one is there'))[0], /asked someone from our team/, 'a plain no is an answer to "could somebody else take it?"');
  await r.close();
});

test('haggling: declined in other words the second time, a person the third, and the agreed time is not forgotten', async () => {
  const r = await rig();
  const awb = await r.newNdr({ language: 'en' });
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  const first = (await r.say(c.id, 'give me 100 rs discount'))[0];
  const second = (await r.say(c.id, 'at least 50 off'))[0];
  assert.match(first, /can't change the price/);
  assert.match(second, /sets the price, not us/);
  assert.match((await r.say(c.id, 'ok fine, bring it'))[0], /tomorrow \(Tuesday, 29 Dec\), in the evening/, 'read back, not booked');
  assert.equal(r.applied(awb).length, 0);
  await r.say(c.id, 'yes');
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('after the booking: "is it fixed?" gets the day once more, a complaint is noted, "no messages" reaches the desk', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ language: 'en' }));
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'yes');
  assert.match((await r.say(c.id, 'ok but tomorrow is fixed right'))[0], /^Your delivery is booked for tomorrow/);
  assert.match((await r.say(c.id, 'what time exactly?'))[0], /^You can expect us tomorrow .*between 4 and 8 pm/);
  assert.match((await r.say(c.id, 'sunday possible?'))[0], /except Sunday/);
  assert.equal(r.state(c.id).flag, '', 'nothing for the desk so far');
  assert.match((await r.say(c.id, 'I want to complain about the last delivery boy'))[0], /noted your complaint for our team/);
  assert.equal(r.state(c.id).flag, 'complaint');

  const d = await r.start(await r.newNdr({ language: 'hinglish' }));
  await r.say(d.id, 'kal shaam ko bhej do');
  await r.say(d.id, 'haan');
  assert.deepEqual(await r.say(d.id, 'theek hai kal bhej do aur message mat karna'), []);
  assert.equal(r.state(d.id).flag, 'quiet');
  await r.close();
});

test('STOP in the words the safety reviewer found missing, and what only looks like it', () => {
  for (const t of [
    'No more reminders pls',
    'i will complain to TRAI if you message again',
    'thollai pannathinga',
    "don't call me again",
    "don't send me anything again",
    'aap log message karna band kijiye',
    'stop calling me',
    'stop reminding me',
    'call mat karna dobara',
    'I withdraw my consent to be messaged',
    'mera peecha chhodo',
    'मेरा पीछा छोड़ो',
    'மெசேஜ் நிப்பாட்டு',
    'stahp',
    'stop karo yaar bahut ho gaya',
    'अब और मैसेज नहीं',
    'enna konjam nimmadhiya vidunga',
    'inime enakku edhuvum anuppadhinga, podhum',
    'I would rather not hear about this again',
    'lose my number',
    'enough with these msgs',
    'no calls no messages please',
  ])
    assert.ok(isOptOut(t), t);
  for (const t of [
    'stop calling, just come tomorrow morning',
    "don't call me before coming, baby sleeps",
    'I dont have permission to leave office',
    'haan bhej do, call mat karna',
    'the rider did not call me again',
    'inime parcel anuppadhinga',
    'if you call again i will pick up',
  ])
    assert.ok(!isOptOut(t), t);
  for (const t of ['haan kal bhej do aur message mat karna', 'ok deliver tomorrow but stop messaging me'])
    assert.ok(!isOptOut(t) && wantsFewerMessages(t), t);
});

test('names are no insults: Sharma, Sharmila, Kamineni, Moses, Pillaiyar', () => {
  for (const t of ['मेरा नाम राहुल शर्मा है', 'शर्मा जी को दे देना', 'शर्मिला ले लेगी', 'कमीनेनी', 'my name is Kamineni Rao', 'என் பெயர் மோசஸ்', 'பிள்ளையார் கோவில்'])
    assert.ok(!['abuse', 'off_topic'].includes(read(t, null)), t);
  for (const t of ['शर्म करो', 'शर्मनाक सर्विस', 'कमीने', 'kamine log', 'loot rahe ho']) assert.equal(read(t, null), 'abuse', t);
});

test('an hour inside the slot: said once that it cannot be fixed, taken with the next yes, and passed on in the note', async () => {
  const r = await rig();
  for (const [language, first, yes, told, noted, note] of [
    [
      'en',
      'tomorrow after 6',
      'ok, after 6',
      /^Noted, after 6 pm\. I'll pass that on to the courier, but I can't fix an exact time\. So that's tomorrow/,
      /note for the courier: after 6 pm\./,
      'after 6 pm',
    ],
    [
      'hinglish',
      'kal shaam 6 baje ke baad',
      'haan 6 ke baad',
      /^Theek hai, 6 baje ke baad\. .*exact time fix nahi ho sakta/,
      /note bhi laga diya hai: 6 baje ke baad/,
      'after 6 pm',
    ],
    ['hi', 'कल सुबह 11 बजे से पहले', 'हाँ', /^ठीक है, 11 बजे से पहले। .*पक्का समय तय नहीं हो सकता/, /11 बजे से पहले/, 'before 11 am'],
    ['ta', 'நாளை மாலை 5 முதல் 6 மணிக்குள்', 'ஆமா', /சரியான நேரத்தை உறுதி சொல்ல முடியாது/, /5 முதல் 6 மணிக்குள்/, 'between 5 and 6 pm'],
  ] as const) {
    const awb = await r.newNdr({ language, cod_amount: 799 });
    const c = await r.start(awb);
    assert.match((await r.say(c.id, first))[0], told);
    assert.match((await r.say(c.id, yes))[0], noted);
    assert.equal((r.applied(awb)[0].body as { note: string }).note, `Customer confirmed on chat. Would like it ${note}.`);
  }
  await r.close();
});

test('an hour that comes with the yes is answered before anything is booked; one after our last slot is not taken for the evening', async () => {
  const r = await rig();
  for (const [yes, reply] of [
    ['ok, 6 ke baad', /6 pm|6 baje/],
    ['yes around 9 pm', /evening is 4 to 8 pm, the latest we come/],
  ] as const) {
    const awb = await r.newNdr({ language: 'en' });
    const c = await r.start(awb);
    await r.say(c.id, 'tomorrow evening');
    assert.match((await r.say(c.id, yes))[0], reply);
    assert.equal(r.applied(awb).length, 0, yes);
    await r.say(c.id, 'ok fine');
    assert.equal(r.applied(awb).length, 1, yes);
  }
  await r.close();
});

test('after the booking an hour the note does not hold goes to the desk, and an hour of another slot is forgotten', async () => {
  const r = await rig();
  const awb = await r.newNdr({ language: 'en' });
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow after 6');
  await r.say(c.id, 'no, make it the morning');
  await r.say(c.id, 'yes');
  assert.equal((r.applied(awb)[0].body as { note: string }).note, 'Customer confirmed on chat.', '"after 6" says nothing about the morning');
  assert.match((await r.say(c.id, 'I have to leave at 11'))[0], /^You can expect us tomorrow .*before 12 noon\. I can't fix an exact time\. .*team/);
  assert.equal(r.state(c.id).flag, 'note');
  await r.close();
});

test('"no", then "Wednesday, same time": the time they did not object to stands', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ language: 'en' }));
  await r.say(c.id, 'tomorrow morning');
  await r.say(c.id, 'no');
  assert.match((await r.say(c.id, 'day after tomorrow, same time'))[0], /Wednesday, 30 Dec\), in the morning\. Shall I book it/);
  await r.close();
});

test('the desk books by hand: the note for the courier goes along', async () => {
  const r = await rig();
  const awb = await r.newNdr({ language: 'en' });
  const { id } = await r.live(awb);
  await r.app.inject({ method: 'GET', url: '/health' });
  const token = (await r.call('POST', '/api/ops/login', { password: 'a-password-of-our-own', name: 'Meena' })).json.token as string;
  await r.say(id, 'please call me before coming, and after 6');
  await r.call('POST', `/api/ops/conversations/${id}/takeover`, {}, token);
  const done = await r.call('POST', `/api/ops/conversations/${id}/actions`, { action: 'reattempt', date: '2026-12-29', slot: 'evening' }, token);
  assert.equal(done.status, 200);
  assert.equal(
    (r.applied(awb)[0].body as { note: string }).note,
    'Booked by the NDR desk. Would like it after 6 pm. Asks for a call before arrival.',
  );
  await r.close();
});

test('a name put right after the address was read back does not throw the address away', async () => {
  const r = await rig();
  const awb = await r.newNdr({ language: 'hinglish', reason_code: 'ADDRESS_ISSUE' });
  const c = await r.start(awb);
  await r.say(c.id, 'Flat 9, Rose Villa, MG Road, near HDFC bank, 411045');
  await r.say(c.id, 'mera naam Rahul nahi Rohit hai');
  await r.say(c.id, 'haan sahi hai');
  assert.equal((r.applied(awb)[0].body as { line1: string }).line1, 'Flat 9, Rose Villa, MG Road');
  await r.close();
});
