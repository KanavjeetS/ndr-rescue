// What counts as a yes. This is the gate in front of every TMS write, so it is strict on purpose:
// a yes is a message in which EVERY word is a yes-word, a politeness, or a restatement of the outcome we just echoed.
// After an address is read back, words for the courier are fine too ("yes, please come this time"): they change no part of it.
// "Yes, tomorrow evening" passes. "Ok wait", "yes but not now" and "is that right?" do not, and the agent asks again.
// Asking once more costs one message. A wrong yes sends a courier to a locked door or returns a wanted parcel.
import type { Pending } from '../types.ts';
import { wordsOf } from './tidy.ts';

const list = (s: string) => new Set(s.split(/\s+/));

const YES = list(
  'yes yeah yea yep yup yah ya y k kk correct right confirm confirmed sure ok okay oky okk ohk okey okie alright fine perfect done good great cool nice super absolutely definitely exactly perfectly final works agreed agree proceed ' +
  'haan haa ha han hau hn haanji hanji hnji ji jee sahi theek theekh thik thk tik tikh thike theeke accha acha achha bilkul pakka ekdum ekdam zaroor zarur jaroor jarur manzoor chalega chalegi badhiya badiya barabar barobar ' +
  'aama aamaa aamam aamanga ama seri sari sariya ' +
  'हाँ हां हा हाँजी हांजी जी सही ठीक बिल्कुल बिलकुल अच्छा पक्का ओके ओक ज़रूर जरूर एकदम चलेगा चलेगी बढ़िया मंज़ूर मंजूर बराबर ' +
  'ஆம் ஆமாம் ஆமா ஆம ஆமாங்க ஆமாம்ங்க ஆமாங்கோ சரி சரிங்க சரிதான் சரிதாங்க சரியா சரியானது சரியாக ஓகே ஓகேங்க ஓக்கே ஓக்கேங்க அருமை சூப்பர் நல்லது கண்டிப்பா கண்டிப்பாக கரெக்ட் கரெக்டா கரெக்டு கரெக்ட்ங்க கரெக்டுங்க சரியே சரியான',
);
const POLITE = list(
  'please pls plz thanks thank thx ty you i so much very that thats is are s it its this looks sounds all for me my with go ahead do soon then to the again also ' +
  'sir madam mam maam bro boss dear uncle aunty sirji ' +
  'hai h hain kar kr karo kro kardo krdo karde karein karna krna kijiye dijiye dunga dungi do rahega rahegi yeh ye yahi yehi wahi hi same dhanyavaad dhanyavad shukriya jaldi se phir ' +
  'bhai bhaiya bhaiyya beta didi ' +
  'है हैं हो कर करो करें करिए कीजिए दीजिए दीजिये दो दें दूँगा दूंगा दूँगी दूंगी रहेगा रहेगी यह ये यही वही ही धन्यवाद शुक्रिया प्लीज़ प्लीज जल्दी से फिर ' +
  'भाई भैया बेटा बेटी दीदी सर मैडम साहब ' +
  'நன்றி அது இது அதே தான் தாங்க ப்ளீஸ் அப்படியே செய்யுங்கள் செய்யுங்க பண்ணுங்கள் பண்ணுங்க பண்ணிடுங்க செய்திடுங்க இருக்கு இருக்குங்க இருக்கிறது உள்ளது ரொம்ப மிக்க சீக்கிரம் ' +
  'அண்ணா சார் மேடம் தம்பி அக்கா ஐயா',
);
/** Words that tell the courier when, how or to whom. None of them can say that the address is wrong, or name another one. */
const FOR_THE_COURIER = list(
  'hurry come comes coming send deliver delivered delivery bring reach at earliest quickly fast early really finally kindly in on by of after around any anytime ' +
  'morning afternoon evening night now there mother father wife husband brother sister son daughter parents family someone somebody receive collect take works work fine best better god bless ' +
  'pahucha pahuncha bhej bhejo bhejna bhejiye bhejiyega bhejwa bhijwa aana aao aaiye aaiyega lo lena lijiye lega legi lenge la lao laana laiye dena de milega milegi mil jayega jayegi likha likhi likh liya aap aapne ap ab abhi ' +
  'subah dopahar shaam sham raat pe par ko ka ke tak is iss us baar baje mummy papa biwi pati janab seth sethji saab miya sarkar ' +
  'पहुँचा पहुंचा भेज भेजो भेजना भेजिए भेजिये भेजिएगा भेजें आना आओ आइए आइएगा लो लेना लीजिए लेंगे लेगा लेगी ला लाओ लाना देना मिलेगा मिलेगी लिखा लिखी लिख लिया आप आपने अब अभी ' +
  'सुबह दोपहर शाम रात पर पे को का के तक इस उस बार बजे मम्मी पापा पत्नी पति जनाब सेठ सा साब मालिक भगवान भला आपका ' +
  'அனுப்பு அனுப்புங்க அனுப்புங்கள் அனுப்பவும் அனுப்பிடுங்க வாங்க வாருங்கள் வரவும் வந்துடுங்க வந்திடுங்க வந்து கொடுங்க கொடுங்கள் குடுங்க கொடுத்துடுங்க இந்த தடவை தடவையாவது முறை முறையாவது காலை காலையில மதியம் மாலை மாலையில சாயங்காலம் ' +
  'அம்மா அப்பா மனைவி கணவர் வாங்கிப்பாங்க வாங்கிக்குவாங்க வாங்கிக்கறேன் வாங்கிக்குவேன் இதுதான் இதான் அதுதான் இதுதாங்க எழுதிக்கோங்க ' +
  'dhan dhaan than thaan adhe adhu idhu idhe na anna akka seekiram sikkiram anuppunga anupunga anuppidunga vaanga vandhudunga vanthudunga kudunga irukku iruku romba nandri',
);
/** "Any evening after 6", "ask for Selvam at the security gate", "aa jao". ("Le jao" is not here: that is "take it away".) */
const COURIER_PHRASE = /\b(?:aa|le) ?(?:jao|jana|jaana|jaiye|lega|legi|lenge|lunga|lungi)\b(?<!\ble ?ja\S*)|(?<![\p{L}\p{M}])(?:आ (?:जाओ|जाना|जाइए)|ले (?:लो|लेगा|लेगी|लेंगे|लूँगा|लूंगा|लूँगी|लूंगी))(?![\p{L}\p{M}])|\b(?:after|before|by|around|till)\s+\d{1,2}(?:\s*(?:am|pm))?\b|\b(?:this|on|in) time\b|\b(?:time|samay) (?:pe|par|se)\b|(?:समय|टाइम) (?:पर|पे|से)(?![\p{L}\p{M}])|\b(?:give|hand)(?: it)? to\b|\b(?:and|actually) (?=(?:please|pls|kindly|thanks?|send|deliver|come|reach)\b)|\b(?:i|we|someone|somebody|mother|father|wife|husband|brother|sister|son|daughter|parents|family)(?:'ll| will| can) (?:collect|receive|take|be)\b|\bit (?:should|must|will) (?:come|reach)\b|\b(?:naya|new) (?:wala|one)\b|नया वाला|\b(?:tell|inform) (?:him|them|the \p{L}+)\b|\b\d{1,2}\s*(?:am|pm|baje)\b|\d{1,2}\s*(?:बजे|மணி\S*)|\bask for \p{L}+\s+(?:(?:at|in|near)\s+)?(?:the\s+)?(?:main\s+|security\s+)?(?:gate|reception|security|desk|lobby)\b/giu;
const NO = list('no nope nah naa not nahi nahin nahii nhi galat wrong incorrect illa illai नहीं नही गलत ग़लत இல்லை இல்ல இல்லைங்க தவறு தப்பு');

/** "No problem" and its cousins contain a no-word and mean yes. */
const NO_PROBLEM = /\bno (problem|prob|issues?|worries)\b|\bkoi (baat|dikkat|problem|issue) nahi+n?\b|कोई (बात|दिक्कत|परेशानी) नहीं|பரவாயில்லை|பிரச்சனை இல்லை/gi;

/** "Thanks for your help", "that will do", "yes you can": courtesy that needs words we would not accept on their own. */
const COURTESY = /\bfor (the|your) (help|support)\b|\bthat('?ll| will| would) (do|be (fine|great|good|perfect|ok|okay))\b|\byou can\b|\b(that'?s|yes) the one\b|\bsahi baat\b|सही बात|அதான்|அதுதான்/gi;

/** "Haan ab theek hai", "yes now it is correct": said after a correction. A bare "now" is left alone: "yes, now" asks for something else. */
const RIGHT_NOW =
  /\b(ab|abhi|now)\b(?=\W+(it'?s\s+|it is\s+|is\s+|ye?h?\s+|bilkul\s+)?(theek|thik|sahi|correct|right|fine|perfect|good)\b)|(?<=\b(correct|right|fine|perfect|good|sahi hai|theek hai|thik hai)\W+)(ab|now)\b|(?<![\u0900-\u097F])अब(?=\s+(यह\s+|ये\s+|बिल्कुल\s+|बिलकुल\s+)?(सही|ठीक))|(?<=(सही|ठीक) है\s+)अब|இப்[போ]\S*(?=\s+(சரி|ஓகே|கரெக்ட்))/giu;

/** "Hai na?", "kar do na": a "na" that asks for agreement or adds a please. Any other "na" is a "don't". */
const NA_AS_PLEASE = /(?<=\b(aama|aamaa|seri|hai|hain|haan|ok|theek|thik|sahi|do|dijiye|karo|lo)\s)na(?=\W*$|\s*[,.])|(?<=(है|हैं|हाँ|ठीक|सही|दो|दीजिए|करो)\s)ना(?=\P{L}*$)/giu;
/** Never a yes, whatever the words: "correct the pincode", a question, a choice left open ("aaj ya kal"), a laugh, a greeting. */
const NOT_AN_ANSWER = /[?？]|\bcorrect (?:the|my) (?:pin|address|landmark|house|flat|number|street)(?!.*\b(?:is|hai)\b)|^\W*(is|are|was|will|can|kya|क्या)(?![\p{L}\p{M}])|\S\s+(or|ya|या|அல்லது)\s+\S|^\W*(ha\W*){2,}$|\b(haha|hehe|lol)/iu;
/** "Good morning" is no time slot and no "good". Only at either end of a message: "ghar pe hi rahunga" keeps its "hi". */
const GREETING =
  /^[^\p{L}\p{N}]*((good (morning|afternoon|evening|night|day)|hello|hi|hey|namaste|namaskar|नमस्ते|नमस्कार|வணக்கம்)(?![\p{L}\p{M}])[\s,.!-]*)+|(?<=[,.!?]\s*)(good (morning|afternoon|evening|night|day)|नमस्ते|नमस्कार|வணக்கம்)[^\p{L}\p{N}]*$/giu;
export const withoutGreeting = (text: string): string => text.replace(GREETING, '').trim();
/** "Cancel na karo", "return nahi chahiye", "ரத்து செய்ய வேண்டாம்": they do not want it returned. */
const DO_NOT_RETURN =
  /\b(return|cancel|wapas|lauta\w*)\s+(\w+\s+)?(na|nahi+n?|nhi|mat|not)\b|\b(don'?t|do not|dont|not|never|no|nahi+n?|na|mat)\s+(want\s+|need\s+|to\s+|a\s+|the\s+)*(return|cancel|send it back|take it back|wapas)\b|(वापस|रद्द|कैंसिल|कैंसल|रिटर्न|लौटा\S*)\s+(\S+\s+)?(न|ना|नहीं|नही|मत)(?![\p{L}\p{M}])|(ரத்து|கேன்சல்|திருப்பி|ரிட்டர்ன்)\s*(\S+\s+)?(வேண்டாம்|வேணாம்|\S*ாதீ)/iu;
export const leavesItOpen = (text: string): boolean => NOT_AN_ANSWER.test(text);
export const doNotReturn = (text: string): boolean => DO_NOT_RETURN.test(text);

/** "Call me before coming": a note for the courier. It changes nothing in what we read back, so a yes next to it stays a yes. */
const CALL_FIRST = new RegExp(
  "(?:\\b(?:and|but|just|bas|aur|only)\\s+)?(?:" + [
    "\\b(?:(?:please|pls|kindly)\\s+)?(?:(?:tell|ask)\\s+(?:him|her|them|(?:the\\s+)?(?:courier|driver|rider|delivery\\s+\\w+))\\s+to\\s+)?(?:call|ring|phone)(?:\\s+me)?(?:\\s+once)?\\s+(?:(?:before|when|while|on)\\s+)?(?:(?:he|she|they|you|the\\s+courier)\\s+)?(?:com(?:e|es|ing)|arriv\\w*|reach\\w*|deliver\\w*)\\b",
    "\\b(?:aane|aney|nikalne|pahu[nc]+hne|delivery)\\s+(?:se|ke)\\s+(?:pe?hle|pahle)\\s+(?:ek\\s+)?(?:baar\\s+)?(?:mujhe\\s+)?(?:call|phone|fone)(?:\\s+(?:kar|kr|karke|kariye|karna|karo|lena|dena|do|lo|dijiye|lijiye|dijiyega|lijiyega))*\\b",
    "(?:आने|निकलने|पहु[ँं]चने|डिलीवरी)\\s+(?:से|के)\\s+(?:पहले|पहिले)\\s+(?:एक\\s+)?(?:बार\\s+)?(?:मुझे\\s+)?(?:कॉल|काल|फ़ोन|फोन)(?:\\s+(?:कर|करके|करना|करो|करिए|करें|लेना|देना|दो|लो|दीजिए|लीजिए|दीजिएगा|लीजिएगा))*(?![\\p{L}\\p{M}])",
    "(?:வரும்\\s?போது|வர்றப்போ|வரதுக்கு\\s+முன்னாடி|வர்றதுக்கு\\s+முன்னாடி|வருவதற்கு\\s+முன்\\S*|வரும்\\s?முன்)\\s+(?:ஒரு\\s+)?(?:போன்|ஃபோன்|கால்)\\s+(?:பண்ண|செய்ய)\\S*(?:\\s+சொல்லுங்\\S+)?",
  ].join('|') + ')', 'giu');
export const asksForACall = (text: string): boolean => text.search(CALL_FIRST) >= 0;

/** Words that take a yes back or put it off. The LLM may not turn a message with one of these into a yes either. */
const HOLD =
  /[?？]|\b(wait|hold|but|not|don'?t|dont|no|if|unless|until|maybe|perhaps|later|ask|think|check|first|nahi+n?|nhi|mat|ruko|ruk|rukiye|lekin|magar|baad|pehle|shayad|soch\w*|puch\w*)\b|रुक|लेकिन|मगर|नहीं|मत|बाद|पहले|शायद|सोच|पूछ|இல்ல|வேண்டாம்|ஆனால்|ஆனா|இருங்க|பிறகு|அப்புறம்|முதலில்|யோசி|கேட்(க|டு)/i;

// How customers repeat the echoed outcome after their yes. Only the outcome that was echoed is allowed:
// "yes, return it" confirms a return and nothing else.
const RESTATE: Record<Pending['action'], RegExp> = {
  reattempt:
    /\b(i('ll| will) be (there|home|at home|available|free)|i (do )?(want|need) (it|this)|(re)?deliver(y)?|come|bring|send|drop|book(ing)?|schedule)\b|\b(main )?(ghar (pe|par) (hi )?|available )(rahunga|rahungi|milunga|milungi|hoon|hu|hun|honga|hoga)\b|\b(bhej|bhejo|aa|aao|aana|le aa\w*|la|lao|de|dena|delivery|chahiye)( (do|dena|dijiye|jao|jaiye|jana|jaana|kar|karo|dijiyega))*\b|(डिलीवरी|डिलिवरी|भेज|ले आ|आ|दे)(ना|ओ|इए|कर)?( (दो|देना|दीजिए|जाओ|जाइए|जाना|करो|कर))*(?![\p{L}\p{M}])|(मैं )?घर (पर|पे) (ही )?(रहूँगा|रहूंगा|रहूँगी|रहूंगी|हूँ|हूं|मिलूँगा|मिलूंगा)|चाहिए|(டெலிவரி\s*)?(கொண்டு\s*|வந்து\s*)?(அனுப்பு|வாரு|வா|கொடு|குடு|செய்யு|பண்ணு|தா)ங்(க|கள்)(?![\p{L}\p{M}])|அனுப்பிடுங்க|வந்திடுங்க|(நான் )?வீட்(ல|டில்|டுல) (தான் )?இருப்பேன்|டெலிவரி|வேண்டும்|வேணும்/giu,
  address:
    /\b(the |my |ye |yeh )?(address|addr|pata|pin ?code|landmark|details?|everything|sab ?(kuch)?)\b|\b(update|save|note|likh)( (it|kar|lo|do|lijiye|dijiye))*\b|पता|एड्रेस|अड्रेस|(अपडेट|नोट|लिख|सेव)( (कर|लो|दो|लीजिए|दीजिए))*|पिनकोड|पिन कोड|लैंडमार्क|सब ?(कुछ)?|முகவரி|விலாசம்|அட்ரஸ்|பின்கோடு|எல்லாம்/giu,
  prepaid:
    /\b(i('ll| will| want to| can)? )?pay(ment)?( (it|online|now|by|via|with|using|through|upi|card|link))*\b|\b(send|share|give)( me)?( the| a)?( payment| upi)? link\b|\b(switch|change)( (it|me|to|kar))*\b|\bprepaid\b|\bonline\b|\bupi\b|\bg ?pay\b|\bphone ?pe\b|\bpaytm\b|\b(on|to|in) (whatsapp|sms|this number)\b|\b(link )?(bhej\w*|send|share)( (do|dena|dijiye|kar|it))*( link)?\b|\blink\b|भेज( (दो|दें|दीजिए|दीजिये))?|(पेमेंट|भुगतान|ऑनलाइन|यूपीआई|लिंक|पेटीएम|फ़?ोनपे|गूगल पे|जीपे|पे)( (भेज|कर|से)\S*)?( (दो|दें|दीजिए|दूँगा|दूंगा|दूँगी|दूंगी))*|ऑनलाइन (ही )?(दे|कर|भर) (दूँगा|दूंगा|दूँगी|दूंगी)|(பேமெண்ட்|லிங்க்|ஆன்லைன்\S*|யுபிஐ|ஜிபே|பே)( (அனுப்|பண்|செய்|செலுத்து|கட்ட)\S*)?|அனுப்பு?\S*/giu,
  rto:
    /\b(i )?(want to |would like to )?(return|cancel)(ed|led)?( (it|this|that|the order|the parcel|the delivery|my order|order|kar\w*|pann\w*|ho))*( back)?( to (the )?(brand|seller|shop|company))?\b|\b(the |my |mera )?order (ko )?(?=(cancel|return|wapas|lauta)\b)|\b(take|send) (it|this|the order|the parcel) back( to (the )?(brand|seller|shop|company))?\b|\b(i )?(don'?t|do not|dont|no longer) (want|need)( (it|this|the order|the parcel))?\b|\bwapas( (le|kar|bhej)\w*)?( (jao|jaiye|do|dena|dijiye|jaana))*\b|\bl[ao]+uta\w*( (do|dena|dijiye))*\b|\b(mat|nahi) bhej\w*( (do|na))?\b|\b(order )?nahi+n? chahiye\b|\bmujhe nahi+n? (chahiye|lena)\b|(ऑर्डर )?(वापस|रद्द|कैंसिल|कैंसल|लौटा\S*)( (भेज|ले|कर)\S*)?( (दो|दें|दीजिए|दीजिये|जाओ|जाइए))*|मत भेज\S*|(मुझे )?नहीं चाहिए|(ஆர்டரை? )?(திரு(ப்பி|ம்ப) (அனுப்|எடு)\S*|ரத்து( (செய்|பண்)\S*)?|கேன்சல்( (செய்|பண்)\S*)?|வேண்டாம்|வேணாம்)/giu,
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
  if (NOT_AN_ANSWER.test(text) || (echoed?.action === 'rto' && doNotReturn(text))) return false;
  let s = text.toLowerCase().replace(NO_PROBLEM, ' ok ').replace(NA_AS_PLEASE, ' ').replace(COURTESY, ' ').replace(RIGHT_NOW, ' ');
  if (echoed?.action === 'reattempt' || echoed?.action === 'address') s = s.replace(CALL_FIRST, ' ');
  if (/^[\s\u{1F44D}\u{1F44C}\u{1F64F}\u2705\u2714\uFE0F\u{1F3FB}-\u{1F3FF}]+$/u.test(s) && /[\u{1F44D}\u{1F44C}\u2705\u2714]/u.test(s)) return true;
  if (echoed?.action === 'address') s = s.replace(COURIER_PHRASE, ' ');
  if (echoed) s = s.replace(RESTATE[echoed.action], ' ');
  if (/\d/.test(s)) return false; // "yes 411046" is a correction, not a yes
  const words = wordsOf(s);
  const note = echoed?.action === 'address' ? FOR_THE_COURIER : null;
  return words.length <= (note ? 14 : 8) && words.some((w) => inList(YES, w)) && words.every((w) => inList(YES, w) || POLITE.has(w) || note?.has(w));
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

/** A no-word anywhere: "that is not what I said". */
export function hasNo(text: string): boolean {
  return wordsOf(text.toLowerCase().replace(NO_PROBLEM, ' ')).some((w) => inList(NO, w));
}

export function startsWithYes(text: string): boolean {
  return inList(YES, wordsOf(text)[0] ?? '');
}
export function startsWithNo(text: string): boolean {
  return inList(NO, wordsOf(text)[0] ?? '');
}
