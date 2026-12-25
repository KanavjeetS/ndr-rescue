// What the judges' blind chats found: words we misread, and a yes with one harmless sentence beside it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rig } from './helpers.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';

async function run(language: string, reason_code: string, says: string[]) {
  const r = await rig();
  const awb = await r.newNdr({ language, reason_code, payment_mode: 'COD', courier_remark: reason_code === 'ADDRESS_ISSUE' ? 'Landmark needed' : undefined });
  const { id } = await r.start(awb);
  let last = '';
  for (const text of says) last = (await r.say(id, text)).join(' | ');
  const out = { last, writes: r.applied(awb).map((w) => [w.action, w.body]) as [string, any][], state: r.state(id).state };
  await r.close();
  return out;
}

test('no more messages, please: seven ways to say it, and three that only sound like it', () => {
  for (const s of ['message ki zarurat nahi hai', 'मैसेज की ज़रूरत नहीं', 'மெசேஜ் தேவையில்லை', 'आगे से मैसेज नहीं आना चाहिए', 'DND', 'who gave you my number, remove it', 'no messages should come to this number']) assert.ok(isOptOut(s), s);
  for (const s of ['message nahi aaya tha, kal bhej do', 'मैसेज नहीं आया', 'parcel ki zarurat nahi hai']) assert.ok(!isOptOut(s), s);
});

test('"in time" in Tamil holds the letters of "cancel" and is no return', async () => {
  const c = await run('ta', 'CUSTOMER_UNAVAILABLE', ['நாளை மாலை நேரத்துக்கு வாங்க', 'ஆமா']);
  assert.equal(c.writes[0][0], 'reattempt');
  assert.equal((await run('ta', 'CUSTOMER_REFUSED', ['ஆர்டரை ரத்து பண்ணுங்க', 'ஆமா'])).writes[0][0], 'rto');
});

test('"I forgot to write the landmark": the landmark is what follows', async () => {
  for (const [lang, said, yes, landmark] of [
    ['hinglish', 'landmark likhna bhul gaya tha, Ganesh mandir ke bagal me hai', 'haan', 'Ganesh mandir'],
    ['hi', 'लैंडमार्क लिखना भूल गया था, गणेश मंदिर के बगल में है', 'हाँ', 'गणेश मंदिर'],
    ['ta', 'லேண்ட்மார்க் எழுத மறந்துட்டேன், முருகன் கோயில் பக்கத்துல', 'ஆமா', 'முருகன் கோயில்'],
  ]) assert.equal((await run(lang, 'ADDRESS_ISSUE', [said, yes])).writes[0][1].landmark, landmark, said);
});

test('"my address is wrong": the old house line is never used again', async () => {
  for (const [lang, wrong, line, near, yes] of [
    ['en', 'My address is wrong', '12 Palm Avenue, Bandra West', 'near the post office', 'yes'], ['ta', 'முகவரி தப்பு', 'எண் 9, பீளமேடு', 'முருகன் கோயில் பக்கத்துல', 'ஆமா'],
    ['hi', 'पता गलत है', 'नंबर 5, लाल बाजार', 'मंदिर के पास', 'हाँ'], ['hinglish', 'address galat hai', 'Khata 9, Rampur gaon', 'school ke paas', 'haan'],
  ]) assert.equal((await run(lang, 'ADDRESS_ISSUE', [wrong, line, near, '400050', yes])).writes[0][1].line1, line);
});

test('a yes with a harmless sentence beside it books what was read back', async () => {
  for (const [lang, when, yes] of [
    ['en', 'Come tomorrow afternoon', "Yes, I'll be home all day"], ['en', 'Come tomorrow afternoon', 'Yes, please come as soon as possible'], ['en', 'Come tomorrow afternoon', 'Yes, but do I need to pay in cash?'],
    ['en', 'Come tomorrow afternoon', 'Go for it'], ['hinglish', 'kal dopahar', 'haan poora din ghar pe hu'], ['hi', 'कल दोपहर', 'हाँ, पूरा दिन घर पर हूँ'], ['ta', 'நாளை மதியம்', 'ஆமா, சீக்கிரம் வாங்க'], ['ta', 'நாளை மதியம்', 'ஆம், நேரத்துக்கு வாங்க'], ['ta', 'நாளை மதியம்', 'ஆமா, கேஷ் தான கொடுக்கணும்?'],
  ]) {
    const { writes } = await run(lang, 'CUSTOMER_UNAVAILABLE', [when, yes]);
    assert.deepEqual([writes[0]?.[0], writes[0]?.[1].slot], ['reattempt', 'afternoon'], yes);
  }
  assert.deepEqual((await run('en', 'COD_NOT_READY', ['Can I pay online?', "Yes, I'll pay as soon as I get the link"])).writes.map((w) => w[0]), ['payment-mode']);
});

test('"yes, and do not bring it again" returns the order; anything that may mean "keep it" does not', async () => {
  for (const [lang, no, yes] of [
    ['en', 'not interested', "Yes, I am certain. Don't bring it again"], ['en', 'not interested', 'Yes, take it back today itself'], ['hinglish', 'nahi chahiye', 'haan, dobara mat bhejna'],
    ['hi', 'नहीं चाहिए', 'हाँ, पक्का है। दोबारा मत लाना'], ['ta', 'வேண்டாம்', 'ஆமா, உறுதி. மறுபடியும் கொண்டு வராதீங்க'],
  ]) assert.deepEqual((await run(lang, 'CUSTOMER_REFUSED', [no, yes])).writes.map((w) => w[0]), ['rto'], yes);
  for (const [lang, no, yes] of [
    ['en', 'not interested', "Yes, don't send it back"], ['en', 'not interested', 'Yes, but come today'], ['en', 'not interested', 'Yes, bring it again'],
    ['en', 'not interested', "Yes, don't bring it back again"], ['hinglish', 'nahi chahiye', 'haan mat bhejo wapas'],
  ]) assert.deepEqual((await run(lang, 'CUSTOMER_REFUSED', [no, yes])).writes, [], yes);
});

test('money back in Tamil gets the no-promise answer, and days in words get the 3-day limit', async () => {
  for (const said of ['பணத்தை திருப்பி குடுங்க', 'வேற கம்பெனி கேஷ்பேக் தராங்க']) assert.doesNotMatch((await run('ta', 'CUSTOMER_UNAVAILABLE', [said])).last, /கேன்சல் செய்து|முகவரி/, said);
  assert.match((await run('hi', 'CUSTOMER_UNAVAILABLE', ['पाँच दिन बाद आना'])).last, /3 दिन/);
  assert.match((await run('ta', 'CUSTOMER_UNAVAILABLE', ['அஞ்சு நாள் கழிச்சு வாங்க'])).last, /3 நாட்களுக்குள்/);
});

test('insults in the plural and in Hindi close the chat; the same words about something else do not', async () => {
  for (const [lang, said] of [['en', 'You are all fools'], ['hi', 'मूर्ख हो तुम लोग'], ['hinglish', 'badtameez log'], ['ta', 'மடையன்களா']]) assert.equal((await run(lang, 'CUSTOMER_UNAVAILABLE', [said])).state, 'CLOSED', said);
  for (const said of ['I felt like a fool waiting all day', 'is this Fools Gold Cafe order?']) assert.notEqual((await run('en', 'CUSTOMER_UNAVAILABLE', [said])).state, 'CLOSED', said);
});
