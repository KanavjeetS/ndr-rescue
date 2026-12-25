// Deterministic understanding: word lists for four languages, no model involved.
// The rules answer first. They are exact on the things that must never be guessed
// (opt-out, yes/no, dates, pincodes) and they keep the system working when the LLM is down.
// When they are not sure, they say so, and understand.ts may ask the LLM.
import { isOutcome, type ConvState, type Intent, type ParsedAddress, type Pending, type Topic, type Understanding } from '../types.ts';
import { detectLanguage, languageAskedFor } from './language.ts';
import {
  IS_BACK,
  aboutMoney,
  askedForDay,
  saysWhenBack,
  dropNegatedDays,
  dropNegatedSlots,
  extractDay,
  extractSlot,
  hoursInside,
  inTheEvening,
  namesALateHour,
  onTheDay,
  plainTime,
  resolveDay,
  ruledOutDays,
  ruledOutSlots,
  sameHours,
  saysAnyTime,
  saysEarliest,
  withoutDayAndSlot,
} from './dates.ts';
import { besideUs, cuedLandmark, extractPincodeCandidate, hasName, hasTalk, landmarkFromReply, parseAddress } from './address.ts';
import { dropsAddress, fixAddress, namedWrong, ONLY_THE_PIN } from './addressFix.ts';
import {
  canBeFound,
  continuesLine,
  fixOneNumber,
  hasDoor,
  isBare,
  isHousePart,
  hasPlaceWord,
  joinLines,
  namesABuilding,
  namesALandmark,
} from './addressLine.ts';
import { ELSEWHERE, MEETING_POINT, NO_LANDMARK, OLD_ADDRESS, REST_SAME, saysNothing } from './addressWords.ts';
import {
  agreesInOwnWords,
  doNotReturn,
  namesItAgain,
  hasNo,
  isComplete,
  isMild,
  isNo,
  isYes,
  leavesItOpen,
  startsWithNo,
  startsWithYes,
  withoutGreeting,
} from './confirm.ts';
import { hasAddressWord, looksLikeAddress, namesAPlace, saysAddress } from './mask.ts';
import { ABUSE, NAMED } from './abuse.ts';
import { MEANS_WHAT } from './hours.ts';
import { isOptOut } from './optout.ts';
import {
  ADDRESS_NEWS,
  KEEPS_IT,
  MAP_LINK,
  NOT_NOW,
  NOT_YET,
  ONLY_THE_SWITCH,
  ONLY_THE_VISIT,
  OUR_ADDRESS,
  RETURNS_IT,
  WANTED_AFTER_ALL,
} from './secondThoughts.ts';
import { notesIn, withoutNotes } from './notes.ts';
import { asksForACall } from './phoneBell.ts';
import { tidy, wordsOf } from './tidy.ts';
import { lastWish, lastWord, requested, visitBeside } from './wishes.ts';
import { yesAnd } from './yesAnd.ts';
import {
  BAD_SERVICE,
  CHARGES,
  NO_REQUEST,
  REFUND_IF_BROKEN,
  RETURN_RULES,
  strip,
  TELL_LATER,
  topicOf,
  WINDOW,
  withoutTalk,
  WAS_AWAY,
} from './talk.ts';
import {
  ADDRESS_IS_FINE,
  A_PINCODE,
  BARGAINS,
  BRING,
  BRING_IT,
  BY_CASH,
  CALL_ME,
  CANT_YOU,
  CASH,
  CHANGE,
  CLAUSE,
  CORRECTS_LINE1,
  DELIVERY,
  BOTH,
  DONT_KNOW,
  FIX_ADDRESS,
  FORGET_IT,
  GOES_ON,
  INSTEAD,
  LANDMARK_CUE,
  LEADS_TO_IT,
  LEAVE_IT,
  LET_IT_BE,
  MISTAKE,
  MONEY_COMES,
  MOVED,
  NEGATIVE,
  NOT_ONLINE,
  NOT_THAT,
  NOT_THE_VISIT,
  NO_CASH,
  NOT_THE_SWITCH,
  ONLY_THEN,
  OPENS_WITH_YES,
  ORDERED,
  OR_ELSE,
  OR_NOT,
  OTHER_NEWS,
  PARTS,
  PAYS,
  PAY_WORD,
  PERSON,
  PREPAID,
  PROMISE,
  QUESTION_WORD,
  REASON,
  REFUND,
  REFUSAL,
  REFUSAL_NEGATED,
  REFUSED_THEN,
  SAYS_WRONG,
  SEND_BACK,
  STARTS_LIKE_LINE1,
  STOP_WORD,
  TAG,
  WANTS_IT,
  WHOLE_ADDRESS,
  WRITE_THIS,
} from './ruleWords.ts';

export type RuleContext = { state: ConvState; pending: Pending | null; reason: string; now: Date };
export type RuleResult = {
  u: Understanding;
  /** false = the rules are guessing; the LLM may overrule. */
  confident: boolean;
  /** true = the message contains address text and must never be sent to the LLM. */
  noLlm: boolean;
};

/** "Send it to my office", but not "do not send it to my office". A no in another clause ("nobody is at home") does not count. */
export function goesElsewhere(text: string): boolean {
  const said = text.replace(NOBODY_THERE, ' ');
  const m = ELSEWHERE.exec(said);
  return (
    Boolean(m) && !NOT_THERE.test((said.slice(0, m!.index).split(CLAUSE).pop() ?? '') + m![0] + said.slice(m!.index + m![0].length).split(CLAUSE)[0])
  );
}
const NOBODY_THERE = /\b(?:ghar|home) (?:pe|par|me|mein) koi (?:bhi )?(?:nahi+n?|nhi)\b|घर (?:पर|पे|में) कोई (?:भी )?(?:नहीं|नही)/giu;
/** "C/o Ramesh Stores, Station Road": with no number in it, a courier can still ask for them. */
const CARE_OF = /^\W*(?:c\/o|care of)\s+\p{L}/iu;
const NOT_THERE =
  /அதுக்கப்[பு]\S*|அதுக்கு (?:அப்புறம்|அப்பறம்|பிறகு|மேல)|\b(?:not|don'?t|dont|never|mat|na|nahi+n?|nhi|vendam|venam)\b|मत|नहीं|வேண்டாம்|வேணாம்|ாதீ/i;

/** Words that bring a parcel and never take it back. "Bhej do" and "send it" may be either. */
const BRINGS =
  /\b(?:wapas|dobara|phir se) (?:bhej\w*)(?: \w+){0,2} (?:mere ghar|delivery ke liye|mere paas)\b|\b(?:mere ghar|mere paas)(?: \w+){0,2} (?:wapas|dobara) bhej\w*|\b(?:(?:re)?deliver(?! (?:it |this )?(?:back|to (?:the )?(?:brand|seller|shop)))|bring|le aa?(?:o|na|iye|iyega)|kond(?:u|dh?u)? ?va\w*)\b(?! (?:it |this )?back)|ले आ(?:ओ|ना|इए)|டெலிவரி (?:பண்|செய்)|கொண்டு ?வ[ாந]/iu;

/** "Tell the boy", "लड़के को बता देना": for the courier, and no place. */
const TELLS_HIM =
  /\b(?:tell|ask|inform) (?:the |your |ur |that )?(?:delivery )?(?:boy|guy|man|rider|driver|courier|him|person)\b|\b(?:ladk[ae]|boy|rider|driver|courier|delivery wal[ae]|usko|unko) ?(?:ko |se )?(?:bh?i |zaroor |jarur )?(?:bol|bata|keh)\w*(?: (?:do|dena|dijiye\w*))?|(?:लड़क|लड़क|राइडर|बॉय|ड्राइवर|कूरियर|उस|उन)\S* ?(?:को |से )?(?:भी |ज़रूर |जरूर )?(?:बता|बोल|कह)\S*(?: (?:दो|देना|दीजि\S*))?|(?:பையன்|பாய்|ரைடர்|டிரைவர்|ஆள்|அவர்)\S*(?: ?கிட்ட)? சொல்\S*|\b(?:paiyan|boy|rider)\w*(?: ?kitt?a)? sol\w*/iu;
/** The message without what is said beside the place: a word for the courier, a question about him. "226010 या 226016" is one pincode. */
function onlyPlaces(text: string): string {
  const parts = text.replace(/(?<!\d)(\d{6})\s+(?:या|ya|or|illa\w*|அல்லது|இல்ல\S*)\s+\d{6}(?!\d)/giu, '$1').split(/(?<=[.!?？।\n])\s+|(?<=,)\s+/);
  const aside = (p: string) =>
    !/\d/.test(p) &&
    (TELLS_HIM.test(p)
      ? !LANDMARK_CUE.test(p.replace(TELLS_HIM, ' ')) && !namesAPlace(p.replace(TELLS_HIM, ' '))
      : (/[?？]\s*$/.test(p) || notesIn(p).some((n) => n !== 'receiver' && n !== 'new_number')) &&
        ['rider', 'status', 'note'].includes(topicOf(p.toLowerCase()) ?? ''));
  return parts.filter((p) => !aside(p)).join(' ');
}

/** The address parts in a message. A stray "my" or "no" next to a pincode is not a house. */
function addressIn(text: string): ParsedAddress {
  const a = parseAddress(onlyPlaces(text));
  if (a.line1 && !namesAPlace(a.line1) && !isHousePart(a.line1) && !(a.landmark && (a.pincode || a.pincodeCandidate))) delete a.line1;
  // A landmark this long, with a number in it, has the house in it. Ask for the house: never fall back to the one on the order.
  if (!a.line1 && a.landmark && /\d/.test(a.landmark) && a.landmark.split(/\s+/).length > 5) a.wrong = 'line1';
  if (!a.line1 && !a.landmark && !a.pincode && !a.pincodeCandidate && CORRECTS_LINE1.test(text) && namesAPlace(text)) a.wrong = 'line1';
  // "7 nahi 17 hai. H.No 45, gali no 17": the 17 of the correction stands in the line already.
  if (a.line1) a.line1 = a.line1.replace(/^(\d{1,4}),\s*(?=.*\b\1\b)/u, '');
  if (MOVED.test(text) || goesElsewhere(text) || OLD_ADDRESS.test(text)) a.moved = true;
  if (a.pincode && !a.line1 && !a.landmark && !a.moved && (REST_SAME.test(text) || ONLY_THE_PIN.test(text))) a.rest = true;
  return a;
}

/** "Will it come tomorrow or not?", "and come tomorrow", without the day. */
const COMES_OR_NOT =
  /\b(?:will|can) (?:it|you|he) (?:come|arrive|deliver)(?: or not)?\b|\b(?:mil|aa) ?(?:jaa?yeg[ai]|yeg[ai])(?: na| kya| ya nahi+n?)?\b|(?:मिल जाएगा|आएगा|आ जाएगा)(?: ना| क्या| या नहीं)?|வருமா(?: வராதா)?|\bvaruma(?: varatha)?\b|\b(?:come|deliver|bring|send)(?: it)?\b|\b(?:aa ?(?:jana|jao|jaiye)|bhej ?(?:dena|do|dijiye)|le aana)\b|(?:आ (?:जाना|जाओ|जाइए|जाइएगा)|भेज (?:देना|दो|दीजिए)|ले आना)|வாங்க|வந்துடுங்க|அனுப்புங்க|\bvaanga\b|[?？]/giu;
const agreesBefore = (text: string, echoed: Pending) => isYes(text, echoed) || Boolean(yesAnd(text, echoed, false)?.ok);
/** "Any way to get it before Thursday?": a wish for a day, and we ask which. */
const BEFORE_A_DAY = new RegExp(
  '\\b(?:before|by) (?:the )?(?:mon|tues|wednes|thurs|fri|satur|sun)day\\b|\\b(?:mon|tues|wednes|thurs|fri|satur|sun)day (?:se|ke) pe?hle\\b|(?:सोम|मंगल|बुध|गुरु|शुक्र|शनि|रवि)वार (?:से|के) पहले|(?:திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி|ஞாயிறு)\\S* முன்',
  'iu',
);

/** "Wednesday kar do", "shift it to Friday": a day in these words is a wish, however long the message. */
const MAKE_IT =
  /\b(?:kar|kr) ?(?:do|dijiye|dena|lo)\b|\bmake it\b|\b(?:shift|move|change) (?:it )?to\b|कर (?:दो|दीजिए|देना)|(?:மாத்து|மாத்தி|மாற்று|வெச்சு|வச்சு)\S*/iu;
const A_NAME = /\b(?:(?:mera|meri|uska|unka|my|his|her) )?(?:naam|name)\b|(?<![\u0900-\u097F])नाम(?![\u0900-\u097F])|பெயர்|பேரு?(?![\u0B80-\u0BFF])/iu;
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

/** A link is no part of an address and says nothing we could read. Only that it is a pin on a map does. */
const A_LINK = /\b(?:https?:\/\/|www\.|(?:maps\.app\.)?goo\.gl\/)\S+/gi;
const A_PIN = /goo\.gl|maps\.|google\.\w+\/maps/i;
const PIN_WORDS = /\b(?:(?:my|mera|meri|ye|yeh|this is|here is|here'?s|current|live) )*(?:location|map|pin)(?: (?:hai|he|link|pe|par|here))*\b/gi;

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

export function ruleUnderstand(raw: string, c: RuleContext): RuleResult {
  const links = raw.match(A_LINK);
  if (links) {
    const pin = A_PIN.test(links.join(' '));
    const beside = readMessage(raw.replace(A_LINK, ' ').replace(pin ? PIN_WORDS : A_LINK, ' '), c);
    const pinOnly = pin && ['talk', 'unclear', 'off_topic'].includes(beside.u.intent);
    return pinOnly
      ? { ...beside, u: { intent: 'talk', topic: 'location', lang: beside.u.lang, source: 'rules' }, confident: true, noLlm: true }
      : beside;
  }
  return readMessage(raw, c);
}

function readMessage(raw: string, c: RuleContext): RuleResult {
  const whole = tidy(raw);
  const lang = detectLanguage(whole);
  const greeted = withoutGreeting(whole).replace(/\bwhy not\b(?=\s+(?!sun)[\p{L}\d])/giu, 'how about'); // "why not Wednesday" names a day and rules none out
  const plainText = c.pending?.action === 'reattempt' && c.pending.slot === 'evening' ? inTheEvening(greeted, startsWithYes(greeted)) : greeted;
  // "Tell him it's behind the State Bank branch": what he should be told is the landmark.
  const text =
    c.reason === 'ADDRESS_ISSUE'
      ? plainText.replace(/^\W*(?:please )?tell (?:him|them|the (?:boy|rider|driver|courier|delivery boy)) (?:that )?(?=it)/i, '')
      : plainText;
  const s = text.toLowerCase().trim();
  const words = wordsOf(s);
  const isQuestion = /[?？]\s*$/.test(s) || QUESTION_WORD.test(s);
  const asks = isQuestion || /[?？]/.test(s) || TAG.test(s) ? (true as const) : undefined;
  /** The outcome we echoed and asked a yes for, if that is where the chat stands. */
  const echoed = isComplete(c.pending) ? c.pending : null;
  /** After a read-back: they said yes and something we could not read. */
  let yesHeard: true | undefined;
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
      ...(intent === 'prepaid' && (FORGET_IT.test(s) || (c.pending?.action === 'reattempt' && startsWithNo(text) && !NO_CASH.test(s)))
        ? { instead: true as const }
        : {}),
      ...(beside && isOutcome(intent) && (intent !== 'address' || BESIDE_ADDRESS.includes(beside)) ? { topic: beside } : {}),
      ...(intent === 'address' ? visitBeside(text, c.now) : {}),
      ...(intent === 'reschedule' && instead ? { instead } : {}),
      ...(yesHeard && intent === 'unclear' ? { yesHeard } : {}),
      ...(asks ? { asks } : {}),
      ...extra,
    },
    confident,
    noLlm,
  });

  // 1. Opt-out beats everything, in every state.
  if (isOptOut(whole)) return make('opt_out', true);

  // "When do I get my refund?" asks about money, "give me a refund" wants a promise, "refund me and take it back" returns it.
  const takeBack = REFUND.test(s) && !isQuestion && !BARGAINS.test(s) && REFUSAL.test(strip(REFUND, s));
  const promise = PROMISE.test(strip(CHARGES, strip(REFUND_IF_BROKEN, takeBack ? strip(REFUND, s) : s)));
  // What the message is about, if it asks for nothing: "hi" "who is this?", "is this a scam?" (a doubt, not an insult).
  // "English please" asks for nothing but the same question in another language.
  const topic = (s ? topicOf(s) : whole.trim() ? 'greeting' : undefined) ?? (languageAskedFor(whole) ? 'nudge' : undefined);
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
  const insult = ABUSE.test(strip(NAMED, strip(BAD_SERVICE, topic === 'safe' ? rest : s)));
  // "Bakwas band karo, maine kab mana kiya? Mera saman kahan hai?": rude, and still our customer. Only an insult alone ends the chat.
  const abuse =
    insult &&
    !doNotReturn(s) &&
    !['keep', 'status', 'not_attempted', 'complaint', 'received', 'paid', 'wrong_person', 'amount', 'order'].includes(topic!);
  // "Who said I refused?", "do you take cards at the door?" and "any cancellation charge?" hold the words of a request and make none.
  const threat = s.replace(OR_ELSE, ' ');
  const wishes = strip(NO_REQUEST, extractDay(threat, c.now) || extractSlot(threat) ? threat : s);
  // "Can't I pay online?" asks for it. "I do not pay online" does not.
  const willing = wishes
    .split(/(?<=[.!?？।]\s)/)
    .map((x) => (/[?？]\s*$/.test(x) ? x : x.replace(NOT_ONLINE, ' ')))
    .join('');
  const prepaid =
    PREPAID.test(willing) && !MAP_LINK.test(s) && !(topic === 'link' && (c.state === 'RESOLVED' || echoed?.action === 'prepaid')) && topic !== 'paid';
  const notOnline = !prepaid && willing !== wishes && topic !== 'link';
  // "I will tell you by evening" names no time for the delivery.
  const said = plainTime(text.replace(TELL_LATER, ' ').replace(MEANS_WHAT, ' '))
    .split(/(?<=[.!?？।]\s)/)
    .map((x) => (/[?？]\s*$|\bkya\b|क्या/.test(x) ? x.replace(CANT_YOU, '') : x))
    .join('');
  const wish = said.replace(REASON, ' ');
  const plan = extractDay(wish, c.now) || extractSlot(wish) ? wish : said;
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
  const day = earliest ? { kind: 'offset' as const, days: 0 } : both.length === 1 && forDay === plan ? dayIn(both[0]) : requested(forDay, dayIn);
  // "What time is evening?" asks what the word means and names no slot. "Evening. What time will he come?" names one.
  // An hour is an answer too: "exact time 5 pm tomorrow".
  const saidSlot =
    both.length === 1 && forSlot === plan
      ? extractSlot(both[0])
      : requested(
          forSlot
            .split(CLAUSE)
            .filter((x) => !WINDOW.test(x) || /\d/.test(x))
            .join('. '),
          extractSlot,
        );
  // "No. Wednesday, same time": the time they did not object to.
  const before = c.pending?.action === 'reattempt' ? c.pending : undefined;
  const slot = saidSlot ?? (day && SAME_TIME.test(s) ? (before?.refused?.slot ?? before?.slot) : undefined);
  // "I come home only after 9 pm": the reply has to say when our last slot ends.
  if (slot === 'evening' && namesALateHour(plan)) beside = 'window';
  // "I don't want it today" is about the day, not about the order. "How do I return it if it does not fit?" is about the
  // seller's rules, but "I don't want it. How do I return it?" still refuses.
  // "Nahi chahiye, cash hi dunga", after "shall we switch it to online payment?": what they do not want is the switch.
  const order = c.pending?.action === 'prepaid' && CASH.test(willing.replace(NO_CASH, ' ')) ? willing.replace(NOT_THE_SWITCH, ' ') : willing;
  // "My son refused it, but I want it", "no no, I do want to keep it": a word of refusal, and the opposite of one.
  const keeps = KEEPS_IT.test(s) || NOT_NOW.test(s) || WANTED_AFTER_ALL.test(s);
  const refuse =
    !keeps &&
    (REFUSAL.test(dropNegatedSlots(dropNegatedDays(strip(RETURN_RULES, withoutNotes(order))))) || RETURNS_IT.test(order)) &&
    !REFUSAL_NEGATED.test(wishes) &&
    !doNotReturn(wishes);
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
    (Boolean(day) &&
      (plan.split(CLAUSE).some((x) => extractDay(x, c.now) && MAKE_IT.test(x)) || notesIn(s).includes('receiver') || topic === 'receiver')) ||
    words.length <= (/[?？]\s*$/.test(s) ? 2 : 3);
  // "Will it rain this evening?" names a time and asks for no delivery.
  const elsewhere = OTHER_NEWS.test(s) && !DELIVERY.test(s) && !BRING.test(s);
  const reschedule = !elsewhere && (Boolean(slot) || anySlot || (Boolean(day) && dayIsAnswer));
  if (startsWithNo(text) || (c.pending?.action === 'prepaid' && !prepaid && (notOnline || LEAVE_IT.test(s) || CASH.test(s.replace(NO_CASH, ' ')))))
    instead = true;
  const bare = s.replace(/[.!,।\s]+/g, ' ').trim();

  // "Mil gaya parcel, kal", "it came yesterday. Will I get one more for free?": a parcel that has come is not brought, sent back or
  // paid for again, whatever else the message says. A person looks.
  if (topic === 'received' && !abuse) return make('talk', true, { topic }, true);
  // "My UPI PIN is 1234": no pincode and no wish to pay now. Nothing in it is read, and no model sees it.
  if (topic === 'secret' && !abuse) return make('talk', true, { topic }, true);

  // "Ok Thursday, but not in the morning", "theek hai, par kal nahi": one half of the time goes, the other half stays.
  const open = c.pending?.action === 'reattempt' ? c.pending : undefined;
  if (open && !refuse && !prepaid && !promise && !abuse && !anySlot && !['not_attempted', 'missed', 'complaint'].includes(topic!)) {
    const not = {
      day: !day && topic !== 'doubt' && startsWithYes(text) && Boolean(open.date) && ruledOutDays(text, c.now, open.date).includes(open.date!),
      slots: slot ? [] : slotsOut,
    };
    if (not.day || (not.slots.length && (!open.slot || not.slots.includes(open.slot)))) return make('reschedule', true, { day, slot, not });
  }

  // "Yes, but the address is changed": the time stands, and it may not be booked to the old address.
  const news = c.pending?.action !== 'address' && !asks && !abuse && ADDRESS_NEWS.test(s);
  // "What is the address of your warehouse?" asks for our place.
  if (OUR_ADDRESS.test(s) && !abuse && !day && !slot && !/\d/.test(s)) return make('talk', true, { topic: 'pickup' }, true);
  if (MAP_LINK.test(s) && topic !== 'rider' && topic !== 'status' && !day && !slot && !/\d/.test(s) && !abuse)
    return make('talk', true, { topic: 'location' }, true);

  // 2. We echoed an outcome and asked "is that correct?". A clear yes is the only thing that leads to a write.
  if (echoed && !promise && !abuse && !news) {
    const sameTime =
      echoed.action !== 'reattempt' || ((!day || resolveDay(day, c.now) === echoed.date) && (!slot || slot === echoed.slot) && !anySlot);
    // "Tomorrow morning is fine" says the read-back once more. So does "tomorrow morning" but not "tomorrow".
    const restated = echoed.action === 'reattempt' && Boolean(day && slot);
    // "Hmm, not sure, let me check with my wife": what we read back waits for them.
    if (NOT_YET.test(s) && !prepaid && !refuse && !reschedule) return make('talk', true, { topic: 'later' }, true);
    // "Paytm ok?", after "shall we switch it to online payment?": how they can pay is a question, and no yes.
    if (echoed.action === 'prepaid' && prepaid && !topic && /[?？]\s*$/.test(s) && !day && !slot && words.length <= 5)
      return make('talk', true, { topic: 'link' }, true);
    // "Not both, only online", "only the delivery, I will pay cash": one of the two that we read back goes.
    if (echoed.action === 'prepaid' && echoed.also && !asks && !day && !slot) {
      if (ONLY_THE_SWITCH.test(s) && !ONLY_THE_VISIT.test(s)) return make('prepaid', true, { instead: true });
      if (ONLY_THE_VISIT.test(s) && !ONLY_THE_SWITCH.test(s) && echoed.also.date)
        return make('reschedule', true, { instead: true, day: { kind: 'date', iso: echoed.also.date }, slot: echoed.also.slot });
    }
    // "Yes, both", "haan dono kar do": we asked about two things in one question.
    const all = 'also' in echoed && echoed.also && !hasNo(s) ? text.replace(BOTH, ' ') : text;
    const plain =
      echoed.action === 'reattempt' || echoed.action === 'address' ? withoutDayAndSlot(all).replace(/^[\s.,!]*(?=(?:is|will|was)\b)/i, 'it ') : all;
    // "Paytm ok?", after "shall we switch it to the payment link?": they ask which apps work. That is no yes.
    if (echoed.action === 'prepaid' && asks && topic === 'apps') return make('talk', true, { topic }, true);
    // "Yes, UPI at the door", after "shall we switch it to the payment link?": that is another way to pay. It is explained, and asked again.
    if (echoed.action === 'prepaid' && !asks && startsWithYes(text) && topicOf(s) === 'door_pay')
      return make('talk', true, { topic: 'door_pay' }, true);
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
        ? yesAnd(text, echoed, restated)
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
      if (rest !== text && !PREPAID.test(rest) && !isMild(rest) && (isYes(withoutDayAndSlot(rest), echoed) || yesAnd(rest, echoed, restated)?.ok))
        return make('yes', true, { pay: true, ...(echoed.action === 'address' ? { day, slot } : {}) });
    }
    if (and) yesHeard = true;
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
    if (nothingNew && startsWithNo(text) && !dropsAddress(text, 'nothing')) return make('no', true);
    // "Online nahi karna", "cash hi dunga", after "shall we switch it to online payment?"
    if (echoed.action === 'prepaid' && !prepaid && !reschedule && !isQuestion && ((!refuse && (notOnline || CASH.test(s))) || NOT_THAT.test(bare)))
      return make('no', true);
    // After "shall we return it?" only a no that stands alone counts, because "nahi chahiye" agrees with the return.
    if (echoed.action === 'rto' && isNo(text.split(CLAUSE)[0] ?? '') && !reschedule && !prepaid && !refuse) return make('no', true); // "no, send it back" is read back again
    if (echoed.action === 'rto' && (keeps || doNotReturn(s) || REFUSAL_NEGATED.test(s)) && !reschedule && !prepaid) return make('no', true);
    // "Yes deliver", "haan le aao": the parcel, please.
    if (echoed.action === 'rto' && yesHeard && BRINGS.test(s) && !NOT_THERE.test(s) && !refuse && !prepaid && !reschedule) return make('no', true);
    // "Haan bhej do", after "wapas bhej dein?", may mean either. "Yes I want it" does not.
    const wantsIt = yesHeard
      ? WANTS_IT.test(s) && /\b(?:want|need|keep|chahiye|venum|vendum)\b|चाहिए|வேணும்|வேண்டும்/iu.test(s)
      : WANTS_IT.test(s) || BRING_IT.test(bare);
    if (echoed.action === 'rto' && wantsIt && !refuse && !reschedule && !prepaid) return make('no', true);
  }

  // 3. We asked for one address part and this is the answer to that question.
  const known = c.pending?.action === 'address' ? c.pending : undefined;
  const awaiting = known?.awaiting;
  const line = known?.line1;
  // "Makan no 27", then "gali no 4 subhash colony": pieces of one house line. After "we moved" a new line begins.
  // So does "full address: Plot 9, Lane 4, ...", and a line with a door, a landmark and a pincode in one message.
  const give = (a: ParsedAddress): RuleResult => {
    const several = a.line1 && (a.line1.includes(',') || a.line1.split(' ').length > 4);
    const all = a.line1 && a.landmark && (a.pincode || a.pincodeCandidate);
    const whole = a.moved || (WHOLE_ADDRESS.test(s) && (several || all)) || (several && all && (known?.landmark || hasDoor(a.line1!)));
    // "Kothrud" for "which landmark?", and then "near Vanaz metro": the first was the area.
    if (line && known?.lone && a.landmark && !a.line1 && !whole && !INSTEAD.test(s) && !hasNo(text))
      return make('address', true, { address: { ...a, line1: joinLines(line, known.landmark!) } }, true);
    return make('address', true, { address: line && a.line1 && !whole ? { ...a, line1: joinLines(line, a.line1) } : a }, true);
  };
  const aboutAddress = c.reason === 'ADDRESS_ISSUE' || Boolean(known) || news;
  // "Don't change the address", "address wahi hai": what we had collected goes, the day they named stays, and only the day is open.
  // "முகவரி மாத்த வேண்டாம்" has the word of a refusal in it, so that is looked for in what else they say.
  const given = Boolean(line || known?.landmark || known?.pincode);
  // After a read-back "the address is the same" may mean the one we read. Where the address was never the problem it means the order's.
  const readBack = echoed?.action === 'address' && (c.reason === 'ADDRESS_ISSUE' || startsWithYes(text));
  const leave = promise || abuse ? undefined : dropsAddress(text, readBack ? 'read back' : given ? 'a part' : 'nothing');
  // While we ask for an address, "रहने दो, पता वही ठीक है" lets go of the change and not of the parcel.
  const besides = (known ? leave?.rest.replace(LET_IT_BE, ' ') : leave?.rest) ?? '';
  const drops = leave && !(refuse && REFUSAL.test(besides.toLowerCase())) ? leave.what : undefined;
  if (drops === 'none' && c.reason === 'ADDRESS_ISSUE') return make('address', true, { address: {}, instead: true }, true);
  /** Back to what was open: the time they named now or before, or the question for it. */
  const orderStands = (): RuleResult => {
    const also = known?.also;
    return make(
      'reschedule',
      true,
      {
        day: day ?? (also?.date ? { kind: 'date', iso: also.date } : undefined),
        slot: slot ?? also?.slot,
        ...(known ? { instead: true as const } : {}),
      },
      true,
    );
  };
  if (drops && prepaid) return make('prepaid', true, { day, slot }, true);
  if (drops) return orderStands();
  // "Its 203 not 302. near nift college", "4th floor missing": one piece changes, and the rest of the address stands.
  const fixed = known && !promise && !abuse && !refuse && !prepaid ? fixAddress(known, text) : undefined;
  if (fixed) return make('address', true, { address: fixed }, true);
  // "There is no landmark here", "kuch nahi hai paas me", and "rest all same" when asked for one: the address goes without.
  if (
    aboutAddress &&
    !promise &&
    !abuse &&
    !refuse &&
    !isQuestion &&
    (NO_LANDMARK.test(text) ||
      (awaiting === 'landmark' && !/\d/.test(s) && (saysNothing(words) || (REST_SAME.test(text) && !parseAddress(text).line1))))
  ) {
    const { line1, landmark, pincode, pincodeCandidate, moved } = addressIn(text);
    return give({
      line1: line1 && (/\d/.test(line1) || isHousePart(line1)) ? line1 : undefined,
      pincode,
      pincodeCandidate,
      moved,
      ...(landmark ? { landmark } : { noLandmark: true }),
    });
  }
  // "House number is wrong": ask for that part, and stop trusting the one on the order.
  const named = /\d/.test(s) ? undefined : PARTS.find(([, re]) => re.test(s))?.[0];
  const wrong = SAYS_WRONG.test(s) || (named !== 'line1' && CHANGE.test(s)) ? named : namedWrong(text);
  if (aboutAddress && wrong && !promise && !abuse && !refuse) {
    const right = text
      .split(CLAUSE)
      .filter((x) => x.trim() && !SAYS_WRONG.test(x) && !CHANGE.test(x) && !hasNo(x))
      .join(', ')
      .trim();
    const value = right.replace(WRITE_THIS, '').trim();
    const given =
      wrong !== 'pincode' &&
      value &&
      !isQuestion &&
      !isNo(value) &&
      !OPENS_WITH_YES.test(value) &&
      (value !== right || namesAPlace(value) || (wrong === 'landmark' && !hasTalk(withoutDayAndSlot(value)) && withoutDayAndSlot(value) === value));
    return make('address', true, { address: given ? { wrong, [wrong]: wrong === 'landmark' ? landmarkFromReply(value) : value } : { wrong } }, true);
  }
  // "Flat 204 hai, 402 nahi", after we read the address back: one number to swap, the rest stands.
  if (echoed?.action === 'address' && !reschedule && !refuse) {
    const fixed = fixOneNumber(echoed.line1 ?? '', text);
    if (fixed) return make('address', true, { address: { line1: fixed } }, true);
  }
  if (awaiting && !abuse) {
    /** "Nr Hiranandani hospital. Can he call me at the gate?": the answer, whatever else they ask beside it. */
    const near = awaiting === 'landmark' && !refuse && !promise ? cuedLandmark(text) : '';
    // "Yes, that is right", said while we still wait for a part: ask for it again, do not store the sentence.
    if (isYes(text, c.pending)) return make('yes', true, {}, true);
    // "Don't know.. maybe say Phoenix Mall" is an answer.
    const guess = awaiting === 'landmark' && !refuse ? landmarkFromReply(onlyPlaces(text)) : '';
    if (
      DONT_KNOW.test(s) &&
      !(namesALandmark(guess) && hasName(guess)) &&
      !A_PINCODE.test(s) &&
      !(awaiting === 'pincode' && parseAddress(text).pincode) &&
      !/\d/.test(parseAddress(text).line1 ?? '')
    ) {
      if (awaiting !== 'landmark' || words.length > 6) return make('unclear', true, {}, true);
      // "I do not know" a landmark: ask once more, then go on without one.
      return make('address', true, { address: known?.wrong?.includes('landmark') ? { noLandmark: true } : { wrong: 'landmark' } }, true);
    }
    // "Ek minute", "who is this?": answered, never stored as the missing part. An apology may open a real answer ("sorry, SBI ATM").
    // A wish for a discount or for a person is no small talk: step 4 has the answer.
    if (
      topic &&
      !near &&
      !['missed', 'upset', 'product'].includes(topic) &&
      !promise &&
      !PERSON.test(s) &&
      !/\d/.test(s) &&
      !LANDMARK_CUE.test(s) &&
      !hasAddressWord(text)
    )
      return make('talk', true, { topic }, true);
    const parts = addressIn(text);
    const pin = parts.pincode ?? parts.pincodeCandidate;
    if (parts.moved && !pin && !parts.line1 && !parts.landmark && !refuse && !prepaid)
      return make('address', true, { address: { moved: true } }, true);
    // "Oops, one 8 extra. 411048": the house line is there already, and this is talk about the pincode.
    if (pin && awaiting === 'pincode' && c.pending?.action === 'address' && c.pending.line1 && !hasAddressWord(text))
      return make('address', true, { address: { ...parts, line1: undefined, landmark: undefined } }, true);
    if (awaiting === 'pincode' && !pin && parts.line1 && !parts.landmark && namesALandmark(parts.line1))
      return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
    // "Flat 302" first, and "Sai Residency, MG Road" while we ask for the landmark or the pincode: the rest of the house line.
    if (
      !pin &&
      line &&
      parts.line1 &&
      !parts.landmark &&
      !isQuestion &&
      !refuse &&
      (GOES_ON.test(s) ||
        (awaiting === 'pincode' ? hasAddressWord(text) && !hasTalk(text) : !PARTS[1][1].test(s) && continuesLine(line, parts.line1)))
    )
      return give(parts);
    // A pincode is a pincode whatever we asked for: "sorry, 201301 hai" corrects it, it is not a landmark.
    if (pin && (awaiting !== 'pincode' || parts.line1 || parts.landmark)) {
      if (awaiting === 'landmark' && !parts.landmark && parts.line1 && !(line && continuesLine(line, parts.line1)))
        return give({ ...parts, line1: undefined, landmark: parts.line1 });
      return give(parts);
    }
    // "The house number is wrong", and then "18": the new number goes into the line they had given.
    if (awaiting === 'line1' && known?.oldLine && /\d/.test(s) && isBare(text))
      return make('address', true, { address: { line1: joinLines(known.oldLine, text) } }, true);
    // "Landmark is Hotel Radiant" is a landmark, also when we asked for the house number.
    if (awaiting === 'line1' && parts.landmark && !isQuestion && !refuse && !reschedule)
      return make('address', true, { address: { ...parts, line1: parts.line1 ?? parseAddress(text).line1 } }, true);
    if (!(awaiting === 'landmark' && MEETING_POINT.test(s)) && hasAddressWord(text) && /\d/.test(text) && (parts.line1 || parts.landmark))
      return give(parts);
    if (awaiting === 'pincode') {
      const cand = extractPincodeCandidate(text);
      if (cand) return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    } else {
      // Place names contain day, slot and payment words: "Shaniwar Wada", "Sharma Online Cafe".
      const cued = Boolean(near) || (awaiting === 'landmark' && LANDMARK_CUE.test(s) && !/[?？]\s*$/.test(s));
      // The "who" (யார்) in the name of a Pillaiyar temple asks nothing.
      const asks =
        promise ||
        refuse ||
        (isQuestion && !/பிள்ளையார்[^?？]*$/.test(s)) ||
        (prepaid && PAYS.test(s)) ||
        (reschedule && (DELIVERY.test(s) || Boolean(day && slot)));
      const part =
        near || awaiting === 'landmark'
          ? near || landmarkFromReply(onlyPlaces(text))
          : (parts.line1 ?? (hasTalk(text) && !/\d/.test(s) ? '' : text.trim().replace(/[.।\s]+$/, '')));
      if (
        part &&
        (cued ||
          (!asks && words.length > 0 && !isNo(text) && !(OPENS_WITH_YES.test(text) && !namesAPlace(text) && hasTalk(text.split(CLAUSE).pop()!))))
      ) {
        const lone = awaiting === 'landmark' && !cued && !namesALandmark(part) && !hasTalk(text);
        return make('address', true, { address: { [awaiting]: part, ...(lone ? { lone } : {}) } }, true);
      }
    }
  }

  // 4. A request for a discount or refund is answered before any outcome is considered.
  if (promise) return make('promise', true);
  if (PERSON.test(s) && !abuse) return make('person', true, topicOf(s) === 'who' ? { topic: 'who' } : {});

  // 5. An address, or a part of one. A house line with a landmark or a pincode is one whatever the words in it.
  const parts = addressIn(text);
  const complete = Boolean(
    parts.line1 && /\d/.test(parts.line1) && (parts.landmark || parts.pincode || parts.pincodeCandidate || hasAddressWord(parts.line1)),
  );
  const onlyPin = c.pending?.action === 'address' && /^\d{6}$/.test(text.replace(/[\s.-]/g, '')); // "302 001", in the middle of an address
  // Where the address was never the problem, "the bell of flat 12 is broken" and "29, 200 people in the hall" are talk. There they
  // have to speak about the address, or send one that a courier could find.
  const findable =
    parts.line1 && (parts.pincode || parts.pincodeCandidate || (parts.landmark && hasPlaceWord(parts.line1)) || canBeFound(parts.line1));
  if (CARE_OF.test(text) && c.reason === 'ADDRESS_ISSUE' && !refuse && !abuse)
    return make('address', true, { address: { ...parts, line1: parts.line1 ?? text.trim() } }, true);
  const meansAddress = aboutAddress || parts.moved || findable || saysAddress(text);
  if (meansAddress && (complete || onlyPin || (looksLikeAddress(text) && !DONT_KNOW.test(s) && !(WAS_AWAY.test(s) && !/\d/.test(s))))) {
    // "I will be at the house after 5 tomorrow" is about the time, not about the house.
    const onlyLine1 = !parts.landmark && !parts.pincode && !parts.pincodeCandidate;
    // "Flat 203, Sai Krupa Apartment, 17th cross. And come tomorrow afternoon" is both: the time goes along.
    const wholeLine = parts.moved || Boolean(parts.line1?.includes(',') && hasDoor(parts.line1) && hasAddressWord(parts.line1));
    if (onlyLine1 && !wholeLine && day && slot) return make('reschedule', true, { day, slot }, true);
    // "60 Feet Road chauraha", after we read the address back: another landmark, not another house.
    if (echoed?.action === 'address' && onlyLine1 && parts.line1 && namesALandmark(parts.line1))
      return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
    if (!onlyLine1 || parts.line1 || (parts.wrong && c.pending?.action === 'address')) return give(parts);
    // Only the word "address". Either it is fine, and what is left to settle is the day, or it is the thing to fix.
    if (!refuse && !prepaid && !abuse && !parts.moved) {
      // "My address is wrong": then the old line is not to be trusted, and the next message is the new one.
      if (SAYS_WRONG.test(s) && !hasNo(s) && !PARTS.some(([, re]) => re.test(s))) return make('address', true, { address: { moved: true } }, true);
      if (FIX_ADDRESS.test(s)) return make('address', true, { address: {} }, true);
      if (ADDRESS_IS_FINE.test(s) && !NEGATIVE.test(s) && !given) return orderStands();
      if (reschedule) return make('reschedule', true, { day, slot, anySlot }, true);
      if (!isQuestion) return make('address', true, { address: {} }, true);
    }
  }

  // 5b. On an address NDR, a bare pincode, landmark or house line is an answer to our opening question.
  if (aboutAddress && !refuse && !(prepaid && PAYS.test(s)) && !(reschedule && (DELIVERY.test(s) || Boolean(day && slot)))) {
    // "A-504" alone is a flat, "Tower D not C" a correction to the line, and "Lakshmi Nagar" after the read-back the rest of it.
    if (
      parts.line1 &&
      !isQuestion &&
      !hasNo(parts.line1.replace(/\bno\b\.?\s*(?=\d)/gi, '')) &&
      (isHousePart(parts.line1) || (line && !hasTalk(text) && continuesLine(line, parts.line1)))
    )
      return give(parts);
    // "It's 12 Palm Avenue, Bandra West", "नंबर 5, लाल बाजार": a number and a name, and nothing else is said.
    if (
      parts.line1 &&
      /\d/.test(parts.line1) &&
      !isQuestion &&
      !hasTalk(text.replace(LEADS_TO_IT, '')) &&
      !hasNo(s.replace(/\bno\b\.?\s*(?=\d)/gi, '')) &&
      !day &&
      !slot &&
      hasName(parts.line1)
    )
      return give(parts);
    if (parts.line1 && (day || slot) && namesABuilding(text)) return give(parts);
    const after = s.split(/\d{6}/)[1] ?? '';
    if (A_PINCODE.test(s) && hasNo(after) && !DONT_KNOW.test(after)) return make('address', true, { address: { wrong: 'pincode' } }, true); // "600042 nahi hai"
    // "600042, I think" is a pincode too: the read-back asks whether it is right.
    if (parts.pincode && parts.landmark && A_PINCODE.test(s)) return give({ landmark: parts.landmark, pincode: parts.pincode });
    if ((/^\D{0,20}\d{3,8}\D{0,10}$/.test(s) && !reschedule) || A_PINCODE.test(s)) {
      const cand = extractPincodeCandidate(text)!;
      return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    }
    if (STARTS_LIKE_LINE1.test(s) && !slot && !isQuestion) return give(parseAddress(text));
    // "No, near HDFC bank", "sorry, near SBI ATM": the word in front does not make it less of a landmark.
    const beside = isQuestion || hasNo(s) || day || slot ? '' : besideUs(text);
    if (beside) return give({ landmark: beside });
    if (LANDMARK_CUE.test(s.replace(/^\W*(?:no|sorry|oops)\s*[,.]+/, ''))) return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
  }

  // 5a. They moved: whatever went wrong before, the new address is what we need.
  if (parts.moved && !refuse && !prepaid && !abuse && (!(day && slot) || goesElsewhere(text)))
    return make('address', true, { address: { moved: true }, ...(goesElsewhere(text) ? { day, slot } : {}) }, true);

  const outcomes = [refuse, prepaid, reschedule].filter(Boolean).length;
  // "Not now, later" and "my wife refused it, I want it" leave one question open: which day.
  if (keeps && outcomes === 0 && !abuse) return make('yes', true);
  // "Not my order, you have the wrong number", "I have paid, cancel it": a person looks. Nobody cancels somebody else's order.
  if (refuse && outcomes === 1 && !abuse && (topic === 'paid' || topic === 'wrong_person')) return make('talk', true, { topic }, true);

  // 5c. A refusal together with something else: the last clear wish decides. Without one it stays unclear, and we ask.
  if (refuse && !abuse && (outcomes > 1 || WANTS_IT.test(s) || MISTAKE.test(s))) {
    const wish = lastWish(wishes, c.now);
    // "Not at home, I want it at the office" is no yes to what we read back. Only isYes decides that.
    if (echoed && (!wish || wish.intent === 'yes')) return make('unclear', true);
    if (wish) return make(wish.intent, wish.intent === 'rto', wish.intent === 'reschedule' ? { day: wish.day ?? day, slot: wish.slot ?? slot } : {});
    if (outcomes === 1 && MISTAKE.test(s) && !ORDERED.test(s)) return make('yes', false);
  }

  // "Can you call me instead?" The agent cannot call, so a person takes over. Beside an address or a time it is a note for the courier.
  // "Why did nobody ring me?" asks for no call: there the words belong to the complaint.
  if (CALL_ME.test(topic === 'not_attempted' || topic === 'rider' ? rest : s) && outcomes === 0 && !abuse && !echoed && !asksForACall(text))
    return make('person', true, topicOf(s) === 'who' ? { topic: 'who' } : {});

  // 5d. Everyday talk, looked for last. A request wins: "kitna dena hai? kal shaam ko aa jao" books the evening.
  // A message with "stop" in it is never small talk: optout.ts decides, or it stays unclear.
  if (more && outcomes === 0 && !abuse) return make('unclear', true, {}, true);
  if (topic && outcomes === 0 && !abuse && !STOP_WORD.test(s)) {
    // After a read-back any no-word besides the phrase itself speaks against it: "no, I am busy tomorrow". Answering the
    // phrase would leave the read-back standing for the next "ok". On a refused order "no, who is this?" answers our question.
    const no =
      topic === 'relative' && !echoed
        ? false
        : echoed
          ? hasNo(rest) || dropNegatedDays(text) !== text
          : isNo(rest) || (c.reason === 'CUSTOMER_REFUSED' && startsWithNo(rest));
    // "Haan chahiye, sorry ghar pe nahi tha": the yes in front is the answer, the rest explains. On an order marked
    // refused, "jhooth hai, mujhe chahiye" answers our question too. Step 7 reads both as a yes.
    const yes = !echoed && WANTS_IT.test(rest) && words.length <= 8 && (startsWithYes(text) || (c.reason === 'CUSTOMER_REFUSED' && !isQuestion));
    // "Sorry was out, come tmw": a request the rules cannot read stands beside the phrase, so the model may look.
    // So may it after a read-back, when a yes stands in front: "yes correct, sorry for the trouble". The rules alone ask again.
    // A doubt beside a yes is plain enough, and the model could only take it for a yes.
    const sure = (echoed && topic === 'doubt') || (!BRING.test(rest) && !hasNo(rest) && !yesHeard && !(echoed && startsWithYes(text)));
    // "Who said I refused?", "do not cancel it": they want the parcel. What is left to settle is the day.
    // "When did I refuse? Your boy never came": the second sentence is the one that needs an answer.
    if (topic === 'keep' && !echoed) return make('yes', true, { topic: topicOf(rest) === 'not_attempted' ? 'not_attempted' : topic });
    if (!no && !yes) return make('talk', sure, { topic }, sure);
  }

  // 6. Anger with no request in it: close politely. Anger with a request: serve the request.
  if (abuse && outcomes === 0) return make('abuse', true);

  // A yes with more than we could read is neither a no nor a request: we say so and ask once more.
  if (yesHeard && !outcomes) return make('unclear', false, { day });

  // 6b. They ruled a day out and named no other: take it as a no to our echo, or ask which day suits.
  // After the booking, "not tomorrow" takes it back: the desk must hear of it.
  if (outcomes === 0 && !day && dropNegatedDays(text) !== text)
    return c.pending || c.state === 'RESOLVED' ? make('no', true) : make('reschedule', true);

  // "Subah to bilkul nahi", "subah office rehta hu": which other time?
  if (outcomes === 0 && !echoed && !abuse && slotsOut.length) return make('reschedule', true);

  // "Online nahi aata, cash dunga": not the way we offered. What is left to settle is the day.
  if (notOnline && outcomes === 0 && !echoed && !aboutAddress && !isQuestion) return make('reschedule', true);

  if (outcomes === 0 && !echoed && !hasNo(s) && !abuse && BEFORE_A_DAY.test(s)) return make('reschedule', true);

  // "Galti se mana kiya tha mere bete ne": so they do want it.
  if (outcomes === 0 && !echoed && !abuse && MISTAKE.test(s) && REFUSED_THEN.test(s)) return make('yes', true);

  // 7. A plain yes or no.
  if (outcomes === 0 && !echoed && isYes(text)) return make('yes', true);
  if (outcomes === 0 && isNo(text)) return make('no', true);
  // "I want it" with no day: a yes to "would you still like it?". It leads to the question, never to a write.
  // "I want it Thursday instead": with a day or a time it is a plan. After a booking a mere yes would pass unheard.
  if (outcomes === 0 && !echoed && !isQuestion && !abuse && WANTS_IT.test(s) && words.length <= 8)
    return day || slot ? make('reschedule', true, { day, slot }) : make('yes', true);

  // "Le aao", "cash", "wapas": the short answers to the short form of our question. Each still leads to a question or a read-back.
  if (outcomes === 0 && !echoed && !aboutAddress) {
    if (BRING_IT.test(bare) || (c.reason === 'COD_NOT_READY' && BY_CASH.test(bare))) return make('reschedule', true);
    if (c.reason === 'CUSTOMER_REFUSED' && SEND_BACK.test(bare)) return make('rto', true);
  }

  // 8. Exactly one outcome signal: take it.
  if (outcomes === 1) {
    if (reschedule) return make('reschedule', true, { day, slot, anySlot });
    if (prepaid) return make('prepaid', true);
    return make('rto', true);
  }

  // 9. Mixed signals. "I don't want it today, come tomorrow" needs a model or a question.
  if (outcomes > 1) {
    if (prepaid && reschedule && !refuse) return make('prepaid', false, { day, slot });
    return make(echoed && hasNo(s) ? 'no' : 'unclear', false, { day, slot });
  }

  // 10. Nothing matched. A leading yes or no is still a weak signal, but after an echo it is no yes: we ask again.
  if (startsWithNo(text)) return make('no', words.length <= 4, { day });
  // Something in the reply spoke against the read-back. Reading the same thing back again would invite a yes to it.
  // "Correct. Please do not make me type this again" is no "no" either: read it back once more.
  // "Mera naam Rahul nahi Rohit hai", "give it to my wife, not my mother": that is about a person, and the address stands.
  const person = echoed?.action === 'address' && (notesIn(s).includes('receiver') || A_NAME.test(s));
  if (echoed && hasNo(s) && !isQuestion && !person && !isYes(text.split(/[.!।]\s/)[0], echoed)) return make('no', false, { day });
  if (startsWithYes(text)) return echoed ? make('unclear', false, { day }) : make('yes', words.length <= 4, { day });
  // A question with no delivery content is off-topic: steer back instead of saying "I did not understand".
  return make(isQuestion ? 'off_topic' : 'unclear', false, { day });
}
