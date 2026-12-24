// Which of the four languages is the customer writing in?
// Script decides Hindi and Tamil: any Devanagari letter means Hindi, any Tamil letter means Tamil,
// even when most of the message is a Latin-script address. Latin text is Hinglish when it
// contains a Hindi marker word, otherwise English.
import type { Lang } from '../types.ts';
import { mayLocateSomeone, namesAPlace } from './mask.ts';

const HINGLISH_MARKERS = new Set(
  (
    // Only words that are not also everyday English words ("to", "do", "the", "band" are left out on purpose).
    'haan han haa ha hn hnji haanji kr kro krdo nahi nahin nhi kal parso parson aaj subah shaam dopahar raat bhej bhejo bhejna bhejiye karo kar karna ' +
    'kl subha sham zaroorat jarurat muft chor bhejna lena tak hoga hogi ' +
    'karta karti karenge hai hain hoon hu tha thi mera meri mujhe humein ghar paas galat sahi chahiye wapas kya toh ' +
    'lunga lungi tum aap bekaar bekar khao pagal kyun kyu maine kiya ab jao pe theek thik baar ' +
    'namaste namaskar shukriya dhanyavaad dhanyavad ji bheje bhejein karein kare mangwaya mangaya mangwayi lijiye dijiye kijiye milega wahi yahi rahunga rahungi sakta sakte ' +
    'kaun jeeta accha acha batao ek pehle phir abhi mein aao aana bhaiya bhai ko ka ke ki se koi kuch bhi aur ' +
    'liye wala wali raha rahi rahe gaya gayi diya dena lena paisa paise ruko jaldi der baad saamne peeche dimaag'
  ).split(/\s+/),
);

/** Messages with no language signal of their own. They must not flip the conversation language. */
const NEUTRAL = new Set(['stop', 'ok', 'okay', 'k', 'y', 'hmm', 'unsubscribe']);
/** Everybody in India says "yes", "done" and "thanks". Once we know the customer's language, these do not change it. */
const BORROWED = new Set(['yes', 'yeah', 'yep', 'no', 'done', 'perfect', 'fine', 'great', 'good', 'sure', 'thanks', 'thank', 'you', 'please', 'pls', 'correct', 'right', 'confirm', 'confirmed', 'cool', 'super', 'nice', 'sorry', 'cancel', 'return', 'online', 'upi']);

/** Tamil typed in Latin letters. Answered in Tamil script. "sari" is left out: it is also something people order. */
const ROMAN_TAMIL = new Set('naalai naalaiku nalaiku maalai kaalai madhiyam venum vendam venda vaanga vanga anuppunga enakku pannala pannunga pannadheenga maathanum maathunga pakkathula pakkathil kitta dhan dhaan thaan veedu veedum veetla veettukku poiten edukala sonnen illa illai aama aamaa aamam aamanga pakkam kondu jaasthi oru vera seri romba irukku iruku kudunga'.split(' '));

/** "pannunga", "anuppunga", "vittuten", "viyazhakizhamai": endings that only Tamil has. ("Karunga" and "dunga" are Hindi.) */
const ROMAN_TAMIL_WORD = /^(?:pann[iu]|anupp?u|kudu|sollu|pottu|vittu|maathi)\w+$|ki[zl]h?amai$/;

/** Words that make a Latin-letter message English, as opposed to an address that anybody would type in Latin letters. */
const ENGLISH_WORDS = new Set(('i my me we you your it its is are was be the this that a an and or not yes please pls want need have has do does did can could will would ' +
  'deliver delivery send come bring order address wrong missing correct right full new sorry today tomorrow morning afternoon evening after before on at by of for from with to in here there').split(' '));

/** `known` = the customer has already shown their language in this chat. */
export function detectLanguage(text: string, known = false): Lang | null {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  // Place names borrow words from every language: "Chor Bazaar", "Naan Corner". In a message about a place,
  // a capital letter inside the sentence marks a name, and names say nothing about the language.
  const spoken = mayLocateSomeone(text) ? text.replace(/(?<=\S\s+)[A-Z]\w*/g, ' ') : text;
  const words = spoken.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0) return null; // digits or punctuation only
  if (words.every((w) => NEUTRAL.has(w) || (known && BORROWED.has(w.replace(/(.)\1+$/, '$1'))))) return null;
  if (words.some((w) => ROMAN_TAMIL.has(w) || ROMAN_TAMIL_WORD.test(w))) return 'ta';
  if (words.some((w) => HINGLISH_MARKERS.has(w))) return 'hinglish';
  // "Flat 7, Lakshmi Apartments, Anna Nagar" is not a switch to English. The conversation keeps its language.
  if (namesAPlace(text) && !words.some((w) => ENGLISH_WORDS.has(w))) return null;
  return 'en';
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
