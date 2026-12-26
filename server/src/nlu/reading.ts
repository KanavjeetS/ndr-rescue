// Reading one message: the day, the time, the wish, the refusal, the topic. Nothing is decided here.
// The steps in rules.ts, readBackReply.ts and addressReply.ts decide, one after the other, from what stands here.
import { isOutcome, type ConvState, type Intent, type Pending, type Topic, type Understanding } from '../types.ts';
import { detectLanguage, languageAskedFor } from './language.ts';
import {
  IS_BACK,
  dropNegatedSlots,
  extractSlot,
  inTheEvening,
  namesALateHour,
  namesAnEarlyHour,
  plainTime,
  ruledOutSlots,
  saysAnyTime,
} from './hours.ts';
import {
  aboutMoney,
  askedForDay,
  countedFrom,
  saysWhenBack,
  dropNegatedDays,
  ASKS,
  extractDay,
  istToday,
  theDayAfterIt,
  onTheDay,
  saysEarliest,
  withoutDayAndSlot,
} from './dates.ts';
import { doNotReturn, hasNo, isComplete, startsWithNo, startsWithYes, withoutGreeting } from './confirm.ts';
import { ABUSE, NAMED, NO_USE, TEMPER } from './abuse.ts';
import { MEANS_WHAT } from './hours.ts';
import {
  ABOUT_THE_COURIER,
  HE_TOOK_MORE,
  ADDRESS_NEWS,
  ASKS_FREE,
  CASH_OR_ONLINE,
  FAKE_ORDER,
  KEEPS_IT,
  MAP_LINK,
  NOT_IF_BROKEN,
  NOT_NOW,
  NOT_THAT_WAY,
  RETURNS_IT,
  WANTED_AFTER_ALL,
} from './secondThoughts.ts';
import { notesIn, whenOthersAreIn, withoutNotes } from './notes.ts';
import { wantsFewerMessages, withoutStop } from './optout.ts';
import { HE_ASKED_MORE, OPENED, plainly, preferred, REFUSED_BY_HIM, WHY_I_REFUSED } from './plainly.ts';
import { tidy, wordsOf } from './tidy.ts';
import { lastWord, requested, visitBeside, visitSetOff } from './wishes.ts';
import {
  BAD_SERVICE,
  CHARGES,
  NO_REQUEST,
  IF_BROKEN,
  IF_DISLIKED,
  REFUND_IF_BROKEN,
  RETURN_RULES,
  RUDE_TO_ME,
  strip,
  TELL_LATER,
  topicOf,
  WINDOW,
  withoutTalk,
} from './talk.ts';
import {
  BARGAINS,
  BRING,
  CANT_YOU,
  CASH,
  CLAUSE,
  DELIVERY,
  FORGET_IT,
  LEAVE_IT,
  MONEY_COMES,
  NOT_ONLINE,
  NO_CASH,
  NOT_THE_SWITCH,
  ONLY_THEN,
  OR_ELSE,
  OR_NOT,
  OTHER_NEWS,
  OTHER_THING_OFF,
  PAYS,
  PREPAID,
  PROMISE,
  QUESTION_WORD,
  REASON,
  REFUND,
  REFUSAL,
  REFUSAL_NEGATED,
  SOLD_CHEAPER,
  TAG,
  TAKE_IT_BACK,
  WANTS_IT,
} from './ruleWords.ts';

/** `due`: the cash for this order. "Yes, will keep 799 ready" is a yes, and with any other number it is none. */
export type RuleContext = { state: ConvState; pending: Pending | null; reason: string; now: Date; due?: number };
export type RuleResult = {
  u: Understanding;
  /** false = the rules are guessing; the LLM may overrule. */
  confident: boolean;
  /** true = the message contains address text and must never be sent to the LLM. */
  noLlm: boolean;
};

/** "Wednesday kar do", "shift it to Friday": a day in these words is a wish, however long the message. */
const MAKE_IT =
  /\b(?:kar|kr) ?(?:do|dijiye|dena|lo)\b|\bmake it\b|\b(?:shift|move|change) (?:it )?to\b|कर (?:दो|दीजिए|देना)|(?:மாத்து|மாத்தி|மாற்று|வெச்சு|வச்சு)\S*/iu;
const SAME_TIME =
  /\bsame (?:time|timing|slot)\b|\b(?:usi|isi|same) (?:time|waqt|samay)\b|(?:उसी|इसी|वही) (?:समय|टाइम|वक़?्त)|(?:அதே|அந்த) (?:நேரம்|டைம்)|\badhe (?:neram|time)\b/iu;
/** Topics that need no answer when a request stands beside them: "hi, come tomorrow", "thanks, evening is fine". */
export const NO_ANSWER_BESIDE: Topic[] = [
  'greeting',
  'thanks',
  'later',
  'nudge',
  'explain',
  'link',
  'paid',
  'wrong_person',
  'received',
  'no_cash',
  'location',
];
/** Beside an address only these: a street or a landmark may hold the words of any question ("Status Hotel"). */
const BESIDE_ADDRESS: Topic[] = ['missed', 'upset', 'not_attempted', 'who', 'safe', 'note', 'complaint'];

/** "Don't send it to my office", "office pe mat bhejo": a place is refused, and not the parcel. */
const NOT_THAT_PLACE =
  /\b(?:do ?n[o']?t|do not|never) (?:send|deliver|bring) (?:it |this |the parcel )?(?:to|at) (?:my |the |our )?(?:old |other )?(?:office|work|shop|factory|address|house|home|place|flat)\b|\b(?:office|dukaa?n|shop|factory|ghar|purane? (?:ghar|address|pate)) (?:pe|par|me|mein) (?:mat|nahi+n?|nhi) (?:bhej|aa|la|de)\w*|(?:ऑफिस|ऑफ़िस|दुकान|घर|पुराने (?:घर|पते)) (?:पर|पे|में) (?:मत|नहीं|नही) (?:भेज|आ|ला|दे)\S*|(?:ஆபீஸ்|ஆஃபீஸ்|கடை|பழைய (?:வீட்டு|அட்ரஸ்))\S* (?:அனுப்பாதீ|அனுப்ப வேண்டா|அனுப்ப வேணா|வராதீ)\S*/giu;

const NOT_AT_PRESENT = /\b(?:now|today|abhi|aaj|ip+[oa]|inn?aik+u)\b|अभी|आज|இப்ப|இப்போ|இன்னைக்கு|இன்னிக்கு/iu;

/** "मैं 2 जनवरी को वापस आऊंगा", "घर वापस आने में 10 दिन लगेंगे": they come back, and nothing is sent back. */
const THEY_COME_BACK =
  /(?:घर |गाँव से |गांव से )?वापस (?:आऊ\S*|आ(?:एंगे|एँगे|येंगे)|आ रह\S*|आने|लौट\S*|पहु[ँं]च\S*)|\b(?:ghar )?wap[ai]s (?:aa?u+ng\w*|aa?ye?nge|aa ra?h\w*|aane|laut\w*|pahu[nc]\w*)/giu;

/** "hello hello hello ...", 300 times: three say the same, and the word lists would need seconds for all of them. A pincode in words
 *  ("four one one zero zero zero") never repeats this often. */
const SAID_AGAIN = /(?<!\S)((?:\S{1,24}\s+){1,3}?)\1{7,}/gu;

/** "Tomorrow evening or else Thursday morning", "kal nahi to parso shaam": two offers. A day of one never goes with a time of the other. */
const OR_THAT_DAY =
  /\b(?:or else|otherwise|if not|(?<=\b(?:if|agar)\b.*)then|(?:nahi+n?|nhi) to+h?|warna|varna|ya phir|illa(?:na|nna|ti))\b|(?:नहीं|नही) तो|वरना|या फिर|இல்ல(?:ன்னா|னா|ாட்டி)|இல்லையென்றால்/giu;
/** The first offer that names both a day and a time, because it can be read back as it stands. Anything else stays as it was said. */
function oneOption(plan: string, now: Date): string {
  const offers = plan.split(OR_THAT_DAY).filter((x) => extractDay(x, now));
  if (offers.length < 2 || new Set(offers.map((x) => JSON.stringify(extractDay(x, now)))).size < 2) return plan;
  return offers.find((x) => extractSlot(x)) ?? plan;
}

/** "4", when we asked morning, afternoon or evening: an hour. And "h" after a read-back is how a hurried "haan" looks. */
function aNumberAlone(text: string, c: RuleContext): string {
  const p = c.pending;
  // "30", "come 30": no clock shows that, and nobody was asked for a house number.
  const date = /^[^\p{L}\p{N}]*(?:(?:come|on|the) )*(1[3-9]|2\d|3[01])[^\p{L}\p{M}\p{N}]*$/iu.exec(text)?.[1];
  if (date && (p ? p.action === 'reattempt' && !p.date : c.reason !== 'ADDRESS_ISSUE')) return `${date}th`;
  if (p?.action === 'reattempt' && p.date && !p.slot && /^[\s.,!]*(?:at |around |by )?(?:1[0-2]|[1-9])[\s.,!?]*$/i.test(text))
    return `at ${/\d+/.exec(text)![0]} o'clock`;
  return isComplete(p) && /^\s*h[.!]*\s*$/i.test(text) ? 'haan' : text;
}

const SAYS_CANCEL = /\b(?:cancel|return|wapas)\b|कैंस|वापस|रद्द|रिटर्न|கேன்சல்|ரிட்டர்ன்|திருப்பி/iu;
/** "Badal ke de do": another one in its place. That is for the seller, and no refusal. */
const SWAP_IT =
  /\b(?:badal|exchange|change) (?:ke|kar ?ke|karke|kar) (?:de|bhej|la) ?(?:do|dijiye|dena)\b|बदल ?(?:कर|के) (?:दे|भेज|ला) ?(?:दो|दीजिए|देना)/iu;
const GUARANTEED = /\bguarant\w+|गारंटी|கேரண்டி|கியாரண்டி/iu;
/** "Aaj nahi aaya to cancel kar dena", "if it does not come today then cancel it": they want it, on that day. */
const OR_I_CANCEL: [RegExp, string][] = [
  [
    /(\b(?:aaj|kal|parso)\b|(?<![\p{L}\p{M}])(?:आज|कल|परसों)(?![\p{L}\p{M}]))((?: (?:tak|ko|shaam|sham|subah|dopahar|तक|को|शाम|सुबह|दोपहर))*)(?: (?:parcel|order|delivery|ye|yeh|पार्सल|ऑर्डर|डिलीवरी))? (?:nahi+n?|nhi|na|नहीं|नही|न|ना) (?:aa?y[aei]|aaye?g[ai]|aata|aati|mil[aei]|mileg[ai]|hu[ai]|deliver \w+|bheja|आया|आई|आए|आएगा|मिला|मिली|मिलेगा|हुआ|हुई|भेजा) (?:to+h?|तो)(?![\p{L}\p{M}])[^.?!।]*(?:cancel|return|wapas|vapas|nahi+n? (?:chahiye|lunga|lungi)|कैंस|रद्द|वापस|रिटर्न|नहीं (?:चाहिए|लूँगा|लूंगा)).*$/iu,
    '$1$2 bhej do',
  ],
  [
    /\bif (?:it|you|this|they|he|(?:the |my )?(?:parcel|order|delivery))(?:'s)? (?:(?:does|do|is|are|did|can|will|has) ?n[o']?t|don'?t|(?:does|do|is|are|did|can|will|has)? ?not)(?: (?:come|reach|arrive|get|be|been|here|deliver(?:ed)?|happen|bring|send|it|this|the parcel|by|done))+ ((?:today|tomorrow|tonight|\w+day)(?: (?:morning|afternoon|evening))?),?(?: (?:then|just|please|i will|i'll|we will|you can))* (?:cancel|return|i (?:do ?n[o']?t|dont) want|take it back|send it back).*$/iu,
    'come $1',
  ],
];
const onThatDay = (text: string): string => OR_I_CANCEL.reduce((x, [re, wish]) => x.replace(re, wish), text);

/** "Yes, sorry about today", "haan, aaj phone silent pe tha", after a read-back for another day: why the last visit failed. That "today"
 *  is no wish, so the whole explanation is left out. "Yes but today" names a day and stays. */
const TODAY = '(?:\\b(?:today|aa?j|inn?ai?k+[iu]\\w*)\\b|(?<![\\p{L}\\p{M}])(?:आज|இன்னைக்கு|இன்னிக்கு|இன்று)(?![\\p{L}\\p{M}]))';
const NEXT =
  "(?:\\b(?:and|but|aur|lekin|par|so(?! ra?ha| gay[ai])|to|toh|will|i'll|kal|parso|tomorrow|\\w+day|evening|morning|afternoon|shaam|subah|dopahar|come|send|bring|deliver|bhej\\w*|aa ?(?:jao|na|o|jana)|hi|only)\\b|कल|परसों|और|लेकिन|भेज|आ जा|आना|शाम|सुबह|दोपहर|ही(?![\\p{L}\\p{M}])|நாளை|வாங்க|மாலை|காலை)";
/** "ஆமா, இன்னைக்கு வீட்ல யாரும் இல்ல", when the visit is for another day. */
const NOBODY_TODAY = new RegExp(
  `[\\s,.]*${TODAY} (?:(?:ghar|home|घर|வீட்ல|வீட்டில்|veetla|veetula) ?(?:pe|par|पर|पे)? ?)?(?:koi (?:bhi )?(?:nahi+n?|nhi)(?: (?:hai|h))?|कोई (?:भी )?(?:नहीं|नही)(?: है)?|யாரும் இல்ல\\S*|yaarum illa\\w*|nobody(?:'s| is)? (?:at )?home)`,
  'giu',
);
const WHY_NOT_TODAY = new RegExp(
  '(?:[\\s,.;!।]|\\b(?:and|but|aur|lekin|because|actually|sorry|sry|i|we|main|mai|maine)\\b|(?<![\\p{L}\\p{M}])(?:और|लेकिन|मैं|मैंने)(?![\\p{L}\\p{M}]))*(?:' +
    [
      `\\b(?:sorry|sry) (?:about|for|abt|regarding) ${TODAY}`,
      `(?:\\b(?:sorry|sry|maafi)\\b|सॉरी|माफ़?ी|சாரி|மன்னிக்க\\S*) ${TODAY}(?: (?:ke liye|ku|के लिए|க்கு))?`,
      `${TODAY} (?:(?!${NEXT})[^,.;!?।]){0,34}(?:\\b(?:sorry|was|were|had|missed|could ?n[o']?t|did ?n[o']?t|slept|th[ai]|so gay[ai]|so ra?h[ai]|maaf\\w*)\\b|(?<![\\p{L}\\p{M}])(?:था|थी|थे|सॉरी|माफ़?\\S*)(?![\\p{L}\\p{M}])|இருந்த\\S*|சாரி|\\birundh?\\w*)`,
      `\\b(?:missed|sleeping|asleep|busy|out|away|could ?n[o']?t|did ?n[o']?t (?:hear|see|pick|get|answer))\\b(?:(?!${NEXT})[^,.;!?।]){0,34} ${TODAY}(?! (?:evening|morning|afternoon|only|itself))`,
    ].join('|') +
    `)(?:(?!${NEXT})[^,.;!?।])*`,
  'giu',
);

/** "Every day except Wednesday is busy", "busy all days except Thursday evening": the one day they have. */
const ALL_DAYS = '(?:every ?day|all(?: the| my)? (?:days?|week)|(?:the )?whole week|any ?day|daily)(?: this week)?',
  BUT_FOR = '(?:except|but|other than|apart from|excluding)(?: for| on)?',
  NOT_FREE = '(?:busy|packed|booked|full|occupied|unavailable|out|away|travell?ing|not (?:possible|available|free|(?:at )?home|ok|good))';
const ONE_DAY_FREE: [RegExp, string][] = [
  [new RegExp(`\\b(?:(?:i|we)(?:'?m| am|'?re| are|'?ll be| will be)? )?${NOT_FREE}(?: on| for)? ${ALL_DAYS} ${BUT_FOR} `, 'iu'), ''],
  [new RegExp(`\\b${ALL_DAYS} ${BUT_FOR} ([^,.;!?]{3,30}?) (?:is |are |(?:i|we)(?:'?m| am|'?re| are|'?ll be| will be) )*${NOT_FREE}\\b`, 'iu'), '$1'],
  [
    /([^,.;!?\s]+(?: (?:subah|shaam|sham|dopahar))?) (?:ko )?(?:chh?od ?(?:ke|kar)|ke alawa|ke siva) (?:(?:sab|saare|baa?ki|har|roz|sabhi|din|dino|main|mai|mein) )+(?:busy|bahar|(?:nahi+n?|nhi) (?:hu|hoon|rahunga|rahungi))(?: (?:hu|hoon|hun|rahunga|rahungi))?/iu,
    '$1',
  ],
  [
    /([^,.;!?।\s]+(?: (?:सुबह|शाम|दोपहर))?) (?:को )?(?:छोड़ ?कर|छोड़ ?कर|छोड़ के|के अलावा|के सिवा) (?:(?:सब|सारे|बाकी|हर|रोज़?|सभी|दिन|मैं) )+(?:बिज़?ी|व्यस्त|बाहर)(?: (?:हूँ|हूं|रहूँगा|रहूंगा|रहूँगी|रहूंगी))?/iu,
    '$1',
  ],
];
const theFreeDay = (text: string): string => ONE_DAY_FREE.reduce((x, [re, day]) => x.replace(re, day), text);

/** "The box was open and damaged when he brought it" */
const BROUGHT_SO = /\b(?:when|jab) (?:he|they|the \w+(?: \w+)?|wo|woh|usne)\b[^.?!]{0,16}\b(?:brought|came|gave|delivered|laya|aaya|diya)\b/iu;

/** Beside an angry word: what went wrong. Then it is a complaint, and we can still help. */
const WENT_WRONG =
  /\bwait(?:ed|ing)\b|\b(?:second|third|fourth|fifth|\d+(?:st|nd|rd|th)?|two|three|four|so many|how many|many) (?:times?|days?|baa?r|din|hours?|ghant[ae]|weeks?)\b|\b(?:do|teen|tin|char|kitni|kitne|itne|kai) (?:din|baa?r|ghant[ae]|haft[ae])\b|\b(?:told|asked) (?:you|u)\b|\b(?:nobody|no ?one|never|did ?n[o']?t|didnt) (?:even )?(?:c[ao]me|call\w*|deliver\w*|show\w*|reach\w*)\b|\bagain and again\b|\bintezaa?r\b|\bkoi (?:nahi+n?|nhi) aa?ya\b|\b(?:late|pathetic|worst|bad|poor|bakwas|bekar|ghatiya) (?:service|delivery)\b|\bkab se\b|(?:दो|तीन|चार|कितने|कितनी|इतने|कई|\d+) (?:दिन|बार|घंटे|हफ्ते)|इंतज़?ार|कब से|कोई नहीं आया|(?:மூணு|மூன்று|ரெண்டு|இரண்டு|எத்தன|எத்தனை|\d+) (?:நாள|தடவ|முறை|மணி)|காத்திரு|காத்துட்டு|வெயிட் பண்ண/iu;

/** "Ok fine no discount, switch it": the wish for money is dropped. "No discount, no order" is not. */
const GIVES_IT_UP =
  /(?:\b(?:ok(?:ay)?|fine|theek hai|chalo|alright|forget|leave|without|never ?mind)[\s,.]+)+(?:the |no |without |koi )*(?:discount|offers?|cash ?back|refund|coupon)(?: (?:nahi|nhi)(?: chahiye)?)?\b(?![^.]*[?？]|[\s,]+(?:no|then no|nahi)\b)/giu;

/** "Nahi rehne do online hi kar do", "no cancel it", after a read-back: a no to what we read back, and what they want in its place. */
const NO_THEN =
  /^\W*(?:(?:no|nahi+n?|nhi|na|नहीं|नही)[\s,.]+)?(?:rehne (?:do|dijiye)|rahne (?:do|dijiye)|रहने (?:दो|दीजिए))[\s,.]+(?=[\p{L}\p{M}]+[\s,.]+[\p{L}\p{M}])|^\W*(?:no|nahi+n?|nhi|नहीं|नही)[\s]+(?=(?:(?:order|parcel) )?(?:(?:cancel|return) (?:it|kar ?(?:do|dijiye|dena)|kr ?do|कर दो)|(?:कैंसल|कैंसिल|रिटर्न) कर (?:दो|दीजिए))\W*$)/iu;
const noThen = (text: string, c: RuleContext): string =>
  isComplete(c.pending) && c.pending!.action !== 'rto'
    ? text.replace(NO_THEN, (x) => (/[\u0900-\u097F]/.test(x) ? 'नहीं, ' : /\bno\b/i.test(x) ? 'no, ' : 'nahi, '))
    : text;

/** Everything the steps want to know about a message: what it names, asks for and refuses. Worked out once, before any step decides. */
export function read(raw: string, c: RuleContext) {
  const all = tidy(raw).replace(SAID_AGAIN, '$1$1$1');
  const theRest = all.replace(OTHER_THING_OFF, ' ');
  const whole = extractDay(theRest, c.now) ? theRest : all;
  const lang = detectLanguage(whole);
  const hello = plainly(theFreeDay(withoutGreeting(whole)), c.now);
  const why =
    isComplete(c.pending) && c.pending.action === 'reattempt' && startsWithYes(hello)
      ? hello
          .replace(WHY_NOT_TODAY, ' ')
          .replace(c.pending.date === istToday(c.now) ? /$^/ : NOBODY_TODAY, ' ')
          .trim()
      : hello;
  const greeted = noThen(aNumberAlone(theDayAfterIt(isComplete(c.pending) ? why : onThatDay(hello), c.now), c), c).replace(
    /\bwhy not\b(?=\s+(?!sun)[\p{L}\d])/giu,
    'how about',
  ); // "why not Wednesday" names a day and rules none out
  const plainText = c.pending?.action === 'reattempt' && c.pending.slot === 'evening' ? inTheEvening(greeted, startsWithYes(greeted)) : greeted;
  // "Tell him it's behind the State Bank branch": what he should be told is the landmark.
  const place =
    (c.reason === 'ADDRESS_ISSUE' && !isComplete(c.pending)) ||
    /(?<!\d)[1-9]\d{5}(?!\d)/.test(greeted) ||
    (c.pending?.action === 'address' && !startsWithYes(greeted))
      ? visitSetOff(plainText, c.now)
      : plainText;
  const text = whenOthersAreIn(
    c.reason === 'ADDRESS_ISSUE'
      ? place.replace(/^\W*(?:please )?tell (?:him|them|the (?:boy|rider|driver|courier|delivery boy)) (?:that )?(?=it)/i, '')
      : place,
  );
  const s = text.toLowerCase().trim();
  const words = wordsOf(s);
  const isQuestion = /[?？]\s*$/.test(s) || QUESTION_WORD.test(s);
  const asks = isQuestion || /[?？]/.test(s) || TAG.test(s) ? (true as const) : undefined;
  /** The outcome we echoed and asked a yes for, if that is where the chat stands. */
  const echoed = isComplete(c.pending) ? c.pending : null;
  /** After a read-back: they said yes and something we could not read. The step that finds out sets it. */
  const heard = { yes: false };
  /** Everyday talk beside a request. The request is served, and the question in front of it gets its answer too. */
  let beside: Topic | undefined;
  /** "No, cash. Come tomorrow": the time replaces the address or the payment switch we were agreeing. */
  let instead: true | undefined;
  const make = (intent: Intent, confident: boolean, extra: Partial<Understanding> = {}, noLlm = false): RuleResult => ({
    u: {
      intent,
      lang,
      source: 'rules',
      ...(intent === 'address' && prepaid && PAYS.test(s) ? { pay: true as const } : {}),
      ...(intent === 'prepaid' && (FORGET_IT.test(s) || (c.pending?.action === 'reattempt' && startsWithNo(text) && s.search(NO_CASH) < 0))
        ? { instead: true as const }
        : {}),
      ...(beside && isOutcome(intent) && (intent !== 'address' || BESIDE_ADDRESS.includes(beside)) ? { topic: beside } : {}),
      ...(intent === 'address' ? visitBeside(text, c.now) : {}),
      ...(intent === 'reschedule' && instead ? { instead } : {}),
      ...(heard.yes && intent === 'unclear' ? { yesHeard: true as const } : {}),
      ...(asks ? { asks } : {}),
      ...extra,
    },
    confident,
    noLlm,
  });

  // "When do I get my refund?" asks about money, "give me a refund" wants a promise, "refund me and take it back" returns it.
  const takeBack = REFUND.test(s) && !isQuestion && !BARGAINS.test(s) && REFUSAL.test(strip(REFUND, s));
  const bids = (text: string) =>
    ASKS_FREE.test(text) ||
    PROMISE.test(strip(CHARGES, strip(GIVES_IT_UP, strip(IF_DISLIKED, strip(REFUND_IF_BROKEN, takeBack ? strip(REFUND, text) : text)))));
  // What the message is about, if it asks for nothing: "hi" "who is this?", "is this a scam?" (a doubt, not an insult).
  // "English please" asks for nothing but the same question in another language.
  const about = (s ? topicOf(s) : whole.trim() ? 'greeting' : undefined) ?? (languageAskedFor(whole) ? 'nudge' : undefined);
  // "The delivery man is a thief", "he asked for 50 more": about the courier, so the desk looks into it.
  // "The boy abused me": they are the one who was insulted, whatever word they repeat.
  const rude = RUDE_TO_ME.test(s) && !['received', 'secret', 'ill', 'paid', 'wrong_person'].includes(about!);
  const insulted = (x: string) => ABUSE.test(strip(NAMED, strip(BAD_SERVICE, strip(ABOUT_THE_COURIER, x))));
  // "You people are useless, I waited the whole day": temper, and something that went wrong. They get a sorry, and the chat goes on.
  // So does "you guys are useless", with no worse word in it. "Stop wasting my time, useless people" is meant to end it.
  const wronged =
    insulted(s) && ((WENT_WRONG.test(s) && !insulted(strip(TEMPER, s))) || (!insulted(strip(NO_USE, s)) && !/\bstop\b|\bwast(?:e|ing)\b/.test(s)));
  // "The driver refused my note", "he was asking 850", "the packet was open": what went wrong at the door.
  const atTheDoor =
    REFUSED_BY_HIM.test(s) || HE_ASKED_MORE.test(s) || (OPENED.test(s) && (about !== 'upset' || BROUGHT_SO.test(s)) && !IF_BROKEN.test(s));
  const topic =
    rude || ((!about || ['price', 'upset', 'amount', 'charges'].includes(about)) && (ABOUT_THE_COURIER.test(s) || HE_TOOK_MORE.test(s)))
      ? 'complaint'
      : atTheDoor &&
          (!about || ['change', 'price', 'amount', 'quality', 'upset', 'door_pay'].includes(about)) &&
          !(about === 'change' && REFUSED_BY_HIM.test(s) && /\d/.test(s))
        ? 'complaint'
        : wronged && about !== 'not_attempted' && about !== 'status'
          ? 'upset'
          : about;
  /** What the message says besides the everyday phrase. A no, a STOP or a request in it still counts. */
  const rest = (topic ? withoutTalk(s, topic) : s).replace(OR_NOT, ' ');
  if (topic && !NO_ANSWER_BESIDE.includes(topic)) beside = topic;
  // "Sorry, Wednesday kar do", once it is booked: a change and not only an apology.
  const more =
    c.state === 'RESOLVED' &&
    topic === 'missed' &&
    (/\d/.test(rest) ||
      Boolean(extractDay(rest, c.now) || extractSlot(rest)) ||
      dropNegatedDays(rest) !== rest ||
      WANTS_IT.test(rest) ||
      BRING.test(rest));
  if (takeBack) beside = 'return_cost'; // it says that nothing has been paid yet
  // "Is this a scam?" is a doubt. "Bloody cheats, is this a scam?" is an insult with a doubt in it.
  // So is "pathetic service": the words are about the service, and the customer is still here.
  const insult = !wronged && insulted(topic === 'safe' ? rest : rude ? strip(RUDE_TO_ME, s) : s);
  // "Bakwas band karo, maine kab mana kiya? Mera saman kahan hai?": rude, and still our customer. Only an insult alone ends the chat.
  const abuse =
    insult &&
    !doNotReturn(s) &&
    !['keep', 'status', 'not_attempted', 'complaint', 'received', 'paid', 'wrong_person', 'amount', 'order'].includes(topic!);
  // "Who said I refused?", "do you take cards at the door?" and "any cancellation charge?" hold the words of a request and make none.
  const threat = s.replace(OR_ELSE, ' ');
  const wishes = strip(NO_REQUEST, (extractDay(threat, c.now) || extractSlot(threat) ? threat : s).replace(REFUSED_BY_HIM, ' ')).replace(
    NOT_IF_BROKEN,
    ' ',
  );
  // "Can't I pay online?" asks for it. "I do not pay online" does not.
  const willing = wishes
    .split(/(?<=[.!?？।]\s)/)
    .map((x) => (/[?？]\s*$/.test(x) ? x : x.replace(NOT_ONLINE, ' ')))
    .join('');
  const inCash = NOT_THAT_WAY.test(s) && PREPAID.test(s) && !isQuestion;
  const prepaid =
    !inCash &&
    PREPAID.test(willing.replace(CASH_OR_ONLINE, ' ')) &&
    !MAP_LINK.test(s) &&
    !(topic === 'link' && (c.state === 'RESOLVED' || echoed?.action === 'prepaid')) &&
    topic !== 'paid';
  const notOnline = !prepaid && (inCash || willing !== wishes) && topic !== 'link';
  // "I will tell you by evening" names no time for the delivery.
  const said = plainTime(text.replace(TELL_LATER, ' ').replace(MEANS_WHAT, ' '))
    .split(/(?<=[.!?？।]\s)/)
    .map((x) => (/[?？]\s*$|\bkya\b|क्या/.test(x) ? x.replace(CANT_YOU, '') : x))
    .join('');
  const wish = said.replace(REASON, ' ');
  const plan = oneOption(extractDay(wish, c.now) || extractSlot(wish) ? wish : said, c.now);
  /** The plan without the day the money comes, if they pay online instead of waiting for it. */
  const days = prepaid
    ? plan
        .split(CLAUSE)
        .filter((x) => !aboutMoney(x))
        .join('. ')
    : plan;
  // "I need it by Wednesday. I will be home tomorrow after 6": the part that names both a day and a time is the plan.
  // "Thursday night I am back. Send it Friday": there the day after it is the plan.
  const both = plan
    .split(CLAUSE)
    .filter(
      (x) =>
        extractDay(x, c.now) &&
        extractSlot(x) &&
        !(IS_BACK.test(x) && JSON.stringify(extractDay(x, c.now)) !== JSON.stringify(extractDay(plan, c.now))),
    );
  // "Any time" with no day named is an answer as well: we offer the first slot that is open.
  const whenever =
    topic !== 'not_attempted' && topic !== 'missed' && (c.pending?.action === 'reattempt' ? !c.pending.date && !c.pending.slot : !c.pending);
  // "Yes, I'll be home all day", "yes, come as soon as you can": what they said yes to stands.
  const settled = isComplete(c.pending) && startsWithYes(text);
  const earliest = !settled && (saysEarliest(plan) || (whenever && saysAnyTime(plan) && !hasNo(s))) && !extractDay(plan, c.now) && !extractSlot(plan);
  const dayIn = (x: string) => extractDay(x, c.now);
  const forDay = lastWord(days, dayIn),
    forSlot = lastWord(onTheDay(plan, c.now), extractSlot);
  const spokenOf = c.pending?.action === 'reattempt' ? (c.pending.date ?? c.pending.refused?.date) : undefined;
  const counted = countedFrom(spokenOf, plan, c.now);
  const likes = preferred(plan, c.now);
  const day = counted
    ? counted
    : likes?.day
      ? likes.day
      : earliest
        ? { kind: 'offset' as const, days: 0 }
        : both.length === 1 && forDay === plan
          ? dayIn(both[0])
          : requested(forDay, dayIn);
  // "What time is evening?" asks what the word means and names no slot. "Evening. What time will he come?" names one.
  // An hour is an answer too: "exact time 5 pm tomorrow".
  // "Tomorrow evening the shop is closed, send it in the morning": the part that asks us to come has the last word.
  const asked = plan.split(CLAUSE).filter((x) => x !== both[0] && ASKS.test(x) && extractSlot(dropNegatedSlots(x)));
  const saidSlot =
    both.length === 1 && forSlot === plan
      ? extractSlot(asked.length === 1 && !ASKS.test(both[0]) ? asked[0] : both[0])
      : requested(
          forSlot
            .split(CLAUSE)
            .filter((x) => !WINDOW.test(x) || /\d/.test(x))
            .join('. '),
          extractSlot,
        );
  // "No. Wednesday, same time": the time they did not object to.
  const before = c.pending?.action === 'reattempt' ? c.pending : undefined;
  const slot = likes?.slot ?? saidSlot ?? (day && SAME_TIME.test(s) ? (before?.refused?.slot ?? before?.slot) : undefined);
  // "I come home only after 9 pm": the reply has to say when our last slot ends.
  if ((slot === 'evening' && namesALateHour(plan)) || (slot === 'morning' && namesAnEarlyHour(plan))) beside = 'window';
  // "I don't want it today" is about the day, not about the order. "How do I return it if it does not fit?" is about the
  // seller's rules, but "I don't want it. How do I return it?" still refuses.
  // "Nahi chahiye, cash hi dunga", after "shall we switch it to online payment?": what they do not want is the switch.
  const order = c.pending?.action === 'prepaid' && CASH.test(willing.replace(NO_CASH, ' ')) ? willing.replace(NOT_THE_SWITCH, ' ') : willing;
  // "My son refused it, but I want it", "no no, I do want to keep it": a word of refusal, and the opposite of one.
  const keeps = KEEPS_IT.test(s) || (NOT_NOW.test(s) && topic !== 'later') || WANTED_AFTER_ALL.test(s);
  // "My father has died, send nothing now": nobody sends it back for that. "Customer died. Please don't send" is meant for good.
  const mourning = topic === 'ill' && NOT_AT_PRESENT.test(s) && !SAYS_CANCEL.test(s);
  // "The driver refused to come up", "I refused because he asked for more", "itne message mat bhejo": none of it sends the parcel back.
  const theirs = (wantsFewerMessages(text) ? withoutStop(order) : order)
    .replace(REFUSED_BY_HIM, ' ')
    .replace(WHY_I_REFUSED, ' ')
    .replace(SWAP_IT, ' ');
  const later = NOT_NOW.test(s) && !SAYS_CANCEL.test(s);
  const refuse =
    !keeps &&
    !later &&
    !mourning &&
    (REFUSAL.test(
      dropNegatedSlots(dropNegatedDays(strip(RETURN_RULES, withoutNotes(theirs.replace(NOT_THAT_PLACE, ' ').replace(THEY_COME_BACK, ' '))))),
    ) ||
      RETURNS_IT.test(theirs) ||
      FAKE_ORDER.test(s) ||
      (topic === 'return_cost' && s.split(CLAUSE).some((x) => TAKE_IT_BACK.test(x)))) &&
    !REFUSAL_NEGATED.test(wishes) &&
    !doNotReturn(wishes);
  // "It is cheaper on Amazon, cancel it" gives the reason. "Make it cheaper or I cancel" bargains, and gets our no.
  const promise = bids(refuse ? strip(SOLD_CHEAPER, s) : s);
  // "Any time" answers the slot question only when a day is known.
  const anySlot =
    !slot &&
    !settled &&
    (earliest || (saysAnyTime(text) && (Boolean(day) || (c.pending?.action === 'reattempt' && Boolean(c.pending.date) && !c.pending.slot))));
  // While a re-attempt is being agreed, any day is an answer. Otherwise a day alone counts only in a very short
  // message: "kal" is an answer, "will it rain today?" is not. So is a day that stands alone: "tomorrow. how much is it?"
  const bareDay = plan.split(CLAUSE).some((x) => extractDay(x, c.now) !== undefined && wordsOf(withoutDayAndSlot(x)).length === 0);
  const slotsOut = ruledOutSlots(text);
  const dayIsAnswer =
    askedForDay(plan) ||
    saysWhenBack(plan, c.now) ||
    slotsOut.length > 0 ||
    c.pending?.action === 'reattempt' ||
    ONLY_THEN.test(s) ||
    DELIVERY.test(s) ||
    (c.reason === 'COD_NOT_READY' && MONEY_COMES.test(s)) ||
    bareDay ||
    // "Naalaiku kandippa varuma? guarantee ah?": no promise, but the day is the one they want.
    (Boolean(day) && GUARANTEED.test(s)) ||
    (Boolean(day) &&
      (plan.split(CLAUSE).some((x) => extractDay(x, c.now) && MAKE_IT.test(x)) || notesIn(s).includes('receiver') || topic === 'receiver')) ||
    words.length <= (/[?？]\s*$/.test(s) ? 2 : 3);
  // "Will it rain this evening?" names a time and asks for no delivery.
  const elsewhere = OTHER_NEWS.test(s) && !DELIVERY.test(s) && !BRING.test(s);
  const reschedule = !elsewhere && (Boolean(slot) || anySlot || (Boolean(day) && dayIsAnswer));
  if (startsWithNo(text) || (c.pending?.action === 'prepaid' && !prepaid && (notOnline || LEAVE_IT.test(s) || CASH.test(s.replace(NO_CASH, ' ')))))
    instead = true;
  const bare = s.replace(/[.!,।\s]+/g, ' ').trim();

  // "Yes, but the address is changed": the time stands, and it may not be booked to the old address.
  const news = c.pending?.action !== 'address' && !asks && !abuse && ADDRESS_NEWS.test(s);
  return {
    c,
    whole,
    heard,
    text,
    s,
    words,
    isQuestion,
    asks,
    echoed,
    make,
    promise,
    topic,
    rest,
    more,
    abuse,
    prepaid,
    notOnline,
    wishes,
    day,
    slot,
    keeps,
    refuse,
    anySlot,
    reschedule,
    slotsOut,
    bare,
    news,
  };
}
export type Reading = ReturnType<typeof read>;
