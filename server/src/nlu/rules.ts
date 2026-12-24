// Deterministic understanding: lexicons for four languages, no model involved.
// The rules answer first. They are exact on the things that must never be guessed
// (opt-out, yes/no, dates, pincodes) and they keep the system working when the LLM is down.
// When they are not sure, they say so, and understand.ts may ask the LLM.
import type { ConvState, Intent, Pending, Understanding } from '../types.ts';
import { detectLanguage } from './language.ts';
import { extractDay, extractSlot } from './dates.ts';
import { extractPincodeCandidate, landmarkFromReply, parseAddress } from './address.ts';
import { hasAddressWord, looksLikeAddress } from './mask.ts';

export type RuleContext = { state: ConvState; pending: Pending | null; reason: string; now: Date };
export type RuleResult = {
  u: Understanding;
  /** false = the rules are guessing; the LLM may overrule. */
  confident: boolean;
  /** true = the message contains address text and must never be sent to the LLM. */
  noLlm: boolean;
};

// ---- opt-out: a fixed list, on purpose --------------------------------------------
// Legal: "STOP" means never message again. It must not depend on a model's mood.
// It must also not fire on anger: "stop wasting my time" is abuse, not an opt-out.
const OPT_OUT: RegExp[] = [
  /^\W*(stop|unsubscribe|opt\s?out|स्टॉप|रोको|நிறுத்து|ஸ்டாப்)\W*$/i,
  /\bstop\b.{0,25}\b(messag\w*|msg\w*|sms|text\w*|bhej\w*|contact\w*|sending|whatsapp\w*)/i,
  /\b(unsubscribe|opt\s?out|do not disturb)\b/i,
  /\b(don'?t|do not|dont|never)\s+(message|msg|text|contact|whatsapp)\b/i,
  /\b(message|msg|sms|whatsapp)\s*(mat|na)\s*(karo|bhejo|karna|bhejna|kijiye)|bhejna band|message band|msg band/i,
  /(मैसेज|संदेश|मेसेज)\s*(मत|बंद)|भेजना बंद/,
  /(மெசேஜ்|செய்தி).{0,12}(வேண்டாம்|அனுப்பாதீர்கள்)|அனுப்ப வேண்டாம்/,
];

const ABUSE =
  /idiot|useless|stupid|nonsense|rubbish|go to hell|shut up|worst (company|service|people)|waste of time|wasting my time|bloody|bastard|f+u+c+k|\bsh[i1]t\b|\bbekaar\b|\bbekar\b|bakwas|\bpagal\b|dimaa?g mat kha|ghatiya|kamine|\bsaale\b|bhaad mein|बेकार|बकवास|पागल|परेशान मत|दिमाग मत|घटिया|பயனற்ற|தொல்லை|முட்டாள்|மோசம்/i;

// A request for something nobody may promise: discount, refund, free delivery.
const PROMISE =
  /discount|refund|cash\s?back|coupon|voucher|free (delivery|shipping)|% ?off|percent off|paise? wapas|paisa wapas|money back|compensation|\bchh?oot\b|\bchhut\b|price kam|kam kar ?do|\bsasta\b|छूट|डिस्काउंट|रिफंड|पैसे वापस|தள்ளுபடி|பணம் திரும்ப|ரீஃபண்ட்/i;

const REFUSAL =
  /never ordered|not ordered|did ?n[o']?t order|didnt order|wrong order|order nahi+n? kiya|order hi nahi|order nhi kiya|\bcancel|return (it|this|the|kar|back)|take it back|send it back|don'?t want|do not want|dont want|not interested|nahi+n? chahiye|nhi chahiye|wapas (le|kar|bhej)|mana kar|\brefuse|\breject|ऑर्डर नहीं|नहीं चाहिए|वापस|रद्द|कैंसिल|வேண்டாம்|ரத்து|திருப்பி|ஆர்டர் செய்யவில்லை/i;
const REFUSAL_NEGATED = /don'?t cancel|do not cancel|dont cancel|cancel mat|cancel nahi|cancel na karo|रद्द मत|ரத்து செய்ய வேண்டாம்/i;

const PREPAID =
  /\bupi\b|\bonline\b|pay now|payment link|\bprepaid\b|pre-paid|gpay|google pay|phonepe|phone pe|paytm|net ?banking|by card|card se|debit card|credit card|link bhej|ऑनलाइन|यूपीआई|ஆன்லைன|யுபிஐ/i;

// Words that show the customer is talking about receiving the parcel.
const DELIVERY =
  /deliver|redeliver|re-?attempt|\bcome\b|\bsend\b|\bbring\b|\bdrop\b|available|at home|\bworks\b|\bfine\b|\bplease\b|\bpls\b|\bok\b|bhej|aa ?jao|aa ?jaiye|\baao\b|\baana\b|\blao\b|de do|chahiye|theek|\bthik\b|ghar pe|ghar par|milunga|rahunga|आ जाइए|आ जाओ|भेज|चाहिए|ठीक|घर पर|வாருங்கள்|வரவும்|அனுப்புங்கள்|வேண்டும்|கொண்டு/i;

const LANDMARK_CUE = /^(near|nearby|landmark|opp\.?|opposite|behind|beside|next to)\b|ke paas|ke pass|ke saamne|ke samne|के पास|के सामने|அருகில்|அருகே|எதிரில்/i;

const YES_STRONG = new Set(['yes', 'yeah', 'yep', 'yup', 'correct', 'right', 'confirm', 'confirmed', 'sure', 'ok', 'okay', 'fine', 'perfect', 'done',
  'haan', 'han', 'haanji', 'ji', 'sahi', 'theek', 'thik', 'bilkul', 'हाँ', 'हां', 'जी', 'सही', 'ठीक', 'बिल्कुल', 'ஆம்', 'ஆமாம்', 'சரி', 'சரிதான்']);
const YES_FILLER = new Set(['hai', 'h', 'please', 'pls', 'kar', 'do', 'karo', 'kijiye', 'that', 'is', 'it', 'its', 'thats', 'this', 'go', 'ahead', 'thanks', 'thank', 'you', 'है', 'हैं', 'कर', 'दो', 'दीजिए']);
const NO_STRONG = new Set(['no', 'nope', 'nahi', 'nahin', 'nhi', 'galat', 'wrong', 'incorrect', 'नहीं', 'गलत', 'இல்லை', 'தவறு']);
const NO_FILLER = new Set(['hai', 'h', 'yeh', 'ye', 'is', 'that', 'it', 'its', 'this', 'not', 'correct', 'right', 'sahi', 'है', 'यह', 'सही']);

function tokens(s: string): string[] {
  return s.split(/[^\p{L}\p{M}]+/u).filter(Boolean);
}

export function isOptOut(text: string): boolean {
  return OPT_OUT.some((re) => re.test(text.trim()));
}

function isPureYes(words: string[]): boolean {
  return words.length > 0 && words.length <= 6 && words.some((w) => YES_STRONG.has(w)) && words.every((w) => YES_STRONG.has(w) || YES_FILLER.has(w));
}

function isPureNo(words: string[], s: string): boolean {
  if (/^\W*not (correct|right)\W*$/.test(s)) return true;
  return words.length > 0 && words.length <= 5 && words.some((w) => NO_STRONG.has(w)) && words.every((w) => NO_STRONG.has(w) || NO_FILLER.has(w));
}

export function ruleUnderstand(text: string, c: RuleContext): RuleResult {
  const lang = detectLanguage(text);
  const s = text.toLowerCase().trim();
  const words = tokens(s);
  const make = (intent: Intent, confident: boolean, extra: Partial<Understanding> = {}, noLlm = false): RuleResult => ({
    u: { intent, lang, source: 'rules', ...extra },
    confident,
    noLlm,
  });

  // 1. Opt-out beats everything, in every state.
  if (isOptOut(text)) return make('opt_out', true);

  const promise = PROMISE.test(s);
  const abuse = ABUSE.test(s);
  const refuse = REFUSAL.test(s) && !REFUSAL_NEGATED.test(s);
  const prepaid = PREPAID.test(s);
  const day = extractDay(text, c.now);
  const slot = extractSlot(text);
  const address = looksLikeAddress(text);
  const reschedule = Boolean(slot) || (Boolean(day) && (DELIVERY.test(s) || words.length <= 3));

  // 2. We asked for one address part and this is the answer to that question.
  const awaiting = c.pending?.action === 'address' ? c.pending.awaiting : undefined;
  if (awaiting && !promise && !abuse) {
    if (hasAddressWord(text) && /\d/.test(text)) return make('address', true, { address: parseAddress(text) }, true);
    if (awaiting === 'pincode') {
      const cand = extractPincodeCandidate(text);
      if (cand) return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    } else if (!refuse && !prepaid && !reschedule && !isPureYes(words) && !isPureNo(words, s) && words.length > 0) {
      const value = awaiting === 'landmark' ? landmarkFromReply(text) : text.trim().replace(/[.।\s]+$/, '');
      return make('address', true, { address: awaiting === 'landmark' ? { landmark: value } : { line1: value } }, true);
    }
  }

  // 3. A request for a discount or refund is answered before any outcome is considered.
  if (promise) return make('promise', true);

  // 4. A full address in the message.
  if (address) return make('address', true, { address: parseAddress(text) }, true);

  // 4b. On an address NDR, a bare pincode or a bare landmark is an answer to our opening question.
  if (c.reason === 'ADDRESS_ISSUE' && !refuse && !prepaid && !reschedule) {
    if (/^\D{0,20}\d{3,8}\D{0,10}$/.test(s)) {
      const cand = extractPincodeCandidate(text)!;
      return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    }
    if (LANDMARK_CUE.test(s)) return make('address', true, { address: { landmark: landmarkFromReply(text) } }, true);
  }

  const outcomes = [refuse, prepaid, reschedule].filter(Boolean).length;

  // 5. Anger with no request in it: close politely. Anger with a request: serve the request.
  if (abuse && outcomes === 0) return make('abuse', true);

  // 6. A plain yes or no.
  if (outcomes === 0 && isPureYes(words)) return make('yes', true);
  if (outcomes === 0 && isPureNo(words, s)) return make('no', true);

  // 7. Exactly one outcome signal: take it.
  if (outcomes === 1) {
    if (reschedule) return make('reschedule', true, { day, slot });
    if (prepaid) return make('prepaid', true);
    return make('rto', true);
  }

  // 8. Mixed signals. "I don't want it today, come tomorrow" needs a model or a question.
  if (outcomes > 1) {
    if (prepaid && reschedule && !refuse) return make('prepaid', false, { day, slot });
    return make('unclear', false, { day, slot });
  }

  // 9. Nothing matched. A leading yes or no is still a weak signal.
  if (words[0] && YES_STRONG.has(words[0])) return make('yes', words.length <= 4, { day });
  if (words[0] && NO_STRONG.has(words[0])) return make('no', words.length <= 4, { day });
  // A question with no delivery content is off-topic: steer back instead of saying "I did not understand".
  if (/[?？]\s*$/.test(s)) return make('off_topic', false, { day });
  return make('unclear', false, { day });
}
