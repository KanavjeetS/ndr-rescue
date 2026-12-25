// The first message for each reason a delivery failed, and the question that brings a chat back to its point.
import type { Lang } from '../types.ts';
import { rupees, type Tpl } from './labels.ts';

// ---- the question that puts the conversation back on track, by failure reason ---------

export type QuestionKind = 'when' | 'address' | 'cod' | 'refused' | 'refused_desk';

export const ADDRESS: Record<Lang, string> = {
  en: 'Could you send me your full address: house or flat number, street, a landmark nearby and the 6-digit pincode?',
  hinglish: 'Please apna poora address bhej dijiye: house ya flat number, street, paas ka koi landmark aur 6 digit ka pincode.',
  hi: 'कृपया अपना पूरा पता भेज दीजिए: मकान या फ़्लैट नंबर, गली, पास का कोई लैंडमार्क और 6 अंकों का पिनकोड।',
  ta: 'உங்கள் முழு முகவரியை அனுப்புங்கள்: வீட்டு எண், தெரு, அருகிலுள்ள லேண்ட்மார்க், 6 இலக்கப் பின்கோடு.',
};
export const QUESTION: Record<QuestionKind, Record<Lang, string>> = {
  when: {
    en: 'Which day should we come, and would morning, afternoon or evening suit you?',
    hinglish: 'Hum kis din aayein, aur kaun sa time theek rahega: subah, dopahar ya shaam?',
    hi: 'हम किस दिन आएँ, और कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?',
    ta: 'எந்த நாள் வரலாம், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
  },
  address: ADDRESS,
  cod: {
    en: 'Which day and time should we come again? You can also pay online, if you prefer.',
    hinglish: 'Hum dobara kis din aur kis time aayein? Chahein toh online payment bhi ho sakta hai.',
    hi: 'हम दोबारा किस दिन और किस समय आएँ? चाहें तो ऑनलाइन पेमेंट भी हो सकता है।',
    ta: 'மீண்டும் எந்த நாள், எந்த நேரம் வரலாம்? விரும்பினால் ஆன்லைனிலும் பணம் செலுத்தலாம்.',
  },
  // A yes and a no both have one meaning here: "yes" wants the parcel, "no" sends it back.
  refused: {
    en: 'Do you still want the order? If yes, tell me a day and time. If not, we will return it.',
    hinglish: 'Kya aapko yeh order chahiye? Chahiye toh din aur time bata dijiye, nahi toh hum ise wapas bhej denge.',
    hi: 'क्या आपको यह ऑर्डर चाहिए? चाहिए तो दिन और समय बता दीजिए, नहीं तो हम इसे वापस भेज देंगे।',
    ta: 'இந்த ஆர்டர் உங்களுக்கு வேண்டுமா? வேண்டுமென்றால் நாளும் நேரமும் சொல்லுங்கள், இல்லையென்றால் திருப்பி அனுப்பிவிடுகிறோம்.',
  },
  // The brand wants its own people to decide on returns.
  refused_desk: {
    en: 'Do you still want the order? If yes, tell me a day and time. If not, just say so and our team will take it from there.',
    hinglish: 'Kya aapko yeh order chahiye? Chahiye toh din aur time bata dijiye. Nahi chahiye toh wahi likh dijiye, aage hamari team dekh legi.',
    hi: 'क्या आपको यह ऑर्डर चाहिए? चाहिए तो दिन और समय बता दीजिए। नहीं चाहिए तो वही लिख दीजिए, आगे हमारी टीम देख लेगी।',
    ta: 'இந்த ஆர்டர் உங்களுக்கு வேண்டுமா? வேண்டுமென்றால் நாளும் நேரமும் சொல்லுங்கள். வேண்டாம் என்றால் சொல்லிவிடுங்கள், எங்கள் குழு பார்த்துக்கொள்ளும்.',
  },
};

const STILL_WANTED: Record<Lang, string[]> = {
  en: ['So, do you still want it?', 'Shall we bring it to you again?', 'If you want it, tell me a day and time. If not, just say no.'],
  hinglish: [
    'Toh kya aapko yeh chahiye?',
    'Hum ise dobara le aayein?',
    'Chahiye toh din aur time bata dijiye, nahi chahiye toh bas "nahi" likh dijiye.',
  ],
  hi: ['तो क्या आपको यह चाहिए?', 'हम इसे दोबारा ले आएँ?', 'चाहिए तो दिन और समय बता दीजिए, नहीं चाहिए तो बस "नहीं" लिख दीजिए।'],
  ta: ['அப்போ, இது உங்களுக்கு வேண்டுமா?', 'மீண்டும் கொண்டு வரலாமா?', 'வேண்டுமென்றால் நாளும் நேரமும் சொல்லுங்கள், வேண்டாம் என்றால் "வேண்டாம்" என்று அனுப்புங்கள்.'],
};
/**
 * The same question in fewer words, for the end of an answer, and in turn: a customer who asks three things in a row
 * does not read one sentence three times.
 */
export const NUDGE: Record<QuestionKind, Record<Lang, string[]>> = {
  when: {
    en: [
      'So, which day and time would suit you?',
      'When should we bring it: which day, and morning, afternoon or evening?',
      'Just tell me the day and time you prefer.',
    ],
    hinglish: [
      'Toh bataiye, kaun sa din aur time theek rahega?',
      'Hum kab le aayein: kis din, aur subah, dopahar ya shaam?',
      'Bas apni pasand ka din aur time bata dijiye.',
    ],
    hi: ['तो बताइए, कौन सा दिन और समय ठीक रहेगा?', 'हम कब ले आएँ: किस दिन, और सुबह, दोपहर या शाम?', 'बस अपनी पसंद का दिन और समय बता दीजिए।'],
    ta: [
      'சொல்லுங்கள், எந்த நாள், எந்த நேரம் உங்களுக்கு வசதி?',
      'எப்போது கொண்டு வரலாம்: எந்த நாள், காலையா, மதியமா, மாலையா?',
      'உங்களுக்கு வசதியான நாளையும் நேரத்தையும் சொன்னால் போதும்.',
    ],
  },
  address: {
    en: [
      'Could you send the full address, with a landmark and the pincode?',
      'What is the correct address? House number, street, landmark and pincode, please.',
      'Once I have the full address and pincode, we can find you.',
    ],
    hinglish: [
      'Please landmark aur pincode ke saath poora address bhej dijiye.',
      'Sahi address kya hai? House number, street, landmark aur pincode likh dijiye.',
      'Poora address aur pincode mil jaye toh hum aap tak pahunch payenge.',
    ],
    hi: [
      'कृपया लैंडमार्क और पिनकोड के साथ पूरा पता भेज दीजिए।',
      'सही पता क्या है? मकान नंबर, गली, लैंडमार्क और पिनकोड लिख दीजिए।',
      'पूरा पता और पिनकोड मिल जाए तो हम आप तक पहुँच पाएँगे।',
    ],
    ta: [
      'லேண்ட்மார்க், பின்கோடுடன் முழு முகவரியை அனுப்ப முடியுமா?',
      'சரியான முகவரி என்ன? வீட்டு எண், தெரு, லேண்ட்மார்க், பின்கோடு எழுதுங்கள்.',
      'முழு முகவரியும் பின்கோடும் கிடைத்தால் நாங்கள் உங்களிடம் வந்து சேர முடியும்.',
    ],
  },
  cod: {
    en: [
      'So, which day and time should we come?',
      'When would the cash be ready? Paying online is fine too.',
      'Tell me a day and time, or say "online" to pay that way.',
    ],
    hinglish: [
      'Toh hum kis din aur kis time aayein?',
      'Cash kab tak ready ho jayega? Online payment bhi chalega.',
      'Din aur time bata dijiye, ya online dena ho toh "online" likh dijiye.',
    ],
    hi: [
      'तो हम किस दिन और किस समय आएँ?',
      'कैश कब तक तैयार हो जाएगा? ऑनलाइन पेमेंट भी चलेगा।',
      'दिन और समय बता दीजिए, या ऑनलाइन देना हो तो "ऑनलाइन" लिख दीजिए।',
    ],
    ta: [
      'அப்போ, எந்த நாள், எந்த நேரம் வரலாம்?',
      'கேஷ் எப்போது தயாராக இருக்கும்? ஆன்லைனில் செலுத்தினாலும் சரி.',
      'நாளும் நேரமும் சொல்லுங்கள், ஆன்லைனில் செலுத்த "online" என்று அனுப்புங்கள்.',
    ],
  },
  refused: STILL_WANTED,
  refused_desk: STILL_WANTED,
};

/** We never offer what the brand has switched off: no online payment, no return. */
export function questionKind(reason: string, allowed: readonly string[]): QuestionKind {
  if (reason === 'ADDRESS_ISSUE') return 'address';
  if (reason === 'COD_NOT_READY') return allowed.includes('prepaid') ? 'cod' : 'when';
  if (reason === 'CUSTOMER_REFUSED') return allowed.includes('rto') ? 'refused' : 'refused_desk';
  return 'when';
}

/** The full question, or, after an answer, the short one that comes next in turn. */
export function questionFor(lang: Lang, reason: string, allowed: readonly string[], answersSoFar?: number): string {
  const kind = questionKind(reason, allowed);
  return answersSoFar === undefined ? QUESTION[kind][lang] : NUDGE[kind][lang][answersSoFar % NUDGE[kind][lang].length];
}

// ---- openers: one per failure reason and courier remark (eight), plus one for an address problem with no detail ---

const GREET: Record<Lang, (name: string) => string> = {
  en: (n) => (n ? `Hi ${n},` : 'Hello,'),
  hinglish: (n) => (n ? `Hi ${n},` : 'Namaste,'),
  hi: (n) => (n ? `नमस्ते ${n} जी,` : 'नमस्ते,'),
  ta: (n) => (n ? `வணக்கம் ${n},` : 'வணக்கம்,'),
};
/** "Dr", "Mrs." and "R." are no first names: then we greet without one. */
const firstName = (name: string): string => {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return /^(?:mr|mrs|ms|miss|dr|prof|shri|sri|smt|kumari|md|mohd|er|ca|adv|श्री|श्रीमती|डॉ|திரு|திருமதி)\.?$/i.test(first) ||
    first.replace(/\./g, '').length < 2 ||
    first.includes('.')
    ? ''
    : first;
};
const INTRO: Record<Lang, (brand: string) => string> = {
  en: (b) => `this is Dellivery, the courier for your ${b} order.`,
  hinglish: (b) => `yeh message Dellivery se hai, aapke ${b} order ke baare mein.`,
  hi: (b) => `यह मैसेज Dellivery से है, आपके ${b} ऑर्डर के बारे में।`,
  ta: (b) => `இது Dellivery, உங்கள் ${b} ஆர்டரை டெலிவரி செய்யும் கூரியர்.`,
};
export const STOP_HINT: Record<Lang, string> = {
  en: 'Reply STOP to stop these messages.',
  hinglish: 'Yeh messages band karne ke liye STOP likhiye.',
  hi: 'ये मैसेज बंद करने के लिए STOP लिखिए।',
  ta: 'இந்த மெசேஜ்களை நிறுத்த STOP என்று அனுப்புங்கள்.',
};

export type OpenerKind =
  'not_reachable' | 'future' | 'cod' | 'addr_pincode' | 'addr_house' | 'addr_landmark' | 'addr_general' | 'refused_door' | 'refused_not_ordered';

/** Why it was not delivered, as the courier wrote it down. Also the answer to "why?". */
export const WHY: Record<OpenerKind, Tpl> = {
  not_reachable: {
    en: (p) => `We came to deliver it ${p.attempt}, but couldn't reach you.`,
    hinglish: (p) => `Hum ${p.attempt} delivery ke liye aaye the, par aapse contact nahi ho paya.`,
    hi: (p) => `हम ${p.attempt} डिलीवरी के लिए आए थे, पर आपसे संपर्क नहीं हो पाया।`,
    ta: (p) => `${p.attempt} டெலிவரிக்கு வந்தோம், ஆனால் உங்களைத் தொடர்பு கொள்ள முடியவில்லை.`,
  },
  future: {
    en: () => 'You asked our delivery partner to come another time.',
    hinglish: () => 'Aapne hamare delivery partner ko baad mein aane ko kaha tha.',
    hi: () => 'आपने हमारे डिलीवरी पार्टनर को बाद में आने को कहा था।',
    ta: () => 'எங்கள் டெலிவரி ஊழியரிடம் வேறொரு நேரத்தில் வரச் சொல்லியிருந்தீர்கள்.',
  },
  cod: {
    en: (p) => `Our delivery partner came ${p.attempt}, but the ₹${p.amount} in cash wasn't ready.`,
    hinglish: (p) => `Hamare delivery partner ${p.attempt} aaye the, par us waqt ₹${p.amount} cash ka intezaam nahi ho paya.`,
    hi: (p) => `हमारे डिलीवरी पार्टनर ${p.attempt} आए थे, पर उस समय ₹${p.amount} कैश का इंतज़ाम नहीं हो पाया।`,
    ta: (p) => `எங்கள் டெலிவரி ஊழியர் ${p.attempt} வந்தார், ஆனால் அப்போது ₹${p.amount} கேஷ் தயாராக இல்லை.`,
  },
  addr_pincode: {
    en: () => "We couldn't deliver it, because the pincode on your address looks wrong.",
    hinglish: () => 'Delivery nahi ho payi, kyunki address ka pincode galat lag raha hai.',
    hi: () => 'डिलीवरी नहीं हो पाई, क्योंकि पते का पिनकोड गलत लग रहा है।',
    ta: () => 'முகவரியிலுள்ள பின்கோடு தவறாகத் தெரிவதால் டெலிவரி செய்ய முடியவில்லை.',
  },
  addr_house: {
    en: () => "We couldn't deliver it, because the address has no house or flat number.",
    hinglish: () => 'Delivery nahi ho payi, kyunki address mein house ya flat number nahi hai.',
    hi: () => 'डिलीवरी नहीं हो पाई, क्योंकि पते में मकान या फ़्लैट नंबर नहीं है।',
    ta: () => 'முகவரியில் வீட்டு எண் இல்லாததால் டெலிவரி செய்ய முடியவில்லை.',
  },
  addr_landmark: {
    en: () => "Our delivery partner couldn't find your address and needs a landmark.",
    hinglish: () => 'Hamare delivery partner ko aapka address nahi mila, ek landmark chahiye.',
    hi: () => 'हमारे डिलीवरी पार्टनर को आपका पता नहीं मिला, एक लैंडमार्क चाहिए।',
    ta: () => 'எங்கள் டெலிவரி ஊழியரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை, அருகிலுள்ள ஒரு லேண்ட்மார்க் தேவை.',
  },
  addr_general: {
    en: () => "We couldn't deliver it, because of a problem with the address.",
    hinglish: () => 'Address mein kuch dikkat ki wajah se delivery nahi ho payi.',
    hi: () => 'पते में कुछ दिक्कत की वजह से डिलीवरी नहीं हो पाई।',
    ta: () => 'முகவரியில் உள்ள சிக்கலால் டெலிவரி செய்ய முடியவில்லை.',
  },
  refused_door: {
    en: () => "The order wasn't accepted at the door.",
    hinglish: () => 'Delivery ke time order liya nahi gaya.',
    hi: () => 'डिलीवरी के समय ऑर्डर लिया नहीं गया।',
    ta: () => 'டெலிவரிக்கு வந்தபோது ஆர்டரை யாரும் வாங்கிக்கொள்ளவில்லை.',
  },
  refused_not_ordered: {
    en: () => "Our delivery partner was told that you didn't place this order.",
    hinglish: () => 'Hamare delivery partner ko bataya gaya ki yeh order aapne nahi kiya.',
    hi: () => 'हमारे डिलीवरी पार्टनर को बताया गया कि यह ऑर्डर आपने नहीं किया।',
    ta: () => 'இந்த ஆர்டரை நீங்கள் செய்யவில்லை என்று எங்கள் டெலிவரி ஊழியரிடம் சொல்லப்பட்டது.',
  },
};
/** Without a time of the attempt the sentence closes up: "came , but" becomes "came, but". */
const closeUp = (text: string): string =>
  text
    .replace(/\s+([,.])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
export const whyFailed = (kind: OpenerKind, lang: Lang, p: { amount: number; attempt: string }): string =>
  closeUp(WHY[kind][lang]({ amount: rupees(p.amount), attempt: p.attempt }));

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

const REASON_OF: Partial<Record<OpenerKind, string>> = {
  not_reachable: 'CUSTOMER_NOT_REACHABLE',
  future: 'FUTURE_DELIVERY_REQUESTED',
  cod: 'COD_NOT_READY',
  refused_door: 'CUSTOMER_REFUSED',
  refused_not_ordered: 'CUSTOMER_REFUSED',
};
/** The first message. A formal brand tone drops the first name. */
export function renderOpener(
  kind: OpenerKind,
  lang: Lang,
  p: { name: string; brand: string; amount: number; tone: string; attempt: string; allowed: readonly string[] },
): string {
  const question = questionFor(lang, REASON_OF[kind] ?? 'ADDRESS_ISSUE', p.allowed);
  return closeUp(
    `${GREET[lang](p.tone === 'formal' ? '' : firstName(p.name))} ${INTRO[lang](p.brand)} ${whyFailed(kind, lang, p)} ${question} ${STOP_HINT[lang]}`,
  );
}
