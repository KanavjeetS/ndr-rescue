// Everyday talk: a greeting, a question about the order, a complaint. The agent answers it and asks its own question
// again. These tests also hold the other side: a request must stay a request, whatever small talk stands around it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { attemptLabel } from '../server/src/agent/templates.ts';
import type { Pending, Topic } from '../server/src/types.ts';
import { FakeLlm, rig } from './helpers.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const read = (text: string, pending: Pending | null = null, reason = 'CUSTOMER_NOT_REACHABLE') =>
  ruleUnderstand(text, { state: pending ? 'COLLECTING' : 'AWAITING_REPLY', pending, reason, now }).u;

test('each topic is recognised in four languages', () => {
  const rows: [Topic, string[]][] = [
    ['greeting', ['hi', 'Hello', 'hey there', 'namaste', 'नमस्ते', 'வணக்கம்', 'good morning']],
    ['thanks', ['thanks', 'thank you so much', 'ok thanks bhai', 'shukriya', 'धन्यवाद', 'நன்றி', 'thx']],
    [
      'who',
      [
        'who is this?',
        'who are you',
        'kaun bol raha hai',
        'aap kaun',
        'आप कौन हैं',
        'कौन बोल रहा है',
        'யார் நீங்க',
        'neenga yaar',
        'which company is this',
      ],
    ],
    [
      'safe',
      [
        'is this a scam?',
        'is this genuine',
        'fraud to nahi hai na',
        'I will not share any OTP',
        'how do I know this is real',
        'ये फ्रॉड तो नहीं',
        'ஓடிபி கேட்பீங்களா',
        'is it fake?',
      ],
    ],
    [
      'order',
      [
        'which order are you talking about',
        'what did I order',
        'konsa order',
        'kya mangwaya tha',
        'कौन सा ऑर्डर',
        'पार्सल में क्या है',
        'என்ன ஆர்டர்',
        'what is in the parcel',
      ],
    ],
    [
      'amount',
      [
        'how much do I have to pay?',
        'kitna paisa dena hai',
        'what is the amount',
        'कितने पैसे देने हैं',
        'எவ்வளவு பணம் கொடுக்கணும்',
        'cod kitna hai',
        'kitne rupaye',
      ],
    ],
    [
      'status',
      [
        'where is my parcel now?',
        'when will it come',
        'kab tak aayega',
        'parcel kaha hai',
        'मेरा पार्सल कहाँ है',
        'कब तक आएगा',
        'என் பார்சல் எங்க இருக்கு',
        'eppo varum',
        'any update?',
        'how long will it take',
      ],
    ],
    [
      'window',
      ['what time is evening?', 'kitne baje aaoge', 'शाम मतलब कितने बजे', 'எத்தனை மணிக்கு வருவீங்க', 'can you give an exact time', 'at what time'],
    ],
    [
      'product',
      [
        'can I open the box before paying?',
        'how do I return it later if it does not fit?',
        'khol ke dekh sakta hu kya',
        'warranty hai?',
        'पहले खोल कर देखूँगा',
        'மாத்த முடியுமா',
        'can I exchange it later',
      ],
    ],
    [
      'not_attempted',
      [
        'nobody came to my house',
        'koi nahi aaya',
        'courier did not come',
        'he never called me',
        'koi call nahi aaya',
        'कोई नहीं आया',
        'किसी ने फोन नहीं किया',
        'யாரும் வரல',
        'I was at home all day',
        'fake attempt',
      ],
    ],
    [
      'missed',
      [
        'sorry I was in a meeting when he called',
        'my phone was off',
        'main office me tha',
        'phone silent tha',
        'माफ़ कीजिए, मैं बाहर था',
        'சாரி, வீட்ல இல்ல',
        'I was sleeping',
      ],
    ],
    [
      'later',
      [
        'I am busy right now',
        'abhi busy hu thodi der me batata hu',
        'will tell you by evening',
        'ek minute',
        'give me some time',
        'बाद में बताता हूँ',
        'அப்புறம் சொல்றேன்',
        'wait',
        "I'm driving",
      ],
    ],
    [
      'upset',
      [
        'this is the third time I am telling you people, very bad service',
        'I am not happy with this',
        'kab se wait kar raha hu',
        'बहुत खराब सर्विस है',
        'ரொம்ப லேட்',
        'so frustrating',
      ],
    ],
  ];
  for (const [topic, texts] of rows)
    for (const t of texts) {
      const u = read(t);
      assert.equal(u.intent, 'talk', `${topic}: ${t}`);
      assert.equal(u.topic, topic, t);
    }
});

test('a request stays a request, whatever stands around it', () => {
  const rows: [string, string][] = [
    ['reschedule', 'hi, please come tomorrow evening'],
    ['reschedule', 'kitna dena hai? kal shaam ko aa jao'],
    ['reschedule', 'sorry I was out, come tomorrow morning'],
    ['reschedule', 'nobody came today, deliver it tomorrow evening'],
    ['reschedule', 'what time tomorrow? evening is fine'],
    ['reschedule', 'very bad service, bring it tomorrow morning'],
    ['reschedule', 'thanks, tomorrow evening please'],
    ['rto', 'I do not want it, cancel the order'],
    ['rto', 'wrong item, I do not want this, return it'],
    ['rto', 'nahi chahiye, wapas le jao'],
    ['prepaid', 'I will pay online'],
    ['opt_out', 'STOP'],
    ['opt_out', 'who are you? stop messaging me'],
    ['promise', 'how much discount will you give'],
    ['person', 'can you call me instead'],
    ['person', 'mujhe call karo'],
    ['person', 'I want to talk to a person'],
    ['abuse', 'you are a scam company, bloody cheats'],
    ['yes', 'yes'],
    ['no', 'no'],
  ];
  for (const [intent, text] of rows) assert.equal(read(text).intent, intent, text);
  // A place name is no question: "Telephone Exchange" has the word, "exchange" as a question is about the product.
  assert.equal(read('near Telephone Exchange', { action: 'address', line1: 'Flat 5', awaiting: 'landmark' }, 'ADDRESS_ISSUE').intent, 'address');
  // While we wait for the landmark, "one minute" is not the landmark.
  assert.equal(read('ek minute', { action: 'address', line1: 'Flat 5', awaiting: 'landmark' }, 'ADDRESS_ISSUE').intent, 'talk');
  // "Call me when you reach" beside an address is a note for the courier, not a wish to be called now.
  assert.equal(read('Flat 12, Rose Villa, near SBI ATM, 411045. bell kharab hai to call karna', null, 'ADDRESS_ISSUE').intent, 'address');
  // A slot named while we ask for one is an answer, not a question about slots.
  assert.equal(read('subah ka time rakhna', { action: 'reattempt', date: '2026-12-29' }).intent, 'reschedule');
});

test('the day of the attempt is said as people say it', () => {
  assert.equal(attemptLabel('en', '2026-12-28T03:00:00Z', now), 'today');
  assert.equal(attemptLabel('hinglish', '2026-12-27T05:00:00Z', now), 'kal');
  assert.equal(attemptLabel('en', '2026-12-24T05:00:00Z', now), 'on 24 Dec');
  assert.equal(attemptLabel('en', '2026-12-27T20:00:00Z', now), 'today', '01:30 IST on Monday is Monday');
  assert.equal(attemptLabel('en', '', now), '');
  assert.equal(attemptLabel('en', '2026-12-30T05:00:00Z', now), '', 'a time in the future is not said');
});

test('questions are answered from the order, nothing is written, and nobody is sent to the desk for asking', async () => {
  const r = await rig();
  const awb = await r.newNdr({ reason_code: 'COD_NOT_READY', cod_amount: 1299, brand: 'Wakefit' });
  const a = await r.start(awb);
  assert.match(a.messages[0], /came today, but the ₹1,299 in cash wasn't ready/);

  const who = (await r.say(a.id, 'who is this?'))[0];
  assert.match(who, /Dellivery.*Wakefit.*card number, UPI PIN or OTP/);
  assert.match(who, /which day and time should we come\?$/, 'the open question comes back at the end');
  assert.match(
    (await r.say(a.id, 'which order are you talking about'))[0],
    new RegExp(`Wakefit order \\(Cotton T-shirt\\), tracking number ending ${awb.slice(-4)}`),
  );
  assert.match((await r.say(a.id, 'how much do I have to pay?'))[0], /₹1,299, in cash/);
  assert.match((await r.say(a.id, 'where is my parcel?'))[0], /hasn't been delivered yet\. Our delivery partner came today/);
  assert.match((await r.say(a.id, 'is this a scam? I will not share any OTP'))[0], /fair question/);
  assert.match((await r.say(a.id, 'how do I return it later if it does not fit?'))[0], /Only Wakefit can answer that/);
  assert.deepEqual(await r.say(a.id, 'I am busy, will tell you by evening'), ["No problem, take your time. Just reply here when you're ready."]);
  assert.equal(r.state(a.id).state, 'AWAITING_REPLY', "seven questions later the chat is still the agent's");
  assert.equal(r.applied(awb).length, 0);

  // The answer to a question asked during the read-back ends with the read-back, and a yes still books.
  await r.say(a.id, 'ok tomorrow evening');
  const slot = (await r.say(a.id, 'what time is evening?'))[0];
  assert.match(slot, /evening is 4 to 8 pm.*Shall I go ahead and book tomorrow.*\?$/);
  assert.match((await r.say(a.id, 'yes'))[0], /booked for tomorrow.*Please keep ₹1,299 ready in cash/);
  assert.equal(r.applied(awb).length, 1);

  // After the outcome: the booking is the answer, a thank-you gets one line, and nothing is written again.
  assert.match((await r.say(a.id, 'when will it come?'))[0], /^Your delivery is booked for tomorrow \(Tuesday, 29 Dec\), in the evening\.$/);
  assert.deepEqual(await r.say(a.id, 'thanks a lot'), ["You're welcome!"]);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(r.state(a.id).flag, '', 'a question after the booking is no change request');

  const events = r.ctx.db.all<{ type: string; data: string }>(
    "SELECT type, data FROM events WHERE conversation_id = ? AND type = 'question_answered'",
    a.id,
  );
  assert.equal(events.length, 10);
  assert.ok(
    events.every((e) => /^\{"topic":"[a-z_]+"\}$/.test(e.data)),
    'the timeline holds the topic, never the text',
  );
  await r.close();
});

test('"nobody came" is noted for the desk, and an answer in Hindi or Tamil stays in that language', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr({ language: 'hi' }));
  const hi = (await r.say(a.id, 'कोई नहीं आया, मैं घर पर ही था'))[0];
  assert.match(hi, /माफ़ कीजिए.*आपकी बात ऑर्डर पर नोट कर ली है/);
  assert.equal(r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE conversation_id = ? AND type = 'attempt_disputed'", a.id)!.n, 1);
  const b = await r.start(await r.newNdr({ language: 'ta' }));
  assert.match((await r.say(b.id, 'எவ்வளவு பணம் கொடுக்கணும்'))[0], /₹799 கேஷாகக் கொடுக்க வேண்டும்/);
  await r.close();
});

test('the same answer three times in a row, or a wish to be called, goes to a person', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr());
  await r.say(a.id, 'hi');
  await r.say(a.id, 'hello');
  assert.match((await r.say(a.id, 'hi'))[0], /someone from our team/);
  assert.equal(r.state(a.id).state, 'WITH_OPS');

  const b = await r.start(await r.newNdr());
  assert.match((await r.say(b.id, 'can you call me instead'))[0], /someone from our team/);
  assert.equal(r.state(b.id).state, 'WITH_OPS');
  await r.close();
});

test('not understood: the second time in other words with the way to a person, the third time the desk', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr());
  assert.match((await r.say(a.id, 'blue elephants'))[0], /^Sorry, I didn't quite get that\./);
  assert.match((await r.say(a.id, 'purple monkeys'))[0], /still not sure.*reply AGENT/);
  assert.match((await r.say(a.id, 'green zebras'))[0], /someone from our team/);
  assert.equal(r.state(a.id).state, 'WITH_OPS');
  await r.close();
});

test('the model may name a topic too; talk without one is steered back to the delivery', async () => {
  const llm = new FakeLlm((i) => (i.maskedText.includes('reach') ? { intent: 'talk', topic: 'status' } : { intent: 'talk', topic: 'none' }));
  const r = await rig({ llm });
  const a = await r.start(await r.newNdr());
  assert.match((await r.say(a.id, 'hmm so by what day does it reach'))[0], /hasn't been delivered yet/);
  assert.match((await r.say(a.id, 'hmm the weather is odd'))[0], /I don't have an answer to that here/);
  await r.close();
});

// ---- An independent tester broke the first version of everyday talk. Every fault found is held here. ----------------

test('small talk never covers a no, a STOP, a refusal, a place, or a wish for a person', () => {
  const evening: Pending = { action: 'reattempt', date: '2026-12-29', slot: 'evening' };
  const landmark: Pending = { action: 'address', line1: 'Flat 5', awaiting: 'landmark' };
  const rows: [string, string, Pending | null, string?][] = [
    // A no to what we read back, with an excuse, a question or a complaint behind it.
    ['no', 'no, I am busy tomorrow', evening],
    ['no', 'not tomorrow, I am travelling', evening],
    ['no', 'no, I will tell you later', evening],
    ['no', 'nahi bhai, kitni baar bolu', evening],
    ['no', 'नहीं भाई, कितनी बार बताऊँ', evening],
    ['no', 'இல்ல, எத்தனை தடவ சொல்றது', evening],
    ['no', 'no no, who told you evening', evening],
    ['no', 'no sorry, tomorrow I am in office', evening],
    ['no', 'no. where is my parcel now?', evening],
    ['no', 'arey nahi bhai, maine mana nahi kiya, koi aaya hi nahi', { action: 'rto' }, 'CUSTOMER_REFUSED'],
    ['no', 'no, who said I refused? nobody came', { action: 'rto' }, 'CUSTOMER_REFUSED'],
    ['no', 'no, I will pay cash. how much is it', { action: 'prepaid' }, 'COD_NOT_READY'],
    ['no', "no, is this a scam? I won't pay online", { action: 'prepaid' }, 'COD_NOT_READY'],
    // STOP inside a complaint is still a STOP.
    ['opt_out', 'third time I am saying STOP', null],
    ['opt_out', 'kitni baar bolu stop karo', null],
    ['opt_out', 'how many times do I have to say stop', null],
    ['opt_out', 'कितनी बार बोलूँ स्टॉप', null],
    ['opt_out', 'disturb mat karo, kaun ho tum', null],
    // A refusal with a question about returns behind it, and a refusal spelled the short way.
    ['rto', "I don't want it. how do I return it?", null, 'CUSTOMER_REFUSED'],
    ['rto', 'nahi chahiye, return kaise karu?', null, 'CUSTOMER_REFUSED'],
    ['rto', 'नहीं चाहिए, कैसे वापस करूँ', null, 'CUSTOMER_REFUSED'],
    ['rto', 'nhi chaiye bhai kitni baar bolu', null, 'CUSTOMER_REFUSED'],
    ['rto', 'sorry nhi lena hai', null, 'CUSTOMER_REFUSED'],
    ['rto', 'mujhe ni chahiye', null, 'CUSTOMER_REFUSED'],
    // Asking for a person, a call or a discount.
    ['person', 'complaint karni hai, senior se baat karao', null],
    ['person', 'I will complain. give me customer care number', null],
    ['person', 'koi nahi aaya, ek baar call kr do', null],
    ['person', 'where is my parcel? pls call', null],
    ['person', 'who is this? connect me to customer care', landmark],
    ['promise', 'how much discount will you give', landmark],
    // An insult with a doubt in it is an insult.
    ['abuse', 'bhosdike fraud hai kya tu', null],
    ['abuse', 'you bloody thieves, is this a scam?', null],
    ['abuse', 'साले फ्रॉड हो क्या तुम', null],
    // A place is a place, whatever word is in its name.
    ['address', 'railway track', landmark],
    ['address', 'Status Hotel', landmark],
    ['address', 'station se do minute', landmark],
    ['address', 'एक मिनट की दूरी पर हनुमान मंदिर', landmark],
    // Paying by QR code is paying online.
    ['prepaid', 'QR code bhej do, kitna dena hai', null, 'COD_NOT_READY'],
    // "Ji" after "hello" is part of the greeting, not a yes to what we read back.
    ['talk', 'hello ji', evening],
    ['talk', 'नमस्ते जी', evening],
    ['yes', 'haan chahiye, sorry ghar pe nahi tha', null, 'CUSTOMER_REFUSED'],
    // Somebody else's question gets no answer from this order.
    ['off_topic', 'what time is the india match today', null],
    ['off_topic', 'how much is petrol today', null],
    ['off_topic', 'when will it rain', null],
    ['off_topic', 'where is the nearest atm', null],
  ];
  for (const [intent, text, pending, reason] of rows) assert.equal(read(text, pending, reason).intent, intent, text);
});

test('a named slot or day is a request, also with a question behind it; a day they will tell us on is not', () => {
  const evening: Pending = { action: 'reattempt', date: '2026-12-29', slot: 'evening' };
  const slots: [string, string | undefined, Pending | null][] = [
    ['evening me aana, kitne baje tak aaoge?', 'evening', null],
    ['come in the morning. what time will you come?', 'morning', null],
    ['morning is fine. what time is morning?', 'morning', { action: 'reattempt', date: '2026-12-29' }],
    ['no, morning. what time is morning?', 'morning', evening],
    ['மாலை வாங்க, எத்தனை மணிக்கு வருவீங்க?', 'evening', null],
    ['exact time 5 pm tomorrow', 'evening', null],
    ['what time is evening?', undefined, null],
    ['shaam ko kitne baje tak', undefined, null],
  ];
  for (const [text, slot, pending] of slots) {
    const u = read(text, pending);
    assert.equal(u.intent, slot ? 'reschedule' : 'talk', text);
    assert.equal(u.slot, slot, text);
  }
  assert.deepEqual(read('tomorrow. how much is the cod?').day, { kind: 'offset', days: 1 });
  assert.equal(read('कल। कितने पैसे देने हैं').intent, 'reschedule');
  for (const t of ['kal batata hu', 'shaam ko batata hu', 'I will inform you tomorrow morning', 'நாளைக்கு சொல்றேன்']) {
    assert.deepEqual([read(t).intent, read(t).topic, read(t).day, read(t).slot], ['talk', 'later', undefined, undefined], t);
  }
  // A request the rules cannot read stands beside the phrase: the answer is given, but the model may look.
  const unsure = ruleUnderstand('sorry was out, come nxt wk', { state: 'AWAITING_REPLY', pending: null, reason: 'CUSTOMER_NOT_REACHABLE', now });
  assert.deepEqual([unsure.u.intent, unsure.confident, unsure.noLlm], ['talk', false, false]);
});

test('what the customer spoke against is not saved by the next "ok"', async () => {
  const r = await rig();
  // A re-attempt: the no is heard, the read-back is dropped, and "ok" books nothing.
  const awb = await r.newNdr();
  const a = await r.start(awb);
  assert.match((await r.say(a.id, 'tomorrow evening'))[0], /So that's tomorrow .*Shall I book it/);
  assert.doesNotMatch((await r.say(a.id, 'not tomorrow, I am travelling')).join(' '), /Shall I/);
  await r.say(a.id, 'ok');
  assert.equal(r.applied(awb).length, 0);

  // Online payment.
  const cod = await r.newNdr({ reason_code: 'COD_NOT_READY', cod_amount: 1299 });
  const b = await r.start(cod);
  assert.match((await r.say(b.id, 'I will pay online'))[0], /online/i);
  await r.say(b.id, 'no, I will pay cash. how much is it');
  await r.say(b.id, 'ok');
  assert.equal(r.applied(cod).length, 0);

  // A corrected slot: the morning is read back and booked, not the evening.
  const third = await r.newNdr();
  const c = await r.start(third);
  await r.say(c.id, 'tomorrow evening');
  assert.match((await r.say(c.id, 'no, morning. what time is morning?'))[0], /So that's tomorrow.*morning.*Shall I book it/);
  await r.say(c.id, 'yes');
  assert.deepEqual(
    r.applied(third).map((w) => w.body.slot),
    ['morning'],
  );

  // A return they never asked for.
  const refused = await r.newNdr({ reason_code: 'CUSTOMER_REFUSED' });
  const d = await r.start(refused);
  await r.say(d.id, 'cancel kar do');
  await r.say(d.id, 'arey nahi bhai, maine mana nahi kiya, koi aaya hi nahi');
  await r.say(d.id, 'haan');
  assert.equal(r.applied(refused).length, 0);

  // STOP inside a complaint ends the chat. An insult with a doubt in it closes it.
  const e = await r.start(await r.newNdr());
  await r.say(e.id, 'third time I am saying STOP');
  assert.equal(r.state(e.id).state, 'OPTED_OUT');
  const f = await r.start(await r.newNdr());
  assert.doesNotMatch((await r.say(f.id, 'you bloody thieves, is this a scam?')).join(' '), /fair question/);
  assert.equal(r.state(f.id).state, 'CLOSED');

  // After the booking, "not tomorrow" is a change of mind: the desk sees it.
  const last = await r.newNdr();
  const g = await r.start(last);
  await r.say(g.id, 'tomorrow evening');
  await r.say(g.id, 'yes');
  assert.equal((await r.say(g.id, 'not tomorrow')).length, 1);
  assert.equal(r.state(g.id).flag, 'wrote_again');
  assert.equal(r.applied(last).length, 1);
  await r.close();
});

test('the model cannot turn a no into small talk', async () => {
  const llm = new FakeLlm(() => ({ intent: 'talk', topic: 'status' }));
  const r = await rig({ llm });
  const awb = await r.newNdr();
  const a = await r.start(awb);
  await r.say(a.id, 'tomorrow evening');
  assert.doesNotMatch((await r.say(a.id, 'that is not what I asked for')).join(' '), /Shall I/);
  assert.equal(llm.seen.length, 1, 'the rules were unsure, so the model was asked');
  await r.say(a.id, 'ok');
  assert.equal(r.applied(awb).length, 0);
  await r.close();
});

// Found on the live link: "koi nahi aaya tha, jhooth mat bolo" was closed as abuse, and a rescue was lost with it.
test('calling our record a lie is a complaint, not an insult', async () => {
  const topics: [string, string][] = [
    ['not_attempted', 'koi nahi aaya tha, jhooth mat bolo'],
    ['not_attempted', 'delivery boy jhooth bol raha hai, koi nahi aaya'],
    ['not_attempted', 'this is a lie, nobody came'],
    ['not_attempted', 'झूठ मत बोलो, कोई नहीं आया'],
    ['not_attempted', 'பொய் சொல்லாதீங்க, யாரும் வரல'],
    ['upset', 'jhooth mat bolo'],
    ['upset', 'you are lying'],
    ['upset', 'झूठ मत बोलो'],
    ['upset', 'பொய் சொல்லாதீங்க'],
  ];
  for (const [topic, text] of topics) assert.deepEqual([read(text).intent, read(text).topic], ['talk', topic], text);
  assert.equal(read('jhooth mat bolo, kal subah aa jao').intent, 'reschedule');
  assert.equal(read('jhooth hai, mujhe chahiye', null, 'CUSTOMER_REFUSED').intent, 'yes');
  // Name-calling still ends the chat.
  for (const t of ['you liars and thieves', 'chor ho tum sab, jhooth bolte ho']) assert.equal(read(t).intent, 'abuse', t);

  const r = await rig();
  const awb = await r.newNdr({ reason_code: 'COD_NOT_READY', cod_amount: 399, language: 'hi' });
  const a = await r.start(awb);
  assert.match((await r.say(a.id, 'koi nahi aaya tha, jhooth mat bolo')).join(' '), /note kar li hai/);
  assert.equal(r.state(a.id).state, 'AWAITING_REPLY');
  await r.say(a.id, 'kal shaam ko aa jao');
  await r.say(a.id, 'haan');
  assert.deepEqual(
    r.applied(awb).map((w) => w.body.slot),
    ['evening'],
  );
  await r.close();
});
