// What four blind testers found in the core rules, played as whole chats: returns that were none, a doubt after the
// read-back, two wishes of which only one counts, a payment we cannot see, and the look-alikes that must stay as they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers.ts';

/** Plays one chat. Returns the last answers and the writes, such as "reattempt 2026-12-29 evening". */
async function play(says: string[], reason = 'CUSTOMER_NOT_REACHABLE', language = 'en') {
  const r = await rig();
  const awb = await r.newNdr({ language, payment_mode: 'COD', cod_amount: 799, reason_code: reason });
  const { id } = await r.start(awb);
  let last: string[] = [];
  for (const text of says) last = await r.say(id, text);
  const writes = r.applied(awb).map((w) => (w.action === 'reattempt' ? `reattempt ${w.body.date} ${w.body.slot}` : w.action));
  const state = r.state(id);
  await r.close();
  return { last: last.join(' '), writes, state };
}

test('"no no, I want it" after "shall I return it?" keeps the order and asks for the day', async () => {
  for (const [says, language, day] of [
    [["I don't want it", 'yes I want it'], 'en', /day/],
    [['cancel karo', 'nahi nahi mujhe chahiye'], 'hinglish', /din/],
    [['रद्द कर दो', 'रिटर्न मत करो'], 'hi', /दिन/],
  ] as const) {
    const c = await play([...says], 'CUSTOMER_REFUSED', language);
    assert.deepEqual(c.writes, [], says.join(' / '));
    assert.match(c.last, day, says.join(' / '));
  }
});

test('a return is read as one, and a wish for the refund is no wish for the parcel', async () => {
  for (const [text, language] of [
    ['yes please return', 'en'],
    ['I want to return', 'en'],
    ['रिटर्न कर दो', 'hi'],
    ['ஆமா திருப்பிடுங்க', 'ta'],
    ['mujhe nahi chahiye, mujhe refund chahiye', 'hinglish'],
    ['nahi chahiye mujhe chahiye hi nahi', 'hinglish'],
  ]) {
    const c = await play([text], 'CUSTOMER_REFUSED', language);
    assert.equal(c.state.state, 'AWAITING_CONFIRM', text);
    assert.deepEqual(c.writes, [], text);
  }
  assert.notEqual((await play(["don't stop the delivery"], 'CUSTOMER_REFUSED')).state.state, 'AWAITING_CONFIRM');
});

test('after a read-back, another day behind "why not" books nothing, and a bare "why not" is a yes', async () => {
  assert.deepEqual((await play(['tomorrow evening', 'why not wednesday'])).writes, []);
  assert.deepEqual((await play(['tomorrow evening', 'why not wednesday', 'yes'])).writes, ['reattempt 2026-12-30 evening']);
  assert.deepEqual((await play(['tomorrow evening', 'why not'])).writes, ['reattempt 2026-12-29 evening']);
});

test('a doubt is named and books nothing; "she said yes" ends it', async () => {
  for (const text of ['yes maybe', 'yes if my husband is home', 'ok if i am free']) {
    const c = await play(['tomorrow evening', text]);
    assert.deepEqual(c.writes, [], text);
    assert.match(c.last, /don't sound sure|nothing is fixed/, text);
  }
  assert.match((await play(['kal shaam', 'haan shayad'], 'CUSTOMER_NOT_REACHABLE', 'hinglish')).last, /pakka nahi|kuch fix nahi/);
  const asked = await play(['tomorrow evening', 'hmm not sure let me check with my wife']);
  assert.match(asked.last, /take your time/);
  assert.deepEqual((await play(['tomorrow evening', 'let me check with my wife', 'ok she said yes'])).writes, ['reattempt 2026-12-29 evening']);
  assert.deepEqual((await play(['tomorrow evening', 'let me ask my wife', 'she said no'])).writes, []);
});

test('of an online payment and a time together, the customer may take only one', async () => {
  assert.deepEqual((await play(['pay online and come tomorrow evening', 'not both, only online', 'yes'], 'COD_NOT_READY')).writes, ['payment-mode']);
  assert.deepEqual((await play(['pay online and come tomorrow evening', 'only the delivery, I will pay cash', 'yes'], 'COD_NOT_READY')).writes, [
    'reattempt 2026-12-29 evening',
  ]);
});

test('a question about the way to pay is no yes to the switch', async () => {
  for (const text of ['paytm ok?', 'online?', 'yes, is upi ok?'])
    assert.deepEqual((await play(['i will pay online', text], 'COD_NOT_READY')).writes, [], text);
});

test('who says it is paid is not told to keep the cash ready, and the desk is told to look', async () => {
  const c = await play(['i already paid online', 'tomorrow evening', 'yes']);
  assert.deepEqual(c.writes, ['reattempt 2026-12-29 evening']);
  assert.doesNotMatch(c.last, /cash/);
  assert.match(c.last, /checking the payment/);
  assert.equal(c.state.flag, 'paid');
});

test('somebody else takes the parcel: the cash is left with them, and we do not pretend to pass on their number', async () => {
  const c = await play(['my mother will take it tomorrow evening', 'yes, her number is 9876543210']);
  assert.match(c.last, /leave ₹799 in cash with them/);
  assert.match(c.last, /number on your order/);
  assert.doesNotMatch(c.last, /98765/);
});

test('a day alone, after a failed address, is read back with the place, and "it is different" asks for the new one', async () => {
  assert.match((await play(['tomorrow evening'], 'ADDRESS_ISSUE')).last, /at the address on your order/);
  assert.match((await play(['tomorrow evening', 'no address is different'], 'ADDRESS_ISSUE')).last, /full address/);
  assert.doesNotMatch((await play(['tomorrow evening'])).last, /address/);
  for (const text of ['yes but address is changed', 'yes, but house number is wrong'])
    assert.deepEqual((await play(['tomorrow evening', text])).writes, [], text);
  assert.deepEqual((await play(['tomorrow evening', 'yes address is same'])).writes, ['reattempt 2026-12-29 evening']);
});

test('a map link is no payment link, and our own address is no change of theirs', async () => {
  const map = await play(['i will send my map link'], 'COD_NOT_READY');
  assert.match(map.last, /map location/);
  assert.deepEqual(map.writes, []);
  assert.match((await play(['send me the address of your warehouse'])).last, /pickup/);
});

test('a change of mind after the outcome is never met with silence', async () => {
  const back = await play(['cancel it', 'yes', 'no wait i want it, dont return'], 'CUSTOMER_REFUSED');
  assert.match(back.last, /passed your message to our team/);
  assert.equal(back.state.flag, 'wrote_again');
  const away = await play(['kal shaam', 'haan', 'ek min, kal mai ghar pe nahi hu'], 'CUSTOMER_NOT_REACHABLE', 'hinglish');
  assert.match(away.last, /team tak pahuncha/);
  const more = await play(['kal shaam', 'haan', 'address galat hai mera', 'flat 12, shanti nagar, 411045'], 'CUSTOMER_NOT_REACHABLE', 'hinglish');
  assert.match(more.last, /team tak pahuncha/);
  assert.deepEqual(more.writes, ['reattempt 2026-12-29 evening']);
});

test('"paid already", in the words people use, goes to the desk and is never contradicted', async () => {
  for (const text of ['payment to ho chuka hai pehle hi', 'gpay kiya tha maine', 'haan online kiya tha', 'पेमेंट किया था']) {
    assert.match((await play([text], 'COD_NOT_READY')).last, /check karne|देखने को/, text);
    assert.deepEqual((await play([text, 'haan'], 'COD_NOT_READY')).writes, [], text);
  }
  assert.doesNotMatch((await play(['पैसे दे दिए थे', 'मेरा पैसा वापस करो'], 'COD_NOT_READY', 'hi')).last, /कुछ नहीं दिया/);
});

test('a secret is refused and never taken for a pincode', async () => {
  for (const text of ['my upi pin is 1234', 'mera upi pin 4321 hai', 'otp 445566']) {
    const c = await play([text]);
    assert.doesNotMatch(c.last, /pincode/i, text);
    assert.deepEqual(c.writes, [], text);
  }
});

test('"I don\'t know yet" is given time, and "any time" takes the time we read back', async () => {
  assert.match((await play(['pata nahi'], 'CUSTOMER_NOT_REACHABLE', 'hinglish')).last, /aaram se/);
  assert.deepEqual((await play(['tomorrow evening', 'any time'])).writes, ['reattempt 2026-12-29 evening']);
  for (const text of ['any time?', 'any time after 6', 'kabhi bhi mat aana'])
    assert.deepEqual((await play(['tomorrow evening', text])).writes, [], text);
  assert.deepEqual((await play(['cancel it', 'any time'], 'CUSTOMER_REFUSED')).writes, []);
});

test('the office is another address even when "nobody is at home" stands beside it, and "in office until 5" is no address', async () => {
  assert.match((await play(['office pe bhej do ghar pe koi nahi hota'], 'CUSTOMER_NOT_REACHABLE', 'hinglish')).last, /address/);
  assert.match((await play(['நாளைக்கு 5 மணி வரைக்கும் ஆபீஸ், அதுக்கப்புறம் வாங்க'], 'CUSTOMER_NOT_REACHABLE', 'ta')).last, /5 மணிக்கு மேல்/);
});

test('"c/o a shop on a road" is an address, and is completed like any other', async () => {
  const c = await play(['c/o ramesh stores, station road, nashik', 'near bus stand 422001', 'yes'], 'ADDRESS_ISSUE');
  assert.deepEqual(
    c.writes.map((w) => w.split(' ')[0]),
    ['address'],
  );
});

test('a place that is refused is no refused parcel, and "how many times" is no "any time"', async () => {
  for (const text of [
    "don't send it to my office",
    'office pe mat bhejo',
    'ghar pe mat bhejo office bhejo',
    'घर पर मत भेजना',
    'how many times will you try',
  ])
    assert.doesNotMatch((await play([text])).last, /return the order|wapas bhej|वापस भेज|today/, text);
  assert.match((await play(['ghar pe mat bhejo office bhejo'], 'CUSTOMER_NOT_REACHABLE', 'hinglish')).last, /address/);
  assert.match((await play(["don't send it"], 'CUSTOMER_REFUSED')).last, /return the order/);
});

test('"the rest is the same", after a new pincode, keeps the house on the order', async () => {
  const c = await play(['pincode is 110092', 'rest is same', 'yes'], 'ADDRESS_ISSUE');
  assert.deepEqual(
    c.writes.map((w) => w.split(' ')[0]),
    ['address'],
  );
});

test('one word said hundreds of times is read like the word, and quickly', async () => {
  await play(['hello', 'नहीं']); // the word lists are compiled on first use
  for (const word of ['hello ', 'kal ', 'नहीं ', 'haan nahi kal ']) {
    const started = performance.now();
    await play([word.repeat(2000 / word.length)]);
    assert.ok(performance.now() - started < 3000, word);
  }
});
