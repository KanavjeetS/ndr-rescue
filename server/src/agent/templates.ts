// Every sentence the agent can say to a customer, in four languages.
// The agent never sends model-written text. That is how "never promise a refund or a discount"
// is guaranteed: no template contains such a promise, and tests/flows.test.ts checks it.
//
// Hindi and Tamil are written in their own scripts. Hinglish is Hindi in Latin letters.
import type { Lang, Slot } from '../types.ts';
import { daysBetween, istToday, weekdayOf } from '../nlu/dates.ts';
import { ANSWERS } from './answers.ts';

type P = Record<string, string | number | undefined>;
export type Tpl = Record<Lang, (p: P) => string>;

const SLOT_WORD: Record<Lang, Record<Slot, string>> = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};
const WEEKDAY: Record<Lang, string[]> = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hinglish: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hi: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'],
  ta: ['ஞாயிறு', 'திங்கள்', 'செவ்வாய்', 'புதன்', 'வியாழன்', 'வெள்ளி', 'சனி'],
};
const MONTH: Record<Lang, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hinglish: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  ta: ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'],
};
const RELATIVE: Record<Lang, string[]> = {
  en: ['today', 'tomorrow', 'day after tomorrow'],
  hinglish: ['aaj', 'kal', 'parso'],
  hi: ['आज', 'कल', 'परसों'],
  ta: ['இன்று', 'நாளை', 'நாளை மறுநாள்'],
};

export function slotLabel(lang: Lang, slot: Slot): string {
  return SLOT_WORD[lang][slot];
}

/** "tomorrow (Tuesday, 29 Dec)" in the customer's language. The explicit date removes any doubt. */
export function dateLabel(lang: Lang, iso: string, now: Date): string {
  const [, m, d] = iso.split('-').map(Number);
  const abs = `${WEEKDAY[lang][weekdayOf(iso)]}, ${d} ${MONTH[lang][m - 1]}`;
  const rel = RELATIVE[lang][daysBetween(istToday(now), iso)];
  return rel ? `${rel} (${abs})` : abs;
}

/** Indian digit grouping: 1,299 and 1,25,000. */
export const rupees = (n: number): string => n.toLocaleString('en-IN');

const AGO: Record<Lang, (daysAgo: number, date: string) => string> = {
  en: (n, d) => ['today', 'yesterday'][n] ?? `on ${d}`,
  hinglish: (n, d) => ['aaj', 'kal'][n] ?? `${d} ko`,
  hi: (n, d) => ['आज', 'कल'][n] ?? `${d} को`,
  ta: (n, d) => ['இன்று', 'நேற்று'][n] ?? `${d} அன்று`,
};
/** When our courier was there: "today", "yesterday" or "on 13 Dec". Empty when the TMS gave no usable time. */
export function attemptLabel(lang: Lang, attemptedAt: string, now: Date): string {
  const at = new Date(attemptedAt);
  if (Number.isNaN(at.getTime())) return '';
  const iso = istToday(at);
  const ago = daysBetween(iso, istToday(now));
  if (ago < 0) return '';
  const [, m, d] = iso.split('-').map(Number);
  return AGO[lang](ago, `${d} ${MONTH[lang][m - 1]}`);
}

// ---- the question that puts the conversation back on track, by failure reason ---------

export type QuestionKind = 'when' | 'address' | 'cod' | 'refused';

const QUESTION: Record<QuestionKind, Record<Lang, string>> = {
  when: {
    en: 'Which day should we deliver, and when: morning, afternoon or evening?',
    hinglish: 'Hum kis din aur kis time delivery karein? (subah / dopahar / shaam)',
    hi: 'हम किस दिन और किस समय डिलीवरी करें? (सुबह / दोपहर / शाम)',
    ta: 'எந்த நாள், எந்த நேரத்தில் டெலிவரி செய்யலாம்? (காலை / மதியம் / மாலை)',
  },
  address: {
    en: 'Please send your full address: house or flat number, street, a nearby landmark and the 6-digit pincode.',
    hinglish: 'Please apna poora address bhejiye: house ya flat number, street, paas ka koi landmark aur 6 digit pincode.',
    hi: 'कृपया पूरा पता भेजिए: मकान या फ़्लैट नंबर, गली, पास का कोई लैंडमार्क और 6 अंकों का पिनकोड।',
    ta: 'வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்கப் பின்கோடுடன் முழு முகவரியை அனுப்புங்கள்.',
  },
  cod: {
    en: 'Shall we come again (tell me a day and time), or would you like to pay online instead?',
    hinglish: 'Kya hum dobara aayein (din aur time bataiye), ya aap online payment karna chahenge?',
    hi: 'क्या हम दोबारा आएँ (दिन और समय बताइए), या आप ऑनलाइन भुगतान करना चाहेंगे?',
    ta: 'மீண்டும் வரலாமா (நாள் மற்றும் நேரம் சொல்லுங்கள்), அல்லது ஆன்லைனில் பணம் செலுத்த விரும்புகிறீர்களா?',
  },
  refused: {
    en: 'Would you like the order delivered (tell me a day and time), or should we return it?',
    hinglish: 'Kya aapko order chahiye (din aur time bataiye), ya hum ise wapas bhej dein?',
    hi: 'क्या आपको ऑर्डर चाहिए (दिन और समय बताइए), या हम इसे वापस भेज दें?',
    ta: 'ஆர்டர் வேண்டுமா (நாள் மற்றும் நேரம் சொல்லுங்கள்), அல்லது திருப்பி அனுப்பலாமா?',
  },
};

/**
 * The same question in fewer words, for the end of an answer, and in turn: a customer who asks three things in a row
 * does not read one sentence three times.
 */
const NUDGE: Record<QuestionKind, Record<Lang, string[]>> = {
  when: {
    en: ['So, which day and time would suit you?', 'When should we bring it: which day, and morning, afternoon or evening?', 'Just tell me the day and time you prefer.'],
    hinglish: ['Toh bataiye, kaun sa din aur time theek rahega?', 'Hum kab le aayein: kis din, aur subah, dopahar ya shaam?', 'Bas apni pasand ka din aur time bata dijiye.'],
    hi: ['तो बताइए, कौन सा दिन और समय ठीक रहेगा?', 'हम कब ले आएँ: किस दिन, और सुबह, दोपहर या शाम?', 'बस अपनी पसंद का दिन और समय बता दीजिए।'],
    ta: ['சொல்லுங்கள், எந்த நாள், எந்த நேரம் உங்களுக்கு வசதி?', 'எப்போது கொண்டு வரலாம்: எந்த நாள், காலையா, மதியமா, மாலையா?', 'உங்களுக்கு வசதியான நாளையும் நேரத்தையும் சொன்னால் போதும்.'],
  },
  address: {
    en: ['Could you send the full address, with a landmark and the pincode?', 'What is the correct address? House number, street, landmark and pincode, please.', 'Once I have the full address and pincode, our courier can find you.'],
    hinglish: ['Please landmark aur pincode ke saath poora address bhej dijiye.', 'Sahi address kya hai? House number, street, landmark aur pincode likh dijiye.', 'Poora address aur pincode mil jaye toh courier aap tak pahunch payega.'],
    hi: ['कृपया लैंडमार्क और पिनकोड के साथ पूरा पता भेज दीजिए।', 'सही पता क्या है? मकान नंबर, गली, लैंडमार्क और पिनकोड लिख दीजिए।', 'पूरा पता और पिनकोड मिल जाए तो कूरियर आप तक पहुँच पाएगा।'],
    ta: ['அடையாளம் மற்றும் பின்கோடுடன் முழு முகவரியை அனுப்ப முடியுமா?', 'சரியான முகவரி என்ன? வீட்டு எண், தெரு, அடையாளம், பின்கோடு ஆகியவற்றை எழுதுங்கள்.', 'முழு முகவரியும் பின்கோடும் கிடைத்தால் கூரியர் உங்களிடம் வந்து சேர முடியும்.'],
  },
  cod: {
    en: ['Shall we come again, or would you prefer to pay online?', 'What works better for you: cash on another day, or online payment?', 'Tell me a day and time for cash, or say "online".'],
    hinglish: ['Hum dobara aayein, ya aap online pay karna chahenge?', 'Aapke liye kya theek rahega: kisi aur din cash, ya online payment?', 'Cash dena ho toh din aur time bataiye, warna "online" likh dijiye.'],
    hi: ['हम दोबारा आएँ, या आप ऑनलाइन भुगतान करना चाहेंगे?', 'आपके लिए क्या ठीक रहेगा: किसी और दिन नकद, या ऑनलाइन भुगतान?', 'नकद देना हो तो दिन और समय बताइए, वरना "ऑनलाइन" लिख दीजिए।'],
    ta: ['மீண்டும் வரலாமா, அல்லது ஆன்லைனில் செலுத்த விரும்புகிறீர்களா?', 'உங்களுக்கு எது வசதி: வேறொரு நாளில் ரொக்கமா, ஆன்லைன் பேமென்ட்டா?', 'ரொக்கம் என்றால் நாளும் நேரமும் சொல்லுங்கள்; இல்லையென்றால் "online" என்று அனுப்புங்கள்.'],
  },
  refused: {
    en: ['Would you like it delivered, or should we return it?', 'Shall we bring it to you, or send it back?', 'If you want it, tell me a day and time. If not, reply CANCEL.'],
    hinglish: ['Aap ise lena chahenge, ya hum ise wapas bhej dein?', 'Toh hum order le aayein, ya wapas bhej dein?', 'Chahiye toh din aur time bataiye; nahi chahiye toh CANCEL likhiye.'],
    hi: ['क्या आप इसे लेना चाहेंगे, या हम इसे वापस भेज दें?', 'तो हम ऑर्डर ले आएँ, या वापस भेज दें?', 'चाहिए तो दिन और समय बताइए; नहीं चाहिए तो CANCEL लिखिए।'],
    ta: ['இதை டெலிவரி செய்யலாமா, அல்லது திருப்பி அனுப்பலாமா?', 'ஆர்டரைக் கொண்டு வரலாமா, அல்லது திருப்பி அனுப்பிவிடலாமா?', 'வேண்டும் என்றால் நாளும் நேரமும் சொல்லுங்கள்; வேண்டாம் என்றால் CANCEL என்று அனுப்புங்கள்.'],
  },
};

export function questionKind(reason: string): QuestionKind {
  if (reason === 'ADDRESS_ISSUE') return 'address';
  if (reason === 'COD_NOT_READY') return 'cod';
  if (reason === 'CUSTOMER_REFUSED') return 'refused';
  return 'when';
}

/** The full question, or, after an answer, the short one that comes next in turn. */
export function questionFor(lang: Lang, reason: string, answersSoFar?: number): string {
  const kind = questionKind(reason);
  return answersSoFar === undefined ? QUESTION[kind][lang] : NUDGE[kind][lang][answersSoFar % NUDGE[kind][lang].length];
}

// ---- openers: one per failure reason and courier remark (eight), plus one for an address problem with no detail ---

const GREET: Record<Lang, (name: string) => string> = {
  en: (n) => (n ? `Hi ${n},` : 'Hello,'),
  hinglish: (n) => (n ? `Hi ${n},` : 'Namaste,'),
  hi: (n) => (n ? `नमस्ते ${n} जी,` : 'नमस्ते,'),
  ta: (n) => (n ? `வணக்கம் ${n},` : 'வணக்கம்,'),
};
const INTRO: Record<Lang, (brand: string) => string> = {
  en: (b) => `this is Dellivery, the delivery partner for your ${b} order.`,
  hinglish: (b) => `yeh message Dellivery ki taraf se hai, aapke ${b} order ki delivery ke baare mein.`,
  hi: (b) => `यह संदेश Dellivery की ओर से है, आपके ${b} ऑर्डर की डिलीवरी के बारे में।`,
  ta: (b) => `இது Dellivery, உங்கள் ${b} ஆர்டரை டெலிவரி செய்யும் நிறுவனம்.`,
};
const STOP_HINT: Record<Lang, string> = {
  en: 'Reply STOP to stop these messages.',
  hinglish: 'Yeh messages band karne ke liye STOP likhiye.',
  hi: 'ये संदेश बंद करने के लिए STOP लिखिए।',
  ta: 'இந்த செய்திகளை நிறுத்த STOP என்று அனுப்புங்கள்.',
};

export type OpenerKind =
  | 'not_reachable' | 'future' | 'cod' | 'addr_pincode' | 'addr_house' | 'addr_landmark' | 'addr_general' | 'refused_door' | 'refused_not_ordered';

const OPENER_BODY: Record<OpenerKind, Tpl> = {
  not_reachable: {
    en: (p) => `We came to deliver it ${p.attempt} but could not reach you. ${QUESTION.when.en}`,
    hinglish: (p) => `Hum ${p.attempt} delivery ke liye aaye the, par aapse contact nahi ho paya. ${QUESTION.when.hinglish}`,
    hi: (p) => `हम ${p.attempt} डिलीवरी के लिए आए थे, लेकिन आपसे संपर्क नहीं हो पाया। ${QUESTION.when.hi}`,
    ta: (p) => `${p.attempt} டெலிவரிக்கு வந்தோம், ஆனால் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. ${QUESTION.when.ta}`,
  },
  future: {
    en: () => `You asked our courier to come later. ${QUESTION.when.en}`,
    hinglish: () => `Aapne hamare courier ko baad mein aane ko kaha tha. ${QUESTION.when.hinglish}`,
    hi: () => `आपने हमारे कूरियर को बाद में आने को कहा था। ${QUESTION.when.hi}`,
    ta: () => `பின்னர் வருமாறு எங்கள் கூரியரிடம் கேட்டிருந்தீர்கள். ${QUESTION.when.ta}`,
  },
  cod: {
    en: (p) => `Our courier came ${p.attempt}, but the cash payment of ₹${p.amount} was not ready. ${QUESTION.cod.en}`,
    hinglish: (p) => `Hamara courier ${p.attempt} aaya tha, par ₹${p.amount} cash ready nahi tha. ${QUESTION.cod.hinglish}`,
    hi: (p) => `हमारा कूरियर ${p.attempt} आया था, लेकिन ₹${p.amount} नकद तैयार नहीं था। ${QUESTION.cod.hi}`,
    ta: (p) => `எங்கள் கூரியர் ${p.attempt} வந்தார், ஆனால் ₹${p.amount} பணம் தயாராக இல்லை. ${QUESTION.cod.ta}`,
  },
  addr_pincode: {
    en: () => `We could not deliver because the pincode on your address looks wrong. ${QUESTION.address.en}`,
    hinglish: () => `Delivery nahi ho payi kyunki address ka pincode galat lag raha hai. ${QUESTION.address.hinglish}`,
    hi: () => `डिलीवरी नहीं हो पाई क्योंकि पते का पिनकोड गलत लग रहा है। ${QUESTION.address.hi}`,
    ta: () => `முகவரியிலுள்ள பின்கோடு தவறாகத் தெரிவதால் டெலிவரி செய்ய முடியவில்லை. ${QUESTION.address.ta}`,
  },
  addr_house: {
    en: () => `We could not deliver because the address has no house or flat number. ${QUESTION.address.en}`,
    hinglish: () => `Delivery nahi ho payi kyunki address mein house ya flat number nahi hai. ${QUESTION.address.hinglish}`,
    hi: () => `डिलीवरी नहीं हो पाई क्योंकि पते में मकान या फ़्लैट नंबर नहीं है। ${QUESTION.address.hi}`,
    ta: () => `முகவரியில் வீட்டு எண் இல்லாததால் டெலிவரி செய்ய முடியவில்லை. ${QUESTION.address.ta}`,
  },
  addr_landmark: {
    en: () => `Our courier could not find your address and needs a landmark. ${QUESTION.address.en}`,
    hinglish: () => `Hamare courier ko aapka address nahi mila, ek landmark chahiye. ${QUESTION.address.hinglish}`,
    hi: () => `हमारे कूरियर को आपका पता नहीं मिला, एक लैंडमार्क चाहिए। ${QUESTION.address.hi}`,
    ta: () => `எங்கள் கூரியரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை; ஒரு அடையாளம் தேவை. ${QUESTION.address.ta}`,
  },
  addr_general: {
    en: () => `We could not deliver because of a problem with your address. ${QUESTION.address.en}`,
    hinglish: () => `Address mein dikkat ki wajah se delivery nahi ho payi. ${QUESTION.address.hinglish}`,
    hi: () => `पते में दिक्कत की वजह से डिलीवरी नहीं हो पाई। ${QUESTION.address.hi}`,
    ta: () => `முகவரியில் உள்ள சிக்கலால் டெலிவரி செய்ய முடியவில்லை. ${QUESTION.address.ta}`,
  },
  refused_door: {
    en: () => `The order was not accepted at the door. Would you still like it? If yes, tell me a day and time. If not, reply CANCEL and we will return it.`,
    hinglish: () => `Delivery ke time order accept nahi hua. Kya aapko yeh ab bhi chahiye? Chahiye toh din aur time bataiye; nahi chahiye toh CANCEL likhiye.`,
    hi: () => `डिलीवरी के समय ऑर्डर स्वीकार नहीं किया गया। क्या आपको यह अब भी चाहिए? चाहिए तो दिन और समय बताइए; नहीं चाहिए तो CANCEL लिखिए।`,
    ta: () => `டெலிவரியின் போது ஆர்டர் பெற்றுக்கொள்ளப்படவில்லை. இந்த ஆர்டர் உங்களுக்கு வேண்டுமா? வேண்டும் என்றால் நாள் மற்றும் நேரம் சொல்லுங்கள்; வேண்டாம் என்றால் CANCEL என்று அனுப்புங்கள்.`,
  },
  refused_not_ordered: {
    en: () => `Our courier was told this order was not placed by you. If you would like it, tell me a day and time. If not, reply CANCEL and we will return it.`,
    hinglish: () => `Hamare courier ko bataya gaya ki yeh order aapne nahi kiya. Agar chahiye toh din aur time bataiye; nahi chahiye toh CANCEL likhiye.`,
    hi: () => `हमारे कूरियर को बताया गया कि यह ऑर्डर आपने नहीं किया। अगर चाहिए तो दिन और समय बताइए; नहीं चाहिए तो CANCEL लिखिए।`,
    ta: () => `இந்த ஆர்டரை நீங்கள் செய்யவில்லை என்று எங்கள் கூரியரிடம் தெரிவிக்கப்பட்டது. ஆர்டர் வேண்டும் என்றால் நாள் மற்றும் நேரம் சொல்லுங்கள்; வேண்டாம் என்றால் CANCEL என்று அனுப்புங்கள்.`,
  },
};

export function openerKind(reason: string, remark: string): OpenerKind {
  const r = remark.toLowerCase();
  switch (reason) {
    case 'ADDRESS_ISSUE':
      if (r.includes('pincode')) return 'addr_pincode';
      if (r.includes('house') || r.includes('incomplete')) return 'addr_house';
      if (r.includes('landmark') || r.includes('locate')) return 'addr_landmark';
      return 'addr_general'; // test NDRs from the sandbox carry a remark about something else
    case 'CUSTOMER_REFUSED':
      return r.includes('not ordered') ? 'refused_not_ordered' : 'refused_door';
    case 'COD_NOT_READY':
      return 'cod';
    case 'FUTURE_DELIVERY_REQUESTED':
      return 'future';
    default:
      return 'not_reachable';
  }
}

/** The first message. A formal brand tone drops the first name. */
export function renderOpener(kind: OpenerKind, lang: Lang, p: { name: string; brand: string; amount: number; tone: string; attempt: string }): string {
  const first = p.tone === 'formal' ? '' : p.name.split(/\s+/)[0] ?? '';
  const text = `${GREET[lang](first)} ${INTRO[lang](p.brand)} ${OPENER_BODY[kind][lang]({ amount: rupees(p.amount), attempt: p.attempt })} ${STOP_HINT[lang]}`;
  // Without a time of the attempt the sentence closes up: "came , but" becomes "came, but".
  return text.replace(/\s+([,.])/g, '$1').replace(/\s+/g, ' ').trim();
}

// ---- everything after the opener -------------------------------------------------------

const yn: Record<Lang, string> = { en: '(Yes / No)', hinglish: '(Haan / Nahi)', hi: '(हाँ / नहीं)', ta: '(ஆம் / இல்லை)' };

export const TEMPLATES = {
  ask_day_slot: {
    en: () => QUESTION.when.en,
    hinglish: () => QUESTION.when.hinglish,
    hi: () => QUESTION.when.hi,
    ta: () => QUESTION.when.ta,
  },
  ask_slot: {
    en: (p) => `Got it, ${p.date}. Which time suits you: morning, afternoon or evening?`,
    hinglish: (p) => `Theek hai, ${p.date}. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `ठीक है, ${p.date}। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `சரி, ${p.date}. எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  ask_slot_instead: {
    en: (p) => `We cannot deliver on ${p.asked}. The nearest day is ${p.date}. Which time suits you: morning, afternoon or evening?`,
    hinglish: (p) => `${p.asked} ko delivery nahi ho sakti. Sabse paas ka din ${p.date} hai. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `${p.asked} को डिलीवरी नहीं हो सकती। सबसे नज़दीकी दिन ${p.date} है। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `${p.asked} டெலிவரி செய்ய முடியாது. அருகிலுள்ள நாள் ${p.date}. எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  ask_day: {
    en: (p) => `Got it, ${p.slot}. Which day should we come: today, tomorrow or the day after?`,
    hinglish: (p) => `Theek hai, ${p.slot}. Hum kis din aayein: aaj, kal ya parso?`,
    hi: (p) => `ठीक है, ${p.slot}। हम किस दिन आएँ: आज, कल या परसों?`,
    ta: (p) => `சரி, ${p.slot}. எந்த நாள் வரலாம்: இன்று, நாளை அல்லது நாளை மறுநாள்?`,
  },
  confirm_reattempt: {
    en: (p) => `To confirm: we will deliver ${p.date} in the ${p.slot}. Is that correct? ${yn.en}`,
    hinglish: (p) => `Confirm karne ke liye: hum ${p.date}, ${p.slot} ke time delivery karenge. Kya yeh sahi hai? ${yn.hinglish}`,
    hi: (p) => `पुष्टि के लिए: हम ${p.date}, ${p.slot} के समय डिलीवरी करेंगे। क्या यह सही है? ${yn.hi}`,
    ta: (p) => `உறுதிப்படுத்த: ${p.date}, ${p.slot} டெலிவரி செய்கிறோம். சரியா? ${yn.ta}`,
  },
  // The read-back once more after a question in between, in one line. It still names what a yes will do; the address
  // is long and stands right above.
  recap_reattempt: {
    en: (p) => `So, shall I book it for ${p.date}, ${p.slot}? ${yn.en}`,
    hinglish: (p) => `Toh ${p.date}, ${p.slot} ke liye book kar dein? ${yn.hinglish}`,
    hi: (p) => `तो ${p.date}, ${p.slot} के लिए बुक कर दें? ${yn.hi}`,
    ta: (p) => `அப்படியென்றால் ${p.date}, ${p.slot} என்று பதிவு செய்யட்டுமா? ${yn.ta}`,
  },
  recap_address: {
    en: (p) => (p.date ? `So, shall I save the address above and book the delivery for ${p.date}, ${p.slot}? ${yn.en}` : `And the address I read back to you, is it correct? ${yn.en}`),
    hinglish: (p) => (p.date ? `Toh upar wala address save karke delivery ${p.date}, ${p.slot} ke liye book kar dein? ${yn.hinglish}` : `Aur jo address humne upar likha hai, kya woh sahi hai? ${yn.hinglish}`),
    hi: (p) => (p.date ? `तो ऊपर वाला पता सेव करके डिलीवरी ${p.date}, ${p.slot} के लिए बुक कर दें? ${yn.hi}` : `और जो पता हमने ऊपर लिखा है, क्या वह सही है? ${yn.hi}`),
    ta: (p) => (p.date ? `அப்படியென்றால் மேலே உள்ள முகவரியைச் சேமித்து, டெலிவரியை ${p.date}, ${p.slot} என்று பதிவு செய்யட்டுமா? ${yn.ta}` : `மேலே எழுதியுள்ள முகவரி சரியா? ${yn.ta}`),
  },
  recap_prepaid: {
    en: (p) => `So, shall I switch the ₹${p.amount} to online payment${p.date ? ` and book the delivery for ${p.date}, ${p.slot}` : ''}? ${yn.en}`,
    hinglish: (p) => `Toh ₹${p.amount} ka payment online kar dein${p.date ? ` aur delivery ${p.date}, ${p.slot} ke liye book kar dein` : ''}? ${yn.hinglish}`,
    hi: (p) => `तो ₹${p.amount} का पेमेंट ऑनलाइन कर दें${p.date ? ` और डिलीवरी ${p.date}, ${p.slot} के लिए बुक कर दें` : ''}? ${yn.hi}`,
    ta: (p) => `அப்படியென்றால் ₹${p.amount} தொகையை ஆன்லைன் பேமென்ட்டுக்கு ${p.date ? `மாற்றி, டெலிவரியை ${p.date}, ${p.slot} என்று பதிவு செய்யட்டுமா` : 'மாற்றட்டுமா'}? ${yn.ta}`,
  },
  recap_rto: {
    en: (p) => `So, shall I cancel the delivery and return the order to ${p.brand}? ${yn.en}`,
    hinglish: (p) => `Toh delivery cancel karke order ${p.brand} ko wapas bhej dein? ${yn.hinglish}`,
    hi: (p) => `तो डिलीवरी रद्द करके ऑर्डर ${p.brand} को वापस भेज दें? ${yn.hi}`,
    ta: (p) => `அப்படியென்றால் டெலிவரியை ரத்து செய்து ஆர்டரை ${p.brand}-க்கு திருப்பி அனுப்பட்டுமா? ${yn.ta}`,
  },
  propose_sunday: {
    en: (p) => `We do not deliver on Sundays. I can book ${p.date}, ${p.slot} instead. Shall I confirm it? ${yn.en}`,
    hinglish: (p) => `Sunday ko delivery nahi hoti. Uski jagah hum ${p.date}, ${p.slot} book kar sakte hain. Kya confirm kar dein? ${yn.hinglish}`,
    hi: (p) => `रविवार को डिलीवरी नहीं होती। इसकी जगह हम ${p.date}, ${p.slot} बुक कर सकते हैं। क्या पक्का कर दें? ${yn.hi}`,
    ta: (p) => `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. அதற்கு பதிலாக ${p.date}, ${p.slot} பதிவு செய்யலாம். உறுதி செய்யட்டுமா? ${yn.ta}`,
  },
  propose_too_far: {
    en: (p) => `We can only book up to 3 days ahead. The latest I can book is ${p.date}, ${p.slot}. Shall I confirm it? ${yn.en}`,
    hinglish: (p) => `Hum sirf agle 3 din tak book kar sakte hain. Sabse aage hum ${p.date}, ${p.slot} book kar sakte hain. Kya confirm kar dein? ${yn.hinglish}`,
    hi: (p) => `हम केवल अगले 3 दिन तक बुक कर सकते हैं। सबसे आगे हम ${p.date}, ${p.slot} बुक कर सकते हैं। क्या पक्का कर दें? ${yn.hi}`,
    ta: (p) => `3 நாட்களுக்குள் மட்டுமே பதிவு செய்ய முடியும். கடைசியாக ${p.date}, ${p.slot} பதிவு செய்யலாம். உறுதி செய்யட்டுமா? ${yn.ta}`,
  },
  propose_slot_passed: {
    en: (p) => `That time is no longer available. I can book ${p.date}, ${p.slot} instead. Shall I confirm it? ${yn.en}`,
    hinglish: (p) => `Woh time ab available nahi hai. Uski jagah hum ${p.date}, ${p.slot} book kar sakte hain. Kya confirm kar dein? ${yn.hinglish}`,
    hi: (p) => `वह समय अब उपलब्ध नहीं है। इसकी जगह हम ${p.date}, ${p.slot} बुक कर सकते हैं। क्या पक्का कर दें? ${yn.hi}`,
    ta: (p) => `அந்த நேரம் இப்போது கிடைக்கவில்லை. அதற்கு பதிலாக ${p.date}, ${p.slot} பதிவு செய்யலாம். உறுதி செய்யட்டுமா? ${yn.ta}`,
  },
  done_reattempt: {
    en: (p) => `Done. Your delivery is booked for ${p.date}, ${p.slot}.${p.amount ? ` Please keep ₹${p.amount} ready in cash.` : ''} Please keep your phone reachable. Thank you!`,
    hinglish: (p) => `Ho gaya. Aapki delivery ${p.date}, ${p.slot} ke liye book hai.${p.amount ? ` Please ₹${p.amount} cash ready rakhiye.` : ''} Please apna phone on rakhiye. Dhanyavaad!`,
    hi: (p) => `हो गया। आपकी डिलीवरी ${p.date}, ${p.slot} के लिए बुक है।${p.amount ? ` कृपया ₹${p.amount} नकद तैयार रखें।` : ''} कृपया अपना फ़ोन चालू रखें। धन्यवाद!`,
    ta: (p) => `முடிந்தது. ${p.date}, ${p.slot} உங்கள் ஆர்டரை டெலிவரி செய்யப் பதிவு செய்துள்ளோம்.${p.amount ? ` ₹${p.amount} பணத்தைத் தயாராக வைத்திருங்கள்.` : ''} தயவுசெய்து உங்கள் போனை ஆன் செய்து வைத்திருங்கள். நன்றி!`,
  },
  ask_address: {
    en: () => QUESTION.address.en,
    hinglish: () => QUESTION.address.hinglish,
    hi: () => QUESTION.address.hi,
    ta: () => QUESTION.address.ta,
  },
  ask_line1: {
    en: () => 'Please send your house or flat number and street.',
    hinglish: () => 'Please apna house ya flat number aur street bhejiye.',
    hi: () => 'कृपया अपना मकान या फ़्लैट नंबर और गली भेजिए।',
    ta: () => 'உங்கள் வீட்டு எண் மற்றும் தெரு பெயரை அனுப்புங்கள்.',
  },
  ask_landmark: {
    en: () => 'Please tell me a landmark near your address, for example a shop, temple or school.',
    hinglish: () => 'Please apne address ke paas ka koi landmark bataiye, jaise dukaan, mandir ya school.',
    hi: () => 'कृपया अपने पते के पास का कोई लैंडमार्क बताइए, जैसे दुकान, मंदिर या स्कूल।',
    ta: () => 'உங்கள் முகவரிக்கு அருகிலுள்ள ஒரு அடையாளத்தைச் சொல்லுங்கள், உதாரணமாக கடை, கோவில் அல்லது பள்ளி.',
  },
  ask_pincode: {
    en: () => 'Please send your 6-digit pincode.',
    hinglish: () => 'Please apna 6 digit pincode bhejiye.',
    hi: () => 'कृपया अपना 6 अंकों का पिनकोड भेजिए।',
    ta: () => 'உங்கள் 6 இலக்க பின்கோடை அனுப்புங்கள்.',
  },
  pincode_invalid: {
    en: (p) => `${p.pin} does not look like a valid pincode. A pincode has 6 digits. Please send the correct one.`,
    hinglish: (p) => `${p.pin} sahi pincode nahi lag raha. Pincode 6 digit ka hota hai. Please sahi pincode bhejiye.`,
    hi: (p) => `${p.pin} सही पिनकोड नहीं लग रहा। पिनकोड 6 अंकों का होता है। कृपया सही पिनकोड भेजिए।`,
    ta: (p) => `${p.pin} சரியான பின்கோடு அல்ல. பின்கோடு 6 இலக்கங்கள் கொண்டது. சரியான பின்கோடை அனுப்புங்கள்.`,
  },
  pincode_unserviceable: {
    en: (p) => `Sorry, we do not deliver to pincode ${p.pin} yet. Please check the pincode, or send another address.`,
    hinglish: (p) => `Sorry, pincode ${p.pin} par abhi hamari delivery nahi hai. Please pincode check kijiye ya doosra address bhejiye.`,
    hi: (p) => `क्षमा करें, पिनकोड ${p.pin} पर अभी हमारी डिलीवरी नहीं है। कृपया पिनकोड जाँच लें या दूसरा पता भेजिए।`,
    ta: (p) => `மன்னிக்கவும், பின்கோடு ${p.pin} பகுதிக்கு தற்போது டெலிவரி இல்லை. பின்கோடை சரிபார்க்கவும் அல்லது வேறு முகவரியை அனுப்புங்கள்.`,
  },
  confirm_address: {
    en: (p) => `Just to confirm, your address is: ${p.line1}${p.landmark ? `, landmark ${p.landmark}` : ''}, pincode ${p.pincode}.${p.date ? ` We will deliver there ${p.date}, in the ${p.slot}.` : ''} Is that correct? ${yn.en}`,
    hinglish: (p) => `Ek baar confirm kar lein, aapka address: ${p.line1}${p.landmark ? `, landmark ${p.landmark}` : ''}, pincode ${p.pincode}.${p.date ? ` Delivery wahan ${p.date}, ${p.slot} ke time aayegi.` : ''} Sahi hai? ${yn.hinglish}`,
    hi: (p) => `एक बार पक्का कर लें, आपका पता: ${p.line1}${p.landmark ? `, लैंडमार्क ${p.landmark}` : ''}, पिनकोड ${p.pincode}।${p.date ? ` डिलीवरी वहाँ ${p.date}, ${p.slot} के समय आएगी।` : ''} सही है? ${yn.hi}`,
    ta: (p) => `உறுதிப்படுத்த, உங்கள் முகவரி: ${p.line1}${p.landmark ? `, அடையாளம் ${p.landmark}` : ''}, பின்கோடு ${p.pincode}.${p.date ? ` அங்கே ${p.date}, ${p.slot} டெலிவரி செய்கிறோம்.` : ''} சரியா? ${yn.ta}`,
  },
  done_address: {
    en: () => 'Thank you. Your address is updated, and our courier will use it for the next delivery attempt.',
    hinglish: () => 'Dhanyavaad. Aapka address update ho gaya hai. Agli delivery mein hamara courier isi ka use karega.',
    hi: () => 'धन्यवाद। आपका पता अपडेट हो गया है। अगली डिलीवरी में हमारा कूरियर इसी का उपयोग करेगा।',
    ta: () => 'நன்றி. உங்கள் முகவரி புதுப்பிக்கப்பட்டது. அடுத்த டெலிவரிக்கு எங்கள் கூரியர் இதைப் பயன்படுத்துவார்.',
  },
  confirm_prepaid: {
    en: (p) => `Just to confirm: you will pay ₹${p.amount} online instead of cash. The payment link will come from Dellivery.${p.date ? ` We will deliver ${p.date}, in the ${p.slot}. Shall I set this up?` : ' Shall I switch it?'} ${yn.en}`,
    hinglish: (p) => `Ek baar confirm kar lein: ₹${p.amount} cash ki jagah online dene hain. Payment link Dellivery ki taraf se aayega.${p.date ? ` Delivery ${p.date}, ${p.slot} ke time aayegi. Aisa kar dein?` : ' Online payment par switch kar dein?'} ${yn.hinglish}`,
    hi: (p) => `एक बार पक्का कर लें: ₹${p.amount} कैश की जगह ऑनलाइन देने हैं। पेमेंट का लिंक Dellivery की ओर से आएगा।${p.date ? ` डिलीवरी ${p.date}, ${p.slot} के समय आएगी। ऐसा कर दें?` : ' ऑनलाइन कर दें?'} ${yn.hi}`,
    ta: (p) => `உறுதிப்படுத்த: ₹${p.amount} தொகையை ரொக்கத்திற்குப் பதிலாக ஆன்லைனில் செலுத்துகிறீர்கள். பேமென்ட் லிங்க் Dellivery-யிடமிருந்து வரும்.${p.date ? ` ${p.date}, ${p.slot} டெலிவரி செய்கிறோம். இப்படியே செய்யட்டுமா?` : ' மாற்றட்டுமா?'} ${yn.ta}`,
  },
  done_prepaid: {
    en: () => 'Done. Your order is switched to online payment. The payment link will reach you shortly.',
    hinglish: () => 'Ho gaya. Aapka order online payment par badal diya gaya hai. Payment link jald hi milega.',
    hi: () => 'हो गया। आपका ऑर्डर ऑनलाइन भुगतान पर बदल दिया गया है। भुगतान का लिंक जल्द ही मिलेगा।',
    ta: () => 'முடிந்தது. உங்கள் ஆர்டர் ஆன்லைன் கட்டணத்திற்கு மாற்றப்பட்டது. பணம் செலுத்தும் இணைப்பு விரைவில் வரும்.',
  },
  // After an address or a payment switch: the parcel comes without a day too, but they may name one.
  offer_visit: {
    en: () => 'If a particular day suits you, tell me the day and time and I will book it.',
    hinglish: () => 'Kisi khaas din chahiye toh din aur time bata dijiye, hum book kar denge.',
    hi: () => 'किसी ख़ास दिन चाहिए तो दिन और समय बता दीजिए, हम बुक कर देंगे।',
    ta: () => 'குறிப்பிட்ட ஒரு நாளில் வேண்டும் என்றால் நாளும் நேரமும் சொல்லுங்கள், பதிவு செய்கிறோம்.',
  },
  prepaid_unavailable: {
    en: () => `Sorry, online payment is not available for this order. ${QUESTION.when.en}`,
    hinglish: () => `Sorry, is order ke liye online payment available nahi hai. ${QUESTION.when.hinglish}`,
    hi: () => `क्षमा करें, इस ऑर्डर के लिए ऑनलाइन भुगतान उपलब्ध नहीं है। ${QUESTION.when.hi}`,
    ta: () => `மன்னிக்கவும், இந்த ஆர்டருக்கு ஆன்லைனில் பணம் செலுத்தும் வசதி இல்லை. ${QUESTION.when.ta}`,
  },
  confirm_rto: {
    en: (p) => `Understood. Shall I cancel the delivery and return the order to ${p.brand}? ${yn.en}`,
    hinglish: (p) => `Theek hai. Kya hum delivery cancel karke order ${p.brand} ko wapas bhej dein? ${yn.hinglish}`,
    hi: (p) => `ठीक है। क्या हम डिलीवरी रद्द करके ऑर्डर ${p.brand} को वापस भेज दें? ${yn.hi}`,
    ta: (p) => `புரிந்தது. டெலிவரியை ரத்து செய்து ஆர்டரை ${p.brand}-க்கு திருப்பி அனுப்பட்டுமா? ${yn.ta}`,
  },
  done_rto: {
    en: (p) => `Done. The delivery is cancelled and the order will go back to ${p.brand}. Thank you.`,
    hinglish: (p) => `Ho gaya. Delivery cancel kar di gayi hai aur order ${p.brand} ko wapas jayega. Dhanyavaad.`,
    hi: (p) => `हो गया। डिलीवरी रद्द कर दी गई है और ऑर्डर ${p.brand} को वापस जाएगा। धन्यवाद।`,
    ta: (p) => `முடிந்தது. டெலிவரி ரத்து செய்யப்பட்டது; ஆர்டர் ${p.brand}-க்கு திருப்பி அனுப்பப்படும். நன்றி.`,
  },
  optout_done: {
    en: () => 'You will not receive any more delivery messages from us. Thank you.',
    hinglish: () => 'Ab aapko delivery se jude messages nahi bheje jayenge. Dhanyavaad.',
    hi: () => 'अब आपको डिलीवरी से जुड़े संदेश नहीं भेजे जाएँगे। धन्यवाद।',
    ta: () => 'டெலிவரி தொடர்பான செய்திகள் இனி உங்களுக்கு வராது. நன்றி.',
  },
  close_abuse: {
    en: (p) => `I am sorry for the trouble. I will not message you further. If you need help with this order, our support team is here for you: ${p.contact}.`,
    hinglish: (p) => `Asuvidha ke liye maafi. Hum aapko aage message nahi bhejenge. Is order mein madad chahiye toh hamari support team se sampark karein: ${p.contact}.`,
    hi: (p) => `असुविधा के लिए खेद है। हम आपको आगे संदेश नहीं भेजेंगे। इस ऑर्डर में मदद चाहिए तो हमारी सहायता टीम से संपर्क करें: ${p.contact}।`,
    ta: (p) => `சிரமத்திற்கு மன்னிக்கவும். இனி உங்களுக்கு செய்தி அனுப்ப மாட்டேன். இந்த ஆர்டர் குறித்து உதவி தேவைப்பட்டால் எங்கள் ஆதரவு குழுவை தொடர்பு கொள்ளலாம்: ${p.contact}.`,
  },
  no_promise: {
    en: () => 'Sorry, I am not able to change the price or add anything to this order. I can arrange delivery at a time that suits you, or return the order. Which would you prefer?',
    hinglish: () => 'Sorry, hum is order ka price nahi badal sakte aur na hi ismein kuch jod sakte hain. Hum aapke time ke hisaab se delivery kara sakte hain, ya order wapas bhej sakte hain. Aap kya chahenge?',
    hi: () => 'क्षमा करें, हम इस ऑर्डर की कीमत नहीं बदल सकते और न ही इसमें कुछ जोड़ सकते हैं। हम आपके सुविधाजनक समय पर डिलीवरी करा सकते हैं, या ऑर्डर वापस भेज सकते हैं। आप क्या चाहेंगे?',
    ta: () => 'மன்னிக்கவும், இந்த ஆர்டரின் விலையை மாற்றவோ கூடுதலாக எதையும் வழங்கவோ என்னால் முடியாது. உங்களுக்கு வசதியான நேரத்தில் டெலிவரி செய்யலாம், அல்லது ஆர்டரை திருப்பி அனுப்பலாம். எது வேண்டும்?',
  },
  redirect: {
    en: (p) => `I look after the delivery of your ${p.brand} order, so I cannot help with that here. ${p.question}`,
    hinglish: (p) => `Hum yahan sirf aapke ${p.brand} order ki delivery mein madad kar sakte hain. ${p.question}`,
    hi: (p) => `हम यहाँ केवल आपके ${p.brand} ऑर्डर की डिलीवरी में मदद कर सकते हैं। ${p.question}`,
    ta: (p) => `உங்கள் ${p.brand} ஆர்டர் டெலிவரி குறித்து மட்டுமே இங்கே உதவ முடியும். ${p.question}`,
  },
  clarify: {
    en: (p) => `Sorry, I did not quite get that. ${p.question}`,
    hinglish: (p) => `Sorry, yeh theek se samajh nahi aaya. ${p.question}`,
    hi: (p) => `क्षमा करें, यह ठीक से समझ नहीं आया। ${p.question}`,
    ta: (p) => `மன்னிக்கவும், சரியாகப் புரியவில்லை. ${p.question}`,
  },
  // The second time, in other words, and with the way to a person. The same sentence twice reads like a machine.
  clarify_again: {
    en: (p) => `I am sorry, I am still not sure what you need. ${p.question} You can also reply AGENT to chat with our team.`,
    hinglish: (p) => `Maaf kijiye, abhi bhi samajh nahi aaya ki aapko kya chahiye. ${p.question} Aap AGENT likhkar hamari team se bhi baat kar sakte hain.`,
    hi: (p) => `क्षमा करें, अभी भी समझ नहीं आया कि आपको क्या चाहिए। ${p.question} आप AGENT लिखकर हमारी टीम से भी बात कर सकते हैं।`,
    ta: (p) => `மன்னிக்கவும், உங்களுக்கு என்ன தேவை என்று இன்னும் புரியவில்லை. ${p.question} AGENT என்று அனுப்பி எங்கள் குழுவுடனும் பேசலாம்.`,
  },
  handoff: {
    en: () => 'I will ask a member of our team to help you. They will reply here shortly.',
    hinglish: () => 'Hamari team ke ek member aapki madad karenge. Woh jald hi yahan reply karenge.',
    hi: () => 'हमारी टीम के एक सदस्य आपकी मदद करेंगे। वे जल्द ही यहाँ जवाब देंगे।',
    ta: () => 'எங்கள் குழு உறுப்பினர் ஒருவர் உங்களுக்கு உதவுவார். விரைவில் இங்கே பதிலளிப்பார்.',
  },
  reminder: {
    en: (p) => `A reminder about your ${p.brand} order: we still need your reply to deliver it. ${p.question} ${STOP_HINT.en}`,
    hinglish: (p) => `Aapke ${p.brand} order ke baare mein reminder: delivery ke liye aapka reply chahiye. ${p.question} ${STOP_HINT.hinglish}`,
    hi: (p) => `आपके ${p.brand} ऑर्डर के बारे में याद दिला रहे हैं: डिलीवरी के लिए आपका जवाब चाहिए। ${p.question} ${STOP_HINT.hi}`,
    ta: (p) => `உங்கள் ${p.brand} ஆர்டர் குறித்த நினைவூட்டல்: டெலிவரி செய்ய உங்கள் பதில் தேவை. ${p.question} ${STOP_HINT.ta}`,
  },
  already_resolved: {
    en: () => 'Your request is already recorded. If you need a change, our team will help you here shortly.',
    hinglish: () => 'Aapki request pehle se record hai. Koi change chahiye toh hamari team yahan jald madad karegi.',
    hi: () => 'आपका अनुरोध पहले ही दर्ज है। कोई बदलाव चाहिए तो हमारी टीम यहाँ जल्द मदद करेगी।',
    ta: () => 'உங்கள் கோரிக்கை ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது. மாற்றம் தேவைப்பட்டால் எங்கள் குழு இங்கே விரைவில் உதவும்.',
  },
  write_pending: {
    en: () => 'Thank you, I have noted that. I will confirm here as soon as it is updated in our system.',
    hinglish: () => 'Dhanyavaad, humne note kar liya hai. System mein update hote hi yahan confirm karenge.',
    hi: () => 'धन्यवाद, हमने नोट कर लिया है। सिस्टम में अपडेट होते ही यहाँ पुष्टि करेंगे।',
    ta: () => 'நன்றி, குறித்துக்கொண்டேன். எங்கள் அமைப்பில் புதுப்பிக்கப்பட்டதும் இங்கே உறுதிப்படுத்துகிறேன்.',
  },
  write_failed: {
    en: () => 'Sorry, I could not update that right now. A member of our team will take it from here.',
    hinglish: () => 'Sorry, abhi update nahi ho paya. Hamari team ka member aage madad karega.',
    hi: () => 'क्षमा करें, अभी अपडेट नहीं हो पाया। हमारी टीम का सदस्य आगे मदद करेगा।',
    ta: () => 'மன்னிக்கவும், இப்போது புதுப்பிக்க முடியவில்லை. எங்கள் குழு உறுப்பினர் தொடர்ந்து உதவுவார்.',
  },
  cancelled_pending: {
    en: (p) => `No problem, I have not changed anything. ${p.question}`,
    hinglish: (p) => `Theek hai, humne kuch nahi badla. ${p.question}`,
    hi: (p) => `ठीक है, हमने कुछ नहीं बदला। ${p.question}`,
    ta: (p) => `சரி, எதையும் மாற்றவில்லை. ${p.question}`,
  },
  ...ANSWERS,
  // Read out by the simulated voice call when nobody answers the chat. The keys are handled in http/chat.ts.
  voice_call: {
    en: (p) => `Hello, this is Dellivery about your ${p.brand} order. We could not deliver it. To get it tomorrow evening, press 1. To cancel it, press 2. To talk to our team, press 3.`,
    hinglish: (p) => `Namaste, yeh call Dellivery se aapke ${p.brand} order ke baare mein hai. Hum order deliver nahi kar paaye. Kal shaam ko mangwane ke liye 1 dabaiye. Cancel karne ke liye 2 dabaiye. Hamari team se baat karne ke liye 3 dabaiye.`,
    hi: (p) => `नमस्ते, यह कॉल Dellivery की ओर से आपके ${p.brand} ऑर्डर के बारे में है। हम ऑर्डर पहुँचा नहीं पाए। कल शाम को मँगवाने के लिए 1 दबाइए। रद्द करने के लिए 2 दबाइए। हमारी टीम से बात करने के लिए 3 दबाइए।`,
    ta: (p) => `வணக்கம், உங்கள் ${p.brand} ஆர்டர் பற்றி Dellivery-யிலிருந்து அழைக்கிறோம். ஆர்டரை டெலிவரி செய்ய முடியவில்லை. நாளை மாலை பெற 1 அழுத்துங்கள். ரத்து செய்ய 2 அழுத்துங்கள். எங்கள் குழுவுடன் பேச 3 அழுத்துங்கள்.`,
  },
} satisfies Record<string, Tpl>;

export type TemplateKey = keyof typeof TEMPLATES;

export function render(key: TemplateKey, lang: Lang, params: P = {}): string {
  return TEMPLATES[key][lang](params);
}

/** Used by the lint test: every opener and template, in every language, with dummy values. */
export function allRenderedTemplates(): { key: string; lang: Lang; text: string }[] {
  const langs: Lang[] = ['en', 'hinglish', 'hi', 'ta'];
  const dummy: P = { date: 'D', slot: 'S', pin: '000000', line1: 'L', landmark: 'M', pincode: '000000', amount: 1, brand: 'B', question: 'Q', contact: 'C', item: 'I', awb4: '0000', attempt: 'A' };
  const out: { key: string; lang: Lang; text: string }[] = [];
  for (const lang of langs) {
    for (const key of Object.keys(TEMPLATES) as TemplateKey[]) out.push({ key, lang, text: render(key, lang, dummy) });
    for (const kind of Object.keys(NUDGE) as QuestionKind[]) NUDGE[kind][lang].forEach((text, i) => out.push({ key: `nudge_${kind}_${i}`, lang, text }));
    for (const kind of Object.keys(OPENER_BODY) as OpenerKind[]) {
      out.push({ key: 'opener_' + kind, lang, text: renderOpener(kind, lang, { name: 'N', brand: 'B', amount: 1, tone: 'friendly', attempt: 'A' }) });
    }
  }
  return out;
}
