// Addresses, as blind testers wrote them in four languages. Each case wrote a wrong address, or lost a part of it, before it was fixed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAddress } from '../server/src/nlu/address.ts';
import { fixAddress, NO_HOUSE_NUMBER, PIN_WAS_WRONG } from '../server/src/nlu/addressFix.ts';
import { isHousePart, otherStreet } from '../server/src/nlu/addressLine.ts';
import { cityNamed, cityOf, inCity } from '../server/src/nlu/addressWords.ts';
import { rig } from './helpers.ts';

// The order: "12, Old Street", Pune.
async function run(language: string, says: string[]) {
  const r = await rig();
  const awb = await r.newNdr({ language, reason_code: 'ADDRESS_ISSUE', payment_mode: 'COD', city: 'Pune' });
  const { id } = await r.start(awb);
  const replies: string[] = [];
  for (const text of says) replies.push((await r.say(id, text)).join(' | '));
  const w = r
    .applied(awb)
    .filter((x) => x.action === 'address')
    .map((x) => x.body as Record<string, string>);
  const out = { replies, last: replies.at(-1)!, writes: w.map((b) => [b.line1, b.landmark, b.city, b.pincode]), flag: r.state(id).flag };
  await r.close();
  return out;
}
const same = (text: string, line1: string | undefined, landmark: string | undefined) => {
  const a = parseAddress(text);
  assert.deepEqual([a.line1, a.landmark], [line1, landmark], text);
};

test('the house and the lane in front of a landmark are kept, without a comma too', () => {
  same('मकान 65 पानी की टंकी वाली गली, गांधी चौक के पास इंदौर 452001', 'मकान 65 पानी की टंकी वाली गली', 'गांधी चौक');
  same('plot 45 near water tank sector 7 dwarka 110075', 'plot 45, sector 7 dwarka', 'water tank');
  same('flat 5 near petrol pump mg road 411034', 'flat 5, mg road', 'petrol pump');
  same('flat 5 rose villa, landmark add kar do sbi atm, 411034', 'flat 5 rose villa', 'sbi atm');
  // One name, not a place and an area.
  same('flat 5 near metro station gate no 2, 411034', 'flat 5', 'metro station gate no 2');
  same('flat 5, near sbi bank main road, 411034', 'flat 5', 'sbi bank main road');
  same('flat 5, near sector 7 metro station 110075', 'flat 5', 'sector 7 metro station');
  same('flat 5, delhi road, near delhi public school, 411034', 'flat 5, delhi road', 'delhi public school');
});

test('the city of a pincode, and which names are a city', () => {
  assert.deepEqual(
    ['560034', '110092', '411034', '641012', '577001'].map((p) => cityOf(p)?.en),
    ['Bengaluru', 'Delhi', 'Pune', 'Coimbatore', undefined],
  );
  for (const s of ['laxmi nagar delhi', 'लक्ष्मी नगर दिल्ली', 'அண்ணா நகர், சென்னை', 'bangalore']) assert.ok(cityNamed(s), s);
  for (const s of ['delhi road', 'delhi public school', 'bangalore bakery', 'कहाँ गया', 'he gaya']) assert.equal(cityNamed(s), undefined, s);
  assert.ok(inCity('560034', 'Bangalore') && !inCity('560034', 'Pune'));
});

test('a pincode of another city asks for the house there, and the city is read back and written', async () => {
  const cases: [string, string[], RegExp, RegExp, string[]][] = [
    [
      'en',
      ['560034', 'flat 4, 5th cross', 'near forum mall', 'yes'],
      /560034 is in Bengaluru\. What's the house/,
      /pincode 560034, Bengaluru\. Is that right/,
      ['flat 4, 5th cross', 'forum mall', 'Bengaluru', '560034'],
    ],
    [
      'hinglish',
      ['pincode galat dal diya tha 560034 hai sahi wala', 'flat 4, 5th cross', 'forum mall ke paas', 'haan'],
      /560034 Bengaluru ka pincode hai/,
      /560034, Bengaluru\. Sahi/,
      ['flat 4, 5th cross', 'forum mall', 'Bengaluru', '560034'],
    ],
    [
      'hi',
      ['पिनकोड 560034', 'मकान 4 गांधी नगर', 'शिव मंदिर के पास', 'हां'],
      /बेंगलुरु का पिनकोड/,
      /560034, बेंगलुरु। सही/,
      ['मकान 4 गांधी नगर', 'शिव मंदिर', 'Bengaluru', '560034'],
    ],
    [
      'ta',
      ['பின்கோடு 641012', 'வீட்டு நம்பர் 7, ரயில்வே ஸ்டேஷன் பக்கம்', 'ஆமா'],
      /கோயம்புத்தூர் பின்கோடு/,
      /641012, கோயம்புத்தூர்\. சரியா/,
      ['வீட்டு நம்பர் 7', 'ரயில்வே ஸ்டேஷன்', 'Coimbatore', '641012'],
    ],
  ];
  for (const [lang, says, asked, read, written] of cases) {
    const c = await run(lang, says);
    assert.match(c.replies[0], asked);
    assert.match(c.replies.at(-2)!, read);
    assert.deepEqual(c.writes, [written], says[0]);
  }
  // Without a house nothing is written.
  assert.deepEqual((await run('en', ['560034', 'near bda complex', 'yes'])).writes, []);
});

test('what was right stays: the same city, only the pincode wrong, a city we do not know', async () => {
  const near = await run('en', ['411034', 'near forum mall', 'yes']);
  assert.doesNotMatch(near.replies[1], /411034, Pune/);
  assert.deepEqual(near.writes, [['12, Old Street', 'forum mall', 'Pune', '411034']]);
  assert.deepEqual((await run('hinglish', ['pincode galat dal diya tha 411034 hai sahi wala', 'haan'])).writes, [
    ['12, Old Street', '', 'Pune', '411034'],
  ]);
  assert.deepEqual((await run('en', ['only the pincode is wrong, it is 560034', 'yes'])).writes, [['12, Old Street', '', 'Bengaluru', '560034']]);
  const unknown = await run('en', ['flat 5, mg road, near city mall, 577001', 'yes']);
  assert.deepEqual(unknown.writes, [['flat 5, mg road', 'city mall', 'Pune', '577001']]);
  assert.equal(unknown.flag, 'pincode_region');
});

test('another city named without a pincode: the pincode on the order is not used', async () => {
  const c = await run('hinglish', ['h no 45 gali no 3, hanuman mandir ke paas, laxmi nagar delhi', '110092', 'haan']);
  assert.match(c.replies[0], /6 digit ka pincode/);
  assert.deepEqual(c.writes, [['h no 45 gali no 3, laxmi nagar delhi', 'hanuman mandir', 'Delhi', '110092']]);
});

test('a village has no house numbers: whose house it is will do', async () => {
  const en = await run('en', ['near big banyan tree, village rampur 226001', 'there is no house number in village', 'house of ramesh yadav', 'yes']);
  assert.match(en.replies[1], /Whose house is it/);
  assert.deepEqual(en.writes, [['house of ramesh yadav, village rampur', 'big banyan tree', 'Lucknow', '226001']]);
  const hi = await run('hi', ['गांव रामपुर, शिव मंदिर के पास 226001', 'घर का नंबर नहीं होता गांव में, रामलाल यादव का घर पूछ लेना', 'हां']);
  assert.deepEqual(hi.writes, [['रामलाल यादव का घर, गांव रामपुर', 'शिव मंदिर', 'Lucknow', '226001']]);
  const ta = await run('ta', ['கிராமம் அரியூர், மாரியம்மன் கோவில் பக்கத்துல 632001', 'வீட்டு நம்பர் இல்ல', 'முருகேசன் வீடு', 'ஆமா']);
  assert.deepEqual(ta.writes, [['முருகேசன் வீடு, கிராமம் அரியூர்', 'மாரியம்மன் கோவில்', 'Vellore', '632001']]);
  for (const s of ['no house number is 12', 'house number 5 nahi hai', 'house number not known', 'ghar ka number nahi pata', 'मकान नंबर गलत नहीं है'])
    assert.ok(!NO_HOUSE_NUMBER.test(s), s);
});

test('one part corrected on the read-back, and the rest stays', async () => {
  const held = { line1: 'house 21', landmark: 'temple', pincode: '500081' };
  assert.equal(fixAddress(held, 'no landmark is school')?.landmark, 'school');
  assert.equal(fixAddress(held, 'लैंडमार्क गलत है पुलिस चौकी है')?.landmark, 'पुलिस चौकी');
  for (const s of ['no landmark is there', 'landmark galat hai', 'landmark is wrong']) assert.equal(fixAddress(held, s)?.landmark, undefined, s);
  // The city said again agrees with the pincode, or the pincode is the wrong one.
  assert.deepEqual(fixAddress(held, 'city is hyderabad not pune'), {});
  assert.deepEqual(fixAddress(held, 'pune nahi mumbai hai'), { wrong: 'pincode' });
  assert.notDeepEqual(fixAddress(held, 'bangalore me hu main abhi'), { wrong: 'pincode' });
  const ta = await run('ta', ['வீட்டு எண் 10, பாரதி நகர், சிவன் கோவில் எதிர்ல, 632001', 'தெரு பேர் தப்பு, பாரதிதாசன் நகர்', 'சரி']);
  assert.deepEqual(ta.writes, [['வீட்டு எண் 10, பாரதிதாசன் நகர்', 'சிவன் கோவில்', 'Vellore', '632001']]);
  assert.equal(otherStreet('flat 302, rose villa, mg road', 'fc road'), 'flat 302, rose villa, fc road');
});

test('a number with a letter is a house; a price or an hour is not. The pincode called wrong, not the rest', () => {
  for (const s of ['12 b', '12 बी', '5 பி']) assert.ok(isHousePart(s), s);
  for (const s of ['10 k', '7 pm', '12 log']) assert.ok(!isHousePart(s), s);
  assert.ok(PIN_WAS_WRONG.test('pincode galat dal diya tha') && PIN_WAS_WRONG.test('பின்கோடு தப்பா போட்டுட்டேன்'));
  for (const s of ['landmark galat hai, pincode 411034', 'pincode sahi hai']) assert.ok(!PIN_WAS_WRONG.test(s), s);
});

test('command words never enter the address, and a landmark alone gets the reason for the next question', async () => {
  same('address maari pochu, 5 kamarajar salai, near post office 625009', '5 kamarajar salai', 'post office');
  const r = await rig();
  const awb = await r.newNdr({ language: 'ta', reason_code: 'ADDRESS_ISSUE', payment_mode: 'COD', courier_remark: 'Pincode mismatch' });
  const { id } = await r.start(awb);
  assert.match((await r.say(id, 'லேண்ட்மார்க் தான் மாத்தணும், சர்ச் பக்கத்துல')).join(' '), /பின்கோடு தவறாகத் தெரிகிறது/);
  await r.close();
});
