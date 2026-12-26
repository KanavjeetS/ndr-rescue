// The part of the day and the clock times in a customer's message. We book three slots, so an hour is turned into the slot
// that keeps it; the hour itself stays readable for the reply ("I can't promise after 6").
import type { HourWish, Slot } from '../types.ts';
import {
  ASK,
  AWAY,
  D,
  DAY_MONTH,
  DAY_PATTERNS,
  EVENT,
  FIRST_DAY,
  FIRST_SLOT,
  GONE,
  LEFT_OUT,
  NOT,
  NOT_ABOUT_TIME,
  NOT_THERE,
  OFFICE,
  OR,
  re,
  REPLACED,
  S,
  SINCE,
  SLOT_PATTERNS,
  STOP_AT,
  TIME_UNIT,
  TOKEN,
  TOMORROW,
  withoutAlso,
  word,
} from './dayWords.ts';

/** `at`: the hour was named as such ("5 baje", "around 5"), not as a beginning ("after 5"). */
type Hours = HourWish & { at?: true };

// ---- one plain form -------------------------------------------------------------

// "paanch baje", "पाँच बजे", "அஞ்சு மணிக்கு", "five o'clock": hours written as words.
const HOUR_WORDS = [
  'onnu|ek|एक|ஒரு|one|pehli|पहली|ஒண்ணாம்|ஒன்றாம்|onna+m',
  'rendu|do|दो|ரெண்டு|இரண்டு|two|ரெண்டாம்|இரண்டாம்|renda+m',
  'moonu|teen|तीन|மூணு|மூன்று|three|மூணாம்|மூன்றாம்|moona+m',
  'naa?lu|cha+r|चार|நாலு|நான்கு|four|நாலாம்|நான்காம்|naala+m',
  'an+ju|aindh?u|pa+n?ch|पाँच|पांच|அஞ்சு|ஐந்து|five|அஞ்சாம்|ஐந்தாம்|anja+m',
  'aa?ru|chh?[ae]h?|छह|छः|छे|ஆறு|six',
  'ezh?u|sa+t|सात|ஏழு|seven',
  'ettu|a+th|आठ|எட்டு|eight',
  'on?mbadh?u|nau|नौ|ஒன்பது|nine',
  'path+u|das|दस|பத்து|ten',
  'gya+rah?|ग्यारह|பதினொரு|பதினோரு|eleven',
  'ba+rah?|बारह|பன்னிரண்டு|பன்னெண்டு|twelve',
];
/** "तीस तारीख", "unnees tarikh ko": 13 to 31. The first twelve stand above. */
const DATE_WORDS = [
  'terah|तेरह',
  'cha?u?dah|चौदह',
  'pandrah|पंद्रह|पन्द्रह',
  'solah|सोलह',
  'satrah|सत्रह',
  'at+ha+rah|अठारह|अट्ठारह',
  'un+[ie]+s|उन्नीस',
  'bees|bis|बीस',
  'ik+[ie]+s|इक्कीस',
  'bai+s|बाईस|बाइस',
  'tei+s|तेईस|तेइस',
  'chau?bis|चौबीस',
  'pach+[ie]+s|पच्चीस',
  'ch?hab+[ie]+s|छब्बीस',
  'sat+a+i+s|सत्ताईस|सत्ताइस',
  'at+h?a+[ie]+s|अट्ठाईस|अट्ठाइस|अठाईस',
  'unt[ie]+s|उनतीस|उन्तीस',
  't[ie]+s|तीस|முப்பது',
  'ik+at+[ie]+s|इकत्तीस|इकतीस|முப்பத்தி ஒன்று|முப்பத்தொன்று',
];
const DATE_WORD = '\\s*(?:ta+ri?e?[kq]h?|th?e+dh?i|तारीख|தேதி|ஆம் தேதி)';
const HALF = 'sa+dh?e|साढ़े|साढे|half past';
const WORDS_IN_DIGITS = [...HOUR_WORDS, ...DATE_WORDS].map(
  (words, i) =>
    [
      new RegExp(
        `(?<=(?:${HALF}|sa[vw]a|सवा|paune|पौने)\\s+)${word(words)}|${word(words)}(?=${i < 12 ? `\\s*(?:${TIME_UNIT})|` : ''}${DATE_WORD})`,
        'giu',
      ),
      String(i + 1),
    ] as const,
);
/** Quick typing around a time: "6 bje k baad", "7 se phle", "b4 5", "5.30", "saade 5". */
/** "Not tomorrow, the day after that", "kal nahi, uske agle din": counted from the tomorrow they name. */
const NEXT_TO_IT = new RegExp(
  `((?:${TOMORROW}|\\bkal\\b|(?<![\\p{L}\\p{M}])(?:कल|நாளை))[^.!?।]{0,24}?)(?:\\b(?:the )?(?:next day|day after)\\b(?! ?tomorrow)(?: that)?|\\bus ?ke agle din\\b|उसके अगले दिन|(?:அதுக்கு|அதற்கு) அடுத்த நாள்|\\bath?ukku adutha naa?l\\b)`,
  'giu',
);
const TYPED: [RegExp, string][] = [
  [NEXT_TO_IT, '$1 parso'],
  [/\b(?:b4|befor|bfr)\b/giu, 'before'],
  [/\baf(?:t|tr|er|te)\b(?=\s+\d)/giu, 'after'],
  [/\bk[ei]?\s+(?:ba+[dt]|bd)\b/giu, 'ke baad'],
  [/\b(?:se|sey?|say|ke?|kay)\s+(?:pe?h[ea]?le?y?|phele|pehley?|pahley?)\b/giu, 'se pehle'],
  [/(?<=\d ?)(?:ba?je?y?|bajhe|bjy|vaje)\b/giu, ' baje'],
  [/(?<=\d ?)o'? ?clo?c?k?\b/giu, " o'clock"],
  [/(?<![\d.:₹])(1[0-2]|[1-9])[.;]([0-5]\d)(?![\d:/]|\.\d)/gu, '$1:$2'],
  [/(?<!\d)(1[0-2]|[1-9])([0-5]\d) ?(?=[ap]\.?m\b)/giu, '$1:$2 '],
  [/(?<=\b(?:around|about|at|by|after|before|till|until) )(1[0-2]|[1-9])(15|30|45)(?!\d|\s*(?:rs|rupees?|\/-))/giu, '$1:$2'],
  [new RegExp(`${word(HALF)}\\s+(\\d{1,2})(?!\\d)`, 'giu'), '$1:30'],
  [/(?:\bsa[vw]a|सवा)\s+(\d{1,2})(?!\d)/giu, '$1:15'],
  ...Array.from({ length: 12 }, (_, i): [RegExp, string] => [new RegExp(`(?:\\bpaune|पौने)\\s+${i + 1}(?!\\d)`, 'giu'), `${i || 12}:45`]), // "paune 6" is 5:45
  ...[
    'dedh|डेढ़|डेढ|ஒன்றரை|ஒன்னரை|onnarai|ondrarai',
    'dhai|ढाई|ரெண்டரை|இரண்டரை|rendarai|irandarai',
    'மூணரை|மூன்றரை|moonarai|munarai',
    'நாலரை|நான்கரை|naalarai|nalarai',
    'அஞ்சரை|ஐந்தரை|anjarai|anjerai',
    'ஆறரை|aararai|ararai',
    'ஏழரை|ezharai|elarai',
    'எட்டரை',
    'ஒன்பதரை',
    'பத்தரை',
    'பதினொன்றரை',
    'பன்னிரண்டரை|பன்னெண்டரை',
  ].map((words, i): [RegExp, string] => [new RegExp(`${word(words)}(?=\\s*(?:baje|बजे|மணி|mani))`, 'giu'), `${i + 1}:30`]),
  [/(?<=\d ?)mani[ ]?k+u?l+a/giu, 'mani kulla'], // "2 manikulla"
  [/(?<=\d)\s*(?:ish)\b/giu, ' baje'],
  [/\bnew year'?s?'? eve\b/giu, '31 dec'],
  [/(?<!after )\bnew year'?s? day\b/giu, '1 jan'],
  [/\b(?:instead of|rather than)\b/giu, 'in place of'], // "instead" alone opens a new wish, this does not
  [/[.,;]+\s*(?=(?:or|ya|या|illan+a|இல்லன்னா|இல்லனா|அல்லது|if not|nahi+n? to+h?|nhi to+h?|नहीं तो|नही तो)\s)/giu, ' '], // "tomorrow, or Wednesday" is one choice
  [/\ba+j ka?l\b/giu, 'aaj ya kal'], // "aaj kal me" is today or tomorrow; "aajkal" is nowadays and names no day
];
/** A message with its hours in digits and its short forms written out. Reading it twice changes nothing. */
export function plainTime(text: string): string {
  const digits = WORDS_IN_DIGITS.reduce((s, [re, n]) => s.replace(re, n), text);
  return homeLate(TYPED.reduce((s, [re, to]) => s.replace(re, to), digits));
}

// ---- clock times ------------------------------------------------------------------

const HOUR = `(?<![\\d/:.₹])(\\d{1,2})(?!\\d)(?::([0-5]\\d))?\\s*(${TIME_UNIT})?(?![\\d:/])`;
/** "2 days", "3 calls", "5 rs", "4th floor", "2 jan": a number that counts something else. */
const COUNTS =
  '(?!\\s*-?\\s*(?:st|nd|rd|th|\\+|%|days?|din|दिन|நாள்|na+l|weeks?|haft[ae]|months?|h(?:ou)?rs?|gha?nt[ae]|घंट\\S*|मिनट|நிமிஷ\\S*|min\\w*|times?|ba+r|बार|calls?|attempts?|tries|people|persons?|log|rs|rupees?|rupay\\w*|percent|km|kg|items?|pcs|pieces?|orders?|parcels?|digits?|cross|floor|main|street|ko|को|tari[kq]h?|ta+reekh|तारीख|தேதி|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?![\\p{L}\\p{M}]))';
const DOOR =
  '(?<!-)(?<!\\b(?:flat|no|number|house|plot|door|sector|gali|block|room|shop|phase|ward|road|floor|rs)\\.?\\s*(?:(?:is|no|hai)\\.?\\s+)?)';
const RANGE = re(
  `(between|from|around|time)?\\s*${DOOR}${HOUR}${COUNTS}\\s*(-|–|/|to|and|or|ya|या|till|se|से|முதல்|mudhal|\\p{M}*(?:லேருந்து|லிருந்து|லயிருந்து|யிலிருந்து|ல இருந்து)|(?:la )?(?:le?r|la?ir|ir)u?n[dt]h?u|\\s)\\s*${HOUR}${COUNTS}(?!\\s*(?:ke ba+d|se pehle|के बाद|से पहले|மேல|\\p{M}*க்கு மேல))(\\s*(?:ke (?:beech|bich)|के बीच|kulla|க்குள்ள?))?`,
);
const AFTER = re(
  `(?<![\\p{L}\\p{M}])(?:after|post|past|from)\\s+(?:around |about |only )?${HOUR}${COUNTS}|${DOOR}${HOUR}${COUNTS}\\s*(?:ke ba+d|के बाद|ke upar|onwards?|(?:\\p{M}*க்கு|k*u)?\\s*(?:${word('me+la\\w*|apr[ou]m|ap+[uo]*ram|piragu')}|மேல\\S*|அப்புறம்|பிறகு|பின்ன\\S*))`,
);
const BEFORE = re(
  `(?<![\\p{L}\\p{M}])(before|by|till|until|til|upto|within)\\s+(?:around |about )?${HOUR}${COUNTS}|${DOOR}${HOUR}${COUNTS}\\s*(?:(se pehle|से पहले|(?:\\p{M}*க்கு|k*u)?\\s*(?:முன்\\S*|mun+[ae]\\w*))|(?:tak|तक|ke andar|के अंदर|(?:\\p{M}*க்க?ு?|k*u)?\\s*(?:kull?a\\w*|உள்ள\\S*|வரை\\S*|varai\\w*)|க்குள்\\S*)(?![\\p{L}\\p{M}]))`,
);
const AT = re(
  `(?:(?<![\\p{L}\\p{M}])(at|around|about)\\s+)?${DOOR}${HOUR}${COUNTS}(\\s*(?:ke aa?s ?pa+s|k aa?s ?pa+s|के आ?स ?पास|\\p{M}*க்கு|or so))?`,
);

const NEG = new RegExp(`^\\s*(?:(?!${word(`${ASK}|pehle|baad|पहले|बाद`)})${TOKEN}\\s+){0,3}${word(NOT)}`, 'iu');
/** "Dont come before 7", "I won't be home before 6". */
const NEG_BEFORE = new RegExp(`(?:\\bnot|n[o']?t|\\bnever|\\bnobody|\\bno ?one|${word('nahi+n?|nhi|नहीं|नही')})[^.,;!?।]{0,28}$`, 'iu');
/** Where they are until then: "office till 5:30", "5 baje tak meeting". From that hour on they are home. */
const AT_WORK = word(
  `office|ofc|work|working|shop|duty|shift|class(?:es)?|college|school|job|kaam|ऑफिस|ऑफ़िस|काम|ड्यूटी|ஆபீஸ்\\S*|ஆஃபீஸ்\\S*|officela|velai\\w*|வேலை\\S*|${AWAY}|${EVENT}`,
);
const AT_WORK_NOW = new RegExp(AT_WORK, 'iu');
/** "I have a meeting at 5", "kal 5 baje flight hai": the hour of something else. "The meeting ends at 5" is when they are free. */
const EVENT_THEN = new RegExp(`${word(`${EVENT}|${AWAY}`)}(?!.*\\b(?:ends?|over|khatam|finish\\w*|free)\\b)`, 'iu');
/** They come home then. Nobody comes home at 9 in the morning. */
const COMING = word(
  '(?:reach|get|come|coming|back|return)\\w*(?: back| my)? home|back(?! (?:the|it|to))|return(?:ing)?|get free|ghar(?: \\S+)? (?:aa?t|aa?u|pahu|laut|aa ?ja)\\w*|aat[aei]|aa?u+ng[ai]|laut\\w*|pahu[nc]+h?(?:t|u)\\w*|free ho\\w*|आत[ाीे]|आऊ\\S*|लौट\\S*|पहु[ँं]च\\S*|var(?:uv|r)?en|va(?:nth|ndh)?uduven|வருவேன்|வந்துடுவேன்|வந்துருவேன்',
);
const COMES = new RegExp(`${COMING}|\\bhome\\b`, 'iu'),
  COMES_HOME = new RegExp(COMING, 'iu');
/** "आ जाऊंगा 5 बजे तक", "wapas aa jaunga 5 baje tak": home by then, and free from then on. */
const HOME_BY = /(?:आ जाऊ\S*|आऊ\S*|लौट\S*|पहु[ँं]च\S*|\baa ?jau\w*|\baau?ng[ai]|\blaut\w*|\bpahu[nc]\w*)(?: (?:घर|ghar|करीब|lagbhag|around))*[\s,]*$/iu;
const I_WILL_COME = /^\s*(?:घर |ghar |वापस |wapas )?(?:आ जाऊ\S*|आऊ\S*|लौटू\S*|पहु[ँं]चू\S*|aa ?jau\w*|laut ?jau\w*|pahu[nc]\w*u\w*)(?![\p{L}\p{M}])/iu;
/** "8 baje ke baad ghar pe rehta hu", "office se late aata hu", "8 மணிக்கு மேல தான் வீட்ல இருப்பேன்": they are home only then, so 8 is 8 at night. */
const HOME_LATE =
  /\bghar (?:pe|par|pr|me|mein) (?:hi )?(?:re?ht[ai]|rahung[ai]|hot[ai]|hu|hoon|hun|milung[ai]|milt[ai])\b|\blate (?:aa|ho|se|pahu|laut|reach|come)|\b(?:come|reach|get|back|return)\w*(?: home)? late\b|घर (?:पे|पर|में?) (?:ही )?(?:रह|हो|हूँ|हूं|मिल)|(?:लेट|देर से) (?:आ|हो|लौट|पहु)|வீட்(?:ல|டில்|டுல) (?:தான் )?இருப்|\b(?:dh?an|tha+n) (?:veet(?:la|il|tula) )?irup+e+n\b|\bveet(?:la|il|tula) (?:dh?an |tha+n )?irup+e+n\b/iu;
const ALL_DAY = /\b(?:all|whole|entire|full) day\b|\b(?:din bhar|pu+ra din)\b|दिन भर|पूरा दिन|நாள் ?(?:பூரா|முழு)/iu;
const REACH = new RegExp(`\\b(?:i|we|he|she|they|i'?ll|husband|wife|son)\\b.*\\b(?:reach|come|get|finish)\\b`, 'iu');
/** "I won't be home after 3", "nobody is there until 5": the words before or behind the hour. */
const NOT_HOME = `(?:not|\\w*n[o']?t|wont|cant|nobody|no ?one)\\s+(?:(?:will|is|be|at|in|going to)\\s+){0,3}(?:home|there|available|around|here|in town)`;
const NOT_HOME_BEFORE = new RegExp(`${NOT_HOME}\\s*(?:${D}\\s*)?$`, 'iu'),
  NOT_HOME_BEHIND = new RegExp(`^[^.,;!?।]{0,20}\\b${NOT_HOME}`, 'iu');
/** "After 3 I am busy", "5 ke baad meeting hai": they are free before it. Not "6 ke baad office se", which is the way home. */
const BUSY_NEXT = new RegExp(
  `^\\s*(?:(?!${word(`${ASK}|from|se|से|free|home|ghar|घर`)})${TOKEN}\\s+){0,3}${AT_WORK}(?!\\s*(?:se|से|ends?|over|khatam|खत्म|finish|free|முடி))`,
  'iu',
);
const LEAVES = word(
  'leav(?:e|ing)|go(?:ing)? out|step(?:ping)? out|start(?:ing)? for|go(?:ing)? to (?:work|office|college|school)|nikal\\w*|nikl\\w*|(?<!\\ba+ ?)(?:chala |chali )?ja(?:na|t[aei]|u+ng[ai]|una)|ja rah[aei]|निकल\\S*|(?<!आ ?)जाना|जात[ाीे]|जाऊ\\S*|जा रह[ाीे]|k[ei]la?mb\\w*|po(?:iduven|ganum|ren)|கிளம்ப\\S*|கெளம்ப\\S*|போகணும்|போயிடுவேன்|போறேன்',
);
/** Around an hour: "11 baje mujhe nikalna hai", "I leave the house at 1". */
const THEN_LEAVES = new RegExp(`^\\s*(?:(?!${word(`${ASK}|ho|mil`)})${TOKEN}\\s+){0,4}${LEAVES}`, 'iu');
const LEAVES_AT = new RegExp(`${LEAVES}(?:\\s+${TOKEN}){0,4}\\s*$`, 'iu');
export const GOES_OUT = new RegExp(`${LEAVES}|${AT_WORK}`, 'iu');
/** "Office se 6 baje nikalta hu", "I leave work at 6": from then on they are on the way home. */
const FROM_WORK =
  /\b(?:leave|leaving) (?:from )?(?:the |my )?(?:office|work|college|school|shop)\b|\b(?:office|kaam|duty|college|shop) se\b|(?:ऑफिस|ऑफ़िस|काम|ड्यूटी|कालेज|कॉलेज) से/iu;
const AFTER_THAT =
  /\bafter th[ai]?t\b|\bafter tht\b|\b(?:us|is)ke baad\b|उसके बाद|(?:அதுக்கு|athuku|adhuku|athukku|adhukku) ?(?:அப்புறம்|அப்பறம்|ap+[ua]?ram|apr[ou]m)/iu;
/** "Call me at 5" is an hour for a call, not for the parcel. */
const CALL = /\b(?:call|phone|ring)\b|फोन|फ़ोन|कॉल|கால் ப|போன்/iu;
/** "I have an appointment at 11, come before that." */
export const BEFORE_THAT =
  /\bbefore th[ai]?t\b|\b(?:us|is)(?:ke|se) (?:pe?h[ea]?le?|phele)\b|उस(?:के|से) पहले|(?:அதுக்கு|ath?uku|adhuku|ath?ukku|adhukku) ?(?:முன்\S*|mun+\w*)/iu;
/** "He came at 5", "5 baje ghar pe tha": the time of something that is over. */
const OVER =
  /\b(?:was|were|came|called|wait\w*|went|tried|th[ai]|kiya|aa?ya|gaya|gayi)\b|\b(?:hai|gaye|aaye|rahe) the\b|(?<![\p{L}\p{M}])(?:था|थी|थे|आया|आए|आये|गया|किया)(?![\p{L}\p{M}])|வந்த(?:ாங்க|ார்|ான்)|இருந்தே|\birund?h?en\b/iu;
const ASKS = new RegExp(word(ASK), 'iu');
const EARLY = /\bsub(?:ah?|he)\b|\bmo?r+n\w*g?\b|सुबह|காலை|\bka+lai/iu;
const DARK = /\bni(?:ght|te)\b|\braat\b|रात|இரவு|ராத்திரி|நைட்|\bev(?:e\b|e?n+i?n*g)|\bsh?a+m\b|शाम|மாலை|சாய/iu;

/** The hours in a message. A named beginning or end is stronger than an hour somebody leaves, comes home or mentions. */
/** "Evening means what, till 9?": a question about our hours. */
export const MEANS_WHAT =
  /(?:\b(?:morning|afternoon|evening|subah|dopahar|shaa?m) (?:means?|matlab|yaa?ni|ka matlab)\b|(?:सुबह|दोपहर|शाम) (?:का )?(?:मतलब|यानी)|(?:காலை|மதியம்|மாலை)(?:ன்னா| என்றால்))[^.!]*/giu;

/** "Office till 5, after that I am home" begins at 5. "Home till 5, not after that" ends there. */
function homeAfterThat(text: string): boolean {
  const m = AFTER_THAT.exec(text);
  if (!m) return false;
  const next = text.slice(m.index + m[0].length).split(/[.,;!?।\n]/u)[0];
  return !(NEG.test(next) || THEN_LEAVES.test(next) || AT_WORK_NOW.test(next) || /\b(?:not|nobody|no one|never) $/iu.test(text.slice(0, m.index)));
}

const EIGHT_OR_NINE = re(
  `(?<![\\d/:.₹])([89](?::[0-5]\\d)?)(?![\\d/:.])(\\s*(?:o'?clock|baje|bje|बजे|மணி|mani(?:k+[ui])?\\b))?(?!\\s*[ap]\\.?m)${COUNTS}`,
);
const isAfter = (pre: string, post: string): boolean =>
  /\bafter (?:only )?$/iu.test(pre) || /^(?:க்கு|\s*k*u\b)?\s*(?:ke ba+d|k ba+d|के बाद|மேல|me+la|அப்புறம்)/iu.test(post);
/** "8 baje ke baad" from somebody who is home only then. */
function homeLate(text: string): string {
  if (!(HOME_LATE.test(text) || FROM_WORK.test(text)) || EARLY.test(text) || ALL_DAY.test(text)) return text;
  return text.replace(EIGHT_OR_NINE, (all: string, hour: string, _unit: string | undefined, at: number) =>
    isAfter(text.slice(0, at), text.slice(at + all.length)) ? `${hour} pm` : all,
  );
}
/** We offered the evening, and they answer "ok, after 8" or "haan 9 baje aana": that is at night, whatever a bare 8 means elsewhere. */
export function inTheEvening(text: string, agreed: boolean): string {
  if (EARLY.test(text)) return text;
  return text.replace(EIGHT_OR_NINE, (all: string, hour: string, unit: string | undefined, at: number) => {
    const pre = text.slice(0, at),
      post = text.slice(at + all.length);
    return isAfter(pre, post) || (agreed && (unit || /\b(?:by|before|around|about|at|till|until|come|post) (?:only )?$/iu.test(pre)))
      ? hour + ' pm'
      : all;
  });
}

/** "10 baje tak ghar par, uske baad office": what stands behind this comes after the hour. Where they are until then stands before it. */
const THEN =
  /\b(?:(?:us|is) ?ke baad|after (?:that|th[ai]?t)|then|phir|fir|ap+[ua]?ram|apr[ou]m|adhukapram)\b|उसके बाद|(?<![\p{L}\p{M}])फिर(?![\p{L}\p{M}])|அப்புறம்|அப்பறம்|அதுக்கப்|பிறகு/iu;
const AT_HOME = /\b(?:ghar|home|veetl\w*|veetil|veetula)\b|घर|வீட்/iu;

const R = String.raw;
/** Where people go in the morning. "7 baje office jaane se pehle", "before I leave for college": until then they are home. */
const WORK = R`(?:office|college|school|work|job|duty|kaam|velai\w*|(?:ऑफिस|ऑफ़िस|कॉलेज|स्कूल|काम|ड्यूटी|जॉब)|(?:ஆபீஸ்|ஆஃபீஸ்|ஆபிஸ்|காலேஜ்|ஸ்கூல்|வேலை)[\p{L}\p{M}]*)`;
export const BEFORE_WORK = R`(?:${WORK}(?: ?ku+| ?க்கு)? (?:munn?[ae]\w*|முன்[\p{L}\p{M}]*)|${WORK} (?:se|से) (?:pe?hle|पहले)|${WORK}(?: (?:ke liye|के लिए))? (?:(?:ja+ne|nikalne) (?:se|ke) pe?hle|(?:जाने|निकलने) (?:से|के) पहले)|${WORK}(?: ?ku+)? (?:(?:po(?:ra|gura|radh?|gum)|k[ei]la?mb[ua]?r?a?)\w* mun\w*|(?:போ|கிளம்ப|கிளம்பு|கெளம்பு|செல்)[\p{L}\p{M}]* முன்[\p{L}\p{M}]*)|before (?:i |we |my |he |she )?(?:am |is )?(?:go(?:ing)?|leav(?:e|ing)|start(?:ing)?)(?: out)?(?: (?:to|for))?(?: my| the)? ${WORK})`;
/** "9 baje college jaane se pehle": before 9. */
export const BEFORE_THEY_LEAVE: [RegExp, string][] = [
  // "9 baje bachho ko school chhodne ke baad": after 9
  [/(\d{1,2} *(?:baje|bje)) (?:\w+ ){0,3}(?:school|college|office|station) (?:chh?od\w*) ke ba+d\b/giu, '$1 ke baad'],
  [/(\d{1,2} *बजे) (?:\S+ ){0,3}(?:स्कूल|कॉलेज|ऑफिस|स्टेशन) छोड़\S* के बाद/gu, '$1 के बाद'],
  [new RegExp(R`(\d{1,2}(?::\d\d)?) *(?:बजे)[\s,]+(?:मेरे |मुझे )?${BEFORE_WORK}`, 'giu'), '$1 बजे से पहले'],
  [new RegExp(R`(\d{1,2}(?::\d\d)?) *(?:மணிக்கு|மணி)[\s,]+(?:நான் )?${BEFORE_WORK}`, 'giu'), '$1 மணிக்கு முன்'],
  [new RegExp(R`(\d{1,2}(?::\d\d)?) *(?:baje|bje|mani(?:k+u)?|am|o'?clock)[\s,]+(?:mujhe |mere |naan )?${BEFORE_WORK}`, 'giu'), '$1 baje se pehle'],
];

function readHours(raw: string): Hours | undefined {
  if (!/\d/.test(raw)) return undefined;
  const day = '\uE000';
  // "Mrs Thomas in 12B" is a door, not an hour.
  raw = raw.replace(MEANS_WHAT, ' ').replace(/\b\d{1,4}[b-gj-nq-z]\b/giu, ' ');
  const text = DAY_PATTERNS.reduce((s, p) => s.replace(p.re, day), plainTime(raw).replace(DAY_MONTH, day)); // "after 2 days" and "after Jan 2" are no hours
  const found: { rank: number; from?: number; to?: number }[] = [];
  const that = homeAfterThat(text),
    beforeThat = BEFORE_THAT.test(text);
  for (const part of text.split(/[.,;!?।]+(?!\d)|\n/u)) {
    if ((OVER.test(part) || CALL.test(part)) && !ASKS.test(part)) continue;
    const comes = COMES.test(part) && !/\bcall\b/iu.test(part);
    /** Bare hours from 1 to 7 are in the afternoon or evening here, 8 to 12 before noon, unless the words say otherwise. */
    const clock = (h: string, min = '', unit = ''): number => {
      const n = Number(h),
        m = Number(min || 0) / 60;
      if (/^p/iu.test(unit)) return (n < 12 ? n + 12 : n) + m;
      if (/^a/iu.test(unit) || (EARLY.test(part) && n < 12)) return (n === 12 ? 0 : n) + m;
      return (n >= 1 && (n <= 7 || (n < 12 && (DARK.test(part) || comes))) ? n + 12 : n) + m;
    };
    // "Not after 8", "before 8": our first slot starts at 8 in the morning, so without more words it is the evening.
    const end = (h: number, unit?: string) => (h === 8 && !/^[ap]/iu.test(unit ?? '') && !EARLY.test(part) ? 20 : h);
    let rest = part.replace(RANGE, (all, cue, h1, m1, u1, sign, h2, m2, u2, between) => {
      const a = Number(h1) + Number(m1 || 0) / 60,
        b = Number(h2) + Number(m2 || 0) / 60;
      const long = (b - a + 12) % 12 || 12; // hours between them on a clock face
      const atWork = text.includes(day) && /^(?:to|till|se|से)$/iu.test(sign) && AT_WORK_NOW.test(part) && !ASKS.test(part);
      const named = cue || u1 || u2 || between || atWork;
      const near = part.includes(day) || part.trim().split(/\s+/).length <= 6;
      if (
        b > 24 ||
        a > 24 ||
        (/^(?:\s|or|ya|या)/iu.test(sign) && !u2) ||
        (!named && (!near || !isHourRange(a, b))) ||
        (sign === '/' && !u2 && !new RegExp(`${day}\\s*${h1}/`, 'u').test(part))
      )
        return all;
      const to = a > 12 ? b : undefined;
      const from = u2 && !u1 ? clock(h2, m2, u2) - long : clock(h1, m1, u1);
      const at = part.indexOf(all),
        pre = part.slice(0, at),
        post = part.slice(at + all.length);
      if (NEG.test(post) || NOT_HOME_BEHIND.test(post) || NOT_HOME_BEFORE.test(pre)) return ' '; // "2 se 4 ghar pe nahi hu"
      // "Tomorrow office 10 to 6": they are free from 6 on.
      if (atWork) {
        found.push({ rank: 2.5, from: to ?? from + long });
        return ' ';
      }
      found.push({ rank: 4, from, to: to ?? from + long });
      return ' ';
    });
    const take = (source: RegExp, read: (g: string[], pre: string, post: string) => void) => {
      rest = rest.replace(source, (all: string, ...g) => {
        const at = g.findIndex((x) => typeof x === 'number') as number,
          whole = g[at + 1] as string,
          pos = g[at] as number;
        read(g.slice(0, at) as string[], whole.slice(0, pos), whole.slice(pos + all.length));
        return ' ';
      });
    };
    take(AFTER, ([h1, m1, u1, h2, m2, u2], pre, post) => {
      if (Number(h1 ?? h2) > 24) return;
      const h = h1 ? clock(h1, m1, u1) : clock(h2, m2, u2);
      const ends =
        NEG.test(post) ||
        /\b(?:not|no|never) $/iu.test(pre) ||
        NOT_HOME_BEFORE.test(pre) ||
        (!comes && BUSY_NEXT.test(post)) ||
        (NEG_BEFORE.test(pre) && ASKS.test(pre)) ||
        THEN_LEAVES.test(post);
      found.push(ends ? { rank: 3, to: end(h, u1 ?? u2) } : { rank: 3, from: h });
    });
    take(BEFORE, ([cue, h1, m1, u1, h2, m2, u2, first], pre, post) => {
      if (Number(h1 ?? h2) > 24) return;
      const h = h1 ? clock(h1, m1, u1) : clock(h2, m2, u2);
      const until = !first && !/^(?:before|by|within)$/iu.test(cue ?? '');
      const iCome = until && (HOME_BY.test(pre) || I_WILL_COME.test(post));
      const home = iCome || (until ? COMES_HOME.test(post) : COMES.test(pre)) || (/^by$/iu.test(cue ?? '') && REACH.test(pre));
      const [near, ...later] = post.split(THEN);
      const stays = later.length > 0 && AT_HOME.test(near) && !NEG.test(near);
      const works = until && !stays && AT_WORK_NOW.test(pre + post);
      const begins =
        (that && !ASKS.test(pre)) ||
        NEG.test(post) ||
        (until && NOT_HOME_BEHIND.test(post)) ||
        NEG_BEFORE.test(pre) ||
        (home && (iCome || !ASKS.test(pre))) ||
        works;
      // Nobody is "at work till 8" in the morning. An hour after "after" is the plan, and stronger than this reason for it.
      found.push(
        begins
          ? { rank: works ? 2.5 : 3, from: works && h >= 7 && h < 10 && !/^[ap]/iu.test(u1 ?? u2 ?? '') ? h + 12 : h }
          : { rank: 3, to: end(h, u1 ?? u2) },
      );
    });
    take(AT, ([cue, h1, m1, u1, about], pre, post) => {
      if ((!cue && !m1 && !u1 && !about) || Number(h1) > 24) return;
      if (EVENT_THEN.test(part) && !ASKS.test(part) && !comes) return;
      const h = clock(h1, m1, u1);
      const leaves = beforeThat || (!FROM_WORK.test(part) && (LEAVES_AT.test(pre) || THEN_LEAVES.test(post)));
      if (!leaves && (NEG.test(post) || /\b(?:not|nahi+n?) $/iu.test(pre))) return; // "make it 5, not 3"
      const home = FROM_WORK.test(part) || comes;
      if (!/^\s*(?:வந்த|vanth|vandh)\S*\s+\S+\s+(?:மாட்ட|maat)/iu.test(post)) found.push(leaves ? { rank: 2, to: h } : { rank: home ? 2 : 1, from: h });
    });
  }
  const last = (key: 'from' | 'to') =>
    found
      .filter((x) => x[key] !== undefined)
      .sort((a, b) => a.rank - b.rank)
      .at(-1);
  const from = last('from'),
    to = last('to');
  const range = found.filter((x) => x.rank === 4).at(-1);
  if (range) return { from: range.from, to: range.to };
  if (from && to && to.to! > from.from!) return { from: from.from, to: to.to };
  const one = !to || (from && from.rank >= to.rank) ? from : to;
  if (!one) return undefined;
  return one.to !== undefined ? { to: one.to } : { from: one.from, ...(one.rank === 1 ? { at: true as const } : {}) };
}

/** "12-2" and "7-8" are hours, "2-1" (2 January) is not: two hours at most four apart on a clock face. */
export function isHourRange(a: number, b: number): boolean {
  const long = (b - a + 12) % 12;
  return a >= 1 && a < 13 && b >= 1 && b < 13 && long > 0 && long <= 4;
}

/**
 * The hours a customer names, for the reply and the note: "after 6", "7 to 8", "11 ke pehle". Half past five is 17.5: we
 * repeat what they said and round nothing. "At 5" and
 * "around 5" give { from: 17, around: true }: we say it as "around 5", and the slot goes on. "I leave at 11" is { to: 11 }.
 */
export function hoursNamed(text: string): HourWish | undefined {
  const h = readHours(dropNegatedSlots(BEFORE_THEY_LEAVE.reduce((x, [re, plain]) => x.replace(re, plain), text)));
  if (!h) return undefined;
  return {
    ...(h.from !== undefined ? { from: h.from } : {}),
    ...(h.to !== undefined ? { to: h.to } : {}),
    ...(h.at && !AFTER_THAT.test(text) ? { around: true as const } : {}),
  };
}

export const HOURS: [Slot, number, number][] = [
  ['morning', 8, 12],
  ['afternoon', 12, 16],
  ['evening', 16, 20],
];
/** The slot that keeps the hour: "after 3" is the evening and "before 6" the afternoon, because half of the next slot or more would miss it. */
function slotOf({ from, to, at }: Hours): Slot | undefined {
  if (from !== undefined && (from < 5 || from >= 23)) return undefined;
  if (at) return from! < 12 ? 'morning' : from! < 16 ? 'afternoon' : 'evening';
  if (from !== undefined && to !== undefined) {
    const shared = HOURS.map(([, a, b]) => Math.min(b, to) - Math.max(a, from));
    if (Math.max(...shared) > 0) return HOURS[shared.indexOf(Math.max(...shared))][0];
  }
  if (from !== undefined) return HOURS.find(([, a, b]) => b - Math.max(a, from) >= 2)?.[0] ?? 'evening';
  return to! < 6 ? undefined : (HOURS.filter(([, a]) => to! - a > 2).at(-1)?.[0] ?? 'morning');
}

// ---- slots --------------------------------------------------------------------------

const SS = `${S}(?:\\s*(?:(?:/|&|,|or|and|aur|ya|या|और)\\s*)?${S})*`;
/** "Not evening or morning", with a word or a comma between: both are out. In "not evening afternoon" the second is what they want. */
const SS_JOINED = `${S}(?:\\s*(?:/|&|,|or|and|aur|ya|या|और)\\s*${S})*`;
const FILL = `in|at|the|be|there|it|want|able|to|come|send|deliver|bring|home|available|free|possible|around|during|on|this|that|${D}`;
const AVOIDED = (no: string) =>
  re(
    `(?:\\bna|\\bneither|(?<![\\p{L}\\p{M}])(?:न|ना))\\s+${S}\\s+(?:(?:aur|और)\\s+)?(?:na|न|ना|n?or)\\s+${S}`, // "na subah na dopahar". Not "aana na subah"
    `${SS}\\s+no(?=\\s*(?:[,.;!।]|$|and\\b|${S}))`, // "morning no, evening no". Not "morning no problem"
    `(?:\\b(?:not|don'?t|never|avoid|except|can'?t|cannot|won'?t|in place of${no})|மட்டும்\\s+வேண்டாம்)\\s+(?:(?:${FILL})\\s+){0,4}${SS_JOINED}`,
    `(?:${word(`${AWAY}|${EVENT}`)}|(?<!after )\\b(?:office|duty|work|class)\\b)\\s+(?:(?:in|at|on|the|hai|h|hu|hoon|rahega|during|है)\\s+){1,3}${SS}(?!\\s+(?:${TOKEN}\\s+)?${word(ASK)})`,
    // "I am busy tomorrow evening". Not "send it to the office tomorrow evening"
    `(?:${word(`${AWAY}|${EVENT}`)}|\\b(?:i(?:'?m| am|'?ll be| will be)|we(?:'?re| are|'?ll be| will be)) (?:in|at) (?:the |my )?(?:office|work|college|school))\\s+(?:(?:in|at|on|hai|h|hu|hoon|है|हूँ|हूं)\\s+){0,2}${D}\\s+(?:(?:in|at|the|ko|को)\\s+){0,2}${SS}(?!\\s+(?:${TOKEN}\\s+)?${word(ASK)})`,
    `${SS}\\s*(?:${REPLACED}|${LEFT_OUT})`,
    `${SS}\\s+(?:(?:ko|mein|me|mei|time|main|ghar|pe|par|को|में|मैं|घर|पर)\\s+){0,3}${word(NOT)}(?!\\s+aa?y[aei]\\b)`,
    `${SS}\\s+(?:(?!${STOP_AT}|${S}|${D})${TOKEN}\\s+){0,6}(?<!${word(`${OR}|ki|कि`)}\\s+)(?:${word(NOT)}${NOT_ABOUT_TIME}|${NOT_THERE}|${word(`${AWAY}|${EVENT}|${GONE}`)}|${word(OFFICE)}(?!\\s+(?:${TOKEN}\\s+){0,2}${word(ASK)}))`,
  );
/** "Dopahar tak office me hu", "busy till the afternoon": that part of the day and those before it. */
const BUSY_TILL = re(
  `(?:${S}\\s*(?:se|से|to)\\s+)?(${S})\\s*(?:tak|तक|வரை\\S*|varai\\w*)\\s+(?:(?!${word(ASK)}|${S})${TOKEN}\\s+){0,4}(?:${word(NOT)}${NOT_ABOUT_TIME}|${word(`${AWAY}|${EVENT}|${OFFICE}`)})`,
  `(?:${word(`${AWAY}|${EVENT}|${OFFICE}`)}|not (?:at )?home)\\s+(?:till|until|til|upto)\\s+(?:the\\s+)?(${S})`,
);
const EVERY_NO = AVOIDED('|no');
/** After "morning?" a "no evng" corrects us: it is the slot they want. */
const NO_CORRECTS = AVOIDED('');
/** "He comes only at night": when somebody else is back, not when to come. Our last slot ends at 8. */
const SOMEONE =
  "he|she|they|husband|wife|son|daughter|father|mother|brother|sister|papa|pati|avan|avar|aval|avanga|woh?|वो|वह|पति|पापा|அவன்|அவர்|அவள்|அவங்க|\\w+'s back";
const BACK =
  'back|return\\w*|comes?|coming|reach\\w*|aa?ye?ng?[ei]|aa?t[aei]|aayeg[ai]|laut\\w*|varuv\\w+|varuvan|varum|आए\\S*|आते|आता|लौट\\S*|வருவ\\S+';
export const NIGHT = '(?:night|nite|raat|रात|இரவு|நைட்)';
/** After a name ("Senthil Wednesday night dhaan varuvan") only a verb that cannot mean the customer or us. */
const COMES_BACK = 'comes|returns|reaches|will (?:be back|return|reach)|varuv[aā]n|varuvar|varuva|வருவா\\S+';
const NO_QUESTION = '[^.,;!?।]*(?:[.,;!।]|$)';
const SOMEONES_NIGHT = new RegExp(
  `(?:(?=[^.,;!?।]*${word(BACK)}${NO_QUESTION})${word(SOMEONE)}|(?<=(?:^|[.,;!?।])\\s*)\\p{Lu}\\p{Ll}+(?=\\s[^.,;!?।]*${word(COMES_BACK)}${NO_QUESTION}))[^.,;!?।]*?(?:${D}\\s*)?${word(NIGHT)}`,
  'gu',
);
/** The text without the night of their return and its day. "He comes at night, send it then" does name a time for us. */
export const withoutTheirNight = (text: string): string => (ANY_NIGHT.test(text) ? text.replace(SOMEONES_NIGHT, notTheirNight) : text);
const ANY_NIGHT = new RegExp(NIGHT, 'u'),
  LAST_NIGHT = new RegExp(`(?:${D}\\s*)?${word(NIGHT)}$`, 'u');
const notTheirNight = (found: string, at: number, whole: string): string =>
  /\b(?:then|tab|after that|us(?:ke)? (?:ba+d|time|waqt))\b|तब|उसके बाद|அப்போ/iu.test(whole.slice(at)) ? found : found.replace(LAST_NIGHT, '');
/** "Subah ghar pe tha", "yesterday evening", "good morning": a time that is over, or no time at all. */
const NO_TIME = re(
  `\\bgood\\s+${S}|\\b(?:came|called|waited)\\b[^.,;!?।]{0,20}${S}|\\byesterday\\s+(?:\\w+\\s+)?${S}|${S}\\s+(?:(?!${word(`${ASK}|cha+h?i+ye|चाहिए|bol[ae]|kaha|बोला|कहा`)}|${S})${TOKEN}\\s+){0,5}(?:th[ai]|था|थी|थे|aa?y[aei] the|came)(?![\\p{L}\\p{M}])`,
);

type SlotSigns = { text: string; hidden: string[]; found: { said: string; slot: Slot }[] };
function markSlots(raw: string, clean = (s: string) => s): SlotSigns {
  const found: SlotSigns['found'] = [];
  const hidden: string[] = [];
  // "Tonight" is a day and a slot in one word: it stays, for the slot.
  const days = clean(
    DAY_PATTERNS.reduce((s, p) => s.replace(p.re, (d) => (/^toni/i.test(d) ? d : String.fromCharCode(FIRST_DAY + hidden.push(d) - 1))), raw),
  );
  const sign = (said: string, slot: Slot) => String.fromCharCode(FIRST_SLOT + found.push({ said, slot }) - 1);
  const slotOfSign = (c: string) => found[c.charCodeAt(0) - FIRST_SLOT];
  const text = withoutAlso(SLOT_PATTERNS.reduce((s, p) => s.replace(p.re, (said) => sign(said, p.slot)), days)).replace(
    re(`(${S})\\s+(${S})`), // "evening night" is one time, said twice
    (all, a, b) => (slotOfSign(a).slot === slotOfSign(b).slot ? sign(`${slotOfSign(a).said} ${slotOfSign(b).said}`, slotOfSign(b).slot) : all),
  );
  const upTo = (slot: Slot) =>
    HOURS.slice(0, HOURS.findIndex(([s]) => s === slot) + 1)
      .map(([s]) => sign('', s))
      .join(' and ');
  return {
    found,
    hidden,
    text: text.replace(BUSY_TILL, (_, a?: string, b?: string) => `not ${upTo(found[(a ?? b)!.charCodeAt(0) - FIRST_SLOT].slot)} `),
  };
}
const unmark = ({ found, hidden }: SlotSigns, text: string): string =>
  text.replace(re(S), (c) => found[c.charCodeAt(0) - FIRST_SLOT].said).replace(re(D), (c) => hidden[c.charCodeAt(0) - FIRST_DAY]);
const signsIn = (m: SlotSigns, text: string): Slot[] => [...text.matchAll(re(S))].map(([c]) => m.found[c.charCodeAt(0) - FIRST_SLOT].slot);
const EITHER = new RegExp(`${S}[^.,;!?।\uF000-\uF8FF]{0,24}(?<![\\p{L}\\p{M}])(?:${OR}|/)[^.,;!?।\uF000-\uF8FF]{0,16}$`, 'iu');

/** The slot words that are left. Two offered ("morning or evening") means the first; two in a row mean a change of mind. */
function slotWord(m: SlotSigns, text: string): Slot | undefined {
  const signs = [...text.matchAll(re(S))];
  let i = signs.length - 1;
  while (i > 0 && EITHER.test(text.slice(0, signs[i].index))) i--;
  return i < 0 ? undefined : m.found[signs[i][0].charCodeAt(0) - FIRST_SLOT].slot;
}

/** The message without the slots the customer rules out: "not in the evening, come at 10". */
export function dropNegatedSlots(text: string): string {
  const m = markSlots(text);
  if (!m.found.length) return text;
  return unmark(m, m.text.replace(EVERY_NO, ' '));
}

/** "Thursday is ok, but not in the morning": the parts of the day they speak against. */
export function ruledOutSlots(text: string): Slot[] {
  const m = markSlots(plainTime(text).replace(SINCE, ' '));
  const left = signsIn(m, m.text.replace(EVERY_NO, ' '));
  return [...new Set(signsIn(m, m.text))].filter((s) => !left.includes(s));
}

/** "At 9:30 am and call me before coming": the hour is for the parcel, the call is a note. */
const HOUR_THEN_CALL =
  /(?<=\d ?(?:[ap]\.?m\.?|baje|bje|o'?clock))[\s,]+(?:(?:and|aur|but|also|please|pls|n) )*(?=(?:call|phone|ring)\b[^.,;!?]{0,16}\b(?:before|first|when|pe?hle|once)\b)/iu;
/** Finds the delivery slot. A clock time ("6 pm", "10 baje", "17:00") is mapped to its slot. */
export function extractSlot(given: string): Slot | undefined {
  const raw = given.replace(HOUR_THEN_CALL, '. ');
  // "Back on Wednesday night": when they return, not when to come.
  const m = markSlots(plainTime(backAtNight(raw) ? raw.replace(NIGHT_WORD, ' ') : raw).replace(SINCE, ' '), withoutTheirNight);
  if (!m.found.length) {
    const h = readHours(unmark(m, m.text));
    return h && slotOf(h);
  }
  const said = m.text.replace(NO_TIME, ' ');
  const left = said.replace(EVERY_NO, ' ');
  const hours = () => {
    const h = readHours(unmark(m, left));
    return h && slotOf(h);
  };
  // "Shaam 5 baje tak hi ghar pe hu": the word belongs to the hour, and the evening before 5 is one hour long.
  const ends = /(?:\bev(?:e|e?n+i?n*g)|\bsh?a+m|शाम|மாலை|சாயங்காலம்|சாயந்திரம்)(?: ko| को)? [45]\s*(?:baje|बजे|மணி)\S*\s*(?:tak|तक|வரை)/iu.test(
    plainTime(raw),
  )
    ? hours()
    : undefined;
  const named = ends ?? slotWord(m, left) ?? hours() ?? slotWord(m, said.replace(NO_CORRECTS, ' '));
  if (named) return named;
  // "Not in the morning and not in the evening" leaves one slot.
  const out = new Set(signsIn(m, said));
  // "Any time but the afternoon": the first one that is left.
  return out.size === 2 || (out.size === 1 && saysAnyTime(raw)) ? HOURS.map(([s]) => s).find((s) => !out.has(s)) : undefined;
}

/** "Thursday raat ko lautunga. Friday ko bhej dena": the day they are back is not the day they ask for. */
export const IS_BACK =
  /\b(?:laut|lout|wapas a)\w*(?:ng[aei]|na|ti|ta)\b|\b(?:i|we)(?:'?ll| will| am|'?m)? (?:be |get |come |only )*(?:back|return\w*)\b|लौट(?:ू|ें)\S*|वापस आ(?:ऊ|ए)\S*|(?:திரும்பி |ஊர்ல இருந்து )?வருவேன்|\bvaruven\b/iu;
const NIGHT_WORD = new RegExp(word(NIGHT), 'giu');
/** They are back on some night and name no hour: that is after our last slot, so the parcel comes the day after. */
export const backAtNight = (text: string): boolean =>
  (IS_BACK.test(text) || /(?:^|[.,;!])\s*(?:will be )?back (?:on|by|only)\b/iu.test(text)) &&
  text.search(NIGHT_WORD) >= 0 &&
  !/\d\s*(?:baje|बजे|மணி|[ap]\.?m\b)/iu.test(text);

/** "Any time is fine": the customer leaves the slot to us. "Kabhi bhi mat aana" does not. */
export function saysAnyTime(text: string): boolean {
  text = text.replace(/\bwait\w*\b[^.,;!?]{0,12}\b(?:all|whole) day\b/gi, ' '); // "waited all day for nothing"
  if (/(?:kabhi (?:bhi|v)|any ?time|कभी भी)\s+(?:mat|na|nahi+n?|but not|मत|नहीं)(?![\p{L}\p{M}])/iu.test(text)) return false;
  return /\bkoi (?:sa )?bhi\b(?: (?:chalega|chale ?ga|theek|thik|din))*(?: hai)?\W*$|कोई (?:सा )?भी(?: (?:चलेगा|ठीक|दिन))*(?: है)?[^\p{L}\p{M}]*$|\bany ?time\b|\bany (?:day|date)(?: (?:is|will be))? (?:ok|okay|fine|good|works|do)\b|\b(?:you|u) (?:choose|decide|pick|select)\b|\b(?:aap|ap|aap hi|tum) (?:hi )?(?:decide|choose|tay) (?:kar\w*|do|dijiye|lo|lijiye)\b|आप (?:ही )?(?:तय|डिसाइड) (?:कर\S*|लो|दो|दीजिए|लीजिए)|நீங்க(?:ளே)? (?:சொல்லுங்க|முடிவு|பாத்து)\S*|\bneenga(?:le|lae) (?:sollunga|decide|mudivu)\w*|\balways (?:at )?home\b|\b(?:hamesha|humesha|sara din|poora din) ghar\b|whenever|all day|any slot|कोई भी (?:टाइम|समय|वक़?्त)|किसी भी (?:टाइम|वक़?्त)|kabhi bhi|kabhi v\b|(kisi|koi) bhi (time|samay|waqt)|(din|poora din) bhar|कभी भी|किसी भी समय|எப்போ(து)?(ன்னாலும்| ?வேண்டுமானாலும்| ?வேணும்னாலும்| ?வேணா)|எந்த நேரமும்|எப்பவும்|\bjab (?:bhi )?(?:aap\w* )?(?:mar[jz]i|man|mann|chah\w*)\b(?![^.]*\b(?:bata|bol))|\bjo (?:bhi )?(?:time|samay|slot)\b[^.]{0,14}\b(?:theek|thik|sahi|accha)\b|जब (?:भी )?(?:आप\S* )?(?:मर[्]?[जज़]ी|मर्ज़ी|मन|चाह\S*)|जो (?:भी )?(?:टाइम|समय)[^.।]{0,14}(?:सही|ठीक)|எப்ப வேணா|\bepp?o ?v[ea]na+(?:lum)?\b/iu.test(
    text,
  );
}

/** "Before 8 in the morning": earlier than our first slot starts. */
export const namesAnEarlyHour = (text: string): boolean => {
  const h = readHours(plainTime(text));
  return h?.to !== undefined && h.from === undefined && h.to <= HOURS[0][1];
};

/** "After 9 pm", "रात 9 बजे के बाद": later than our last slot ends. The reply has to say so. */
export function namesALateHour(text: string): boolean {
  const s = plainTime(text);
  if (!/\d/.test(s)) return false;
  const h = readHours(s);
  const atNight = new RegExp(`${NIGHT}\\D{0,8}(?:8|9|1[01])(?!\\d)|(?<!\\d)(?:8|9|1[01])(?!\\d)[^\\d.,]{0,14}${NIGHT}`, 'iu').test(s);
  return (h?.from ?? 0) >= 20 || (atNight && !(h?.to !== undefined && h.from === undefined));
}
