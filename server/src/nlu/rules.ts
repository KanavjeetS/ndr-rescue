// Deterministic understanding: word lists for four languages, no model involved.
// The rules answer first. They are exact on the things that must never be guessed
// (opt-out, yes/no, dates, pincodes) and they keep the system working when the LLM is down.
// When they are not sure, they say so, and understand.ts may ask the LLM.
import type { ConvState, Intent, ParsedAddress, Pending, Understanding } from '../types.ts';
import { detectLanguage } from './language.ts';
import { dropNegatedDays, extractDay, extractSlot, resolveDay, saysAnyTime, withoutDayAndSlot } from './dates.ts';
import { extractPincodeCandidate, landmarkFromReply, parseAddress } from './address.ts';
import { hasAddressWord, looksLikeAddress, namesAPlace } from './mask.ts';
import { couldBeYes, isComplete, isNo, isYes, startsWithNo, startsWithYes } from './confirm.ts';
import { isOptOut } from './optout.ts';
import { tidy, wordsOf } from './tidy.ts';

export type RuleContext = { state: ConvState; pending: Pending | null; reason: string; now: Date };
export type RuleResult = {
  u: Understanding;
  /** false = the rules are guessing; the LLM may overrule. */
  confident: boolean;
  /** true = the message contains address text and must never be sent to the LLM. */
  noLlm: boolean;
  /** false = the customer was asked to confirm and this is not a clear yes. The LLM may not call it one. */
  yesAllowed: boolean;
};

const ABUSE =
  /idiot|useless|stupid|nonsense|rubbish|go to hell|shut up|worst (company|service|people|delivery|experience)|waste of time|wasting my time|bloody|bastard|f+u+c+k|\bsh[i1]t\b|\bbekaar\b|\bbekar\b|bakwas|\bpagal\b|dimaa?g mat kha|ghatiya|\bthie(f|ves)\b|\bchor\b|\bcheat(s|ers?)\b|\bpathetic\b|fraud (company|log|people)|\bharami|\bkutt[ae]\b|chutiy|madarch|bh?osd|\bgandu\b|kamine|\bsaale\b|bhaad mein|pareshan (mat|na)|बेकार|बकवास|पागल|परेशान मत|दिमाग मत|घटिया|चोर|धोखेबाज|हरामी|साले|பயனற்ற|ஏமாத்து|ஏமாற்று|திருட்டு|தொல்லை|முட்டாள்|மோச/i;

// A request for something nobody may promise: discount, refund, free delivery.
const PROMISE =
  /discount|refund|cash\s?back|coupon|voucher|free (delivery|shipping)|% ?off|percent off|paise? wapas|paisa wapas|money back|compensation|\bchh?oot\b|\bchhut\b|price kam|paise? kam|kam kar ?do|\bsasta\b|\bmuft\b|\bfree (mein|me|of cost)\b|for free|\bwaive|concession|(reduce|lower|less) (the )?(price|amount|cost)|charges? (hata|kam|maaf|mat lo|remove)|मुफ़्त|मुफ्त|फ्री में|कम कर दो|இலவச|விலை.{0,8}குறை|छूट|डिस्काउंट|रिफंड|पैसे वापस|தள்ளுபடி|பணம் திரும்ப|ரீஃபண்ட்/i;

const REFUSAL =
  /never ordered|not ordered|did ?n[o']?t (order|place)|didnt order|not my order|not mine|no longer (need|want|require)|(don'?t|do not|dont) need|already (bought|purchased)|bought (it )?(elsewhere|from)|mera order nahi|maine nahi+n? kiya|kisne order kiya|(zaroorat|jarurat|zarurat) nahi|nahi+n? (mang[wv]?a+ya|kharida)|mang[wv]?a+ya (hi )?nahi|nahi+n? lena|mat bhej|wrong order|order nahi+n? kiya|order hi nahi|order nhi kiya|\bcancel|return (it|this|the|kar|back)|take it back|send it back|don'?t want|do not want|dont want|not interested|nahi+n? chahiye|nhi chahiye|wapas (le|kar|bhej)|mana kar|\brefuse|\breject|\bvendam?\b|order pannala|ऑर्डर नहीं|ऑर्डर ही नहीं|म[ंँ]ग(वा)?ाया (ही )?नहीं|म[ंँ]गवाया (ही )?नहीं|नहीं म[ंँ]ग(वा|ा)या|खरीदा (ही )?नहीं|नहीं लेना|ज़रूरत नहीं|जरूरत नहीं|मत भेज|தேவையில்லை|தேவை இல்லை|வாங்கவே? ?(இல்லை|இல்ல|வில்லை)|வாங்கவில்லை|வாங்கலை?(?![\p{L}\p{M}])|ஆர்டர்.{0,6}(பண்ண|செய்ய)(ல|வில்லை|வே இல்ல)|नहीं चाहिए|वापस|रद्द|कैंसिल|வேண்டாம்|ரத்து|திருப்பி|ஆர்டர் செய்யவில்லை/iu;
const REFUSAL_NEGATED =
  /\b(don'?t|do not|dont|never)\s+(cancel|return|send it back|take it back)|(cancel|return|wapas) (mat|na|nahi)\b|(रद्द|वापस|कैंसिल) (मत|न|ना)(?![\p{L}\p{M}])|(ரத்து செய்ய|திருப்பி (அனுப்ப|எடுக்க)|கேன்சல் (பண்ண|செய்ய)) ?(வேண்டாம்|ாதீ)/iu;

const PREPAID =
  /\bupi\b|\bonline\b|pay now|payment link|\bprepaid\b|pre-paid|gpay|google pay|phonepe|phone pe|paytm|net ?banking|\bbhim\b|(pay|payment) (it )?(with|by|via|using|through) (my |a |the )?(card|phone|bank|upi|wallet)|card payment|advance payment|pay in advance|by card|card se|debit card|credit card|link bhej|ऑनलाइन|यूपीआई|(पेमेंट|भुगतान).{0,6}लिंक|பேமெண்ட்|லிங்க்|ஆன்லைன|யுபிஐ/i;

// Words that show the customer is talking about receiving the parcel.
const DELIVERY =
  /can we|how about|make it|schedule|bhijwa|aaoge|deliver|redeliver|re-?attempt|\bcome\b|\bsend\b|\bbring\b|\bdrop\b|available|\bhome\b|be there|\bfree\b|\bready\b|\bworks\b|\bfine\b|\bplease\b|\bpls\b|\bok\b|bhej|aa ?jao|aa ?jaiye|\baao\b|\baana\b|\blao\b|de do|chahiye|theek|\bthik\b|ghar pe|ghar par|milunga|rahunga|aaiye|aana|vaa?nga\b|kudunga|anuppunga|venum|आ जाइए|आ जाओ|आइए|आना|दे दो|दे देना|भेज|चाहिए|ठीक|घर पर|வாருங்கள்|வாங்க|வரலாம்|தாங்க|கொடுங்க|அனுப்புங்க|வரவும்|அனுப்புங்கள்|வேண்டும்|கொண்டு/i;

/** They want the parcel. After "shall we return it?" this is a no, however it starts: "yes I want it". */
const WANTS_IT = /\b(i )?(do |still )?(want|need|keep|take) (it|this|my (order|parcel))\b|\bi('ll| will) (keep|take|accept)\b|(?<!nahi )(?<!nahin )(?<!nhi )\bchahiye\b|\b(rakh|le) (lunga|lungi|lenge)\b|(?<!नहीं )चाहिए|रख (लूँगा|लूंगा|लूँगी|लूंगी)|வேண்டும்|வேணும்|\bvenum\b/i;
/** Asking to pay, as opposed to a shop called "Sharma Online Cafe". */
const PAYS = /\bpay|\bupi\b|gpay|phonepe|paytm|\blink\b|\bcard\b|payment|भुगतान|पेमेंट|लिंक|यूपीआई|செலுத்து|பேமெண்ட்|லிங்க்|யுபிஐ/i;

const LANDMARK_CUE =
  /^\W*((it'?s|it is|its) )?(near|nearby|landmark|opp\.?|opposite|behind|beside|next to|in front of)\b|\bke (paas|pass|sa+mne|pe*i?ch+h?e|bagal|nazdeek)\b|के (पास|सामने|पीछे|बगल|नज़दीक|नजदीक|करीब)|அருகில்|அருகே|எதிரில்|எதிரே|பின்னால்|பின்புறம்|பக்கத்தில்|பக்கத்துல/i;
/** No answer to the question we asked. Storing it as the landmark would send the courier to "I am not sure". */
const DONT_KNOW =
  /\b(don'?t|do not|dont) know\b|\b(not|no) (sure|idea|clue)\b|\b(pata|malum|maloom) nahi+n?\b|\bnahi+n? (pata|malum|maloom)\b|\bkoi (landmark )?nahi+n?\b|^\W*(none|nothing)( (here|nearby))?\W*$|\bno (such )?landmark\b|(पता|मालूम) नहीं|नहीं (पता|मालूम)|कोई (लैंडमार्क )?नहीं|தெரியாது|தெரியல|எதுவும் இல்லை/i;
/** "The address is right": nothing to fix, so the next thing to settle is the day. */
const ADDRESS_IS_FINE =
  /\b(address|pata)\b\W+(\w+\W+){0,2}?(correct|right|same|fine|ok|okay|sahi|theek|thik)\b|\b(correct|right|same|sahi) (address|pata)\b\W*$|पता\s+(\S+\s+)?(सही|ठीक)|(முகவரி|விலாசம்)\s+(\S+\s+)?சரி/i;
const NEGATIVE = /\b(not|isn'?t|nahi+n?|nhi|no)\b|नहीं|இல்லை|இல்ல/i;
/** The customer asks for a person. */
const PERSON =
  /\b(talk|speak|connect|call) (to|with|me)\b.{0,20}\b(person|human|agent|someone|somebody|representative|executive|manager|customer care)\b|\b(customer care|agent|manager|executive|insaan|kisi) se (baat|connect)|^\W*(human|agent|customer care)\W*$|(कस्टमर केयर|एजेंट|मैनेजर|किसी) से बात|(ஏஜென்ட்|மேனேஜர்|யாரிட)\S* (பேச|பேசணும்)/i;

/** A question that has nothing to do with this parcel, asked without a question mark. */
const QUESTION_WORD = /^(tell me|what|who|when|where|why|how|which|is|are|can|do|does)\b|\b(kaun|kyun|kaise|kahan|kitna)\b|कौन|क्यों|कैसे|कहाँ|யார்|என்ன|எப்படி|ஏன்/i;

/** Words that no address line contains: this is somebody talking about an address. */
const A_SENTENCE = /\b(is|not|isn't|instead|should|wrong|hai|nahi+n?|galat)\b|(है|नहीं|गलत|இல்லை|தவறு)(?![\p{L}\p{M}])/iu;

/** The address parts in a message. A stray "my" or "no" next to a pincode is not a house. */
function addressIn(text: string): ParsedAddress {
  const a = parseAddress(text);
  if (a.line1 && !namesAPlace(a.line1) && !(a.landmark && (a.pincode || a.pincodeCandidate))) delete a.line1;
  if (a.line1 && A_SENTENCE.test(a.line1)) {
    delete a.line1;
    a.line1Unclear = true;
  }
  return a;
}

export function ruleUnderstand(raw: string, c: RuleContext): RuleResult {
  const text = tidy(raw);
  const lang = detectLanguage(text);
  const s = text.toLowerCase().trim();
  const words = wordsOf(s);
  /** The outcome we echoed and asked a yes for, if that is where the chat stands. */
  const echoed = isComplete(c.pending) ? c.pending : null;
  const yesAllowed = !echoed || couldBeYes(text);
  const make = (intent: Intent, confident: boolean, extra: Partial<Understanding> = {}, noLlm = false): RuleResult => ({
    u: { intent, lang, source: 'rules', ...extra },
    confident,
    noLlm,
    yesAllowed,
  });

  // 1. Opt-out beats everything, in every state.
  if (isOptOut(text)) return make('opt_out', true);

  const promise = PROMISE.test(s);
  const abuse = ABUSE.test(s);
  const prepaid = PREPAID.test(s);
  const day = extractDay(text, c.now);
  const slot = extractSlot(text);
  // "I don't want it today" is about the day, not about the order.
  const refuse = REFUSAL.test(dropNegatedDays(s)) && !REFUSAL_NEGATED.test(s);
  // "Any time" answers the slot question only when a day is known.
  const anySlot = !slot && saysAnyTime(text) && (Boolean(day) || (c.pending?.action === 'reattempt' && Boolean(c.pending.date)));
  // While a re-attempt is being agreed, any day is an answer. Otherwise a day alone counts only in a very short
  // message: "kal" is an answer, "will it rain today?" is not.
  const dayIsAnswer = c.pending?.action === 'reattempt' || DELIVERY.test(s) || words.length <= (/[?？]\s*$/.test(s) ? 2 : 3);
  const reschedule = Boolean(slot) || anySlot || (Boolean(day) && dayIsAnswer);
  const isQuestion = /[?？]\s*$/.test(s) || QUESTION_WORD.test(s);

  // 2. We echoed an outcome and asked "is that correct?". A clear yes is the only thing that leads to a write.
  if (echoed && !promise && !abuse) {
    const sameTime = echoed.action !== 'reattempt' ||
      ((!day || resolveDay(day, c.now) === echoed.date) && (!slot || slot === echoed.slot) && !anySlot);
    if (sameTime && isYes(echoed.action === 'reattempt' ? withoutDayAndSlot(text) : text, echoed)) return make('yes', true);
    if (echoed.action === 'rto' && WANTS_IT.test(s) && !refuse && !reschedule && !prepaid) return make('no', true);
  }

  // 3. We asked for one address part and this is the answer to that question.
  const awaiting = c.pending?.action === 'address' ? c.pending.awaiting : undefined;
  if (awaiting && !abuse) {
    if (DONT_KNOW.test(s)) return make('unclear', true, {}, true);
    const parts = addressIn(text);
    const pin = parts.pincode ?? parts.pincodeCandidate;
    // A pincode is a pincode whatever we asked for: "sorry, 201301 hai" corrects it, it is not a landmark.
    if (pin && (awaiting !== 'pincode' || parts.line1 || parts.landmark)) {
      if (awaiting === 'landmark' && !parts.landmark && parts.line1) return make('address', true, { address: { ...parts, line1: undefined, landmark: parts.line1 } }, true);
      return make('address', true, { address: parts }, true);
    }
    if (hasAddressWord(text) && /\d/.test(text) && (parts.line1 || parts.landmark)) return make('address', true, { address: parts }, true);
    if (awaiting === 'pincode') {
      const cand = extractPincodeCandidate(text);
      if (cand) return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    } else {
      // Place names contain day, slot and payment words: "Shaniwar Wada", "Sharma Online Cafe".
      const cued = awaiting === 'landmark' && LANDMARK_CUE.test(s) && !/[?？]\s*$/.test(s);
      const asks = promise || refuse || isQuestion || (prepaid && PAYS.test(s)) || (reschedule && (DELIVERY.test(s) || Boolean(day && slot)));
      if (cued || (!asks && words.length > 0 && !isYes(text) && !isNo(text))) {
        return make('address', true, { address: awaiting === 'landmark' ? { landmark: landmarkFromReply(text) } : { line1: text.trim().replace(/[.।\s]+$/, '') } }, true);
      }
    }
  }

  // 4. A request for a discount or refund is answered before any outcome is considered.
  if (promise) return make('promise', true);
  if (PERSON.test(s) && !abuse) return make('person', true);

  // 5. An address, or a part of one.
  if (looksLikeAddress(text) && !DONT_KNOW.test(s)) {
    const parts = addressIn(text);
    // "I will be at the house after 5 tomorrow" is about the time, not about the house.
    const onlyLine1 = !parts.landmark && !parts.pincode && !parts.pincodeCandidate;
    if (onlyLine1 && day && slot) return make('reschedule', true, { day, slot }, true);
    if (!onlyLine1 || parts.line1 || (parts.line1Unclear && c.pending?.action === 'address')) return make('address', true, { address: parts }, true);
    // Only the word "address". Either it is fine, and what is left to settle is the day, or it is the thing to fix.
    if (!refuse && !prepaid && !abuse) {
      if (reschedule) return make('reschedule', true, { day, slot, anySlot }, true);
      if (ADDRESS_IS_FINE.test(s) && !NEGATIVE.test(s)) return make('reschedule', true, {}, true);
      if (!isQuestion) return make('address', true, { address: {} }, true);
    }
  }

  // 5b. On an address NDR, a bare pincode or a bare landmark is an answer to our opening question.
  if (c.reason === 'ADDRESS_ISSUE' && !refuse && !(prepaid && PAYS.test(s)) && !(reschedule && (DELIVERY.test(s) || Boolean(day && slot)))) {
    if (/^\D{0,20}\d{3,8}\D{0,10}$/.test(s) && !reschedule) {
      const cand = extractPincodeCandidate(text)!;
      return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    }
    if (LANDMARK_CUE.test(s)) return make('address', true, { address: { landmark: landmarkFromReply(text) } }, true);
  }

  const outcomes = [refuse, prepaid, reschedule].filter(Boolean).length;

  // 6. Anger with no request in it: close politely. Anger with a request: serve the request.
  if (abuse && outcomes === 0) return make('abuse', true);

  // 6b. They ruled a day out and named no other: take it as a no to our echo, or ask which day suits.
  if (outcomes === 0 && !day && dropNegatedDays(text) !== text) return c.pending ? make('no', true) : make('reschedule', true);

  // 7. A plain yes or no.
  if (outcomes === 0 && isYes(text)) return make('yes', true);
  if (outcomes === 0 && isNo(text)) return make('no', true);
  // "I want it" with no day: a yes to "would you still like it?". It leads to the question, never to a write.
  if (outcomes === 0 && !echoed && !isQuestion && !abuse && WANTS_IT.test(s) && words.length <= 8) return make('yes', true);

  // 8. Exactly one outcome signal: take it.
  if (outcomes === 1) {
    if (reschedule) return make('reschedule', true, { day, slot, anySlot });
    if (prepaid) return make('prepaid', true);
    return make('rto', true);
  }

  // 9. Mixed signals. "I don't want it today, come tomorrow" needs a model or a question.
  if (outcomes > 1) {
    if (prepaid && reschedule && !refuse) return make('prepaid', false, { day, slot });
    return make('unclear', false, { day, slot });
  }

  // 10. Nothing matched. A leading yes or no is still a weak signal, but after an echo it is no yes: we ask again.
  if (startsWithYes(text)) return echoed ? make('unclear', false, { day }) : make('yes', words.length <= 4, { day });
  if (startsWithNo(text)) return make('no', words.length <= 4, { day });
  // A question with no delivery content is off-topic: steer back instead of saying "I did not understand".
  return make(isQuestion ? 'off_topic' : 'unclear', false, { day });
}
