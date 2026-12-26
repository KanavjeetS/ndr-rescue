// The answer to a read-back. confirm.ts and yesAnd.ts say what a yes is; this step says what is asked of them,
// and what the other answers mean: a no, another time, the switch dropped, a question.
import { type Pending } from '../types.ts';
import { ABUSE } from './abuse.ts';
import { withoutCourtesy, wordsOf } from './tidy.ts';
import { extractSlot, namesALateHour } from './hours.ts';
import { hoursInside, resolveDay, ruledOutDays, sameHours, withoutDayAndSlot } from './dates.ts';
import { dropsAddress, NO_HOUSE_NUMBER } from './addressFix.ts';
import { fixOneNumber } from './addressLine.ts';
import {
  afterYes,
  agreesInOwnWords,
  doNotReturn,
  namesItAgain,
  hasNo,
  isMild,
  isNo,
  isYes,
  leavesItOpen,
  startsWithNo,
  startsWithYes,
} from './confirm.ts';
import { GOES_BACK, NOT_YET, ONLY_THE_SWITCH, ONLY_THE_VISIT, SENDS, SOMEBODY_ORDERED, insistsOnReturn } from './secondThoughts.ts';
import { DOUBTS_US, WANTS_A_GUARANTEE, yesAnd } from './yesAnd.ts';
import { topicOf } from './talk.ts';
import {
  BARGAINS,
  BRING_IT,
  CASH,
  CLAUSE,
  BOTH,
  NOT_THAT,
  NOT_THE_VISIT,
  PAY_WORD,
  PERSON,
  PREPAID,
  REFUND,
  REFUSAL_NEGATED,
  WANTS_IT,
} from './ruleWords.ts';
import { NOT_THERE } from './addressReply.ts';
import { type Reading, type RuleResult } from './reading.ts';

/** Words that bring a parcel and never take it back. "Bhej do" and "send it" may be either. */
const BRINGS =
  /\b(?:wapas|dobara|phir se) (?:bhej\w*)(?: \w+){0,2} (?:mere ghar|delivery ke liye|mere paas)\b|\b(?:mere ghar|mere paas)(?: \w+){0,2} (?:wapas|dobara) bhej\w*|\b(?:(?:re)?deliver(?! (?:it |this )?(?:back|to (?:the )?(?:brand|seller|shop)))|bring|le aa?(?:o|na|iye|iyega)|kond(?:u|dh?u)? ?va\w*)\b(?! (?:it |this )?back)|ले आ(?:ओ|ना|इए)|டெலிவரி (?:பண்|செய்)|கொண்டு ?வ[ாந]/iu;

/** "Will it come tomorrow or not?", "and come tomorrow", without the day. */
const COMES_OR_NOT =
  /\b(?:will|can) (?:it|you|he) (?:come|arrive|deliver)(?: or not)?\b|\b(?:mil|aa) ?(?:jaa?yeg[ai]|yeg[ai])(?: na| kya| ya nahi+n?)?\b|(?:मिल जाएगा|आएगा|आ जाएगा)(?: ना| क्या| या नहीं)?|வருமா(?: வராதா)?|\bvaruma(?: varatha)?\b|\b(?:come|deliver|bring|send)(?: it)?\b|\b(?:aa ?(?:jana|jao|jaiye)|bhej ?(?:dena|do|dijiye)|le aana)\b|(?:आ (?:जाना|जाओ|जाइए|जाइएगा)|भेज (?:देना|दो|दीजिए)|ले आना)|வாங்க|வந்துடுங்க|அனுப்புங்க|\bvaanga\b|[?？]/giu;
const DO_NOT_DO_IT =
  /^\W*(?:(?:no|nahi+n?|nhi|na) )?(?:aisa )?(?:mat|mt) (?:kar|kr)\w*\W*$|^[^\p{L}]*(?:नहीं )?(?:ऐसा )?मत (?:कर\S*|कीजिए)[^\p{L}\p{M}]*$|^[^\p{L}]*(?:பண்ணாதீங்க|\bpannadh?(?:ee|i)nga)[^\p{L}\p{M}]*$/iu;
/** "Don't book", "yes don't book it", "book mat karo": a no, whatever word stands in front. After "shall we send it back?" these may mean either. */
const DO_NOT_BOOK =
  /^\W*(?:(?:no|yes|yeah|haa?n|ok|okay|please|pls|plz|nahi+n?|nhi|sorry|wait)[\s,.]+)*(?:do ?n[o']?t|dont|do not|never) (?:book|come|do|send|deliver|confirm|bring)(?: (?:it|that|this|now|yet|anything|please|pls|plz))*\W*$|^\W*(?:(?:nahi+n?|nhi|haa?n|abhi|please)[\s,.]+)*(?:book(?:ing)? (?:mat|mt|na) (?:kar|kr)\w*|(?:mat|mt) (?:book|aa?n[ae]|aa?o)\b)[^\p{L}]*(?:kar\w*)?\W*$|^[^\p{L}]*(?:(?:नहीं|हाँ|हां|अभी|प्लीज)[\s,.]+)*(?:बुक(?:िंग)? (?:मत|न|ना) कर\S*|मत (?:आना|आओ|आइए|बुक कर\S*))[^\p{L}\p{M}]*$|^[^\p{L}]*(?:புக் (?:பண்ண|செய்ய)(?:ாதீ\S*| ?வேண்டாம்| ?வேணாம்)|வராதீ\S*|வர ?(?:வேண்டாம்|வேணாம்))[^\p{L}\p{M}]*$/iu;
/** "Correct day but wrong time": one half of what we read back stands. */
const RIGHT = '(?:correct|right|ok|okay|fine|sahi|theek|thik|same)',
  WRONG = '(?:wrong|not (?:ok|okay|right|good|correct|fine)|galat|(?:sahi|theek|thik) nahi+n?|different|change)';
const halfWrong = (good: string, bad: string) =>
  new RegExp(
    `\\b(?:${RIGHT} (?:${good})|(?:${good}) (?:is |to |toh )?${RIGHT}(?: hai| h)?)[\\s,.]+(?:(?:but|and|par|lekin|magar|only)[\\s,]+)*(?:the )?(?:${WRONG} (?:the )?(?:${bad})|(?:${bad}) (?:is |to |toh )?${WRONG})\\b`,
    'iu',
  );
const WRONG_TIME = halfWrong('day|date|din', 'time|slot|timing'),
  WRONG_DAY = halfWrong('time|slot|timing', 'day|date|din');
const LEAVE_THAT_AND_SEND =
  /^\W*(?:no|nahi+n?|nhi)[\s,.]+(?:rehne|rahne) (?:do|dijiye)[\s,.]+(?:bhej|la|de) ?(?:do|dijiye|dena)\W*$|^[^\p{L}]*(?:नहीं|नही)[\s,.]+रहने (?:दो|दीजिए)[\s,.]+(?:भेज|ला|दे) (?:दो|दीजिए|देना)[^\p{L}\p{M}]*$/iu;
const SUITS =
  /\b(?:is |will be )?(?:fine|okay|ok|good|perfect|works)\b|\b(?:the+k|thik|sahi|chalega|chalegi) ?(?:hai|h|rahega)?\b|(?:ठीक|सही) ?(?:है|रहेगा)|चलेगा|(?:ஓகே|சரி|பரவாயில்ல\S*)/iu;
const agreesBefore = (text: string, echoed: Pending) => isYes(text, echoed) || Boolean(yesAnd(text, echoed, false)?.ok);
/** "... and I will pay online", "aur online pay kar dunga": the second wish beside a yes. A condition or a limit in the rest still makes it no yes. */
const PAYS_TOO = new RegExp(
  [
    `\\b(?:(?:and|aur|also|but|then|n)\\s+)*(?:(?:i|we)(?:'?ll| will| want to| would like to|'d like to| can)?\\s+|main? |me )?(?:also )?(?:pay(?:ing)?(?: for it| it| you| the amount)? (?:(?:by|via|with|using|through) )?${PAY_WORD}(?: payment)?|make (?:it|the payment) (?:prepaid|online)|(?:switch|change) (?:it )?to online(?: payment)?|(?:please )?(?:send|share)(?: me)? (?:the |a )?(?:payment |upi )?link)\\b`,
    `\\b(?:(?:and|aur|also)\\s+)*(?:main? |me )?(?:payment |paisa |paise )?${PAY_WORD}(?: (?:se|pe|me|mein|hi))?(?: (?:payment|pay|de|bhej|kar|kr|karunga|karungi|karenge|dunga|dungi|denge|do|dena|dijiye|deta|deti|hu|hoon|pan\\w+|kattid\\w+))+\\b`,
    '(?:(?:और|मैं)\\s+)*(?:पेमेंट |पैसे )?(?:ऑनलाइन|यूपीआई(?: से)?|लिंक)(?: (?:ही|पेमेंट|पे|भुगतान|दे|कर|भेज|करूँगा|करूंगा|करूँगी|करूंगी|दूँगा|दूंगा|दूँगी|दूंगी|दो|दीजिए))+',
    '(?:(?:அப்புறம்|மேலும்|நான்)\\s+)*(?:பணத்தை |பணம் )?(?:ஆன்லைன்\\S*|யுபிஐ\\S*)(?: (?:பே|பேமெண்ட்|பண\\S*|பண்\\S*|கட்\\S*|செலுத்\\S*))+',
  ].join('|'),
  'giu',
);

/** "Yes, any cashback?", "yes and refund my money": what we read back is agreed, and the answer about the money is no. With a condition,
 *  a "but" or another wish in it ("yes if you give 5% off") it is no yes. Then we decline first, and read it back again. */
function moneyBesideAYes(m: Reading): RuleResult | undefined {
  const { text, s, make, day, slot, prepaid, refuse, reschedule } = m;
  const echoed = m.echoed!;
  // "Yes, any discount if I pay online?": a question and no condition. We say no to it and read the booking back again.
  if (
    prepaid &&
    echoed.action !== 'prepaid' &&
    startsWithYes(text) &&
    ANY_OFFER.test(s) &&
    /[?？]\s*$/.test(s) &&
    !hasNo(s) &&
    !day &&
    !slot &&
    !/\bthen\b|\bto+h?\b/.test(s)
  )
    return make('promise', true, { yesHeard: true });
  if (BARGAINS.test(s) || day || slot || reschedule || (prepaid && echoed.action !== 'prepaid') || (refuse && echoed.action !== 'rto'))
    return undefined;
  const yes = afterYes(text, echoed).find((x) => x.sure && !x.but);
  const asks = yes && (/[?？]/.test(yes.more) || ANY_OFFER.test(yes.more));
  if (yes && !hasNo(yes.more) && !/\d/.test(yes.more) && (asks || (echoed.action === 'rto' && REFUND.test(yes.more))))
    return make('yes', true, { money: true });
  return startsWithYes(text) && !hasNo(s) ? make('promise', true, { yesHeard: true }) : undefined;
}
/** What is left of "yes and pls come in the evening" without its time. The visit is read back after the address. */
const AND_COME =
  /[\s,.]*\b(?:(?:and|aur|also|please|pls|plz|you|can|to)\s+)*(?<!\b(?:i|we|will|he|she)\s)(?:come|deliver|send|bring|bhej\w*|aa ?(?:na|jana|o))(?:\s+(?:it|do|dena|in|at|by|on|the|only|please))*\W*$/iu;
const SOMEBODY_WANTS_IT =
  /\b(?:he|she|son|daughter|wife|husband|mother|father|mom|dad|brother|sister|kid|child|family|beta|beti|bhai|behen|biwi|pati|mummy|papa)(?: \w+)? (?:wants?|needs?|is asking for)\b(?! (?:to|a refund|the money))|\b(?:bete|beti|biwi|wife|pati|mummy|papa|bhai|behen|bachch?e) ko (?:chahiye|pasand)\b|(?:बेटे|बेटी|पत्नी|पति|मम्मी|पापा|भाई|बहन|बच्चे) को (?:चाहिए|पसंद)|(?:பையனுக்கு|பொண்ணுக்கு|மனைவிக்கு|அம்மாவுக்கு|அப்பாவுக்கு|அவருக்கு) (?:வேணும்|வேண்டும்)/iu;
const THOUGHT_PAID = /\bi (?:thought|thot|assumed)\b[^.?!]{0,24}\b(?:prepaid|paid|online)\b|\bmujhe laga\b[^.?!]{0,24}\b(?:prepaid|paid|online)\b/i;
const ANY_OFFER =
  /\b(?:is there|do (?:you|u) have|any) (?:\w+ )?(?:offers?|discounts?|coupons?|cashback)\b|\bkoi (?:\w+ )?(?:offer|discount|cashback)\b|कोई (?:ऑफर|डिस्काउंट|छूट)|(?:ஆஃபர்|டிஸ்கவுண்ட்|தள்ளுபடி) (?:இருக்கா|உண்டா)/iu;

/** Step 2: the answer to "is that correct?". Only here does a message become the yes that leads to a write. */
export function toReadBack(m: Reading): RuleResult | undefined {
  const {
    text,
    s,
    words,
    isQuestion,
    asks,
    echoed,
    make,
    promise,
    topic,

    abuse,
    prepaid,
    notOnline,
    day,
    slot,
    keeps,
    refuse,
    anySlot,
    reschedule,
    bare,
    news,
    c,
    heard,
  } = m;
  // "Yes. Idiots": the yes in front stands, whatever they call us behind it.
  if (echoed && abuse && !news && !promise) {
    const [first, ...others] = text.split(/[.,!;।]\s*/).filter((x) => /\p{L}/u.test(x));
    if (others.length && isYes(first, echoed) && others.every((x) => ABUSE.test(x) && wordsOf(x).length <= 4 && !hasNo(x))) return make('yes', true);
  }
  // 2. We echoed an outcome and asked "is that correct?". A clear yes is the only thing that leads to a write.
  if (!echoed || abuse || news) return undefined;
  if (promise) return moneyBesideAYes(m);
  // "Haan wapas le jao aur refund do": the return is agreed, and we say no to the money.
  const agreed = echoed.action === 'rto' && REFUND.test(s) && !asks ? moneyBesideAYes(m) : undefined;
  if (agreed?.u.intent === 'yes') return agreed;
  // "Yes but I thought this is prepaid": it is not, and they should hear that before we book.
  if (echoed.action === 'reattempt' && THOUGHT_PAID.test(s) && !day && !slot) return make('talk', true, { topic: 'amount' }, true);
  if (echoed.action === 'address' && NO_HOUSE_NUMBER.test(text)) return undefined; // for the address steps: it is no "no"
  if ((DOUBTS_US.test(s) || WANTS_A_GUARANTEE.test(s)) && !prepaid && !refuse) return make('talk', true, { topic: 'sure' }, true);
  // "I never ordered it." "Shall we send it back?" "I said I don't want it": they insist, and there is one way it can go. "No" alone is asked again.
  if (echoed.action === 'rto' && (echoed.notOrdered || echoed.insists) && !asks && !reschedule && !prepaid && !keeps && insistsOnReturn(text))
    return make('yes', true);
  // "வேண்டாம்", after "shall we send it back?": "I don't want it" or "don't". We ask which.
  if (
    echoed.action === 'rto' &&
    !echoed.notOrdered &&
    !echoed.insists &&
    /^[^\p{L}]*(?:வேண்டாம்|வேணாம்|venda+m?|vena+m?|(?:मुझे )?(?:नहीं|नही) चाहिए|(?:mujhe )?(?:nahi+n?|nhi) ch(?:ah|a)i?ye)[^\p{L}\p{M}]*$/iu.test(
      withoutCourtesy(text),
    )
  )
    return make('unclear', true, { either: true });
  const sameTime = echoed.action !== 'reattempt' || ((!day || resolveDay(day, c.now) === echoed.date) && (!slot || slot === echoed.slot) && !anySlot);
  // "Tomorrow morning is fine" says the read-back once more. So does "tomorrow morning" but not "tomorrow".
  const restated = echoed.action === 'reattempt' && Boolean(day && slot);
  // "Hmm, not sure, let me check with my wife": what we read back waits for them.
  if (NOT_YET.test(s) && !prepaid && !refuse && !reschedule) return make('talk', true, { topic: 'later' }, true);
  // "Paytm ok?", after "shall we switch it to online payment?": how they can pay is a question, and no yes.
  if (echoed.action === 'prepaid' && prepaid && !topic && /[?？]\s*$/.test(s) && !day && !slot && words.length <= 5)
    return make('talk', true, { topic: 'link' }, true);
  // "Don't switch it"
  if (
    echoed.action === 'prepaid' &&
    /^\W*(?:please |pls |no |nahi )*(?:(?:do ?n[o']?t|dont|do not) (?:switch|change)|(?:switch|change) (?:mat|nahi|nhi|na) )/i.test(s) &&
    !day &&
    !slot
  )
    return make('no', true);
  // "Not both, only online", "only the delivery, I will pay cash": one of the two that we read back goes.
  if (echoed.action === 'prepaid' && echoed.also && !asks && !day && !slot) {
    if (ONLY_THE_SWITCH.test(s) && !ONLY_THE_VISIT.test(s)) return make('prepaid', true, { instead: true });
    if (ONLY_THE_VISIT.test(s) && !ONLY_THE_SWITCH.test(s) && echoed.also.date)
      return make('reschedule', true, { instead: true, day: { kind: 'date', iso: echoed.also.date }, slot: echoed.also.slot });
  }
  // "Yes, both", "haan dono kar do": we asked about two things in one question.
  const all = 'also' in echoed && echoed.also && !hasNo(s) ? text.replace(BOTH, ' ') : text;
  const plain =
    echoed.action === 'reattempt' || echoed.action === 'address'
      ? withoutDayAndSlot(all)
          .replace(/^[\s.,!]*(?=(?:is|will|was)\b)/i, 'it ')
          .replace(echoed.action === 'address' && (day || slot) ? AND_COME : /$^/, '')
      : all;
  // "Paytm ok?", after "shall we switch it to the payment link?": they ask which apps work. That is no yes.
  if (echoed.action === 'prepaid' && asks && topic === 'apps') return make('talk', true, { topic }, true);
  // "Yes, UPI at the door", after "shall we switch it to the payment link?": that is another way to pay. It is explained, and asked again.
  if (echoed.action === 'prepaid' && !asks && startsWithYes(text) && topicOf(s) === 'door_pay')
    return make('talk', true, { topic: 'door_pay' }, true);
  if (echoed.action === 'reattempt' && !day && !slot && (WRONG_TIME.test(s) || WRONG_DAY.test(s)))
    return make('reschedule', true, { not: { day: WRONG_DAY.test(s), slots: WRONG_TIME.test(s) ? [echoed.slot!] : [] } });
  // "Tomorrow evening? I am out tomorrow", "nobody will be home": the day we read back is the one they rule out.
  const after = text.split(/[?？]/).pop()!; // "I am out tomorrow, but the evening is fine" is no no
  if (
    echoed.action === 'reattempt' &&
    topic !== 'doubt' &&
    sameTime &&
    !extractSlot(after) &&
    ruledOutDays(after, c.now, echoed.date).includes(echoed.date!)
  )
    return make('no', true);
  // "Yes, after 6", "yes around 9 pm": an hour we have not answered yet. The reply says that we cannot fix one, and asks again.
  const hour = echoed.action === 'reattempt' && echoed.slot ? hoursInside(text, echoed.slot, c.now) : undefined;
  const newHour = echoed.action === 'reattempt' && ((hour && !sameHours(hour, echoed.hours)) || namesALateHour(text));
  if (
    sameTime &&
    !newHour &&
    !leavesItOpen(text) &&
    (isYes(plain, echoed, restated) ||
      agreesInOwnWords(plain, echoed) ||
      (prepaid === (echoed.action === 'prepaid') &&
        refuse === (echoed.action === 'rto') &&
        (echoed.action === 'reattempt' || !(day || slot)) &&
        namesItAgain(plain, echoed, restated)))
  )
    return make('yes', true, echoed.action === 'address' ? { day, slot } : {});
  // "Yes. And when will he come?": agreed, and one thing more (yesAnd.ts). Another day, address or outcome in it is no yes.
  const and =
    sameTime &&
    !newHour &&
    (!prepaid || echoed.action === 'prepaid') &&
    (!refuse || echoed.action === 'rto') &&
    !(echoed.action === 'address' && fixOneNumber(echoed.line1 ?? '', text))
      ? yesAnd(text, echoed, restated, c.due)
      : undefined;
  // "Ok, switch it. Will it come tomorrow?": agreed, and the day is taken up next: we ask for the time.
  if (!and?.ok && echoed.action === 'prepaid' && !slot && !refuse && (text.match(COMES_OR_NOT) ?? []).some((x) => /\p{L}/u.test(x))) {
    const rest = withoutDayAndSlot(text)
      .replace(/\s+/g, ' ')
      .replace(COMES_OR_NOT, ' ')
      .replace(/(?:[\s,.]|\b(?:and|aur)\b|और)+$/iu, '');
    // "Ok, will it come tomorrow": a mild word beside a wish only says that they have read us.
    if (!hasNo(rest) && !isMild(rest) && agreesBefore(rest, echoed)) return make('yes', true, { day });
  }
  if (and?.ok) return make('yes', true, { topic: and.topic, ...(echoed.action === 'address' ? { day, slot } : {}) });
  // "Address yes, booking no", "sirf address, din baad mein bataunga": the time that stood beside the address goes.
  if (echoed.action === 'address' && echoed.also?.read && !day && !slot && s.search(NOT_THE_VISIT) >= 0) {
    return make(isYes(text.replace(NOT_THE_VISIT, ' '), echoed) ? 'yes' : 'unclear', true, { noVisit: true });
  }
  // "Yes, and I will pay online": what we read back is saved, and the switch is read back after it.
  if (
    prepaid &&
    sameTime &&
    !newHour &&
    !refuse &&
    !hasNo(s) &&
    (echoed.action === 'reattempt' || echoed.action === 'address') &&
    startsWithYes(text)
  ) {
    const rest = text.replace(PAYS_TOO, ' ').replace(/\s+/g, ' ').trim();
    if (
      rest !== text &&
      !PREPAID.test(rest) &&
      !isMild(rest) &&
      (isYes(withoutDayAndSlot(rest), echoed) || yesAnd(rest, echoed, restated, c.due)?.ok)
    )
      return make('yes', true, { pay: true, ...(echoed.action === 'address' ? { day, slot } : {}) });
  }
  if (and) heard.yes = true;
  // "Yes, book it for tomorrow", "yes, wait, my son wants it", after "shall we send it back?": they want it brought.
  if (echoed.action === 'rto' && !refuse && !prepaid && !asks && !GOES_BACK.test(s)) {
    if ((reschedule || day) && (BRINGS.test(s) || /\bbook\b|बुक|புக்/iu.test(s))) return make('reschedule', true, { instead: true, day, slot });
    if (!reschedule && SOMEBODY_WANTS_IT.test(s)) return make('no', true);
  }
  // "No!!! Let me talk to a person": the no is for us, not for what we read back.
  if (PERSON.test(s)) return make('person', true);
  // "No no, who told you evening?", "no, I won't pay online": the no in front speaks against what we read back and the
  // words after it name nothing new. Reading the same thing back once more would invite an "ok" to it.
  const nothingNew = echoed.action === 'reattempt' ? sameTime && !prepaid && !refuse : echoed.action === 'prepaid' && !reschedule && !refuse;
  // "No no, address is same" is no answer to our "shall I book it?".
  // "No link, I will pay the boy by QR at the door": the switch is off, and what they ask about is the door. The time stays.
  if (echoed.action === 'prepaid' && !prepaid && !refuse && notOnline && topic === 'door_pay') {
    const also = echoed.also;
    return make('reschedule', true, {
      topic,
      instead: true,
      day: day ?? (also?.date ? { kind: 'date', iso: also.date } : undefined),
      slot: slot ?? also?.slot,
    });
  }
  // "No, the morning will not do, the evening is fine", after the evening was read back: their no is for the morning.
  if (echoed.action === 'reattempt' && nothingNew && slot && slot === echoed.slot && startsWithNo(text) && SUITS.test(s) && !asks)
    return make('reschedule', true, { day: day ?? { kind: 'date', iso: echoed.date! }, slot });
  if (nothingNew && startsWithNo(text) && !dropsAddress(text, 'nothing') && !(echoed.action === 'prepaid' && day && CASH.test(s)))
    return make('no', true);
  // "Online nahi karna", "cash hi dunga", after "shall we switch it to online payment?"
  if (echoed.action === 'prepaid' && !prepaid && !reschedule && !isQuestion && ((!refuse && (notOnline || CASH.test(s))) || NOT_THAT.test(bare)))
    // "No, leave it, I will pay cash tomorrow": the switch goes, and the day is an answer.
    return day ? make('reschedule', true, { instead: true, day }) : make('no', true);
  // "Mat karo": do not do what you read back. "Nahi, rehne do, bhej do", after "shall we return it?": leave that, and bring it.
  if (echoed.action !== 'rto' && DO_NOT_BOOK.test(s)) return make('no', true);
  if (DO_NOT_DO_IT.test(s) || (echoed.action === 'rto' && LEAVE_THAT_AND_SEND.test(s))) return make('no', true);
  // After "shall we return it?" only a no that stands alone counts, because "nahi chahiye" agrees with the return.
  if (echoed.action === 'rto' && isNo(text.split(CLAUSE)[0] ?? '') && !reschedule && !prepaid && !refuse) return make('no', true); // "no, send it back" is read back again
  if (echoed.action === 'rto' && (keeps || doNotReturn(s) || REFUSAL_NEGATED.test(s)) && !reschedule && !prepaid) return make('no', true);
  // "My son ordered it. Send it": now they know whose it is, and want it.
  const known = echoed.action === 'rto' && SOMEBODY_ORDERED.test(s) && !refuse && !hasNo(s) && !GOES_BACK.test(s);
  if (known && SENDS.test(s) && !isQuestion && !reschedule && !prepaid) return make('no', true);
  // "Yes deliver", "haan le aao": the parcel, please.
  if (
    echoed.action === 'rto' &&
    (heard.yes || (!hasNo(s) && !isQuestion)) &&
    BRINGS.test(s) &&
    !NOT_THERE.test(s) &&
    !refuse &&
    !prepaid &&
    !reschedule
  )
    return make('no', true);
  // "Haan bhej do", after "wapas bhej dein?", may mean either. "Yes I want it" does not.
  const wantsIt = heard.yes
    ? WANTS_IT.test(s) && /\b(?:want|need|keep|take|accept|chahiye|venum|vendum)\b|चाहिए|வேணும்|வேண்டும்/iu.test(s)
    : WANTS_IT.test(s) || BRING_IT.test(bare);
  if (echoed.action === 'rto' && wantsIt && !refuse && !reschedule && !prepaid) return make('no', true);
  // "I never ordered this." "Shall we send it back?" "Yes, send it": there is only one way it can go.
  if (
    echoed.action === 'rto' &&
    (echoed.notOrdered || echoed.theirWish) &&
    !known &&
    startsWithYes(text) &&
    SENDS.test(s) &&
    words.length <= 4 &&
    !hasNo(s) &&
    !isQuestion
  )
    return make('yes', true);
  // "Theek hai bhej do", "ok fine send it", "my brother ordered it": to them, or back? A yes to "send it back?" would be a guess, so
  // we take the return off the table and ask which of the two it is.
  if (
    (known && !reschedule && !prepaid) ||
    (echoed.action === 'rto' && SENDS.test(s) && !GOES_BACK.test(s) && !refuse && !hasNo(s) && !reschedule && !prepaid)
  )
    return make('unclear', true, { either: true });

  return undefined;
}
