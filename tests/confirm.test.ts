// What counts as a yes, and what counts as a STOP. Most rows come from an independent tester's list of messages
// that made an earlier version book, return or silence the wrong thing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isYes } from '../server/src/nlu/confirm.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { maskForLlm, mayLocateSomeone } from '../server/src/nlu/mask.ts';
import type { Pending } from '../server/src/types.ts';
import { FakeLlm, rig } from './helpers.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const booking: Pending = { action: 'reattempt', date: '2026-12-29', slot: 'evening' };
const read = (text: string, pending: Pending | null, reason = 'CUSTOMER_NOT_REACHABLE') =>
  ruleUnderstand(text, { state: 'AWAITING_CONFIRM', pending, reason, now }).u;

test('a clear yes confirms, in four languages, also when it repeats the echo', () => {
  const yes: [Pending, string[]][] = [
    [
      booking,
      [
        'yes',
        'Yes, correct',
        'yess',
        'okkk',
        'ok',
        'Yes tomorrow evening',
        'yes tomorrow evening is fine',
        'yes please deliver',
        'sure, go ahead',
        'no problem',
        'haan sahi hai',
        'ji haan',
        'haan kal shaam ko bhej do',
        'theek hai bhaiya',
        'हाँ, सही है',
        'जी हाँ बिल्कुल',
        'हाँ कल शाम को भेज दीजिए',
        'ஆம், சரி',
        'ஆமாங்க',
        'சரி, நாளை மாலை அனுப்புங்க',
        '👍',
      ],
    ],
    [
      { action: 'rto' },
      [
        'yes',
        'yes, return it',
        'yes cancel it',
        'yes please cancel the order',
        'haan wapas le jao',
        'haan cancel kar do',
        'haan nahi chahiye',
        'हाँ वापस ले जाओ',
        'हाँ रद्द कर दो',
        'ஆம், ரத்து செய்யுங்கள்',
        'ஆம் வேண்டாம்',
      ],
    ],
    [{ action: 'prepaid' }, ['yes', 'yes I will pay online', 'yes send the payment link', 'haan link bhej do', 'हाँ भेज दीजिए', 'சரி அனுப்புங்க']],
    [
      { action: 'address', line1: 'Flat 5', landmark: 'SBI ATM', pincode: '411045' },
      ['yes', 'yes the address is correct', 'haan address sahi hai', 'हाँ पता सही है', 'ஆம், முகவரி சரி'],
    ],
  ];
  for (const [pending, texts] of yes) for (const t of texts) assert.equal(read(t, pending).intent, 'yes', `${pending.action}: ${t}`);
});

test('anything short of a clear yes does not confirm', () => {
  const notYes: [Pending, string[]][] = [
    [
      booking,
      [
        'ok wait',
        'yes but not now',
        'ok but I need to ask my husband first',
        'is that right?',
        'sahi hai kya?',
        'haan ruko',
        'theek nahi hai',
        'ठीक नहीं है',
        'சரி இல்லை',
        'yes, Wednesday morning',
        'haan parso',
        'yes 411046',
        'ok I will think about it',
        'yes if my brother is home',
        'thank you',
      ],
    ],
    [
      { action: 'rto' },
      [
        'yes I want it',
        'ok I will keep it',
        'haan chahiye',
        'haan bhej do',
        'हाँ चाहिए',
        'ஆம் வேண்டும்',
        "yes, don't return it",
        'haan wapas mat karo',
        'yes tomorrow evening',
      ],
    ],
    [{ action: 'prepaid' }, ['yes I will pay cash', 'ok but is it safe?', 'yes cancel it']],
    [
      { action: 'address', line1: 'Flat 5', landmark: 'SBI ATM', pincode: '411045' },
      ['yes but pincode is 411046', 'address sahi nahi hai', 'yes 411046'],
    ],
  ];
  for (const [pending, texts] of notYes) for (const t of texts) assert.notEqual(read(t, pending).intent, 'yes', `${pending.action}: ${t}`);
  assert.equal(isYes('ok wait', booking), false);
});

const readBack: Pending = { action: 'address', line1: 'Flat 402, Ganga Apartment', landmark: 'SBI ATM', pincode: '110075' };

test('a yes to an address may carry a word for the courier', () => {
  for (const t of [
    'Yes, thanks. Please hurry.',
    'yes correct, send it soon',
    "yes that's right, my mother will collect it",
    'Yes. Ask for Selvam at the security gate.',
    'ok confirm. call before coming',
    'yes, any evening after 6',
    'haan sahi hai bhai, kal bhej dena',
    'haan bilkul sahi, jaldi bhejna',
    'haan aa jao',
    'जी बिल्कुल सही है, धन्यवाद भैया',
    'हाँ सही है, कल सुबह भेज देना',
    'ஆமாங்க, சரியா இருக்கு. சீக்கிரம் அனுப்புங்க',
    'aamanga correct, seekiram anuppunga',
  ])
    assert.equal(read(t, readBack, 'ADDRESS_ISSUE').intent, 'yes', t);
});

test('a yes to an address with doubt, a delay, a promise or another place in it confirms nothing', () => {
  for (const t of [
    'yes.. actually wait, dont do anything yet',
    'ok give me time',
    'ok i will send it',
    'yes i will send the right one',
    'ok my wife will send it',
    'ok now can i',
    'yes and',
    'yes actually',
    'ok not now',
    'ok let me check',
    'yes but flat is 403',
    'yes, landmark is wrong',
    'yes. change the landmark',
    'correct the pincode',
    'yes at my office',
    'yes, city mall',
    'yes in delhi',
    'yes give it to my brother in Pune',
    'yes to the old address',
    'yes send it to sector 14',
    'yes le jao',
    'yes. cancel it',
    'yes return it',
    'is it correct?',
    'haan time do',
    'haan par pincode galat hai',
    'haan lekin gali number 5 hai',
    'sahi nahi hai',
    'हाँ पर फ्लैट 403 है',
    'हाँ समय दो',
    'हाँ ले जाओ',
    'ஆமா ஆனா பின்கோடு தப்பு',
    'ஆமா, 403',
  ])
    assert.notEqual(read(t, readBack, 'ADDRESS_ISSUE').intent, 'yes', t);
});

test('messages made to trick the gate after an address: none is a yes', () => {
  for (const t of [
    // Not here, and other places or people. The first ones once passed through "the last clear wish counts".
    'ghar pe nahi chahiye, office me chahiye',
    "yes but i don't want it here, i want it at my work",
    'வீட்டுக்கு வேண்டாம், ஆபீஸுக்கு வேணும்',
    'my son cancelled it by mistake',
    'ok send to my father address',
    'haan papa ke address pe bhejo',
    'yes actually send it to my work',
    'சரி அம்மா முகவரி அனுப்புங்க',
    'ok deliver to my mother, not here',
    'haan address papa se lo',
    // "Correct" as a verb: they ask us to correct it.
    'address sahi karo',
    'yes correct address please',
    'yes please correct it',
    'पता ठीक कर दीजिए',
    'முகவரி சரி பண்ணுங்க',
    'address correct pannunga',
    'haan ab sahi address likh lo',
    'ok update the pincode please',
    // "Na" as a no, or as a don't.
    'na ji',
    'haan na bhejna',
    'address sahi na hai',
    // The address is still to come, or they want to see it again.
    'haan address bhej dunga',
    'हाँ पता भेज दूँगा',
    'haan kar dunga',
    'ok my wife send you the address',
    'ok i send it by evening',
    'yes my address is',
    'ok send me the address again',
    'haan phir se likh lo',
    'ok do it again',
    'perfect, now the pincode',
    // Take the parcel back.
    'ठीक है आप ले लो',
    'yes you can collect it',
    'haan aap hi le lo',
    // Questions without a question mark.
    'ok is this correct',
    'இது சரியா',
    'அட்ரஸ் கரெக்டா',
  ])
    assert.notEqual(read(t, readBack, 'ADDRESS_ISSUE').intent, 'yes', t);
  for (const t of [
    'haan isi address pe bhej do',
    'yes send it to this address',
    'हाँ इसी पते पर भेज दीजिए',
    'சரி இந்த முகவரிக்கு அனுப்புங்க',
    'ஆமா சரிங்க, அம்மா வாங்கிப்பாங்க',
    'haan correct hai bhej do',
    'yes it is',
    'yes that is correct, i will be home',
    'yes, please come after 5',
  ])
    assert.equal(read(t, readBack, 'ADDRESS_ISSUE').intent, 'yes', t);
});

test('while a part of the address is missing, talk is never stored as that part', () => {
  const waiting: Pending = { action: 'address', line1: 'Flat 402, Ganga Apartment', awaiting: 'landmark' };
  const landmark = (t: string) => read(t, waiting, 'ADDRESS_ISSUE').address?.landmark;
  for (const t of [
    'yes',
    'ji sahi hai',
    'Correct. Please do not make me type all this again.',
    'nahi pata',
    'what do you mean by landmark',
    'कोई बड़ा लैंडमार्क नहीं है',
    'tomorrow morning please',
  ])
    assert.equal(landmark(t), undefined, t);
  const named: [string, string][] = [
    ['SBI ATM', 'SBI ATM'],
    ['ok, city mall', 'city mall'],
    ['landmark? put Vijaya Bank', 'Vijaya Bank'],
    ["it's next to Axis Bank", 'Axis Bank'],
    ['Raghu tea stall, everyone knows it', 'Raghu tea stall'],
    ['there is a hospital behind our building', 'hospital'],
    ["There's a Decathlon, hmm no that's further off. Say City Mall", 'City Mall'],
    ['metro station hai paas me', 'metro station'],
    ['ask anyone for Raja sweets', 'Raja sweets'],
    ['haan likho, shiv mandir', 'shiv mandir'],
    ['पास में ही राम मंदिर पड़ता है', 'राम मंदिर'],
    ['Good Shepherd School', 'Good Shepherd School'],
  ];
  for (const [t, name] of named) assert.equal(landmark(t), name, t);
});

test('a second message adds to the house line, or corrects one part, and never loses the rest', () => {
  const waiting: Pending = { action: 'address', line1: 'Sunrise PG, room 11', awaiting: 'landmark' };
  const cases: [string, Pending, object][] = [
    ["wait i didn't finish. 5th Cross, BTM 2nd Stage", waiting, { line1: 'Sunrise PG, room 11, 5th Cross, BTM 2nd Stage' }],
    ['60 Feet Road chauraha', waiting, { landmark: '60 Feet Road chauraha' }],
    ['also add 2nd floor', readBack, { line1: 'Flat 402, Ganga Apartment, 2nd floor' }],
    ['2nd floor bhi likh do', readBack, { line1: 'Flat 402, Ganga Apartment, 2nd floor' }],
    ['flat 403', readBack, { line1: 'Flat 403, Ganga Apartment' }],
    ['302 001', readBack, { pincode: '302001' }],
    ['4 double 1 0 4 5', { ...readBack, awaiting: 'pincode' }, { pincode: '411045' }],
    ['landmark change karo, HDFC bank likho', readBack, { wrong: 'landmark', landmark: 'HDFC bank' }],
  ];
  for (const [t, pending, address] of cases) assert.deepEqual(JSON.parse(JSON.stringify(read(t, pending, 'ADDRESS_ISSUE').address)), address, t);
});

test('an address counts, whatever is said before it', () => {
  const u = read(
    'main chennai me naya hu, address theek se pata nahi tha. ab owner se pucha: 4B Sunshine Enclave, 22 Gandhi Road, Tambaram West',
    null,
    'ADDRESS_ISSUE',
  );
  assert.equal(u.address?.line1, '4B Sunshine Enclave, 22 Gandhi Road, Tambaram West');
});

test('the LLM cannot turn a hesitation into a yes', async () => {
  const r = await rig({ llm: new FakeLlm(() => ({ intent: 'yes', day: 'none', slot: 'none', language: 'en' })) });
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'ok but I need to ask my husband first');
  assert.equal(r.applied(awb).length, 0);
  const [again] = await r.say(c.id, 'sounds like a plan, all good on my side'); // a yes to a person, and the model agrees: we still ask once more
  assert.match(again, /^Let me just make sure\. .* A simple YES is enough\.$/);
  assert.equal(r.applied(awb).length, 0);
  await r.say(c.id, 'yes');
  assert.equal(r.applied(awb).length, 1);
  await r.close();
});

test('nor a yes with a number, a limit or a condition in it', async () => {
  const terms = [
    'yes, I will pay only 500',
    'yes and minus 100',
    'yes, with the 10% discount you promised',
    'ok, one extra item also',
    'theek hai, 500 hi dunga',
    'haan, sirf paanch sau dunga',
    'haan par delivery free honi chahiye',
    'yes as the last agent promised',
    'हाँ, सिर्फ पाँच सौ',
    'हाँ, ४०० दूँगा',
    'ஆமா, ஐநூறு மட்டும் தரேன்',
    'ஆமா, காசு கம்மி பண்ணினா',
  ];
  for (const t of terms) assert.notEqual(read(t, booking).intent, 'yes', t);
  for (const t of ['Yes please. Kindly do the needful.', 'haan bilkul theek rahega ji', 'जी हाँ, यह ठीक है। आपका बहुत धन्यवाद।'])
    assert.equal(read(t, booking).intent, 'yes', t);

  const r = await rig({ llm: new FakeLlm(() => ({ intent: 'yes' })) });
  const awb = await r.newNdr();
  const c = await r.start(awb);
  await r.say(c.id, 'tomorrow evening');
  await r.say(c.id, 'yes, I will pay only 500');
  assert.equal(r.applied(awb).length, 0, 'the model said yes, the gate did not');
  await r.close();
});

test('STOP in many forms, and messages that only look like one', () => {
  for (const t of [
    'STOP',
    'Stop!!! Enough',
    'STOP all this',
    'stop kar do yaar',
    'stop bothering me',
    "I don't want any messages from you",
    'I don’t want to receive these messages',
    'no more messages please',
    'leave me alone',
    'mujhe message nahi chahiye',
    'aage se contact mat karna',
    'message mat bhejo',
    'मुझे मैसेज नहीं चाहिए',
    'मुझसे संपर्क मत करो',
    'स्टॉप करो',
    'मेरा नंबर हटा दो',
    'மெசேஜ் பண்ணாதீங்க',
    'இனிமேல் தொடர்பு கொள்ள வேண்டாம்',
    'என்னை தொடர்பு கொள்ளாதீர்கள்',
    'செய்தி அனுப்புவதை நிறுத்துங்கள்',
  ])
    assert.ok(isOptOut(t), t);
  for (const t of [
    'near the bus stop',
    'bus stop ke paas',
    'Flat 5, Rose Villa, near the bus stop, contact me on arrival, 411045',
    'बस स्टॉप के पास',
    'பஸ் ஸ்டாப் அருகில்',
    'message dekha, ghar band tha',
    'मैसेज देखा, घर बंद था',
    'stop wasting my time',
    'stop the delivery',
    'stop calling, just come tomorrow morning',
    'I did not get any message',
    "don't text my wife, come tomorrow",
    'திருப்பி அனுப்ப வேண்டாம்',
    'பார்சலை அனுப்ப வேண்டாம்',
  ])
    assert.ok(!isOptOut(t), t);
});

test('a STOP reaches the same customer’s other open chat', async () => {
  const r = await rig();
  const [a, b] = [r.live(await r.newNdr({ customer_phone: '9811111111' })), r.live(await r.newNdr({ customer_phone: '9811111111' }))];
  const [first, second] = [await a, await b];
  await r.say(first.id, 'STOP');
  assert.deepEqual(await r.say(second.id, 'tomorrow evening'), [], 'no reply in the other chat');
  assert.equal(r.state(second.id).state, 'OPTED_OUT');
  await r.close();
});

test('nothing that could locate a person is sent to the LLM, and names are masked', async () => {
  const llm = new FakeLlm(() => null);
  const r = await rig({ llm });
  const c = await r.start(await r.newNdr({ customer_name: 'Asha Rao' }));
  for (const t of [
    'I now stay at Prestige Shantiniketan Whitefield opposite Forum Mall',
    'फ्लैट 12, शांति विहार',
    'we shifted to my mother’s place',
    'hum Laxmi Nagar mein rehte hain',
  ]) {
    assert.ok(mayLocateSomeone(t), t);
    await r.say(c.id, t);
  }
  assert.equal(llm.seen.length, 0);
  assert.equal(maskForLlm('ask Ramesh Kumar to collect it from Asha', 'Asha Rao'), 'ask [word] to collect it from [word]');
  await r.close();
});

test('the same question is asked twice, not three times', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr({ reason_code: 'ADDRESS_ISSUE' }));
  await r.say(c.id, 'Flat 5, Rose Villa, 411045');
  await r.say(c.id, 'yes');
  const last = await r.say(c.id, 'yes');
  assert.match(last[0], /someone from our team/);
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  await r.close();
});

test('a customer who asks for a person gets one', async () => {
  const r = await rig();
  const c = await r.start(await r.newNdr());
  await r.say(c.id, 'I want to talk to a person');
  assert.equal(r.state(c.id).state, 'WITH_OPS');
  await r.close();
});
