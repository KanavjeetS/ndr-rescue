// What counts as a yes. This is the gate in front of every TMS write, so it is strict on purpose:
// a yes is a message in which EVERY word is a yes-word, a politeness, or a restatement of the outcome we just echoed.
// "Yes, tomorrow evening" passes. "Ok wait", "yes but not now" and "is that right?" do not, and the agent asks again.
// Asking once more costs one message. A wrong yes sends a courier to a locked door or returns a wanted parcel.
import type { Pending } from '../types.ts';
import { wordsOf } from './tidy.ts';

const list = (s: string) => new Set(s.split(/\s+/));

const YES = list(
  'yes yeah yea yep yup ya yaa y k correct right confirm confirmed sure ok okay oky fine perfect done good great absolutely definitely exactly works agreed proceed ' +
  'haan haa ha han hn haanji hanji ji jee sahi theek thik thk tik accha acha bilkul pakka ekdum zaroor done ' +
  'aama aamaa aamanga ama seri sari ' +
  'हाँ हां हा हाँजी हांजी जी सही ठीक बिल्कुल बिलकुल अच्छा पक्का ओके ओक ज़रूर जरूर एकदम ' +
  'ஆம் ஆமாம் ஆமா ஆம ஆமாங்க ஆமாம்ங்க சரி சரிங்க சரிதான் சரிதாங்க ஓகே ஓகேங்க அருமை கண்டிப்பா கண்டிப்பாக',
);
const POLITE = list(
  'please pls plz thanks thank you so much very that thats is s it its this looks sounds all for me with go ahead do book sir madam mam bro then to the again also ' +
  'hai h hain kar karo kardo karde karein karna kijiye dijiye do de bhai bhaiya bhaiyya na yeh ye yahi yehi wahi hi same dhanyavaad dhanyavad shukriya ' +
  'है हैं हो कर करो करें कीजिए दीजिए दो दें भाई भैया यह ये यही वही ही धन्यवाद शुक्रिया प्लीज़ प्लीज ' +
  'நன்றி அது இது அதே தான் தாங்க அண்ணா சார் ப்ளீஸ் அப்படியே செய்யுங்கள் செய்யுங்க பண்ணுங்கள் பண்ணுங்க',
);
const NO = list('no nope nah naa not nahi nahin nahii nhi galat wrong incorrect illa illai नहीं नही गलत ग़लत இல்லை இல்ல இல்லைங்க தவறு தப்பு');

/** "No problem" and its cousins contain a no-word and mean yes. */
const NO_PROBLEM = /\bno (problem|prob|issues?|worries)\b|\bkoi (baat|dikkat|problem|issue) nahi+n?\b|कोई (बात|दिक्कत|परेशानी) नहीं|பரவாயில்லை|பிரச்சனை இல்லை/gi;

/** Words that take a yes back or put it off. The LLM may not turn a message with one of these into a yes either. */
const HOLD =
  /[?？]|\b(wait|hold|but|not|don'?t|dont|no|if|unless|until|maybe|perhaps|later|ask|think|check|first|nahi+n?|nhi|mat|ruko|ruk|rukiye|lekin|magar|baad|pehle|shayad|soch\w*|puch\w*)\b|रुक|लेकिन|मगर|नहीं|मत|बाद|पहले|शायद|सोच|पूछ|இல்ல|வேண்டாம்|ஆனால்|ஆனா|இருங்க|பிறகு|அப்புறம்|முதலில்|யோசி|கேட்(க|டு)/i;

// How customers repeat the echoed outcome after their yes. Only the outcome that was echoed is allowed:
// "yes, return it" confirms a return and nothing else.
const RESTATE: Record<Pending['action'], RegExp> = {
  reattempt:
    /\b(i('ll| will) be (there|home|at home|available|free)|i (do )?(want|need) (it|this)|(re)?deliver(y)?|come|bring|send|drop)\b|\b(main )?ghar (pe|par) (rahunga|rahungi|hoon|hu|hun|honga|hoga)\b|\b(bhej|bhejo|aa|aao|aana|le aa\w*|la|lao|de|dena|delivery|chahiye)( (do|dena|dijiye|jao|jaiye|jana|jaana|kar|karo|dijiyega))*\b|(डिलीवरी|डिलिवरी|भेज|ले आ|आ|दे)(ना|ओ|इए|कर)?( (दो|देना|दीजिए|जाओ|जाइए|जाना|करो|कर))*(?![\p{L}\p{M}])|चाहिए|(டெலிவரி\s*)?(அனுப்பு|வாரு|வா|கொடு|செய்யு|பண்ணு|தா)ங்(க|கள்)(?![\p{L}\p{M}])|டெலிவரி|வேண்டும்|வேணும்/giu,
  address:
    /\b(the |my |ye |yeh )?(address|addr|pata|pin ?code|landmark|details?|everything|sab ?(kuch)?)\b|पता|पिनकोड|पिन कोड|लैंडमार्क|सब ?(कुछ)?|முகவரி|விலாசம்|பின்கோடு|எல்லாம்/giu,
  prepaid:
    /\b(i('ll| will| want to| can)? )?pay(ment)?( (it|online|now|by|via|with|using|through|upi|card|link))*\b|\b(send|share|give)( me)?( the| a)?( payment| upi)? link\b|\bonline\b|\bupi\b|\bg ?pay\b|\bphonepe\b|\bpaytm\b|\b(link )?(bhej\w*|send|share)( (do|dena|dijiye|kar|it))*( link)?\b|\blink\b|भेज( (दो|दें|दीजिए|दीजिये))?|அனுப்ப?ு?ங்(க|கள்)(?![\p{L}\p{M}])|(पेमेंट|भुगतान|ऑनलाइन|यूपीआई|लिंक)( (भेज|कर)\S*)?( (दो|दें|दीजिए|दूँगा|दूंगा|दूँगी|दूंगी))*|(பேமெண்ட்|லிங்க்|ஆன்லைன்\S*|யுபிஐ)( (அனுப்பு|பண்ணு|செய்யு|செலுத்து)\S*)?/giu,
  rto:
    /\b(i )?(want to |would like to )?(return|cancel)(ed|led)?( (it|this|that|the order|the parcel|the delivery|my order|order|kar\w*|ho))*( back)?\b|\b(take|send) (it|this|the order|the parcel) back\b|\b(i )?(don'?t|do not|dont|no longer) (want|need)( (it|this|the order|the parcel))?\b|\bwapas( (le|kar|bhej)\w*)?( (jao|jaiye|do|dena|dijiye|jaana))*\b|\b(order )?nahi+n? chahiye\b|\bmujhe nahi+n? (chahiye|lena)\b|(ऑर्डर )?(वापस|रद्द|कैंसिल|कैंसल)( (भेज|ले|कर)\S*)?( (दो|दें|दीजिए|जाओ|जाइए))*|(मुझे )?नहीं चाहिए|(ஆர்டரை? )?(திருப்பி (அனுப்பு|எடு)\S*|ரத்து( (செய்|பண்ணு)\S*)?|கேன்சல்( (செய்|பண்ணு)\S*)?|வேண்டாம்)/giu,
};

/** All details are there, so the outcome has been (or can be) echoed for a yes. */
export function isComplete(p: Pending | null | undefined): p is Pending {
  if (!p) return false;
  if (p.action === 'reattempt') return Boolean(p.date && p.slot);
  if (p.action === 'address') return Boolean(p.line1 && p.pincode && !p.awaiting);
  return true;
}

/** "Yesss", "okkk", "haaan": long letters are enthusiasm, not new words. */
const plain = (w: string) => w.replace(/(\p{L})\1{2,}/gu, '$1');
const inList = (words: Set<string>, w: string) => words.has(w) || words.has(plain(w)) || words.has(w.replace(/(\p{L})\1$/u, '$1'));

/** A yes with nothing else in it. `echoed` is the outcome the customer was asked to confirm, if any. */
export function isYes(text: string, echoed: Pending | null = null): boolean {
  if (/[?？]/.test(text)) return false;
  let s = text.toLowerCase().replace(NO_PROBLEM, ' ok ');
  if (/^[\s\u{1F44D}\u{1F44C}\u{1F64F}\u2705\u2714\uFE0F\u{1F3FB}-\u{1F3FF}]+$/u.test(s) && /[\u{1F44D}\u{1F44C}\u2705\u2714]/u.test(s)) return true;
  if (echoed) s = s.replace(RESTATE[echoed.action], ' ');
  if (/\d/.test(s)) return false; // "yes 411046" is a correction, not a yes
  const words = wordsOf(s);
  return words.length <= 8 && words.some((w) => inList(YES, w)) && words.every((w) => inList(YES, w) || POLITE.has(w));
}

/** A no with nothing else in it, including "theek nahi hai", "not correct" and "சரி இல்லை". */
export function isNo(text: string): boolean {
  const s = text.toLowerCase().replace(NO_PROBLEM, ' ok ');
  if (/[?？\d]/.test(s) || /\bnot sure\b/.test(s)) return false;
  const words = wordsOf(s);
  return words.length <= 6 && words.some((w) => inList(NO, w)) && words.every((w) => inList(NO, w) || inList(YES, w) || POLITE.has(w));
}

/** The message has a yes-word and nothing that takes it back. Only then may the LLM's "yes" count as one. */
export function couldBeYes(text: string): boolean {
  const s = text.toLowerCase().replace(NO_PROBLEM, ' ok ');
  return !HOLD.test(s) && wordsOf(s).some((w) => inList(YES, w));
}

export function startsWithYes(text: string): boolean {
  return inList(YES, wordsOf(text)[0] ?? '');
}
export function startsWithNo(text: string): boolean {
  return inList(NO, wordsOf(text)[0] ?? '');
}
