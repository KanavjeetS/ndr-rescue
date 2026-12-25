// Every sentence the agent can say to a customer, in four languages.
// The agent never sends model-written text. That is how "never promise a refund or a discount"
// is guaranteed: no template contains such a promise, and tests/flows.test.ts checks it.
//
// Hindi and Tamil are written in their own scripts. Hinglish is Hindi in Latin letters.
import type { Lang, Slot } from '../types.ts';
import { bookable, daysBetween, istToday, weekdayOf } from '../nlu/dates.ts';
import { ANSWERS } from './answers.ts';
import { CALL_LINES } from './callLines.ts';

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

const OR: Record<Lang, string> = { en: ' or ', hinglish: ' ya ', hi: ' या ', ta: ' அல்லது ' };
/** "today, tomorrow or Wednesday": the days that can still be booked for this time of day. On a Saturday it skips to Monday. */
export function openDays(lang: Lang, slot: Slot, now: Date, not: string[] = []): string {
  const names = bookable(now).filter((d) => d.slots.includes(slot) && !not.includes(d.date)).slice(0, 3).map(({ date }) => RELATIVE[lang][daysBetween(istToday(now), date)] ?? WEEKDAY[lang][weekdayOf(date)]);
  return names.length > 1 ? names.slice(0, -1).join(', ') + OR[lang] + names.at(-1) : names[0] ?? '';
}
/** The last day the TMS will take. */
export const lastDay = (lang: Lang, now: Date): string => dateLabel(lang, bookable(now).at(-1)?.date ?? istToday(now), now);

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

export type QuestionKind = 'when' | 'address' | 'cod' | 'refused' | 'refused_desk';

const ADDRESS: Record<Lang, string> = {
  en: 'Could you send me your full address: house or flat number, street, a landmark nearby and the 6-digit pincode?',
  hinglish: 'Please apna poora address bhej dijiye: house ya flat number, street, paas ka koi landmark aur 6 digit ka pincode.',
  hi: 'कृपया अपना पूरा पता भेज दीजिए: मकान या फ़्लैट नंबर, गली, पास का कोई लैंडमार्क और 6 अंकों का पिनकोड।',
  ta: 'உங்கள் முழு முகவரியை அனுப்புங்கள்: வீட்டு எண், தெரு, அருகிலுள்ள லேண்ட்மார்க், 6 இலக்கப் பின்கோடு.',
};
const QUESTION: Record<QuestionKind, Record<Lang, string>> = {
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
  hinglish: ['Toh kya aapko yeh chahiye?', 'Hum ise dobara le aayein?', 'Chahiye toh din aur time bata dijiye, nahi chahiye toh bas "nahi" likh dijiye.'],
  hi: ['तो क्या आपको यह चाहिए?', 'हम इसे दोबारा ले आएँ?', 'चाहिए तो दिन और समय बता दीजिए, नहीं चाहिए तो बस "नहीं" लिख दीजिए।'],
  ta: ['அப்போ, இது உங்களுக்கு வேண்டுமா?', 'மீண்டும் கொண்டு வரலாமா?', 'வேண்டுமென்றால் நாளும் நேரமும் சொல்லுங்கள், வேண்டாம் என்றால் "வேண்டாம்" என்று அனுப்புங்கள்.'],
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
    en: ['Could you send the full address, with a landmark and the pincode?', 'What is the correct address? House number, street, landmark and pincode, please.', 'Once I have the full address and pincode, we can find you.'],
    hinglish: ['Please landmark aur pincode ke saath poora address bhej dijiye.', 'Sahi address kya hai? House number, street, landmark aur pincode likh dijiye.', 'Poora address aur pincode mil jaye toh hum aap tak pahunch payenge.'],
    hi: ['कृपया लैंडमार्क और पिनकोड के साथ पूरा पता भेज दीजिए।', 'सही पता क्या है? मकान नंबर, गली, लैंडमार्क और पिनकोड लिख दीजिए।', 'पूरा पता और पिनकोड मिल जाए तो हम आप तक पहुँच पाएँगे।'],
    ta: ['லேண்ட்மார்க், பின்கோடுடன் முழு முகவரியை அனுப்ப முடியுமா?', 'சரியான முகவரி என்ன? வீட்டு எண், தெரு, லேண்ட்மார்க், பின்கோடு எழுதுங்கள்.', 'முழு முகவரியும் பின்கோடும் கிடைத்தால் நாங்கள் உங்களிடம் வந்து சேர முடியும்.'],
  },
  cod: {
    en: ['So, which day and time should we come?', 'When would the cash be ready? Paying online is fine too.', 'Tell me a day and time, or say "online" to pay that way.'],
    hinglish: ['Toh hum kis din aur kis time aayein?', 'Cash kab tak ready ho jayega? Online payment bhi chalega.', 'Din aur time bata dijiye, ya online dena ho toh "online" likh dijiye.'],
    hi: ['तो हम किस दिन और किस समय आएँ?', 'कैश कब तक तैयार हो जाएगा? ऑनलाइन पेमेंट भी चलेगा।', 'दिन और समय बता दीजिए, या ऑनलाइन देना हो तो "ऑनलाइन" लिख दीजिए।'],
    ta: ['அப்போ, எந்த நாள், எந்த நேரம் வரலாம்?', 'கேஷ் எப்போது தயாராக இருக்கும்? ஆன்லைனில் செலுத்தினாலும் சரி.', 'நாளும் நேரமும் சொல்லுங்கள், ஆன்லைனில் செலுத்த "online" என்று அனுப்புங்கள்.'],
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
  return /^(?:mr|mrs|ms|miss|dr|prof|shri|sri|smt|kumari|md|mohd|er|ca|adv|श्री|श्रीमती|डॉ|திரு|திருமதி)\.?$/i.test(first) || first.replace(/\./g, '').length < 2 || first.includes('.') ? '' : first;
};
const INTRO: Record<Lang, (brand: string) => string> = {
  en: (b) => `this is Dellivery, the courier for your ${b} order.`,
  hinglish: (b) => `yeh message Dellivery se hai, aapke ${b} order ke baare mein.`,
  hi: (b) => `यह मैसेज Dellivery से है, आपके ${b} ऑर्डर के बारे में।`,
  ta: (b) => `இது Dellivery, உங்கள் ${b} ஆர்டரை டெலிவரி செய்யும் கூரியர்.`,
};
const STOP_HINT: Record<Lang, string> = {
  en: 'Reply STOP to stop these messages.',
  hinglish: 'Yeh messages band karne ke liye STOP likhiye.',
  hi: 'ये मैसेज बंद करने के लिए STOP लिखिए।',
  ta: 'இந்த மெசேஜ்களை நிறுத்த STOP என்று அனுப்புங்கள்.',
};

export type OpenerKind =
  | 'not_reachable' | 'future' | 'cod' | 'addr_pincode' | 'addr_house' | 'addr_landmark' | 'addr_general' | 'refused_door' | 'refused_not_ordered';

/** Why it was not delivered, as the courier wrote it down. Also the answer to "why?". */
const WHY: Record<OpenerKind, Tpl> = {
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
const closeUp = (text: string): string => text.replace(/\s+([,.])/g, '$1').replace(/\s+/g, ' ').trim();
export const whyFailed = (kind: OpenerKind, lang: Lang, p: { amount: number; attempt: string }): string => closeUp(WHY[kind][lang]({ amount: rupees(p.amount), attempt: p.attempt }));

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

const REASON_OF: Partial<Record<OpenerKind, string>> = { not_reachable: 'CUSTOMER_NOT_REACHABLE', future: 'FUTURE_DELIVERY_REQUESTED', cod: 'COD_NOT_READY', refused_door: 'CUSTOMER_REFUSED', refused_not_ordered: 'CUSTOMER_REFUSED' };
/** The first message. A formal brand tone drops the first name. */
export function renderOpener(kind: OpenerKind, lang: Lang, p: { name: string; brand: string; amount: number; tone: string; attempt: string; allowed: readonly string[] }): string {
  const question = questionFor(lang, REASON_OF[kind] ?? 'ADDRESS_ISSUE', p.allowed);
  return closeUp(`${GREET[lang](p.tone === 'formal' ? '' : firstName(p.name))} ${INTRO[lang](p.brand)} ${whyFailed(kind, lang, p)} ${question} ${STOP_HINT[lang]}`);
}

// ---- everything after the opener -------------------------------------------------------

/** The address comes in pieces: say that this one has arrived, or the next question sounds deaf. */
const got: Tpl = {
  en: (p) => (p.got ? 'Thanks, noted. ' : ''),
  hinglish: (p) => (p.got ? 'Thank you, note kar liya. ' : ''),
  hi: (p) => (p.got ? 'धन्यवाद, नोट कर लिया। ' : ''),
  ta: (p) => (p.got ? 'நன்றி, குறித்துக்கொண்டேன். ' : ''),
};

export const TEMPLATES = {
  ask_day_slot: {
    en: () => QUESTION.when.en,
    hinglish: () => QUESTION.when.hinglish,
    hi: () => QUESTION.when.hi,
    ta: () => QUESTION.when.ta,
  },
  ask_slot: {
    en: (p) => `Sure, ${p.date}. Would morning, afternoon or evening suit you?`,
    hinglish: (p) => `Ji, ${p.date}. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `जी, ${p.date}। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `சரி, ${p.date}. எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  // The same two questions behind another sentence, where a "sure" would sound odd: "Sorry, I didn't get that. ..."
  ask_slot_again: {
    en: (p) => `For ${p.date}, would morning, afternoon or evening suit you?`,
    hinglish: (p) => `${p.date}: subah, dopahar ya shaam, kab aayein?`,
    hi: (p) => `${p.date}: सुबह, दोपहर या शाम, कब आएँ?`,
    ta: (p) => `${p.date}: காலை, மதியம் அல்லது மாலை, எப்போது வரலாம்?`,
  },
  ask_day_again: {
    en: (p) => `Which day suits you for the ${p.slot}: ${p.days}?`,
    hinglish: (p) => `${p.slot} ke liye kaun sa din theek rahega: ${p.days}?`,
    hi: (p) => `${p.slot} के लिए कौन सा दिन ठीक रहेगा: ${p.days}?`,
    ta: (p) => `${p.slot} நேரத்திற்கு எந்த நாள் வசதி: ${p.days}?`,
  },
  // The day they asked for cannot be booked, and here is why.
  ask_slot_sunday: {
    en: (p) => `We don't deliver on Sundays. The next day is ${p.date}. Would morning, afternoon or evening suit you?`,
    hinglish: (p) => `Sunday ko delivery nahi hoti. Uske baad ka din ${p.date} hai. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `रविवार को डिलीवरी नहीं होती। उसके बाद का दिन ${p.date} है। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. அடுத்த நாள் ${p.date}. எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  ask_slot_too_far: {
    en: (p) => `We can only book up to 3 days ahead, so the latest I can offer is ${p.date}. Would morning, afternoon or evening suit you?`,
    hinglish: (p) => `Booking sirf agle 3 din ki hoti hai, isliye zyada se zyada ${p.date} tak aa sakte hain. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `बुकिंग सिर्फ़ अगले 3 दिन की होती है, इसलिए ज़्यादा से ज़्यादा ${p.date} तक आ सकते हैं। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `அடுத்த 3 நாட்களுக்குள் மட்டுமே புக் செய்ய முடியும், கடைசியாக ${p.date} வரலாம். எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  // They ask for a later day again. The rule once more, in other words, and the way to a person.
  ask_slot_latest: {
    en: (p) => `I understand, but ${p.date} is the last day I can book from here. Could somebody else take it by then? If not, reply AGENT and our team will help you.`,
    hinglish: (p) => `Samajh gaye, par yahan se ${p.date} ke baad ki booking nahi ho sakti. Kya tab tak koi aur le sakta hai? Nahi toh AGENT likhiye, hamari team madad karegi.`,
    hi: (p) => `समझ गए, पर यहाँ से ${p.date} के बाद की बुकिंग नहीं हो सकती। क्या तब तक कोई और ले सकता है? नहीं तो AGENT लिखिए, हमारी टीम मदद करेगी।`,
    ta: (p) => `புரிகிறது, ஆனால் ${p.date} வரை மட்டுமே இங்கிருந்து புக் செய்ய முடியும். அதற்குள் வேறு யாராவது வாங்கிக்கொள்ள முடியுமா? இல்லையென்றால் AGENT என்று அனுப்புங்கள், எங்கள் குழு உதவும்.`,
  },
  ask_slot_instead: {
    en: (p) => `${p.asked} has already passed. The next day I can offer is ${p.date}. Would morning, afternoon or evening suit you?`,
    hinglish: (p) => `${p.asked} nikal chuka hai. Ab sabse pehle ${p.date} ko aa sakte hain. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `${p.asked} निकल चुका है। अब सबसे पहले ${p.date} को आ सकते हैं। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `${p.asked} முடிந்துவிட்டது. அடுத்து ${p.date} வரலாம். எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  ask_day: {
    en: (p) => `Sure, ${p.slot}. Which day: ${p.days}?`,
    hinglish: (p) => `Ji, ${p.slot}. Kis din aayein: ${p.days}?`,
    hi: (p) => `जी, ${p.slot}। किस दिन आएँ: ${p.days}?`,
    ta: (p) => `சரி, ${p.slot}. எந்த நாள் வரலாம்: ${p.days}?`,
  },
  // "No" to "which day?": before anything else we need to know whether they want it at all.
  ask_still_wanted: {
    en: (p) => `${p.question}`,
    hinglish: (p) => `${p.question}`,
    hi: (p) => `${p.question}`,
    ta: (p) => `${p.question}`,
  },
  // Every read-back names what a yes will do, in full, and ends in a question that a plain yes answers.
  confirm_reattempt: {
    en: (p) => `So that's ${p.date}, in the ${p.slot}. Shall I book it?`,
    hinglish: (p) => `Toh ${p.date}, ${p.slot} ki delivery pakki kar dein?`,
    hi: (p) => `तो ${p.date}, ${p.slot} की डिलीवरी पक्की कर दें?`,
    ta: (p) => `${p.date} ${p.slot} டெலிவரிக்கு வரலாமா?`,
  },
  // The read-back once more after a question in between, in other words. The address is long and stands right above.
  recap_reattempt: {
    en: (p) => `Shall I go ahead and book ${p.date}, in the ${p.slot}?`,
    hinglish: (p) => `Toh ${p.date}, ${p.slot} ke liye book kar dein?`,
    hi: (p) => `तो ${p.date}, ${p.slot} के लिए बुक कर दें?`,
    ta: (p) => `சரி, ${p.date} ${p.slot} என்று புக் செய்யட்டுமா?`,
  },
  recap_address: {
    en: (p) => (p.date ? `So, shall I save the address above and book the delivery for ${p.date}, in the ${p.slot}?` : 'So, is the address above right?'),
    hinglish: (p) => (p.date ? `Toh upar wala address save karke delivery ${p.date}, ${p.slot} ke liye book kar dein?` : 'Toh upar wala address sahi hai na?'),
    hi: (p) => (p.date ? `तो ऊपर वाला पता सेव करके डिलीवरी ${p.date}, ${p.slot} के लिए बुक कर दें?` : 'तो ऊपर वाला पता सही है ना?'),
    ta: (p) => (p.date ? `சரி, மேலே உள்ள முகவரியைச் சேமித்து, டெலிவரியை ${p.date} ${p.slot} என்று புக் செய்யட்டுமா?` : 'மேலே உள்ள முகவரி சரிதானே?'),
  },
  recap_prepaid: {
    en: (p) => `So, shall I switch the ₹${p.amount} to online payment${p.date ? ` and book the delivery for ${p.date}, in the ${p.slot}` : ''}?`,
    hinglish: (p) => `Toh ₹${p.amount} ka payment online kar dein${p.date ? ` aur delivery ${p.date}, ${p.slot} ke liye book kar dein` : ''}?`,
    hi: (p) => `तो ₹${p.amount} का पेमेंट ऑनलाइन कर दें${p.date ? ` और डिलीवरी ${p.date}, ${p.slot} के लिए बुक कर दें` : ''}?`,
    ta: (p) => `சரி, ₹${p.amount} தொகையை ஆன்லைன் பேமெண்ட்டுக்கு ${p.date ? `மாற்றி, டெலிவரியை ${p.date} ${p.slot} என்று புக் செய்யட்டுமா` : 'மாற்றட்டுமா'}?`,
  },
  recap_rto: {
    en: (p) => `So, shall I cancel it and send the order back to ${p.brand}?`,
    hinglish: (p) => `Toh order cancel karke ${p.brand} ko wapas bhej dein?`,
    hi: (p) => `तो ऑर्डर कैंसिल करके ${p.brand} को वापस भेज दें?`,
    ta: (p) => `சரி, ஆர்டரை கேன்சல் செய்து ${p.brand}-க்குத் திருப்பி அனுப்பட்டுமா?`,
  },
  propose_sunday: {
    en: (p) => `We don't deliver on Sundays. Shall I book ${p.date}, in the ${p.slot} instead?`,
    hinglish: (p) => `Sunday ko delivery nahi hoti. Uski jagah ${p.date}, ${p.slot} book kar dein?`,
    hi: (p) => `रविवार को डिलीवरी नहीं होती। उसकी जगह ${p.date}, ${p.slot} बुक कर दें?`,
    ta: (p) => `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. அதற்குப் பதிலாக ${p.date} ${p.slot} வரலாமா?`,
  },
  propose_too_far: {
    en: (p) => `We can only book up to 3 days ahead. The latest I can offer is ${p.date}, in the ${p.slot}. Shall I book that?`,
    hinglish: (p) => `Booking sirf agle 3 din ki hoti hai. Zyada se zyada ${p.date}, ${p.slot} ho sakta hai. Yeh book kar dein?`,
    hi: (p) => `बुकिंग सिर्फ़ अगले 3 दिन की होती है। ज़्यादा से ज़्यादा ${p.date}, ${p.slot} हो सकता है। यह बुक कर दें?`,
    ta: (p) => `அடுத்த 3 நாட்களுக்குள் மட்டுமே புக் செய்ய முடியும். கடைசியாக ${p.date} ${p.slot} வரலாம். அதை புக் செய்யட்டுமா?`,
  },
  propose_slot_passed: {
    en: (p) => `That time has passed for today. Shall I book ${p.date}, in the ${p.slot} instead?`,
    hinglish: (p) => `Aaj ke liye woh time nikal chuka hai. Uski jagah ${p.date}, ${p.slot} book kar dein?`,
    hi: (p) => `आज के लिए वह समय निकल चुका है। उसकी जगह ${p.date}, ${p.slot} बुक कर दें?`,
    ta: (p) => `இன்றைக்கு அந்த நேரம் முடிந்துவிட்டது. அதற்குப் பதிலாக ${p.date} ${p.slot} வரலாமா?`,
  },
  // `notes`: what they asked of the courier, and the booking carries it. `more`: an answer follows, and that ends the message.
  done_reattempt: {
    en: (p) => `${p.also ? 'And your' : 'Done, your'} delivery is booked for ${p.date}, in the ${p.slot}.${p.noCall ? (p.amount ? ` Please keep ₹${p.amount} ready in cash.` : '') : ` Please keep ${p.amount ? `₹${p.amount} ready in cash, and your phone on` : 'your phone on'}.`}${p.notes ? ` I've added a note for the courier: ${p.notes}.` : ''} ${p.more || 'Thank you!'}`,
    hinglish: (p) => `${p.also ? 'Aur delivery' : 'Ho gaya! Delivery'} ${p.date}, ${p.slot} ke liye book ho gayi hai.${p.noCall ? (p.amount ? ` ₹${p.amount} cash ready rakhiyega.` : '') : ` ${p.amount ? `₹${p.amount} cash ready rakhiyega, aur phone on rakhiyega` : 'Phone on rakhiyega'}.`}${p.notes ? ` Courier ke liye note bhi laga diya hai: ${p.notes}.` : ''} ${p.more || 'Thank you!'}`,
    hi: (p) => `${p.also ? 'और डिलीवरी' : 'हो गया! डिलीवरी'} ${p.date}, ${p.slot} के लिए बुक हो गई है।${p.noCall ? (p.amount ? ` ₹${p.amount} कैश तैयार रखिएगा।` : '') : ` ${p.amount ? `₹${p.amount} कैश तैयार रखिएगा, और फ़ोन चालू रखिएगा` : 'फ़ोन चालू रखिएगा'}।`}${p.notes ? ` कूरियर के लिए नोट भी लगा दिया है: ${p.notes}।` : ''} ${p.more || 'धन्यवाद!'}`,
    ta: (p) => `${p.also ? 'டெலிவரியும் புக் ஆகிவிட்டது.' : 'சரி, புக் செய்துவிட்டோம்.'} ${p.date} ${p.slot} உங்கள் ஆர்டர் டெலிவரிக்கு வரும்.${p.noCall ? (p.amount ? ` ₹${p.amount} கேஷ் தயாராக வைத்திருங்கள்.` : '') : ` ${p.amount ? `₹${p.amount} கேஷ் தயாராக வைத்திருங்கள், போனையும் ஆன் செய்து வைத்திருங்கள்` : 'போனை ஆன் செய்து வைத்திருங்கள்'}.`}${p.notes ? ` கூரியருக்குக் குறிப்பும் சேர்த்துள்ளோம்: ${p.notes}.` : ''} ${p.more || 'நன்றி!'}`,
  },
  ask_address: {
    en: (p) => (p.there ? 'We can change the address. Please send the full address of that place: house or flat number, street, a landmark nearby and the 6-digit pincode.' : ADDRESS.en),
    hinglish: (p) => (p.there ? 'Address badal sakte hain. Wahan ka poora address bhej dijiye: ghar ya flat number, gali, paas ka koi landmark aur 6 digit ka pincode.' : ADDRESS.hinglish),
    hi: (p) => (p.there ? 'पता बदल सकते हैं। वहाँ का पूरा पता भेज दीजिए: मकान या फ़्लैट नंबर, गली, पास का कोई लैंडमार्क और 6 अंकों का पिनकोड।' : ADDRESS.hi),
    ta: (p) => (p.there ? 'முகவரியை மாற்றலாம். அந்த இடத்தின் முழு முகவரியை அனுப்புங்கள்: வீட்டு எண், தெரு, அருகிலுள்ள லேண்ட்மார்க், 6 இலக்கப் பின்கோடு.' : ADDRESS.ta),
  },
  ask_line1: {
    en: (p) => got.en(p) + "What's your house or flat number, and the street?",
    hinglish: (p) => got.hinglish(p) + 'Aapka house ya flat number aur street kya hai?',
    hi: (p) => got.hi(p) + 'आपका मकान या फ़्लैट नंबर और गली क्या है?',
    ta: (p) => got.ta(p) + 'உங்கள் வீட்டு எண், தெரு பெயர் என்ன?',
  },
  ask_landmark: {
    en: (p) => got.en(p) + 'Which landmark is close to you? A shop, temple or school, for example.',
    hinglish: (p) => got.hinglish(p) + 'Paas ka koi landmark bataiye, jaise koi dukaan, mandir ya school.',
    hi: (p) => got.hi(p) + 'पास का कोई लैंडमार्क बताइए, जैसे कोई दुकान, मंदिर या स्कूल।',
    ta: (p) => got.ta(p) + 'அருகிலுள்ள ஒரு லேண்ட்மார்க் சொல்லுங்கள், உதாரணமாக ஒரு கடை, கோவில் அல்லது பள்ளி.',
  },
  ask_pincode: {
    en: (p) => got.en(p) + 'Could you also send the 6-digit pincode?',
    hinglish: (p) => got.hinglish(p) + '6 digit ka pincode bhi bhej dijiye.',
    hi: (p) => got.hi(p) + '6 अंकों का पिनकोड भी भेज दीजिए।',
    ta: (p) => got.ta(p) + '6 இலக்கப் பின்கோடையும் அனுப்புங்கள்.',
  },
  pincode_invalid: {
    en: (p) => `${p.pin} doesn't look like a valid pincode: it has 6 digits and doesn't start with 0. Could you check it and send it again?`,
    hinglish: (p) => `${p.pin} sahi pincode nahi lag raha: pincode 6 digit ka hota hai aur 0 se shuru nahi hota. Ek baar dekhkar phir bhej dijiye.`,
    hi: (p) => `${p.pin} सही पिनकोड नहीं लग रहा: पिनकोड 6 अंकों का होता है और 0 से शुरू नहीं होता। एक बार देखकर फिर भेज दीजिए।`,
    ta: (p) => `${p.pin} சரியான பின்கோடாகத் தெரியவில்லை: பின்கோடு 6 இலக்கங்கள் கொண்டது, 0-வில் தொடங்காது. ஒருமுறை பார்த்து மீண்டும் அனுப்புங்கள்.`,
  },
  pincode_unserviceable: {
    en: (p) => `Sorry, we don't deliver to pincode ${p.pin} yet. Could you check it, or send another address?`,
    hinglish: (p) => `Sorry, pincode ${p.pin} par abhi hamari delivery nahi hai. Ek baar check kar lijiye, ya koi doosra address bhej dijiye.`,
    hi: (p) => `माफ़ कीजिए, पिनकोड ${p.pin} पर अभी हमारी डिलीवरी नहीं है। एक बार देख लीजिए, या कोई दूसरा पता भेज दीजिए।`,
    ta: (p) => `மன்னிக்கவும், பின்கோடு ${p.pin} பகுதிக்கு இப்போது டெலிவரி இல்லை. ஒருமுறை சரிபாருங்கள், அல்லது வேறு முகவரி அனுப்புங்கள்.`,
  },
  confirm_address: {
    en: (p) => `${p.day ? `Noted, ${p.day}. We'll pick the time right after this. ` : ''}Let me read that back: ${p.line1}${p.landmark ? `, landmark ${p.landmark}` : ''}, pincode ${p.pincode}.${p.date ? ` We'll come there ${p.date}, in the ${p.slot}.` : ''} Is that right?`,
    hinglish: (p) => `${p.day ? `Ji, ${p.day} note kar liya, time iske baad tay karte hain. ` : ''}Ek baar dekh lijiye: ${p.line1}${p.landmark ? `, landmark ${p.landmark}` : ''}, pincode ${p.pincode}.${p.date ? ` Wahan ${p.date}, ${p.slot} ko aayenge.` : ''} Sahi hai?`,
    hi: (p) => `${p.day ? `जी, ${p.day} नोट कर लिया, समय इसके बाद तय करते हैं। ` : ''}एक बार देख लीजिए: ${p.line1}${p.landmark ? `, लैंडमार्क ${p.landmark}` : ''}, पिनकोड ${p.pincode}।${p.date ? ` वहाँ ${p.date}, ${p.slot} को आएँगे।` : ''} सही है?`,
    ta: (p) => `${p.day ? `சரி, ${p.day} குறித்துக்கொண்டோம், நேரத்தை இதற்குப் பிறகு முடிவு செய்யலாம். ` : ''}ஒருமுறை சரிபார்த்துச் சொல்லுங்கள்: ${p.line1}${p.landmark ? `, லேண்ட்மார்க் ${p.landmark}` : ''}, பின்கோடு ${p.pincode}.${p.date ? ` அங்கே ${p.date} ${p.slot} டெலிவரிக்கு வருகிறோம்.` : ''} சரியா?`,
  },
  // In front of "and your delivery is booked for ...": the same yes covered both.
  saved_address: {
    en: () => 'Your address is updated.',
    hinglish: () => 'Aapka address update ho gaya hai.',
    hi: () => 'आपका पता अपडेट हो गया है।',
    ta: () => 'உங்கள் முகவரியை மாற்றிவிட்டோம்.',
  },
  done_address: {
    en: () => 'Thank you, your address is updated. The next delivery will go there.',
    hinglish: () => 'Thank you, aapka address update ho gaya hai. Agli delivery isi address par aayegi.',
    hi: () => 'धन्यवाद, आपका पता अपडेट हो गया है। अगली डिलीवरी इसी पते पर आएगी।',
    ta: () => 'நன்றி, உங்கள் முகவரியை மாற்றிவிட்டோம். அடுத்த டெலிவரி இந்த முகவரிக்கு வரும்.',
  },
  confirm_prepaid: {
    en: (p) => `${p.day ? `Noted, ${p.day}. We'll pick the time right after this. ` : ''}So you'd pay ₹${p.amount} online instead of cash, with a payment link from Dellivery.${p.date ? ` And we'd come ${p.date}, in the ${p.slot}. Shall I set this up?` : ' Shall I switch it?'}`,
    hinglish: (p) => `${p.day ? `Ji, ${p.day} note kar liya, time iske baad tay karte hain. ` : ''}Toh ₹${p.amount} cash ki jagah online dene hain, payment link Dellivery se aayega.${p.date ? ` Delivery ${p.date}, ${p.slot} ko aayegi. Aisa kar dein?` : ' Online payment par switch kar dein?'}`,
    hi: (p) => `${p.day ? `जी, ${p.day} नोट कर लिया, समय इसके बाद तय करते हैं। ` : ''}तो ₹${p.amount} कैश की जगह ऑनलाइन देने हैं, पेमेंट लिंक Dellivery से आएगा।${p.date ? ` डिलीवरी ${p.date}, ${p.slot} को आएगी। ऐसा कर दें?` : ' ऑनलाइन पेमेंट पर स्विच कर दें?'}`,
    ta: (p) => `${p.day ? `சரி, ${p.day} குறித்துக்கொண்டோம், நேரத்தை இதற்குப் பிறகு முடிவு செய்யலாம். ` : ''}₹${p.amount} தொகையை கேஷுக்குப் பதிலாக ஆன்லைனில் கட்டும்படி ${p.date ? `மாற்றி, ${p.date} ${p.slot} டெலிவரிக்கு வரலாமா` : 'மாற்றட்டுமா'}? பேமெண்ட் லிங்க் Dellivery-யிடமிருந்து வரும்.`,
  },
  done_prepaid: {
    en: () => 'Done, your order is on online payment now. The payment link will reach you shortly.',
    hinglish: () => 'Ho gaya, aapka order ab online payment par hai. Payment link thodi der mein aa jayega.',
    hi: () => 'हो गया, आपका ऑर्डर अब ऑनलाइन पेमेंट पर है। पेमेंट लिंक थोड़ी देर में आ जाएगा।',
    ta: () => 'உங்கள் ஆர்டரை ஆன்லைன் பேமெண்ட்டுக்கு மாற்றிவிட்டோம். பேமெண்ட் லிங்க் விரைவில் வரும்.',
  },
  // They asked something of the courier, but only a booking could carry it. The chat is on the desk's list (`finalize` in outcome.ts).
  note_to_team: {
    en: (p) => `I've also passed your note to our team: ${p.notes}.`,
    hinglish: (p) => `Aapka note bhi team ko de diya hai: ${p.notes}.`,
    hi: (p) => `आपका नोट भी टीम को दे दिया है: ${p.notes}।`,
    ta: (p) => `உங்கள் குறிப்பையும் எங்கள் குழுவிடம் கொடுத்துள்ளோம்: ${p.notes}.`,
  },
  note_read: {
    en: (p) => `Yes, it's in the note for the courier: ${p.notes}.`,
    hinglish: (p) => `Ji, courier ke note mein likha hai: ${p.notes}.`,
    hi: (p) => `जी, कूरियर के नोट में लिखा है: ${p.notes}।`,
    ta: (p) => `ஆமாம், கூரியருக்கான குறிப்பில் உள்ளது: ${p.notes}.`,
  },
  // After an address or a payment switch: the parcel comes without a day too, but they may name one.
  offer_visit: {
    en: () => "If a particular day suits you, tell me the day and time and I'll book it.",
    hinglish: () => 'Kisi khaas din chahiye toh din aur time bata dijiye, hum book kar denge.',
    hi: () => 'किसी ख़ास दिन चाहिए तो दिन और समय बता दीजिए, हम बुक कर देंगे।',
    ta: () => 'குறிப்பிட்ட ஒரு நாளில் வேண்டுமென்றால் நாளும் நேரமும் சொல்லுங்கள், புக் செய்கிறோம்.',
  },
  prepaid_unavailable: {
    en: () => `Sorry, online payment isn't available for this order. ${QUESTION.when.en}`,
    hinglish: () => `Sorry, is order par online payment nahi ho sakta. ${QUESTION.when.hinglish}`,
    hi: () => `माफ़ कीजिए, इस ऑर्डर पर ऑनलाइन पेमेंट नहीं हो सकता। ${QUESTION.when.hi}`,
    ta: () => `மன்னிக்கவும், இந்த ஆர்டருக்கு ஆன்லைனில் பணம் செலுத்த முடியாது. ${QUESTION.when.ta}`,
  },
  prepaid_already: {
    en: () => `This order is already on online payment, so you need no cash at the door. ${QUESTION.when.en}`,
    hinglish: () => `Yeh order pehle se online payment par hai, cash nahi dena hai. ${QUESTION.when.hinglish}`,
    hi: () => `यह ऑर्डर पहले से ऑनलाइन पेमेंट पर है, कैश नहीं देना है। ${QUESTION.when.hi}`,
    ta: () => `இந்த ஆர்டர் ஏற்கனவே ஆன்லைன் பேமெண்ட்டில் உள்ளது, கேஷ் கொடுக்க வேண்டியதில்லை. ${QUESTION.when.ta}`,
  },
  confirm_rto: {
    en: (p) => `Shall I cancel the delivery and return the order to ${p.brand}?`,
    hinglish: (p) => `Delivery cancel karke order ${p.brand} ko wapas bhej dein?`,
    hi: (p) => `डिलीवरी कैंसिल करके ऑर्डर ${p.brand} को वापस भेज दें?`,
    ta: (p) => `டெலிவரியை கேன்சல் செய்து ஆர்டரை ${p.brand}-க்குத் திருப்பி அனுப்பிவிடட்டுமா?`,
  },
  done_rto: {
    en: (p) => `Done. The delivery is cancelled, and the order is going back to ${p.brand}. ${p.more || 'Thank you.'}`,
    hinglish: (p) => `Ho gaya. Delivery cancel kar di hai, order ${p.brand} ko wapas chala jayega. ${p.more || 'Thank you.'}`,
    hi: (p) => `हो गया। डिलीवरी कैंसिल कर दी है, ऑर्डर ${p.brand} को वापस चला जाएगा। ${p.more || 'धन्यवाद।'}`,
    ta: (p) => `டெலிவரியை கேன்சல் செய்துவிட்டோம், ஆர்டர் ${p.brand}-க்குத் திரும்பிச் சென்றுவிடும். ${p.more || 'நன்றி.'}`,
  },
  optout_done: {
    en: (p) => `Okay, you won't get any more delivery messages from us.${p.unbooked ? ` Nothing has been booked. For that, please contact ${p.unbooked}.` : ''} Thank you.`,
    hinglish: (p) => `Theek hai, ab hum aapko delivery ke messages nahi bhejenge.${p.unbooked ? ` Abhi kuch book nahi hua hai. Uske liye ${p.unbooked} par contact kijiye.` : ''} Thank you.`,
    hi: (p) => `ठीक है, अब हम आपको डिलीवरी के मैसेज नहीं भेजेंगे।${p.unbooked ? ` अभी कुछ बुक नहीं हुआ है। उसके लिए ${p.unbooked} पर संपर्क कीजिए।` : ''} धन्यवाद।`,
    ta: (p) => `சரி, டெலிவரி மெசேஜ்களை இனி உங்களுக்கு அனுப்ப மாட்டோம்.${p.unbooked ? ` இப்போது எதுவும் புக் ஆகவில்லை. அதற்கு ${p.unbooked}-ஐத் தொடர்பு கொள்ளுங்கள்.` : ''} நன்றி.`,
  },
  close_abuse: {
    en: (p) => `I'm sorry for the trouble. I won't message you about this order again. If you need help with this order, our support team is here for you: ${p.contact}.`,
    hinglish: (p) => `Aapko jo pareshani hui, uske liye sorry. Is order ke baare mein ab aapko message nahi karenge. Is order mein madad chahiye toh hamari support team se contact kijiye: ${p.contact}.`,
    hi: (p) => `आपको जो परेशानी हुई, उसके लिए माफ़ कीजिए। इस ऑर्डर के बारे में अब आपको मैसेज नहीं करेंगे। इस ऑर्डर में मदद चाहिए तो हमारी सपोर्ट टीम से बात कीजिए: ${p.contact}।`,
    ta: (p) => `சிரமத்திற்கு மன்னிக்கவும். இந்த ஆர்டர் பற்றி இனி மெசேஜ் அனுப்ப மாட்டோம். உதவி தேவைப்பட்டால் எங்கள் வாடிக்கையாளர் சேவைக் குழுவைத் தொடர்பு கொள்ளுங்கள்: ${p.contact}.`,
  },
  no_promise: {
    en: (p) => `Sorry, I can't change the price or the charges on this order. I can bring it at a time that suits you${p.rto ? ', or send it back' : ''}. What would you prefer?`,
    hinglish: (p) => `Sorry, is order ka price ya charges hum badal nahi sakte. Haan, aapke time par la sakte hain${p.rto ? ', ya order wapas bhej sakte hain' : ''}. Bataiye, kya karein?`,
    hi: (p) => `माफ़ कीजिए, हम इस ऑर्डर का दाम नहीं बदल सकते, न ही कोई चार्ज हटा सकते हैं। हम आपके समय पर ला सकते हैं${p.rto ? ', या ऑर्डर वापस भेज सकते हैं' : ''}। बताइए, क्या करें?`,
    ta: (p) => `மன்னிக்கவும், இந்த ஆர்டரின் விலையையோ கட்டணத்தையோ எங்களால் மாற்ற முடியாது. உங்களுக்கு வசதியான நேரத்தில் டெலிவரி செய்யலாம்${p.rto ? ', அல்லது ஆர்டரைத் திருப்பி அனுப்பலாம்' : ''}. உங்களுக்கு எது வசதி?`,
  },
  // They ask once more: the same no, without the same sentence.
  no_promise_again: {
    en: (p) => `I know that's not what you hoped for, but ${p.brand} sets the price, not us. ${p.rto ? 'Shall we bring the order, or would you rather send it back?' : 'When should we bring it?'}`,
    hinglish: (p) => `Samajh sakte hain, par price ${p.brand} tay karta hai, hum nahi. ${p.rto ? 'Order le aayein, ya wapas bhejna hai?' : 'Toh order kab le aayein?'}`,
    hi: (p) => `समझ सकते हैं, पर दाम ${p.brand} तय करता है, हम नहीं। ${p.rto ? 'ऑर्डर ले आएँ, या वापस भेजना है?' : 'तो ऑर्डर कब ले आएँ?'}`,
    ta: (p) => `புரிகிறது, ஆனால் விலையை ${p.brand} தான் முடிவு செய்கிறது, நாங்கள் இல்லை. ${p.rto ? 'ஆர்டரைக் கொண்டு வரலாமா, இல்லை திருப்பி அனுப்ப வேண்டுமா?' : 'எப்போது கொண்டு வரலாம்?'}`,
  },
  // The same after the outcome is saved: there is nothing left to choose.
  no_promise_short: {
    en: () => "Sorry, I can't change the price or the charges on this order.",
    hinglish: () => 'Sorry, is order ka price ya charges hum badal nahi sakte.',
    hi: () => 'माफ़ कीजिए, हम इस ऑर्डर का दाम नहीं बदल सकते, न ही कोई चार्ज हटा सकते हैं।',
    ta: () => 'மன்னிக்கவும், இந்த ஆர்டரின் விலையையோ கட்டணத்தையோ எங்களால் மாற்ற முடியாது.',
  },
  redirect: {
    en: (p) => `Sorry, I don't have an answer to that here. ${p.question}`,
    hinglish: (p) => `Sorry, iska jawab yahan hamare paas nahi hai. ${p.question}`,
    hi: (p) => `माफ़ कीजिए, इसका जवाब यहाँ हमारे पास नहीं है। ${p.question}`,
    ta: (p) => `மன்னிக்கவும், அதற்கு இங்கே எங்களிடம் பதில் இல்லை. ${p.question}`,
  },
  clarify: {
    en: (p) => `Sorry, I didn't quite get that. ${p.question}`,
    hinglish: (p) => `Sorry, yeh theek se samajh nahi aaya. ${p.question}`,
    hi: (p) => `माफ़ कीजिए, आपकी बात ठीक से समझ नहीं आई। ${p.question}`,
    ta: (p) => `மன்னிக்கவும், சரியாகப் புரியவில்லை. ${p.question}`,
  },
  // A yes was in it, and more that we could not read. A wrong yes is worse than one more question.
  yes_heard: {
    en: (p) => `Sorry, I didn't follow the last part. ${p.question}`,
    hinglish: (p) => `Sorry, aakhri baat theek se samajh nahi aayi. ${p.question}`,
    hi: (p) => `माफ़ कीजिए, आख़िरी बात ठीक से समझ नहीं आई। ${p.question}`,
    ta: (p) => `மன்னிக்கவும், கடைசியாகச் சொன்னது புரியவில்லை. ${p.question}`,
  },
  yes_heard_again: {
    en: (p) => `Let me just make sure. ${p.question} A simple YES is enough.`,
    hinglish: (p) => `Bas pakka karna tha. ${p.question} Sirf "haan" likhna kaafi hai.`,
    hi: (p) => `बस पक्का करना था। ${p.question} सिर्फ़ "हाँ" लिखना काफ़ी है।`,
    ta: (p) => `ஒருமுறை உறுதி செய்துகொள்கிறேன். ${p.question} "ஆமா" என்று மட்டும் சொன்னால் போதும்.`,
  },
  // The second time, in other words, and with the way to a person. The same sentence twice reads like a machine.
  clarify_again: {
    en: (p) => `I'm still not sure what you need. ${p.question} Or reply AGENT, and someone from our team will join you here.`,
    hinglish: (p) => `Abhi bhi theek se samajh nahi aaya. ${p.question} Chahein toh AGENT likhiye, hamari team se koi yahin baat karega.`,
    hi: (p) => `अब भी ठीक से समझ नहीं आया। ${p.question} चाहें तो AGENT लिखिए, हमारी टीम से कोई यहीं बात करेगा।`,
    ta: (p) => `இன்னும் சரியாகப் புரியவில்லை. ${p.question} இல்லையென்றால் AGENT என்று அனுப்புங்கள், எங்கள் குழுவிலிருந்து ஒருவர் இங்கே பேசுவார்.`,
  },
  handoff: {
    en: () => "I'm asking someone from our team to help you. They'll reply right here.",
    hinglish: () => 'Hum apni team se kisi ko bula rahe hain, woh yahin aapko reply karenge.',
    hi: () => 'हम अपनी टीम से किसी को बुला रहे हैं, वे यहीं आपको जवाब देंगे।',
    ta: () => 'எங்கள் வாடிக்கையாளர் சேவைக் குழுவிலிருந்து ஒருவர் உங்களுக்கு உதவுவார், இங்கேயே பதில் அளிப்பார்.',
  },
  // They need a day we cannot book, twice said. A person looks for a way.
  handoff_later_day: {
    en: () => "I can't book that far ahead, so I've asked someone from our team to look at the day you want. They'll reply right here.",
    hinglish: () => 'Itne aage ki booking yahan se nahi ho sakti, isliye aapka din team ko bata diya hai. Reply yahin aayega.',
    hi: () => 'इतने आगे की बुकिंग यहाँ से नहीं हो सकती, इसलिए आपका दिन टीम को बता दिया है। जवाब यहीं आएगा।',
    ta: () => 'அவ்வளவு நாள் தள்ளி இங்கே புக் செய்ய முடியாது, அதனால் நீங்கள் கேட்ட நாளை எங்கள் குழுவிடம் சொல்லியுள்ளோம். பதில் இங்கேயே வரும்.',
  },
  // They write again before anyone from the desk has answered. Said once, then we stay quiet.
  team_has_it: {
    en: () => 'Our team has your chat and will reply here. If there is anything else they should know, just write it.',
    hinglish: () => 'Aapki chat hamari team ke paas hai, reply yahin aayega. Kuch aur batana ho toh likh dijiye.',
    hi: () => 'आपकी चैट हमारी टीम के पास है, जवाब यहीं आएगा। कुछ और बताना हो तो लिख दीजिए।',
    ta: () => 'உங்கள் சாட் எங்கள் குழுவிடம் உள்ளது, பதில் இங்கேயே வரும். வேறு ஏதாவது சொல்ல வேண்டுமென்றால் எழுதுங்கள்.',
  },
  reminder: {
    en: (p) => `Just checking in about your ${p.brand} order. ${p.question} ${STOP_HINT.en}`,
    hinglish: (p) => `Aapke ${p.brand} order ke baare mein ek baar phir message kar rahe hain. ${p.question} ${STOP_HINT.hinglish}`,
    hi: (p) => `आपके ${p.brand} ऑर्डर के बारे में एक बार फिर मैसेज कर रहे हैं। ${p.question} ${STOP_HINT.hi}`,
    ta: (p) => `உங்கள் ${p.brand} ஆர்டர் பற்றி மீண்டும் ஒருமுறை கேட்கிறோம். ${p.question} ${STOP_HINT.ta}`,
  },
  already_resolved: {
    en: (p) => `${p.now || 'This is already saved in our system.'} I can't change it from here, so I've passed your message to our team. They'll reply here.`,
    hinglish: (p) => `${p.now || 'Yeh hamare system mein save ho chuka hai.'} Yahan se ise badal nahi sakte, isliye aapki baat team tak pahuncha di hai. Reply yahin aayega.`,
    hi: (p) => `${p.now || 'यह हमारे सिस्टम में सेव हो चुका है।'} यहाँ से इसे बदल नहीं सकते, इसलिए आपकी बात टीम तक पहुँचा दी है। जवाब यहीं आएगा।`,
    ta: (p) => `${p.now || 'இது ஏற்கனவே பதிவாகிவிட்டது.'} இங்கிருந்து மாற்ற முடியாது, அதனால் உங்கள் மெசேஜை எங்கள் குழுவுக்கு அனுப்பியுள்ளோம். பதில் இங்கேயே வரும்.`,
  },
  passed_on: {
    en: () => "I've passed that on to our team. They'll reply here.",
    hinglish: () => 'Aapki baat team tak pahuncha di hai, reply yahin aayega.',
    hi: () => 'आपकी बात टीम तक पहुँचा दी है, जवाब यहीं आएगा।',
    ta: () => 'உங்கள் மெசேஜை எங்கள் குழுவுக்கு அனுப்பியுள்ளோம், பதில் இங்கேயே வரும்.',
  },
  write_pending: {
    en: () => "Thanks, I've noted that. I'll confirm here as soon as it's in our system.",
    hinglish: () => 'Thank you, humne note kar liya hai. System mein aate hi yahan confirm karenge.',
    hi: () => 'धन्यवाद, हमने नोट कर लिया है। सिस्टम में आते ही यहाँ बता देंगे।',
    ta: () => 'நன்றி, குறித்துக்கொண்டோம். எங்கள் சிஸ்டத்தில் பதிவானதும் இங்கே சொல்கிறோம்.',
  },
  write_failed: {
    en: () => "Sorry, I couldn't save that just now. Someone from our team will take it from here.",
    hinglish: () => 'Sorry, yeh abhi save nahi ho paya. Aage hamari team aapki madad karegi.',
    hi: () => 'माफ़ कीजिए, यह अभी सेव नहीं हो पाया। आगे हमारी टीम आपकी मदद करेगी।',
    ta: () => 'மன்னிக்கவும், இதை இப்போது பதிவு செய்ய முடியவில்லை. எங்கள் குழு தொடர்ந்து உதவும்.',
  },
  cancelled_pending: {
    en: (p) => `No problem, nothing is changed. ${p.question}`,
    hinglish: (p) => `Koi baat nahi, kuch badla nahi hai. ${p.question}`,
    hi: (p) => `कोई बात नहीं, कुछ बदला नहीं है। ${p.question}`,
    ta: (p) => `பரவாயில்லை, எதையும் மாற்றவில்லை. ${p.question}`,
  },
  ...ANSWERS,
  ...CALL_LINES,
} satisfies Record<string, Tpl>;

export type TemplateKey = keyof typeof TEMPLATES;

export function render(key: TemplateKey, lang: Lang, params: P = {}): string {
  return TEMPLATES[key][lang](params);
}

/** Used by the lint test: every opener and template, in every language, with dummy values. */
export function allRenderedTemplates(): { key: string; lang: Lang; text: string }[] {
  const langs: Lang[] = ['en', 'hinglish', 'hi', 'ta'];
  const dummy: P = { date: 'D', slot: 'S', pin: '000000', line1: 'L', landmark: 'M', pincode: '000000', amount: 1, brand: 'B', question: 'Q', contact: 'C', item: 'I', awb4: '0000', attempt: 'A', why: 'W', days: 'D', last: 'D', online: 'O', rto: 'R', call: 'C', asked: 'X', key: '1', also: 'A', notes: 'N', more: '', hours: 'H', now: 'W' };
  const out: { key: string; lang: Lang; text: string }[] = [];
  for (const lang of langs) {
    // Twice: with every value there, and without the ones that may be missing, because the sentence says something else then.
    for (const key of Object.keys(TEMPLATES) as TemplateKey[]) for (const values of [dummy, { ...dummy, amount: '', online: '', rto: '', call: '', also: '', ...(!['note_to_team', 'note_read'].includes(key) && { notes: '' }), more: 'M', now: '', ...(/^(recap|confirm)_(address|prepaid)$/.test(key) && { date: '', amount: '1' }) }]) out.push({ key, lang, text: render(key, lang, values) });
    for (const kind of Object.keys(NUDGE) as QuestionKind[]) NUDGE[kind][lang].forEach((text, i) => out.push({ key: `nudge_${kind}_${i}`, lang, text }));
    for (const kind of Object.keys(WHY) as OpenerKind[]) for (const allowed of [['prepaid', 'rto'], []]) {
      out.push({ key: 'opener_' + kind, lang, text: renderOpener(kind, lang, { name: 'Asha', brand: 'B', amount: 1, tone: 'friendly', attempt: 'A', allowed }) });
    }
  }
  return out;
}
