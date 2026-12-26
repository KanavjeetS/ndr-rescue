// Which of the four languages is the customer writing in?
// Script decides Hindi and Tamil: any Devanagari letter means Hindi, any Tamil letter means Tamil,
// even when most of the message is a Latin-script address. Latin text is Hinglish when it
// contains a Hindi marker word, otherwise English.
import type { Lang } from '../types.ts';
import { mayLocateSomeone, namesAPlace } from './mask.ts';

const HINGLISH_MARKERS = new Set(
  // Only words that are not also everyday English words ("to", "do", "the", "band" are left out on purpose).
  (
    'haan han haa ha hn hnji haanji kr kro krdo nahi nahin nhi kal parso parson aaj subah shaam dopahar raat bhej bhejo bhejna bhejiye karo kar karna ' +
    'kl subha sham zaroorat jarurat muft chor bhejna lena tak hoga hogi ' +
    // The short spellings of chat: "kb tk aayega", "thik h", "kon", "mt kro".
    'kb tk mt kon konsa kaunsa kitna kitni kitne kaha kahan kidhar kaise fir aayega ayega aayegi jayega jaega chalega chalegi hota hoti hote rehta rehti rehne ' +
    'krna krunga krungi krke karke karunga karungi krta skta skti skte ske rha rhe rhi btao bta btana btata batata batati bata bolo bolna bol bola suno ' +
    'dunga dungi denge lenge dedo dijiyega lijiyega kaam yaar yr matlab samjha samjhe pata pta malum galti zyada jyada thoda thodi itna itni hafte hafta din ' +
    'hum hume hame humara hamara hamari humare apna apne apni aapka aapki aapke tumhara tumhari uska iska isliye isi usi lekin magar agar bilkul bahut bohot bhut dobara ' +
    'wo woh ye yeh jaunga jaungi aaunga aaungi beech bahar chutti budh arre arey arrey dhanyawad mana kiye sabse zaroor jarur milegi hua hui hue insaan ladki ' +
    'karta karti karenge hai hain hoon hu tha thi mera meri mujhe humein ghar paas galat sahi chahiye wapas kya toh ' +
    'lunga lungi tum aap bekaar bekar khao pagal kyun kyu maine kiya ab jao pe theek thik baar ' +
    'namaste namaskar shukriya dhanyavaad dhanyavad ji bheje bhejein karein kare mangwaya mangaya mangwayi lijiye dijiye kijiye milega wahi yahi rahunga rahungi sakta sakte ' +
    'kaun jeeta accha acha batao ek pehle phir abhi mein aao aana bhaiya bhai ko ka ke ki se koi kuch bhi aur ' +
    'somwar somvar mangalwar mangalvar budhwar budhvar guruwar guruvar shukrawar shukravar shukrvar shaniwar shanivar raviwar ravivar itwar badal badlo likh likho likhna likhiye rakho ' +
    'layega laayega laoge aapne tumne humne khana khaya sunao mehenga mahanga sasta kaisa kaisi ' +
    'liye wala wali wale raha rahi rahe gaya gayi diya dena lena paisa paise ruko jaldi der baad saamne peeche dimaag'
  ).split(/\s+/),
);

/** Messages with no language signal of their own. They must not flip the conversation language. */
const NEUTRAL = new Set('stop ok okay okk oky k kk y s ss hm hmm mm unsubscribe cancel return online upi agent hi hii hello hlo hey bye'.split(' '));
/** Everybody in India says "yes", "done" and "thanks". Once we know the customer's language, these do not change it. */
const BORROWED = new Set(
  (
    'yes yeah yep no done perfect fine great good sure thanks thank thnx thx tks thanku tq you please pls plz correct right confirm confirmed cool super nice sorry ' +
    'sir mam madam bro today tomorrow tmrw tmr morning afternoon evening night delivery order link cash time address'
  ).split(' '),
);
/** Hindi that slips into English chats: "ok ji", "acha fine". On their own they do not make an English chat Hinglish. */
const FILLER = new Set(
  'ji haan han ha haa haanji acha accha achha theek thik hai h bhai bhaiya yaar yr arre arey namaste shukriya bilkul'.split(' '),
);

/** Tamil typed in Latin letters. Answered in Tamil script. "sari" is left out: it is also something people order. */
const ROMAN_TAMIL = new Set(
  'iruku irukku nga pa epo eppo varuvinga varuvingala varuven varen varumbodhu enna enaku enakku idhu adhu illana sollunga solren theriyala theriyadhu theriyuma mudiyadhu mudiyuma mudiyum naan neenga unga enga innaiku innaikku naalu naal kalichu apo ippo ippove konjam sikkiram panam kaasu evlo aal pesanum yaaravadhu yaar kedaikuma vandhu varadhuku munnadi appuram apram naalaikku saayangaalam oorla mattum paravala rendu moonu budhan pudhan viyazhan sanikizhamai naalai naalaiku nalaiku maalai kaalai madhiyam venum vendam venda vaanga vanga anuppunga enakku pannala pannunga pannadheenga maathanum maathunga pakkathula pakkathil kitta dhan dhaan thaan veedu veedum veetla veettukku poiten edukala sonnen illa illai venam venaam panren panra thirumba thiruppi edhuthutu eduthutu ponga poda loosu pesuren pesren iruken irukken aama aamaa aamam aamanga pakkam kondu jaasthi oru vera seri romba irukku iruku kudunga naalanaiku naalannaiku saayangalam sayangalam epdi eppadi eppa inimel anupadhinga anuppadhinga pannadha thollai seekiram ethana ethanai yaaru yaarum neram veliya veliyoor veliyoorla ayiduchu'.split(
    ' ',
  ),
);

/** Only in a chat that is Tamil already: short words that may mean something else to other customers. */
const TAMIL_BESIDE = new Set(
  'la ku ah aa nu than thaan dhan inime inimel ini vara kudadhu koodathu kudathu kettan kettaan avan aval avanga kalichi kalichu kazhichu kazhithu undaa unda onnum edhuvum ethuvum kitte ipo ipove ippove anupiten anuppiten anupitten anuppatha anupadha anuppadha'.split(
    ' ',
  ),
);

/** "pannunga", "anuppunga", "vittuten", "irundhen", "aayiduchu", "viyazhakizhamai": endings that only Tamil has. ("Karunga" and "dunga" are Hindi.) */
const ROMAN_TAMIL_WORD = /^(?:pann[iu]|anupp?u|kudu|sollu|pottu|vittu|maathi|irundh|irukk?u|irupp?|varuv)\w+$|ki[zl]h?amai$|(?:dh?uchu|yiduchu)$/;

/** Words that make a Latin-letter message English, as opposed to an address that anybody would type in Latin letters. */
const ENGLISH_WORDS = new Set(
  (
    'i my me we you your it its is are was be the this that a an and or not yes please pls want need have has do does did can could will would ' +
    'deliver delivery send come bring order address wrong missing correct right full new sorry today tomorrow morning afternoon evening after before on at by of for from with to in here there'
  ).split(' '),
);

/** Little words that only English has. Two of them make an English sentence; "ok tomorrow evening" is what everybody writes. */
const ENGLISH_GRAMMAR = new Set(
  'i im ive dont didnt cant wont isnt works my me we you your it its is am are was were be the this that a an and or not have has had do does did can could will would should in here there for from with to of at by what when why how who which if but'.split(
    ' ',
  ),
);

/** The same words in Hindi: "bhej do" (give), "the" (were), "subah me" (in), "is", "to". They prove no English. */
const ALSO_HINDI = new Set('do the me is to in an a us at on'.split(' '));

/**
 * "English please", "hindi mein likho", "தமிழ்ல சொல்லுங்க": they ask for a language, whatever language they ask in.
 * "Why hindi now, I wrote in english", "hindi nahi aati": the language they turn down does not count.
 */
export function languageAskedFor(text: string): Lang | null {
  const NOT_THIS =
    /\b(?:why|no|not|dont (?:know|understand|speak)|do(?: not|n'?t) (?:know|understand|speak))(?: (?:in|to|read|this|the|is|are you \w+))* (?:hindi|english|tamil)\b|\b(?:hindi|english|tamil)(?: (?:mujhe|hume|me|mein))? (?:samajh )?(?:nahi+n?|nhi|theriy\S*)(?: aa?t[iaey]+)?|(?:हिंदी|हिन्दी|इंग्लिश|अंग्रेज़?ी|तमिल) (?:समझ )?(?:नहीं|नही)|(?:ஹிந்தி|இந்தி|இங்கிலீஷ்|ஆங்கிலம்) தெரியா\S*/gi;
  // "Can the delivery boy speak tamil?" asks about him, and changes nothing in how we write.
  const HE_SPEAKS =
    /\b(?:boy|guy|man|rider|driver|courier|he|they|person|wal[ae]|wo|ladka)\b[^.,?!]{0,20}\b(?:hindi|english|tamil)\b|(?:लड़का|लड़के|वाला|वाले|बॉय|राइडर)[^।,?!]{0,20}(?:हिंदी|हिन्दी|इंग्लिश|अंग्रेज़?ी|तमिल)|(?:பாய்|பையன்|ஆள்|அவர்)\S*[^.,?!]{0,20}(?:ஹிந்தி|இந்தி|இங்கிலீஷ்|தமிழ்)/giu;
  const s = text.toLowerCase().replace(HE_SPEAKS, ' ').replace(NOT_THIS, ' ').trim();
  const name = '(english|hindi|tamil|इंग्लिश|अंग्रेज़ी|अंग्रेजी|हिंदी|हिन्दी|तमिल|ஆங்கில\\S*|இங்கிலீஷ\\S*|ஹிந்தி\\S*|இந்தி\\S*|தமிழ\\S*)';
  const ask =
    '(?:please|pls|plz|only|la|le|me|mein|mai|main|में|ல|लो)? ?(?:please|pls|plz|ok(?:ay)?|reply|likh\\S*|bol\\S*|baat\\S*|bata\\S*|sollu\\S*|pesu\\S*|anupp?u\\S*|लिख\\S*|बोल\\S*|बात\\S*|बता\\S*|சொல்லு\\S*|பேசு\\S*|அனுப்பு\\S*)';
  const said = new RegExp(
    `${name} ${ask}(?![\\p{L}\\p{M}])|(?:\\bin|speak|talk|write|wrote|reply(?: in)?|type in|use|only|sirf) ${name}\\b(?! (?:nadu|medium|school))|^\\W*${name}\\W*$`,
    'iu',
  ).exec(s);
  const word = said?.slice(1).find(Boolean);
  if (!word) return null;
  if (/^(english|इंग|अंग|ஆங்|இங்)/.test(word)) return 'en';
  if (/^(tamil|तमि|தமி)/.test(word)) return 'ta';
  return /[\u0900-\u097F]/.test(text) ? 'hi' : 'hinglish'; // Hindi asked for in Latin letters is read in Latin letters
}

/** `known` = the language the customer has already used in this chat, if any. It changes only for a clear sentence in another one. */
export function detectLanguage(text: string, known: Lang | null = null): Lang | null {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  // Place names borrow words from every language: "Chor Bazaar", "Naan Corner". In a message about a place,
  // a capital letter inside the sentence marks a name, and names say nothing about the language.
  const spoken = mayLocateSomeone(text) ? text.replace(/(?<=\S\s+)[A-Z]\w*/g, ' ') : text;
  const words = spoken.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0 || words.join() === 'hai') return null; // digits or punctuation only; "Hai" alone is a Tamil "hi"
  if (words.every((w) => NEUTRAL.has(w) || (known && BORROWED.has(w.replace(/(.)\1+$/, '$1'))))) return null;
  const english = words.filter((w) => ENGLISH_GRAMMAR.has(w)).length;
  // "Thik h", but "h no 5" is a house number.
  const hindi = words.filter((w, i) => HINGLISH_MARKERS.has(w) || (w === 'h' && i > 0 && !/^(no|block|number)$/.test(words[i + 1] ?? '')));
  // "Aana" is "but" in Tamil and "come" in Hindi: between the two, the larger number of words decides.
  const tamil = words.filter((w) => ROMAN_TAMIL.has(w) || ROMAN_TAMIL_WORD.test(w) || (known === 'ta' && TAMIL_BESIDE.has(w))).length;
  if (tamil && (known === 'ta' || tamil > hindi.filter((w) => w !== 'aana').length)) return 'ta';
  if (known === 'ta') return english >= 2 && !hindi.length ? 'en' : null;
  // "1499 is too much yaar", "send it to my ghar by evening": one Indian word does not make an English sentence Hinglish.
  const sure = words.filter((w) => ENGLISH_GRAMMAR.has(w) && !ALSO_HINDI.has(w)).length;
  if (
    hindi.length &&
    known !== 'hi' &&
    known !== 'hinglish' &&
    ((sure >= 1 && hindi.every((w) => FILLER.has(w))) || (sure >= 2 && hindi.length === 1))
  )
    return 'en';
  if (hindi.length) return known === 'en' && hindi.every((w) => FILLER.has(w)) ? null : 'hinglish';
  if (known && known !== 'en' && english < 2) return null;
  // "Flat 7, Lakshmi Apartments, Anna Nagar" is not a switch to English. The conversation keeps its language.
  if (namesAPlace(text) && !words.some((w) => ENGLISH_WORDS.has(w))) return null;
  return 'en';
}

/** "Flat 302, Green Heights, near City Mall": what stands between the names is English. Enough for a customer of whom we know no language. */
export const namesAPlaceInEnglish = (text: string): boolean =>
  /\b(?:near|behind|opposite|beside|next to|in front of)\b/i.test(text) && !/[^\x00-\x7F]/.test(text);

/** 31% of NDRs carry no preferred language. In the pilot data each city maps to exactly one. */
const CITY_DEFAULT: Record<string, Lang> = {
  delhi: 'hi',
  mumbai: 'hi',
  patna: 'hi',
  lucknow: 'hi',
  jaipur: 'hi',
  pune: 'en',
  hyderabad: 'en',
  bengaluru: 'en',
  bangalore: 'en',
  chennai: 'ta',
  coimbatore: 'ta',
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
