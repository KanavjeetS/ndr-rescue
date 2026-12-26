// Everyday talk that four blind testers wrote in their own words: feelings, doubts, reasons, questions, a PIN that nobody should send.
// Each case got "I didn't get that", or an answer to something else, before it was fixed. The look-alikes must stay what they were.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectLanguage } from '../server/src/nlu/language.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import { topicOf } from '../server/src/nlu/talk.ts';
import { tidy } from '../server/src/nlu/tidy.ts';
import type { Pending, Topic } from '../server/src/types.ts';
import { rig } from './helpers.ts';

async function run(language: string, reason_code: string, says: string[]) {
  const r = await rig();
  const awb = await r.newNdr({ language, reason_code, payment_mode: 'COD' });
  const { id } = await r.start(awb);
  const replies: string[] = [];
  for (const text of says) replies.push((await r.say(id, text)).join(' | '));
  const out = { replies, last: replies.at(-1)!, writes: r.applied(awb).map((w) => w.action), state: r.state(id).state };
  await r.close();
  return out;
}

/** Topics that several lists may answer in the same words. */
const about = (s: string) => topicOf(tidy(s).toLowerCase());
const all = (topic: Topic | undefined, ...says: string[]) => says.forEach((s) => assert.equal(about(s), topic, s));

test('a PIN, a card number, a CVV or an OTP is a secret; a pincode, a tracking number and a phone number are not', () => {
  all(
    'secret',
    'my upi pin is 1234 you do it',
    'my pin is 4321',
    'card number 4111111111111111 cvv 123',
    'my card is 4111 1111 1111 1111',
    'my otp is 456789',
    'otp 445566 aaya hai',
    'mera upi pin 4321 hai',
    'मेरा यूपीआई पिन 1234 है',
    'ओटीपी 445566 आया है',
    'என் யுபிஐ பின் 1234',
    'ஓடிபி 445566',
  );
  for (const s of [
    'pin 560034',
    'my pin code is 560034',
    'pincode 411045',
    'my pin is 5600 34',
    'tracking number 45678901234567',
    'order 4567890123456789 where is it',
    'my number is 9876543210',
    'मेरा पिन कोड 411045 है',
    'पिन 411045',
    'பின்கோடு 600042',
    'otp nahi dunga',
    'card se pay karunga',
  ])
    assert.notEqual(about(s), 'secret', s);
});

test('"please never share that", and the open question follows', async () => {
  const says: [string, string, RegExp][] = [
    ['en', 'my card is 4111 1111 1111 1111', /don't share that with anyone.*never need a PIN/],
    ['hinglish', 'otp 445566 aaya hai', /kisi ko mat bhejiye/],
    ['hi', 'मेरा यूपीआई पिन 1234 है', /किसी को मत भेजिए/],
    ['ta', 'என் யுபிஐ பின் 1234', /யாருக்கும் அனுப்பாதீர்கள்/],
  ];
  for (const [lang, s, want] of says) {
    const c = await run(lang, 'COD_NOT_READY', [s]);
    assert.match(c.last, want);
    assert.match(c.last, /\?/, c.last);
    assert.deepEqual(c.writes, []);
  }
});

test('a death, a hospital, an illness: sympathy first, and no question about a day', async () => {
  const says: [string, string, RegExp][] = [
    ['en', 'my grandmother passed away yesterday', /really sorry/],
    ['en', 'i am in hospital with my father', /really sorry/],
    ['en', 'i am unwell', /really sorry/],
    ['hinglish', 'mere papa expire ho gaye hai, abhi nahi', /dukh hua/],
    ['hinglish', 'hospital me hu abhi', /dukh hua/],
    ['hi', 'दादी जी गुजर गई है घर मे सब परेशान है', /दुख हुआ/],
    ['hi', 'मेरी तबियत खराब है', /दुख हुआ/],
    ['ta', 'அம்மாக்கு உடம்பு சரியில்ல, ஆஸ்பத்திரில இருக்கேன்', /வருத்தமாக/],
  ];
  for (const [lang, s, want] of says) {
    const c = await run(lang, 'CUSTOMER_NOT_REACHABLE', [s]);
    assert.match(c.last, want, s);
    assert.doesNotMatch(c.last, /\?/, c.last);
  }
  // With a day in it the day is read back, and the sympathy stands in front.
  const both = await run('en', 'CUSTOMER_NOT_REACHABLE', ['my father is in hospital, come tomorrow evening']);
  assert.match(both.last, /sorry to hear that.*tomorrow .*evening/);
  for (const s of [
    'near city hospital',
    'hospital road',
    'main hospital ke paas rehta hu',
    'i am sick of this',
    'my offer expired',
    'यहाँ हॉस्पिटल के पास रहता हूँ',
    'ஆஸ்பத்திரி பக்கத்துல',
  ])
    assert.notEqual(about(s), 'ill', s);
});

test('a doubt beside the yes is named, writes nothing, and a mere "ok" after it is read back once more', async () => {
  const says: [string, string, string, string][] = [
    ['en', 'tomorrow evening', 'yes maybe', 'ok'],
    ['en', 'tomorrow evening', 'yes i think so', 'ok'],
    ['en', 'tomorrow evening', 'probably yes', 'ok'],
    ['en', 'tomorrow evening', 'yes if my husband is home', 'ok'],
    ['en', 'tomorrow evening', 'fine but i may not be home', 'ok'],
    ['hinglish', 'kal shaam', 'haan shayad', 'ok'],
    ['hinglish', 'kal shaam', 'haan agar office se jaldi aa gaya to', 'ok'],
    ['hi', 'कल सुबह', 'हां शायद', 'ok'],
    ['hi', 'कल सुबह', 'हां पर पक्का नही है', 'ok'],
    ['ta', 'நாளைக்கு காலைல வாங்க', 'ம்ம் தெரியல', 'ok'],
    ['ta', 'நாளைக்கு காலைல வாங்க', 'சரி ஆனா நான் வீட்ல இருக்க மாட்டேன்', 'ok'],
  ];
  for (const [lang, ...s] of says) {
    const c = await run(lang, 'CUSTOMER_NOT_REACHABLE', s);
    assert.match(c.replies[1], /nothing is fixed|kuch fix nahi|कुछ तय नहीं|எதுவும் முடிவாகாது/, s[1]);
    assert.deepEqual(c.writes, [], `${s[1]}: ${c.last}`);
  }
  // A clear yes after it books.
  assert.deepEqual((await run('en', 'CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'yes maybe', 'yes'])).writes, ['reattempt']);
  // These say that they WILL be there, or name a landmark.
  for (const s of [
    'i will be home if you come after 5 tomorrow',
    'someone will be home tomorrow evening',
    'maybe say phoenix mall',
    'நாளைக்கு வீட்ல இருப்பேன்',
  ])
    assert.notEqual(about(s), 'doubt', s);
});

test('what speaks against the parcel or the day is no part of a yes', () => {
  const pending: Pending[] = [{ action: 'reattempt', date: '2026-12-29', slot: 'evening' }, { action: 'rto' }, { action: 'prepaid' }];
  for (const s of [
    'yes, size is wrong',
    'yes, exchange chahiye',
    'yes, nakli saaman',
    'yes, bahut mehenga hai',
    'yes, veetla yaarum illa',
    'yes, phone switch off aayiduchu',
    'yes, cheque dunga',
    'yes, why not friday',
    'yes, papa hospital me hai',
    'yes, my upi pin is 1234',
    'हाँ, नकली सामान',
    'हाँ, क्यों नहीं हो सकता',
    'ஆமா, வேற கலர் வேணும்',
    'ஆமா, வீட்ல யாரும் இல்ல',
  ])
    for (const p of pending)
      assert.notEqual(
        ruleUnderstand(s, { state: 'AWAITING_CONFIRM', pending: p, reason: 'COD_NOT_READY', now: new Date('2026-12-28T05:00:00Z') }).u.intent,
        'yes',
        `${p.action}: ${s}`,
      );
});

test('reasons and questions in the customer\'s own words get an answer, not "I didn\'t get that"', () => {
  all('price', 'too expensive', 'found it cheaper on amazon', 'bahut mehenga hai', 'बहुत महंगा है', 'வேற சைட்ல கம்மி விலைக்கு கிடைக்குது');
  all(
    'quality',
    'colour is different from photo',
    'i want replacement',
    'product looks bad in the reviews',
    'color pasand nahi aaya',
    'naya bhejoge kya',
    'साइज गलत है बदल दोगे',
    'नकली सामान भेजते हो',
    'வேற கலர் வேணும்',
    'எக்ஸ்சேஞ்ச் உண்டா?',
  );
  all(
    'reason',
    'i already bought it elsewhere',
    'ordered by mistake',
    'bete ne order kiya tha galti se',
    'गलती से ऑर्डर हो गया था',
    'पहले ही दूसरा खरीद लिया मैने',
    'நான் ஆர்டரே பண்ணல',
  );
  all('if_not', 'what will happen if i dont take', 'nahi liya to kya hoga', 'வாங்கலனா என்ன ஆகும்?');
  all('sure', 'will it surely come?', 'pakka na?', 'நாளைக்கு கண்டிப்பா வருவீங்களா?');
  all('apps', 'which upi apps work', 'kaunsi app se pay karna hai', 'paytm ok?');
  all('today', 'today itself possible?', 'can i get it today', 'இன்னிக்கே வர முடியுமா?');
  all('later', 'bus la iruken aprom pesren', 'मीटिंग मे हूं', 'गाड़ी चला रहा हूं', 'பிஸியா இருக்கேன்', 'வண்டி ஓட்டிட்டு இருக்கேன்', 'oorla illa');
  all('thanks', 'god bless you', 'भगवान भला करे', 'जीते रहो बेटा');
  all('no_cash', 'atm band tha', 'एटीएम से निकालना पड़ेगा');
  all('status', 'சீக்கிரம் வேணும், எவ்ளோ சீக்கிரம் வர முடியும்?');
  all('wrong_person', 'मै वो नही हूं आप किसे ढूंढ रहे हो');
  all('who', 'naam batao company ka', 'யாருங்க நீங்க?', 'எங்கிருந்து பேசறீங்க?');
  // The same words as a place, a request or somebody else's business.
  all(
    undefined,
    'exchange road',
    'telephone exchange',
    'quality bakery ke paas',
    'color lab ke samne',
    'atm ke paas aa jana',
    'sbi atm ke saamne',
    'court road',
    'police station ke paas',
    'bus stand ke paas',
    'on the main road',
    'gate is open sunday',
    'machine shop',
    'போலீஸ் ஸ்டேஷன் பக்கத்துல',
    'that is what you said last time',
    'tell me a joke',
  );
});

test('once it is booked, "nobody is home" and "I may not be home" go to the desk', async () => {
  for (const [lang, ...s] of [
    ['en', 'tomorrow evening', 'yes', 'i may not be home'],
    ['ta', 'நாளைக்கு காலைல வாங்க', 'ஆமா', 'வீட்ல யாரும் இல்ல'],
  ] as [string, ...string[]][]) {
    const c = await run(lang, 'CUSTOMER_NOT_REACHABLE', s);
    assert.match(c.last, /passed that on|குழுவுக்கு அனுப்பி/);
    assert.deepEqual(c.writes, ['reattempt']);
  }
});

test('one insult beside "why did nobody call" does not close the chat; an insult alone does', async () => {
  const c = await run('ta', 'CUSTOMER_NOT_REACHABLE', ['loosu payale call panna mattiya', 'naalaiku kaalaila vaanga', 'aama']);
  assert.deepEqual(c.writes, ['reattempt']);
  assert.notEqual((await run('ta', 'CUSTOMER_NOT_REACHABLE', ['முட்டாள் பசங்களா ஒழுங்கா வேலை பாக்க மாட்டீங்களா'])).state, 'CLOSED');
  for (const s of ['முட்டாள்களே, உங்களுக்கு வேற வேலை இல்லையா', 'நீங்க எல்லாம் திருட்டு பசங்க'])
    assert.equal((await run('ta', 'CUSTOMER_NOT_REACHABLE', [s])).state, 'CLOSED', s);
});

test('the second question on one subject gets the short answer', async () => {
  const says: [string, string[], RegExp][] = [
    ['CUSTOMER_NOT_REACHABLE', ['aapka naam kya hai', 'robot ho kya'], /insaan nahi/],
    ['CUSTOMER_NOT_REACHABLE', ['kis cheez ka parcel hai', 'kisne bheja hai'], /ne bheja hai/],
    ['CUSTOMER_NOT_REACHABLE', ['delivery charge kitna hai', 'aur paise to nahi lagenge dobara aane ke'], /^Sirf wahi/],
  ];
  for (const [reason, s, want] of says) {
    const c = await run('hinglish', reason, s);
    assert.match(c.last, want);
    assert.ok(c.last.length < c.replies[0].length, c.last);
  }
});

test('Tamil and Hindi in Latin letters are heard as such', () => {
  for (const s of [
    'phone switch off aayiduchu bro',
    'naalanaiku saayangalam',
    'sunday free ah irupen',
    'product quality epdi irukum',
    'mobile silent la irundhuchu sorry',
    'meeting la irundhen',
    'inimel msg anupadhinga',
    'thollai pannadha',
  ])
    assert.equal(detectLanguage(s), 'ta', s);
  for (const s of ['khana khaya aapne?', 'rider card machine layega?']) assert.equal(detectLanguage(s), 'hinglish', s);
  for (const s of ['varun apartments near nalla', 'panna residency', 'the package is with him', 'karunga', 'irrigation office road'])
    assert.notEqual(detectLanguage(s), 'ta', s);
});
