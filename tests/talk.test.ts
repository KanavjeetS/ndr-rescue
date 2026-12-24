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
    ['who', ['who is this?', 'who are you', 'kaun bol raha hai', 'aap kaun', 'आप कौन हैं', 'कौन बोल रहा है', 'யார் நீங்க', 'neenga yaar', 'which company is this']],
    ['safe', ['is this a scam?', 'is this genuine', 'fraud to nahi hai na', 'I will not share any OTP', 'how do I know this is real', 'ये फ्रॉड तो नहीं', 'ஓடிபி கேட்பீங்களா', 'is it fake?']],
    ['order', ['which order are you talking about', 'what did I order', 'konsa order', 'kya mangwaya tha', 'कौन सा ऑर्डर', 'पार्सल में क्या है', 'என்ன ஆர்டர்', 'what is in the parcel']],
    ['amount', ['how much do I have to pay?', 'kitna paisa dena hai', 'what is the amount', 'कितने पैसे देने हैं', 'எவ்வளவு பணம் கொடுக்கணும்', 'cod kitna hai', 'kitne rupaye']],
    ['status', ['where is my parcel now?', 'when will it come', 'kab tak aayega', 'parcel kaha hai', 'मेरा पार्सल कहाँ है', 'कब तक आएगा', 'என் பார்சல் எங்க இருக்கு', 'eppo varum', 'any update?', 'how long will it take']],
    ['window', ['what time is evening?', 'kitne baje aaoge', 'शाम मतलब कितने बजे', 'எத்தனை மணிக்கு வருவீங்க', 'can you give an exact time', 'at what time']],
    ['product', ['can I open the box before paying?', 'how do I return it later if it does not fit?', 'khol ke dekh sakta hu kya', 'warranty hai?', 'पहले खोल कर देखूँगा', 'மாத்த முடியுமா', 'can I exchange it later']],
    ['not_attempted', ['nobody came to my house', 'koi nahi aaya', 'courier did not come', 'he never called me', 'koi call nahi aaya', 'कोई नहीं आया', 'किसी ने फोन नहीं किया', 'யாரும் வரல', 'I was at home all day', 'fake attempt']],
    ['missed', ['sorry I was in a meeting when he called', 'my phone was off', 'main office me tha', 'phone silent tha', 'माफ़ कीजिए, मैं बाहर था', 'சாரி, வீட்ல இல்ல', 'I was sleeping']],
    ['later', ['I am busy right now', 'abhi busy hu thodi der me batata hu', 'will tell you by evening', 'ek minute', 'give me some time', 'बाद में बताता हूँ', 'அப்புறம் சொல்றேன்', 'wait', "I'm driving"]],
    ['upset', ['this is the third time I am telling you people, very bad service', 'I am not happy with this', 'kab se wait kar raha hu', 'बहुत खराब सर्विस है', 'ரொம்ப லேட்', 'I will complain', 'so frustrating']],
  ];
  for (const [topic, texts] of rows) for (const t of texts) {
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
  assert.match(a.messages[0], /came today, but the cash payment of ₹1,299 was not ready/);

  const who = (await r.say(a.id, 'who is this?'))[0];
  assert.match(who, /Dellivery.*Wakefit.*automated.*never ask for a card number, UPI PIN or OTP/);
  assert.match(who, /pay online\?$/, 'the open question comes back at the end');
  assert.match((await r.say(a.id, 'which order are you talking about'))[0], new RegExp(`Wakefit order \\(Cotton T-shirt\\), tracking number ending ${awb.slice(-4)}`));
  assert.match((await r.say(a.id, 'how much do I have to pay?'))[0], /₹1,299, in cash/);
  assert.match((await r.say(a.id, 'where is my parcel?'))[0], /not been delivered yet\. Our last attempt was today/);
  assert.match((await r.say(a.id, 'is this a scam? I will not share any OTP'))[0], /fair question/);
  assert.match((await r.say(a.id, 'how do I return it later if it does not fit?'))[0], /answered by Wakefit, the seller/);
  assert.deepEqual(await r.say(a.id, 'I am busy, will tell you by evening'), ['No problem, take your time. Just reply here when you are ready.']);
  assert.equal(r.state(a.id).state, 'AWAITING_REPLY', 'seven questions later the chat is still the agent\'s');
  assert.equal(r.applied(awb).length, 0);

  // The answer to a question asked during the read-back ends with the read-back, and a yes still books.
  await r.say(a.id, 'ok tomorrow evening');
  const slot = (await r.say(a.id, 'what time is evening?'))[0];
  assert.match(slot, /evening is 4 to 8 pm.*To confirm: we will deliver tomorrow.*Is that correct\?/);
  assert.match((await r.say(a.id, 'yes'))[0], /booked for tomorrow.*Please keep ₹1,299 ready in cash/);
  assert.equal(r.applied(awb).length, 1);

  // After the outcome: the booking is the answer, a thank-you gets one line, and nothing is written again.
  assert.match((await r.say(a.id, 'when will it come?'))[0], /^Your delivery is booked for tomorrow \(Tuesday, 29 Dec\), evening\.$/);
  assert.deepEqual(await r.say(a.id, 'thanks a lot'), ['You are welcome!']);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(r.state(a.id).flag, '', 'a question after the booking is no change request');

  const events = r.ctx.db.all<{ type: string; data: string }>("SELECT type, data FROM events WHERE conversation_id = ? AND type = 'question_answered'", a.id);
  assert.equal(events.length, 10);
  assert.ok(events.every((e) => /^\{"topic":"[a-z_]+"\}$/.test(e.data)), 'the timeline holds the topic, never the text');
  await r.close();
});

test('"nobody came" is noted for the desk, and an answer in Hindi or Tamil stays in that language', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr({ language: 'hi' }));
  const hi = (await r.say(a.id, 'कोई नहीं आया, मैं घर पर ही था'))[0];
  assert.match(hi, /क्षमा चाहते हैं.*आपने बताया कि कोई नहीं आया.*नोट कर लिया है/);
  assert.equal(r.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE conversation_id = ? AND type = 'attempt_disputed'", a.id)!.n, 1);
  const b = await r.start(await r.newNdr({ language: 'ta' }));
  assert.match((await r.say(b.id, 'எவ்வளவு பணம் கொடுக்கணும்'))[0], /₹799 பணமாகச் செலுத்த வேண்டும்/);
  await r.close();
});

test('the same answer three times in a row, or a wish to be called, goes to a person', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr());
  await r.say(a.id, 'hi');
  await r.say(a.id, 'hello');
  assert.match((await r.say(a.id, 'hi'))[0], /member of our team/);
  assert.equal(r.state(a.id).state, 'WITH_OPS');

  const b = await r.start(await r.newNdr());
  assert.match((await r.say(b.id, 'can you call me instead'))[0], /member of our team/);
  assert.equal(r.state(b.id).state, 'WITH_OPS');
  await r.close();
});

test('not understood: the second time in other words with the way to a person, the third time the desk', async () => {
  const r = await rig();
  const a = await r.start(await r.newNdr());
  assert.match((await r.say(a.id, 'blue elephants'))[0], /^Sorry, I did not quite get that\./);
  assert.match((await r.say(a.id, 'purple monkeys'))[0], /still not sure.*reply AGENT/);
  assert.match((await r.say(a.id, 'green zebras'))[0], /member of our team/);
  assert.equal(r.state(a.id).state, 'WITH_OPS');
  await r.close();
});

test('the model may name a topic too; talk without one is steered back to the delivery', async () => {
  const llm = new FakeLlm((i) => (i.maskedText.includes('reach') ? { intent: 'talk', topic: 'status' } : { intent: 'talk', topic: 'none' }));
  const r = await rig({ llm });
  const a = await r.start(await r.newNdr());
  assert.match((await r.say(a.id, 'hmm so by what day does it reach'))[0], /not been delivered yet/);
  assert.match((await r.say(a.id, 'hmm the weather is odd'))[0], /I look after the delivery of your/);
  await r.close();
});
