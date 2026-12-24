// Which of the four languages is the customer writing in?
// Script decides Hindi and Tamil: any Devanagari letter means Hindi, any Tamil letter means Tamil,
// even when most of the message is a Latin-script address. Latin text is Hinglish when it
// contains a Hindi marker word, otherwise English.
import type { Lang } from '../types.ts';

const HINGLISH_MARKERS = new Set(
  (
    // Only words that are not also everyday English words ("to", "do", "the", "band" are left out on purpose).
    'haan han haa hn haanji nahi nahin nhi kal parso parson aaj subah shaam dopahar raat bhej bhejo bhejna bhejiye karo kar karna ' +
    'kl subha sham zaroorat jarurat muft chor bhejna lena tak hoga hogi ' +
    'karta karti karenge hai hain hoon hu tha thi mera meri mujhe humein ghar paas galat sahi chahiye wapas kya toh ' +
    'lunga lungi tum aap bekaar bekar khao pagal kyun kyu maine kiya ab jao pe theek thik baar ' +
    'kaun jeeta accha acha batao ek pehle phir abhi mein aao aana bhaiya bhai ko ka ke ki se koi kuch bhi aur ' +
    'liye wala wali raha rahi rahe gaya gayi diya dena lena paisa paise ruko jaldi der baad saamne peeche dimaag'
  ).split(/\s+/),
);

/** Messages with no language signal of their own. They must not flip the conversation language. */
const NEUTRAL = new Set(['stop', 'ok', 'okay', 'k', 'y', 'hmm', 'unsubscribe']);

/** Tamil typed in Latin letters. Answered in Tamil script. "sari" is left out: it is also something people order. */
const ROMAN_TAMIL = new Set('naalai naalaiku nalaiku maalai kaalai madhiyam venum vendam venda vaanga vanga anuppunga enakku naan pannala panna illa illai aama aamaa seri romba irukku iruku kudunga'.split(' '));

export function detectLanguage(text: string): Lang | null {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0) return null; // digits or punctuation only
  if (words.every((w) => NEUTRAL.has(w))) return null;
  if (words.some((w) => ROMAN_TAMIL.has(w))) return 'ta';
  return words.some((w) => HINGLISH_MARKERS.has(w)) ? 'hinglish' : 'en';
}

/** 31% of NDRs carry no preferred language. In the pilot data each city maps to exactly one. */
const CITY_DEFAULT: Record<string, Lang> = {
  delhi: 'hi', mumbai: 'hi', patna: 'hi', lucknow: 'hi', jaipur: 'hi',
  pune: 'en', hyderabad: 'en', bengaluru: 'en', bangalore: 'en',
  chennai: 'ta', coimbatore: 'ta',
};

/** Language of the very first message, before the customer has written anything. */
export function openingLanguage(preferred: string | null | undefined, city: string, hinglishOpeners = false): Lang {
  const p = (preferred ?? '').toLowerCase().trim();
  let lang: Lang;
  if (p === 'en' || p === 'english') lang = 'en';
  else if (p === 'ta' || p === 'tamil') lang = 'ta';
  else if (p === 'hi' || p === 'hindi') lang = 'hi';
  else if (p.startsWith('hing') || p === 'hi-latn' || p === 'hi_en') lang = 'hinglish';
  else lang = CITY_DEFAULT[city.toLowerCase().trim()] ?? 'en';
  // A brand may prefer Roman-script Hindi for its first message.
  if (lang === 'hi' && hinglishOpeners && p !== 'hi' && p !== 'hindi') lang = 'hinglish';
  return lang;
}
