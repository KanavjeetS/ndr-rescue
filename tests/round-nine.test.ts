// What the ninth round of judges broke, where the words of the reply matter and not only the write.
// The chats with a write at the end are in tests/evalsets/judged-chats.jsonl.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ABUSE } from '../server/src/nlu/abuse.ts';
import { rig } from './helpers.ts';

type Case = [lang: string, reason: string, says: string, reply: RegExp, not?: RegExp];
const N = 'CUSTOMER_NOT_REACHABLE',
  X = 'CUSTOMER_REFUSED',
  A = 'ADDRESS_ISSUE',
  C = 'COD_NOT_READY';

const REPLIES: Case[] = [
  // A bargain and a part of the money, in romanised Tamil too
  ['ta', N, 'konjam kuraichu kudunga', /மாற்ற முடியாது/],
  ['ta', N, '50 rupees kammi pannunga', /மாற்ற முடியாது/],
  ['en', C, 'i have only 500 rupees', /When would the cash be ready/],
  ['hi', C, 'मेरे पास सिर्फ 500 रुपये हैं', /कैश कब तक/],
  ['ta', C, 'en kitta 500 rupees dhaan iruku', /கேஷ் எப்போது/],
  ['hinglish', C, 'cash nahi hai, online bhi nahi karna', /Cash kab tak/, /Online dena/],
  ['ta', N, 'extra charge irukka?', /799/],
  // Damage, and the wrong thing in the box
  ['ta', X, 'box odanju irundhuchu, adhan vaangala', /மன்னிக்கவும்.*(?:வேண்டுமா|வேணுமா)/],
  ['hinglish', X, 'dabba phata hua tha isliye nahi liya', /sorry.*chahiye/i],
  // No model is needed to be decent
  ['en', N, 'Customer died, he was my father. please dont send', /really sorry/],
  ['en', N, 'my aadhaar is 123456789012', /don't share that/],
  // For a person, and not small talk
  ['en', N, 'delete my data', /someone from our team/],
  ['en', N, 'will you share my number with others?', /someone from our team/],
  ['en', N, 'give me the phone number of the customer care', /someone from our team/],
  ['en', N, 'tell me the phone number of delivery boy', /delivery partner's number/],
  // The address
  ['hi', A, 'पिनकोड नहीं पता मुझे', /बिल/],
  ['ta', A, 'pincode theriyala', /பில்/],
  ['en', A, "i don't know the pincode", /bill or bank letter/],
  ['hi', A, 'कौन सा पता लिखा है आपके पास?', /पूरा पता भेज/],
  ['hi', A, 'नया घर आलमबाग में है, 226005, चंदर नगर गेट के पास', /मकान या फ़्लैट नंबर/],
  ['hi', A, '45/2, पुलिस चौकी के सामने, हज़रतगंज 226001', /पुलिस चौकी/, /शिकायत/],
  // The day stays, and nothing is promised
  ['ta', N, 'naalaiku kandippa varuma? guarantee ah?', /நாளை/],
  ['hi', N, 'गारंटी दो कि कल पक्का आएगा', /कल/],
  ['hi', N, 'ऑर्डर मत लाना आज, कल लाना', /./, /वापस भेज/],
];

test('round nine: each message gets an answer to what was said', async () => {
  const r = await rig();
  const wrong: string[] = [];
  for (const [lang, reason, says, reply, not] of REPLIES) {
    const { id } = await r.start(await r.newNdr({ language: lang, reason_code: reason }));
    const said = (await r.say(id, says)).join(' ');
    if (!reply.test(said) || not?.test(said)) wrong.push(`${says} -> ${said}`);
  }
  assert.deepEqual(wrong, []);
  await r.close();
});

test('a customer whom the courier insulted gets an apology and a person, and the chat stays open', async () => {
  const r = await rig();
  for (const [lang, says] of [
    ['hi', 'लड़के ने बदतमीज़ी की मेरे साथ'],
    ['hi', 'लड़का बदतमीज़ी से बात कर रहा था इसलिए नहीं लिया'],
    ['hi', 'डिलीवरी वाले ने गाली दी मुझे'],
    ['ta', 'delivery boy asingama pesinaan'],
    ['ta', 'டெலிவரி பையன் மரியாதை இல்லாம பேசினான்'],
    ['en', 'the delivery boy was very rude to me'],
  ]) {
    const { id } = await r.start(await r.newNdr({ language: lang, reason_code: X }));
    await r.say(id, says);
    assert.deepEqual([r.state(id).state, r.state(id).flag], ['AWAITING_REPLY', 'complaint'], says);
  }
  const own = await r.start(await r.newNdr({ language: 'hinglish' }));
  await r.say(own.id, 'mere ladke ne gaali di delivery boy ko sorry, kal bhej do');
  assert.equal(r.state(own.id).flag, '', 'their own son is no complaint about ours');
  await r.close();
});

test('insults and dogs are told apart', () => {
  for (const x of ['भाग यहां से कुत्ते', 'dei thirutu pasangala, poda', 'thirudanga da neenga', 'kutte hai kya tum log']) assert.match(x, ABUSE);
  for (const x of ['kya tum kutte se darte ho, gate pe kutta hai', 'बदतमीज़ी की उसने', 'thirutu bayam iruku', 'dei anna vaanga'])
    assert.doesNotMatch(x, ABUSE);
});

test('"I will pay cash", after the switch: the customer hears that it is online now, the desk is told, and a time they name still books', async () => {
  const r = await rig();
  const online = async (lang: string, ask: string, yes: string) => {
    const awb = await r.newNdr({ language: lang, reason_code: C });
    const { id } = await r.start(awb);
    await r.say(id, ask);
    await r.say(id, yes);
    return { awb, id };
  };
  const a = await online('en', 'switch to online', 'yes');
  assert.match((await r.say(a.id, 'sorry i will pay cash only')).join(' '), /on online payment now.*our team/);
  assert.equal(r.state(a.id).flag, 'wrote_again');
  assert.match((await r.say(a.id, 'i want to pay cash')).join(' '), /passed that on/, 'the long sentence is said once');

  const b = await online('hi', 'ऑनलाइन कर दो', 'हां');
  assert.match((await r.say(b.id, 'नहीं कैश ही दूंगा, कल शाम को लाओ')).join(' '), /कैश पर नहीं कर सकते.*पक्की कर दें/);
  await r.say(b.id, 'हां');
  assert.equal(r.applied(b.awb).length, 2, 'the switch, and the visit');
  assert.equal(r.state(b.id).flag, 'wrote_again');
  await r.close();
});

test('the pincode is not known twice: a person helps', async () => {
  const r = await rig();
  const { id } = await r.start(await r.newNdr({ language: 'en', reason_code: A, courier_remark: 'Pincode mismatch' }));
  await r.say(id, "i don't know the pincode");
  await r.say(id, 'really, I do not know the pincode');
  assert.equal(r.state(id).state, 'WITH_OPS');
  await r.close();
});

test('"45, not 54": the number changes and the street on the order stays, also where nobody asked for an address', async () => {
  const r = await rig();
  for (const [reason, says] of [
    [A, 'house number is 45 not 54, rest is same'],
    [A, 'my flat number is wrong in the order. its 45 not 54'],
    [N, 'mera flat number 45 hai, 54 nahi'],
    [N, 'house no is 45 instead of 54, same street'],
  ]) {
    const { id } = await r.start(await r.newNdr({ language: 'en', reason_code: reason }));
    let said = (await r.say(id, says)).join(' ');
    if (!/Old Street/.test(said)) said = (await r.say(id, 'near sbi bank, 400021')).join(' ');
    assert.match(said, /45, Old Street/, says);
  }
  await r.close();
});

test('STOP beside a return: obeyed at once, and a person learns what they wanted done with the parcel', async () => {
  const r = await rig();
  for (const says of ['cancel and dont message me again', 'order cancel karo aur msg band karo']) {
    const awb = await r.newNdr({ language: 'en', reason_code: X });
    const { id } = await r.start(awb);
    await r.say(id, says);
    assert.deepEqual([r.state(id).state, r.state(id).flag], ['OPTED_OUT', 'wish_after_stop'], says);
    assert.equal(r.applied(awb).length, 1, 'only the opt-out: nobody confirmed a return');
  }
  const { id } = await r.start(await r.newNdr({ language: 'en' }));
  await r.say(id, 'STOP');
  assert.equal(r.state(id).flag, '');
  await r.close();
});
