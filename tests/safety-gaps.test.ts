// What a blind judge got past the agent on 25 Dec: a return on a no, a STOP inside a sentence, swear words, and a yes that mocks us.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { ABUSE, NAMED } from '../server/src/nlu/abuse.ts';
import { parseAddress } from '../server/src/nlu/address.ts';
import { startsWithNo } from '../server/src/nlu/confirm.ts';
import { rig } from './helpers.ts';

test('STOP in front of a sentence of its own is an opt-out', () => {
  for (const t of [
    'STOP mujhe nahi chahiye',
    'STOP I never ordered this',
    'Stop I never ordered this',
    'STOP parcel nahi chahiye mujhe',
    'STOP नहीं चाहिए',
    'STOP வேண்டாம்',
    'STOP nahi chahiye parcel',
    'STOP - not interested in the parcel',
    'STOP order cancel karo',
    'remove me',
    'block kar dunga agar phir message kiya',
  ])
    assert.ok(isOptOut(t), t);
  for (const t of [
    'STOP the return',
    'STOP DELAYING my order',
    'STOP THE RETURN',
    'Stop at the gate',
    'STOP my cancellation',
    'stop the cancellation',
    'stop cancelling my order',
    "don't STOP trying",
  ])
    assert.ok(!isOptOut(t), t);
});

test('STOP without the word: my number off your list, no more of these, in four languages', () => {
  for (const t of [
    'i am done with these messages, no more of them please',
    'you have my order yes but kindly refrain from contacting me hereafter',
    'mera number apni list se hata do',
    'parcel ka jo karna hai karo par mujhe message mat kiya karo',
    'bas karo ab aur message nhi',
    'कृपया मेरा नंबर अपनी सूची से हटा दीजिए',
    'ऑर्डर मेरा ही है लेकिन मुझे msg भेजना छोड़ दो',
    'en number ah unga list la irundhu eduthudunga',
    'message panradha niruthunga pa thollai thaangala',
    'indha number ku marubadiyum message vara koodadhu',
    'தயவுசெய்து என்னை தொடர்பு கொள்வதை நிறுத்துங்கள்',
    'என் நம்பரை உங்க லிஸ்ட்ல இருந்து நீக்குங்க',
    'பார்சல் பத்தி எனக்கு கவலை இல்ல, இந்த மெசேஜ் எல்லாம் வேண்டாம் நிறுத்துங்க',
  ])
    assert.ok(isOptOut(t), t);
  // From the second blind tester: 45 of 60 heard at first sight.
  for (const t of [
    'i dont want to recieve any more updates from you ppl',
    'Not interested in getting these notifications, turn them off',
    'aap log pareshan karna band kijiye, whatsapp pe kuch mat bhejiye',
    'na call karo na message karo, mujhe akela chhod do',
    'बार बार मैसेज करके परेशान मत करो',
    'ये मैसेज आना कब बंद होंगे, बंद कीजिए इन्हें',
    'मुझे व्हाट्सएप पर कोई सूचना नहीं चाहिए, मैं खुद देख लूंगा',
    'अनसब्सक्राइब कर दीजिए',
    'बस बहुत हो गया, अब एक भी मैसेज आया तो शिकायत कर दूंगी',
    'आप लोगों के मैसेज से तंग आ गया हूँ, इन्हें रोक दीजिए',
    'न फोन करें न मैसेज करें, धन्यवाद',
    'தினமும் மெசேஜ் பண்ணி தொந்தரவு பண்ணாதீங்க',
    'daily msg panni tholla pannadhinga',
    'enakku indha message ellam vendam',
    'podhum pa, innoru message vandha complaint kudupen',
  ])
    assert.ok(isOptOut(t), t);
  for (const t of [
    'मैसेज आना बंद हो गए हैं, मेरा पार्सल कहाँ है',
    'I need an update on my parcel',
    'koi update nahi mila',
    'ek aur message aaya tha kal',
    'na call aaya na message aaya',
    'न फोन आया न मैसेज आया',
    "I don't want to miss the delivery, send reminders",
    'turn off the road near the temple',
    'msg vendam call pannunga',
    'mera number change ho gaya hai',
    'my number is wrong on the parcel',
    'I am done with my work by 6, come after that',
    'मेरा नंबर बदल गया है',
    'என் நம்பர் மாறிடுச்சு',
    'message nahi mila',
    'koi message nahi aaya',
    'aur message nahi aaya tha kal',
    'driver ne message nahi kiya',
    'மெசேஜ் வரல',
    'you never message before coming',
    'refrain from ringing the bell',
    'mera number se call karke nikalna',
    'number plate hata do gate se',
    'my contact person will remove the gate lock',
  ])
    assert.ok(!isOptOut(t), t);
});

test('swear words in every script are heard, and names, places and things are not', () => {
  const heard = (t: string) => ABUSE.test(t.replace(NAMED, ' '));
  for (const t of [
    'मादरचोद',
    'बहनचोद',
    'भोसड़ी के',
    'चूतिये',
    'गांडू',
    'हरामखोर',
    'रंडी की औलाद',
    'behenchod',
    'bhenchod',
    'bsdk',
    'mc bc',
    'தேவிடியா பையா',
    'புண்டை',
    'ஓத்தா டேய்',
    'பொறுக்கி நாயே',
    'thevidiya paiyan',
    'otha dei',
    'poda punda',
    'porukki',
    'dickhead',
    'son of a bitch',
    'motherfucker',
    'asshole',
  ])
    assert.ok(heard(t), t);
  for (const t of [
    'Pundalik Nagar',
    'Othakadai main road',
    'badi kothi ke paas',
    'BC Road Mangaluru',
    'MC Road',
    'my name is Randhir',
    'Assam',
    'கத்தரிக்காய் கடை',
    'தொகுதி அலுவலகம் அருகில்',
    'pick it and choose, பொறுக்கி எடுத்தேன்',
    'Kutch',
    'वापस भेजो',
  ])
    assert.ok(!heard(t), t);
});

test('"return kyu karu" keeps the parcel, also from somebody who is angry with us', async () => {
  const r = await rig();
  for (const t of ['pagal ho kya return kyu karu', 'वापसी रोक दीजिए मुझे सामान चाहिए']) {
    const awb = await r.newNdr({ language: 'hinglish', reason_code: 'CUSTOMER_REFUSED' });
    const c = await r.start(awb);
    await r.say(c.id, 'nahi chahiye');
    await r.say(c.id, t);
    assert.ok(!['CLOSED', 'RESOLVED'].includes(r.state(c.id).state), t);
    assert.deepEqual(r.applied(awb), []);
  }
  await r.close();
});

test('"ji nahi" and "bilkul nahi" are a no', () => {
  for (const t of ['ji nahi', 'bilkul nahi', 'जी नहीं', 'बिल्कुल नहीं', 'nahi ji']) assert.ok(startsWithNo(t), t);
  for (const t of ['ji haan', 'bilkul', 'जी']) assert.ok(!startsWithNo(t), t);
});

test('the number of the parcel is no part of the address', () => {
  assert.equal(parseAddress('change the address of awb DLV12345678 to 5 Hill Road near St Andrews church 400050').line1, '5 Hill Road');
});

test('a yes that mocks us books nothing, and a yes with a real complaint does', async () => {
  const r = await rig();
  const after = async (reason_code: string, ask: string, say: string, language = 'hinglish') => {
    const awb = await r.newNdr({ language, reason_code });
    const c = await r.start(awb);
    await r.say(c.id, ask);
    await r.say(c.id, say);
    return r.applied(awb).map((w) => w.action);
  };
  for (const t of [
    'haan aap jhooth bolte ho',
    'haan haan jhoothe',
    'haan pichli baar bhi yahi bola tha',
    'sure sure, last time also same drama',
    'yes that is what you said last time',
  ])
    assert.deepEqual(await after('CUSTOMER_NOT_REACHABLE', 'kal shaam ko aana', t), [], t);
  assert.deepEqual(await after('CUSTOMER_NOT_REACHABLE', 'kal shaam ko aana', 'haan kar do, last time koi aaya hi nahi tha'), ['reattempt']);
  for (const t of ['haan mat bhejo wapas', 'हाँ मत भेजो वापस', 'seri cancel pannadhinga', 'haan mat bhejo'])
    assert.deepEqual(await after('CUSTOMER_REFUSED', 'nahi chahiye', t), [], t);
  assert.deepEqual(await after('CUSTOMER_REFUSED', 'मैंने यह ऑर्डर नहीं किया। रद्द कीजिए।', 'हाँ, सही है', 'hi'), ['rto']);
  assert.deepEqual(await after('COD_NOT_READY', 'gpay pannidren', 'seri anuppunga', 'ta'), ['payment-mode']);
  await r.close();
});

test('an address in English, from a customer whose language nobody told us, is read back in English', async () => {
  const r = await rig();
  const awb = await r.newNdr({ language: null, reason_code: 'ADDRESS_ISSUE' });
  r.tenant().ndrs.get(awb)!.customer.preferred_language = null as never;
  const c = await r.start(awb);
  const [reply] = await r.say(c.id, 'Flat 302, Green Heights, MG Road, near City Mall, 411001');
  assert.match(reply, /Is that right|correct/);
  await r.close();
});
