// Small steps that both the landmark and the house line need: where a piece ends, the pincode taken out, the words of talk.
import { VOCABULARY } from './vocabulary.ts';
import { clean, hasNumber, hasPlaceWord, hasDoor, isFiller, LETTER, namesALandmark, words } from './addressLine.ts';
import {
  AFTER_NAME,
  CITY_NAME,
  cityNamed,
  DATE,
  FINDABLE,
  isDoorWord,
  isNoteWord,
  isParticle,
  isPeople,
  isPlaceWord,
  isTalkOrName,
  isTalkWord,
  isWhereWord,
  LOOKED_FOR,
  MEETING_POINT,
  MEETING_WORD,
  unitOf,
  VILLAGE,
} from './addressWords.ts';

const PIN_CUE = '(?:(?:area\\s+)?pin\\s*code|postal\\s*code|zip\\s*code|zip|pin|पिन\\s*कोड|पिन|பின்\\s*கோடு|அஞ்சல்\\s*குறியீடு|பின்(?=[\\s:.-]*\\d))';
const PIN_IS = '(?:is|hai|no\\.?|number|है|नंबर|வந்து)';
/** "2pm", "after 6", "5 baje", "3 din baad": numbers that are no house number. */
const TIME =
  /\b\d{1,2}([.:]\d\d)?\s*(am|pm|baje|bje|o'?clock|mins?|minutes?|hours?|hrs?|days?|years?|weeks?|months?|times?|baar|din|hafte?|ghante?|mahine?)\b|\d{1,2}\s+(?:ke|के)\s+(?:baad|pehle|बाद|पहले)|\b(after|before|till|until|around)\s+(the\s+)?\d{1,2}(st|nd|rd|th)?\b|\d{1,2}\s*(बजे|मिनट|बार|दिन|घंटे|हफ्ते|மணி\S*|நிமிட\S*|தடவை|நாள\S*|நாள்)/gi;
export const TIMES = new RegExp(`${TIME.source}|${DATE}`, 'giu');

/** "Rd. 5", "H.No. 12" and "स्व. रामाशीष" are not the end of a sentence. */
export const SENTENCE_END =
  /(?<!(?:^|[\s.])(?:no|rd|st|opp|apt|bldg|dr|mr|mrs|sri|shri|smt|sec|flr|ph|nr|blk|h|s|p|plot|स्व|डॉ|नं|श्री|\p{L}\p{M}*))\.\s+|[।?？!]\s*/iu;
/** Where one piece ends inside a sentence. "Flat no: 5" stays together, "write this: Flat 5" does not. */
const PIECE_END = /[,;()]\s*|\s+[-–—]\s+|(?<!(?:no|number|flat|shop|plot|room|door|नंबर|नं|எண்|நம்பர்)\s*):\s+/iu;

/** "SBI ATM, no wait, say HDFC": what follows replaces what was said. */
export const CORRECTS = /\b(?:no\s+wait|wait|sorry|i\s+mean|nahi\s+nahi|no\s+no)\b/i;
/** "JNTU se aaoge to right me Vijetha supermarket dikhega", "Hawa Mahal se andar aate hi Jain mandir hai": the last place named. */
export const ON_THE_WAY =
  /(?<=\s)(?:se|से)\s+(?:\S+\s+)?(?:aa(?:te|oge|yenge|ne)|ja(?:te|oge)|chalte|आते|आओगे|आएंगे|जाते|चलते)\s+(?:(?:hi|to|par|ही|तो|पर)\s+)*(?:(?:right|left|seedhe|दाएं|बाएं)\s+(?:side\s+)?(?:(?:me|mein|pe|में|पर)\s+)?)?(.+?)\s+(?:hai|dikhe\S*|mile\S*|है|दिखे\S*|मिले\S*)(?!\S)/iu;
export const OUR_OWN =
  /^(?:(?:our|my|the|this)\s+(?:own\s+)?(?:house|home|building|place|flat|society|apartments?|gate|shop|office)|us|me|it|here)$/i;
/** "Above the bakery" says which door it is, so there the word stays. */
export const UPSTAIRS =
  /^(?:above|below)\s+.+$|^.+\s+(?:ke?\s+upar|ke?\s+ne+che|ke?\s+niche|के\s+ऊपर|के\s+नीचे|மேலே?|கீழே?|மேல் ?மாடி)(?:\s+(?:wal[aei]|वाल[ाेी])(?:\s+(?:ghar|makaa?n|flat|घर|मकान|फ्लैट))?)?(?:\s+(?:hai|है|உள்ளது|இருக்கு))?$/i;
/** "... ke bagal wali gali", "... के सामने वाली लाइन": the rest of a direction. */
export const DIRECTION = /^(?:wal[iea]|waal[iea]|gali|lane|line|building|makaa?n|side|वाली|वाला|वाले|गली|लाइन|मकान|தெரு|லெஃப்ட்|ரைட்)$/i;
export const COPULA = /^(?:is|hai|hain|है|हैं)$/i;
export const DOOR = /^(?:flat|room|door|house|plot|shop|dukaa?n|gali|h\.?no\.?|फ्लैट|प्लॉट|मकान|रूम|गली|दुकान|பிளாட்|வீட்டு)$/i;
/** "Bhai 2nd floor", "anna room no 45": a form of address, unlike the "Anna" of "Anna Nagar". */
const CALLS_YOU = /^(?:anna|bhai|भाई|அண்ணா)$/i;

export const piecesOf = (s: string) => s.split(PIECE_END).map(clean).filter(Boolean);
export const hasTalk = (s: string) => words(s).some(isTalkWord);
export const isSixDigitPin = (s: string) => /^[1-9]\d{5}$/.test(s);
export const match = (pattern: string, s: string) => new RegExp(pattern, 'iu').exec(s);

/** "411 045" is one pincode. Joined only where a pincode is expected: after the word, or at the end. */
export function joinSplitPin(s: string): string {
  return s
    .replace(/\bdouble\s+(\d)/gi, '$1$1')
    .replace(/^\s*(?:\d\s*){6}[.!]?$/, (all) => all.replace(/\s/g, '')) // "4 11 0 5 1"
    .replace(/([-–]\s*)([1-9]\d{2})\s(\d{3})(?=\s*(?:[.,;]|$))/g, '$1$2$3')
    .replace(new RegExp(`((?:,|${CITY_NAME})\\s*)([1-9]\\d{2})\\s(\\d{3})(?=\\s*,)`, 'iu'), '$1$2$3') // "लखनऊ, 226 010, पार्क के पास"
    .replace(new RegExp(`(${PIN_CUE}\\W*(?:is|hai|no\\.?)?\\W*)([1-9]\\d{2})[\\s-](\\d{3})(?!\\d)`, 'i'), '$1$2$3')
    .replace(/(^|[^\d\s-][\s,-]+)([1-9]\d{2})\s(\d{3})(?=\s*(?:hai|है)?[\s.!।]*$|\s+(?:near|opp\w*|behind|landmark|next to|beside)\b)/i, '$1$2$3'); // "coimbatore 641 002 near Annapoorna"
}

/** Pulls the first pincode-like number out of a short reply such as "Sorry, 411021 hai". */
export function extractPincodeCandidate(text: string): string | undefined {
  const m = /(?<!\d)(\d{3,8})(?!\d)/.exec(joinSplitPin(text.replace(/\s+/g, ' ')));
  return m ? m[1] : undefined;
}

/** After a cue word, else a 5-7 digit number at the very end, else any 6-digit number. A piece ends where the pincode stood. */
export function takePincode(s: string): { pin?: string; rest: string } {
  const hit =
    match(`[,\\s]*(?<!\\d)(\\d{5,7})\\s*(?:hai|is|है)?\\s*${PIN_CUE}(?:\\s*(?:hai|है))?(?![\\p{L}\\p{M}]|\\W*\\d)`, s) ?? // "560037 pin hai"
    match(`[,\\s]*${PIN_CUE}\\s*(?:${PIN_IS}\\s*)*[:\\-–=]?\\s*(\\d{3,8})(?:\\s*(?:hai|है))?`, s) ??
    /[,\s]+(\d{5,7})\s*(?:hai|है)?[.।]?\s*$/.exec(s) ??
    /(?<=\p{L}\p{M}*)\s*[-–]\s*([1-9]\d{5})(?!\d)/u.exec(s) ?? // "Chennai-600017", "New Delhi -110016"
    /(?<![\d-])([1-9]\d{5})(?!\d)/.exec(s);
  return hit ? { pin: hit[1], rest: s.slice(0, hit.index) + ' ; ' + s.slice(hit.index + hit[0].length) } : { rest: s };
}

/** Cuts a piece at the words of somebody talking: "a small cafe at 744" -> "a small cafe", "744". */
export function withoutTalk(piece: string): string[] {
  const parts: string[][] = [[]];
  let told = false; // "told u na X", "अरे भाई X": the small words after it belong to the talk too
  const all = words(piece);
  for (const [i, w] of all.entries()) {
    if (!isTalkWord(w) || (/^(?:gaya|गया)$/iu.test(w) && /^(?:jila|zila|dist\S*|जिला|ज़िला)$/iu.test(all[i - 1] ?? '')))
      /* the district of Gaya, not "went" */ parts[parts.length - 1].push(w);
    else if (!COPULA.test(w) || parts[parts.length - 1].every(isTalkOrName)) parts.push([]); // "the correct one is Row House 3"
    told ||= TELLS.test(w);
  }
  return parts.map((p) => clean(trimEnds(told ? afterTelling(p) : p).join(' '))).filter(Boolean);
}
const TELLS = /^(?:told|said|say|bol\S*|kaha|arre|arey|sonn\S*|suno|कहा|बोल\S*|अरे|सुनो|சொன்ன\S*)$/i;
/** "u na hiranandani hospital", "na bhai shiv mandir", but "Bhai Bhai Dhaba" keeps its name. */
function afterTelling(w: string[]): string[] {
  while (w.length > 1 && (/^(?:u|na|ना|न|to|toh|तो)$/i.test(w[0]) || (CALLS_YOU.test(w[0]) && !CALLS_YOU.test(w[1])))) w = w.slice(1);
  return w;
}

/** "Naya flat 302" loses its "naya", "Naya Bazaar" keeps it. "Sector 5 me" loses its "me". */
function trimEnds(w: string[]): string[] {
  if (w[0] === 'anna' && isTalkOrName(w[1] ?? '')) w = w.slice(1);
  if (w.length > 1 && /^(?:ghar|घर|veedu|வீடு)$/iu.test(w[0]) && isWhereWord(w[1])) w = w.slice(1); // "mera ghar sector 18", but "Ghar Sansar"
  if (/^(?:the|in|on|at)$/i.test(w[0] ?? '') && isFiller(w[1] ?? '')) w = w.slice(1); // "the 2nd floor", "in b wing", but "The Grand"
  const one = /^(?:new )?one (?!(?:zero|one|two|three|four|five|six|seven|eight|nine|double) )(?=\D+ \d)/.exec(w.join(' ')); // "correct one Row House 3", but "one zero four"
  if (one) w = w.slice(one[0].split(' ').length - 1);
  if (/^(?:wal[aei]|वाल[ाेी]|area|ஏரியா)$/i.test(w[0] ?? '') || /^(?:bas|बस) (?!stand|stop|adda|depot|स्टैंड|स्टैण्ड|स्टॉप|अड्ड|डिपो)/i.test(w.join(' ')))
    w = w.slice(1); // "sahi wala 56-C", "bas water tank"
  while (w.length && isTalkOrName(w[0]) && !(CALLS_YOU.test(w[0]) && w[0] === w[1]) && (w.length === 1 || isTalkOrName(w[1]) || DOOR.test(w[1])))
    w = w.slice(1); // not "Bhai Bhai Dhaba"
  if ((CALLS_YOU.test(w[0] ?? '') || w[0] === 'ab') && (isDoorWord(w[1] ?? '') || hasNumber(w[1] ?? ''))) w = w.slice(1);
  while (w.length > 1 && isParticle(w[0]) && !/^(?:block|ब्लॉक)$/i.test(w[1])) w = w.slice(1); // "के ब्लॉक" is block K
  while (
    w.length > 1 &&
    !(/^(?:के|k)$/iu.test(w[w.length - 1]) && /^(?:sector|block|सेक्टर|ब्लॉक)$/iu.test(w[w.length - 2])) &&
    (isParticle(w[w.length - 1]) ||
      /^(?:morning|evening|final|haha|yaar)$/i.test(w[w.length - 1]) ||
      (w[w.length - 1] === 'h' && unitOf(w[w.length - 2]) < 0))
  )
    w = w.slice(0, -1); // "flat 302 h" is "flat 302 hai"
  return w;
}

export type Found = {
  name: string;
  before?: string;
  strong?: boolean;
  /** "Shiv mandir wali gali": the landmark, unless the message has a better one. Then it is the name of the lane. */
  lane?: true;
};

/** "Usse aage AIIMS gate no 1 ke paas": two directions, one name. */
const LEFT_OVER = new RegExp(`(?<=\\S)\\s+${AFTER_NAME}(?:\\s+(?:hai|है))?$`, 'iu');
/** "चौराहा घर के पास है": near the house. "Chidiya ghar" is a zoo and keeps its "ghar". */
const NEAR_MY_HOUSE = new RegExp(`(?<=${MEETING_WORD.source})\\s+(?:ghar|घर)$`, 'iu');

/** "axis bank new delhi": the city is no part of the name. The pincode says which city it is. */
const CITY_AFTER = new RegExp(`(?<=${FINDABLE}|metro|मेट्रो)\\s+${CITY_NAME}$`, 'iu');

/** The bare name of a landmark, as in every pilot sample: "near SBI ATM" and "opposite SBI ATM" -> "SBI ATM". */
export function bareName(s: string): string {
  const said = clean(s)
    .split(CORRECTS)
    .pop()!
    .replace(LEFT_OVER, '')
    .replace(/(?<=\S{3})\s+k?ku$/i, '') // "grand mall ku opposite"
    .replace(/([லளன])ுக்கு$/u, '$1்')
    .replace(/(?<=\S{2})(?<!இரு)க்கு$/u, '') // "பள்ளிக்கு பின்னாடி", "கோவிலுக்கு எதிரில்"
    .replace(NEAR_MY_HOUSE, '')
    .replace(CITY_AFTER, '');
  const name = withoutTalk(said)[0] ?? '';
  if (words(name).every((x) => isPeople(x) || isParticle(x))) return ''; // "mere dost ke paas", "friend kitta": with a person, not near a place
  return name
    .replace(/^(?:ghar|घर|வீடு)\s+/i, '')
    .replace(/^(?:an?|ek|एक)\s+(?:big|huge|small|bada|badi|chhota|बड़ा|बड़ी|छोटा)\s+(?=\S{2})/iu, '')
    .replace(/^(?:the|The|an?|An?|ek|Ek|एक)\s+(?=\S{2})/u, '')
    .replace(/\s+the$/i, '')
    .replace(/^(?:aage|peeche|आगे|पीछे)\s+(?=\S+\s)/i, '')
    .replace(/^(?:by|as|for|of|with)$/i, '');
}

/** "bhai shiv mandir ke paas", "anna pillaiyar kovil pakkathula": they say it to us. "Bhai Bhai Dhaba", "Bhai Veer Singh Marg" and "Anna Nagar" are names. */
const CALLING =
  /^(?:bhai|bhaiya|anna|भाई|भैया|அண்ணா)\s+(?!bhai\s|भाई\s|\S+$|(?:\S+\s+)?(?:singh|सिंह)(?!\S)|(?:veer|वीर|parmanand|परमानंद|nagar|salai|nagara|street|statue|arch|நகர்|சாலை|தெரு)(?!\S))/iu;
export const withoutCallingYou = (s: string) => s.replace(CALLING, '');

/** "... के पास पानी की टंकी वाली गली इंदौर", "SBI ke paas wali gali me Flat 5": what follows the landmark, without the rest of the direction. */
export function behindIt(said = '', house: boolean): string {
  const rest = said.replace(
    /^(?:(?:hi|me|mein|pe|par|ही|में|मे|पर|पे)\s+)*(?:(?:wal[iea]|waal[iea]|वाली|वाला|वाले)(?:\s+|$)(?:(?:gali|lane|line|building|makaa?n|side|गली|लाइन|बिल्डिंग|मकान)(?:\s+|$))?)?(?:(?:me|mein|pe|par|में|मे|पर|पे)\s+)*/iu,
    '',
  );
  if (DIRECTION.test(rest) || new RegExp(`^${CITY_NAME}$`, 'iu').test(rest)) return ''; // a city alone: the pincode says which one it is
  if (hasPlaceWord(rest)) return rest;
  // "मस्जिद के पास कोंढवा पुणे": an area without a word for one. Talk has other words in it: "... ke paas bhej do".
  return !hasTalk(rest) && !isOnlyATime(rest) && !words(rest).some(isNoteWord) && namesSomething(rest) && (house || cityNamed(rest)) ? rest : '';
}
/** "water tank sector 7 dwarka": the place, and behind it the area. "SBI bank ATM", "metro station gate no 2" and "bank main road" are one name. */
export const PLACE_THEN_AREA = new RegExp(
  `^(.*?(?:${LOOKED_FOR.source}))(?![\\p{L}\\p{M}])\\s+(?!(?:stations?|metro|मेट्रो|மெட்ரோ|gate|stand|main|स्टेशन|गेट|मेन|ஸ்டேஷன்|கேட்|நிலையம்)(?![\\p{L}\\p{M}]))(.+)$`,
  'iu',
);
export const isArea = (s: string): boolean =>
  /^(?:sector|sec|block|phase|pocket|ward|सेक्टर|ब्लॉक|फेज|वार्ड)\s*-?\d/iu.test(s) ||
  (!isPlaceWord(words(s)[0]) &&
    !namesALandmark(s) &&
    !hasTalk(s) &&
    (hasPlaceWord(s) || (words(s).length > 1 && Boolean(cityNamed(s)) && !/^new\s\S+$/i.test(s))));

/** "Flat 302 Shanti Apartments SBI ATM ke paas": no comma, so the house line ends with its last building or street word, and its number. */
export function splitHouse(s: string): Found {
  const told = /^(.*\d\S*(?:\s+(?:no|number|नंबर|नं))?)\s+(?:hai|h|है)\s+(\S.*)$/iu.exec(s); // "मेरा घर 88 नंबर है राम चौक"
  if (told && bareName(told[2])) return { name: bareName(told[2]), before: told[1] };
  const w = words(s);
  const place = w.map((x) => isPlaceWord(x) || isDoorWord(x));
  const village = VILLAGE.test(s);
  let word = place.lastIndexOf(true);
  // "101 Krishna Tower Big Bazaar": the last such word belongs to the landmark.
  const earlier = place.lastIndexOf(true, w.length - 2);
  if (word === w.length - 1 && earlier >= 0 && hasDoor(w.slice(0, earlier + 1).join(' '))) word = earlier;
  let last = hasNumber(w[word + 1] ?? '') || (village && word >= 0) ? word + 1 : word; // "गांव रामपुर पोस्ट बिशनपुर": there the name comes second
  if (hasNumber(w[last] ?? '') && LETTER.test(w[last + 1] ?? '')) last++; // "घर 12 बी"
  // "अलीगंज सेक्टर के मकान 12 हनुमान मंदिर": the door and its number, and then a place that everybody finds.
  const doorThenPlace = last > word && isDoorWord(w[word] ?? '') && MEETING_POINT.test(s);
  const both =
    last > 0 &&
    last < w.length - 1 &&
    (doorThenPlace || village || hasNumber(w.slice(0, isDoorWord(w[0]) ? 3 : 2).join(' ')) || (hasNumber(s) && place.filter(Boolean).length > 2));
  if (!both) return { name: bareName(s) };
  // "... शनिवार पेठ पुणे शनिवार वाड़ा", "... रोड गोरेगांव बड़ा गणपति मंदिर": the area ends the house line. But "Delhi Public School" is a name.
  const [, city = '', name] = new RegExp(`^(${CITY_NAME}\\s+|[^\\s\\d]+\\s+(?=(?:bad[ai]|बड़[ाी]|बड़[ाी])\\s))?(.+)$`, 'iu').exec(
    w.slice(last + 1).join(' '),
  )!;
  const apart = city && words(name).length > 1 && hasName(name);
  return { name: bareName(apart ? name : city + name), before: w.slice(0, last + 1).join(' ') + (apart ? ' ' + city.trim() : '') };
}

export const isOnlyATime = (s: string) => s.search(TIMES) >= 0 && !hasNumber(s.replace(TIMES, ''));
/**
 * "My brother will be there", "ruko type kar raha hu": in a sentence, people and everyday words name no place.
 * "Main gate" does, and so does a word that is not in everybody's vocabulary.
 */
export const namesSomething = (s: string): boolean => {
  const w = words(s).filter((x) => !isTalkWord(x) && !isTalkOrName(x) && !isParticle(x) && !isPeople(x));
  return !w.every(isFiller) && (MEETING_POINT.test(s) || w.some((x) => !VOCABULARY.has(clean(x).toLowerCase())));
};

/** A word that is not in everybody's vocabulary: "Phoenix Mall", but not "some school". */
export const hasName = (s: string): boolean => words(s).some((x) => !isFiller(x) && !VOCABULARY.has(clean(x).toLowerCase()) && !isPlaceWord(x));
