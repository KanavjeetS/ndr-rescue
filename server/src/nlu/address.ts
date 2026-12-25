// Local address parser. Address text never goes to the LLM, so this file does the whole job:
// it splits a customer message into line1 (house and street), landmark and pincode.
//
// The desk's rule: an address fix needs the house number, a landmark and the pincode.
// People write an address the way they talk, so the message is read piece by piece (sentences, then commas).
// Each piece names the landmark, or belongs to the house line, or is talk: "my shop, not the house", "call before coming".
// When the parser cannot find a part, the agent asks for that part on its own.
import type { ParsedAddress } from '../types.ts';
import { VOCABULARY } from './vocabulary.ts';
import {
  clean,
  hasNumber,
  hasPlaceWord,
  isBare,
  hasDoor,
  isFiller,
  isHousePart,
  LETTER,
  namesALandmark,
  plainNumbers,
  words,
} from './addressLine.ts';
import {
  AFTER_NAME,
  BEFORE_NAME,
  CITY_NAME,
  cityNamed,
  DATE,
  FINDABLE,
  IS_CLOSE,
  isDoorWord,
  isGeneric,
  isNoteWord,
  isParticle,
  isPeople,
  isPlaceWord,
  isTalkOrName,
  isTalkWord,
  LANDMARK_WORD,
  LOOKED_FOR,
  MEETING_POINT,
  MEETING_WORD,
  NEXT_TO,
  NO_LANDMARK,
  POINT_WORD,
  POINTS_AT,
  REST_SAME,
  SHOP_NAME,
  unitOf,
  VILLAGE,
  withoutNeighbour,
} from './addressWords.ts';

const PIN_CUE = '(?:(?:area\\s+)?pin\\s*code|postal\\s*code|zip\\s*code|zip|pin|पिन\\s*कोड|पिन|பின்\\s*கோடு|அஞ்சல்\\s*குறியீடு|பின்(?=[\\s:.-]*\\d))';
const PIN_IS = '(?:is|hai|no\\.?|number|है|नंबर|வந்து)';

const PIN6 = '(?<!\\d)[1-9]\\d{5}(?!\\d)';
/** "Pehle galti se 110025 likh diya tha, sahi 110052 hai", "411083 galat likh diya": the pincode they call a mistake. */
const OLD_PIN = new RegExp(
  [
    `(?<![\\p{L}\\p{M}])(?:pehle|pahle|earlier|before|पहले|முன்னாடி|munnadi)\\s+(?:[^\\s\\d.,;!?।]+\\s+){0,3}?${PIN6}[^\\d.,;!?।]*`,
    `(?<![\\p{L}\\p{M}])(?:galti\\s+se|by\\s+mistake|mistakenly|गलती\\s+से|தப்பா)\\s+(?:[^\\s\\d.,;!?।]+\\s+){0,3}?${PIN6}[^\\d.,;!?।]*`,
    `${PIN6}\\s+(?:[^\\s\\d.,;!?।]+\\s+){0,2}?(?:galat|galti|wrong|mistake|गलत|ग़लत|गलती|தப்பு|தப்பா|thapp[au])(?![\\p{L}\\p{M}])[^\\d.,;!?।]*`,
  ].join('|'),
  'giu',
);
/** Without it, as long as there is another one. */
const withoutOldPin = (s: string): string => {
  const left = s.replace(OLD_PIN, ' ; ');
  return new RegExp(PIN6).test(left) ? left : s;
};
/** "It starts with 400", "452 se kuch hai", "pin 141 से शुरू": a piece of the pincode, and no house number. */
const PART_OF_PIN =
  /\b(?:starts?|starting|begins?|beginning)\s+(?:with|from)\s+\d{2,5}(?!\d)|(?<![\d/-])\d{2,5}\s*(?:(?:se|से)\s+(?:kuch|kuchh|shuru|start|कुछ|शुरू)|(?:la|ல|லயே|லேருந்து)\s+(?:start|a+ramb|ஆரம்ப|தொடங்)|something\b)[\p{L}\p{M}]*/giu;

/** "+91 98765 43210", with the words that announce it. Never a part of an address. */
const PHONE =
  /(?:\b(?:my|mera|and|aur)\s+)?(?:\b(?:phone|mobile|mob|contact|whatsapp|call|number|no|ph)\b[\s.:-]*)*(?:\+?91[\s-]?)?(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)/gi;
/** "2pm", "after 6", "5 baje", "3 din baad": numbers that are no house number. */
const TIME =
  /\b\d{1,2}([.:]\d\d)?\s*(am|pm|baje|bje|o'?clock|mins?|minutes?|hours?|hrs?|days?|years?|weeks?|months?|times?|baar|din|hafte?|ghante?|mahine?)\b|\d{1,2}\s+(?:ke|के)\s+(?:baad|pehle|बाद|पहले)|\b(after|before|till|until|around)\s+(the\s+)?\d{1,2}(st|nd|rd|th)?\b|\d{1,2}\s*(बजे|मिनट|बार|दिन|घंटे|हफ्ते|மணி\S*|நிமிட\S*|தடவை|நாள\S*|நாள்)/gi;
export const TIMES = new RegExp(`${TIME.source}|${DATE}`, 'giu');

/** "Rd. 5", "H.No. 12" and "स्व. रामाशीष" are not the end of a sentence. */
const SENTENCE_END =
  /(?<!(?:^|[\s.])(?:no|rd|st|opp|apt|bldg|dr|mr|mrs|sri|shri|smt|sec|flr|ph|nr|blk|h|s|p|plot|स्व|डॉ|नं|श्री|\p{L}\p{M}*))\.\s+|[।?？!]\s*/iu;
/** Where one piece ends inside a sentence. "Flat no: 5" stays together, "write this: Flat 5" does not. */
const PIECE_END = /[,;()]\s*|\s+[-–—]\s+|(?<!(?:no|number|flat|shop|plot|room|door|नंबर|नं|எண்|நம்பர்)\s*):\s+/iu;

/** "SBI ATM, no wait, say HDFC": what follows replaces what was said. */
const CORRECTS = /\b(?:no\s+wait|wait|sorry|i\s+mean|nahi\s+nahi|no\s+no)\b/i;
/** Whole sentences about a landmark: "the bakery is just opposite", "City Mall is 2 mins walk from here", "you'll see a big temple on your left". */
const IS_NEARBY =
  /^(.+?)\s+(?:(?:just|right)\s+)?(?:opposite|nearby|next\s+door|close\s+by|in\s+front)$|^(.+?)\s+(?:is|are)\s+(?:the\s+)?(?:nearest|closest)(?:\s.*)?$|^(.+?)\s+(?:is|are)\s+(?:(?:just|right|very|really|also)\s+)*(?:(?:\S+\s+){1,2}away\s+from|opposite|behind|nearby|near|close|next\s+door|beside|across|adjacent|in\s+front|on\s+(?:the|your|my)\s+(?:left|right)|(?:a|\d+|two|five)\s+(?:mins?|minutes?|short|steps?|m|metres?|meters?)\b).*$/i;
const YOU_SEE =
  /^(?:(.*?)\s+)?(?:you\s+(?:will\s+|can\s+)?|u\s+|(?:you|u)'ll\s+)?\b(?:see|find|cross|passing|pass)\s+(?:(?:an?\s+(?:big\s+)?|the\s+))?(.+?)\s+(?:on\s+(?:your|the)\s+(?:left|right)|(?:just\s+|right\s+)?(?:next\s+to|opposite(?:\s+to)?|beside|near)\s+(?:it|us)|next\s+door|nearby)\b/i;
/** "पीपल वाला चौक बोल दीजिएगा, सब जानते हैं": the name to tell the courier. Here "वाला" belongs to it. */
const TELL_HIM = new RegExp(`(?:^|\\s)((?:\\S+\\s+){1,3}?\\S+)\\s+(?:bol|bata|keh|बोल|बता|कह)\\s?(?:do|dena|dijiye\\S*|दो|देना|दीजि\\S*)`, 'iu');
/** "Ask anyone for Ajmeri Gate", "the one everybody knows is Cyber Towers", "सबसे आसान है शिव मंदिर", "metro station hai paas me". */
const KNOWN_BY =
  /\bask\s+(?:anyone|anybody|around)\s+for\s+(.+)$|\b(?:nearest|closest)\s+(?:(?:thing|place|landmark|one)\s+)?(?:is|would\s+be)\s+(.+)$|\b(?:everyone|everybody)\s+knows\s+is\s+(.+)$|(?:sabse|सबसे)\s+\S+\s+(?:hai\s+|है\s+)?(.+)$|^(.+?)\s+(?:hai|है)\s+(?:pa+s+|sa+mne|ba+gal|पास|सामने|बगल|नज़दीक|नजदीक)(?:\s+(?:me|mein|hi|में|ही))*$/iu;
/** "JNTU se aaoge to right me Vijetha supermarket dikhega", "Hawa Mahal se andar aate hi Jain mandir hai": the last place named. */
const ON_THE_WAY =
  /(?<=\s)(?:se|से)\s+(?:\S+\s+)?(?:aa(?:te|oge|yenge|ne)|ja(?:te|oge)|chalte|आते|आओगे|आएंगे|जाते|चलते)\s+(?:(?:hi|to|par|ही|तो|पर)\s+)*(?:(?:right|left|seedhe|दाएं|बाएं)\s+(?:side\s+)?(?:(?:me|mein|pe|में|पर)\s+)?)?(.+?)\s+(?:hai|dikhe\S*|mile\S*|है|दिखे\S*|मिले\S*)(?!\S)/iu;
const OUR_OWN = /^(?:(?:our|my|the|this)\s+(?:own\s+)?(?:house|home|building|place|flat|society|apartments?|gate|shop|office)|us|me|it|here)$/i;
/** "Above the bakery" says which door it is, so there the word stays. */
const UPSTAIRS =
  /^(?:above|below)\s+.+$|^.+\s+(?:ke?\s+upar|ke?\s+ne+che|ke?\s+niche|के\s+ऊपर|के\s+नीचे|மேலே|கீழே)(?:\s+(?:wal[aei]|वाल[ाेी])(?:\s+(?:ghar|makaa?n|flat|घर|मकान|फ्लैट))?)?(?:\s+(?:hai|है|உள்ளது|இருக்கு))?$/i;
/** "... ke bagal wali gali", "... के सामने वाली लाइन": the rest of a direction. */
const DIRECTION = /^(?:wal[iea]|waal[iea]|gali|lane|line|building|makaa?n|side|वाली|वाला|वाले|गली|लाइन|मकान|தெரு|லெஃப்ட்|ரைட்)$/i;

/** "I am on the 7th floor of my office now": where they are at the moment. */
const AT_THE_MOMENT = /\bi(?:\s+a|'?)m\s+(?:on|at|in)\s+[^.,;!?]*\b(?:right\s+now|now|currently)\b/gi;
/** "Flat 203. two zero three", "411045, four one one zero four five": said once more in words. */
const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const IN_WORDS = new RegExp(`\\b(?:${DIGIT_WORDS.join('|')})(?:\\s+(?:${DIGIT_WORDS.join('|')})){1,5}\\b`, 'gi');
const withoutRepeat = (s: string) =>
  s.replace(IN_WORDS, (m) =>
    s.includes(
      m
        .toLowerCase()
        .split(/\s+/)
        .map((w) => DIGIT_WORDS.indexOf(w))
        .join(''),
    )
      ? ' ; '
      : m,
  );

/** After "my new place is" or "नया पता" comes the address itself, so these are no sign of talk. */
const LEADS_IN =
  /^(?:now|ab|अब|இப்போ|இப்ப|address|addr|adress|addrs|pata|is|its|it's|hai|likho|likhiye|पता|एड्रेस|अड्रेस|ऐड्रेस|है|लिखो|लिखिए|முகவரி|விலாசம்|அட்ரஸ்)[^\p{L}\p{M}\p{N}]*$/iu;
const COPULA = /^(?:is|hai|hain|है|हैं)$/i;
const DOOR = /^(?:flat|room|door|house|plot|shop|dukaa?n|gali|h\.?no\.?|फ्लैट|प्लॉट|मकान|रूम|गली|दुकान|பிளாட்|வீட்டு)$/i;
/** "Bhai 2nd floor", "anna room no 45": a form of address, unlike the "Anna" of "Anna Nagar". */
const CALLS_YOU = /^(?:anna|bhai|भाई|அண்ணா)$/i;
/** "My house is C-52", "ghar 22/B", but not "my house number is 45". */
const MY_HOUSE_IS = /(?:^|\s)house\s+is\s/i;
const OUR_WORD_FOR_IT = /^(?:ghar|घर|place|home|வீடு)\s+(?=(?:\p{L}\s+)?\S*\d)/iu;
/** "402 nahi", "26 இல்ல", "not 45", "your boy keeps going to 3rd Street", "they always write B-21", "B-21 is the wrong one": what is wrong. */
const NOT_THIS =
  /\b(?:they|he|people|every(?:one|body)|guys?|boys?|riders?|couriers?|always|keeps?)\s+(?:[^\s\d.,;!]+\s+){0,3}?(?:writ|wrote|read|typ|think|say|call|confus|mix)\w*\s+(?:[^\s\d.,;!]+\s+){0,3}?\S*\d\S*|(?<!\S)\S*\d\S*\s+(?:(?:is|was)\s+(?:the\s+)?(?:wrong|old|incorrect)(?:\s+one)?|galat(?:\s+(?:hai|h|tha))?|गलत(?:\s+(?:है|था))?|(?:likh|samajh|padh|bol)t[ea]\s+(?:hain?|h)|(?:लिखते|समझते|पढ़ते|बोलते)\s+हैं|(?:likh|लिख)\s+(?:dete|देते)\s+(?:hain?|h|हैं)|தப்பு|னு\s+(?:எழுத|போட)\S*)(?![\p{L}\p{M}])|\b(?:go(?:es|ing)?|went)\s+to\s+[^.,;!]*\d[^.,;!]*|(?<!\S)\S*\d\S*\s+(?:nahi+n?|nhi|नहीं|नही|இல்ல\S*)(?![\p{L}\p{M}])|\bnot\s+(?:(?:flat|house|wing|tower|block|sector|floor|plot|room)\s+)?(?:\S*\d\S*|\p{L}(?![\p{L}\p{M}'’]))/giu;

/** "The one you have is old (Flat 18, MG Road). New one is: Flat 63 ...": everything up to "new" is the wrong address. */
const OLD_THEN_NEW =
  /^(?=.*?(?:\bold\b|\bpuran[aei]\b|पुरान[ाीे]|பழைய)).*?(?:\b(?:new|naya|nayi|pudhu)\b|नया|नयी|नई|புது|புதிய)\s+(?:(?:one|address|addr|pata|place|house|flat|wal[ai]|ye|yeh|is)\b|पता|वाला|वाली|ये|यह|घर|முகவரி|வீடு)(?=.*\d)/isu;
/** "I vacated the Wakad flat last month so pls use B-703 ...": the place they left. */
const LEFT_BEHIND =
  /\b(?:vacated|left|moved\s+out\s+(?:of|from)|shifted\s+(?:out\s+)?(?:of|from))\s+[^\d,.;:]+?(?=\s+(?:so|now|and|please|pls|use)\b|[,.;:]|\s-)/gi;
/** "Kankarbagh mein rehte hain", "हम जनकपुरी शिफ्ट हो गए हैं", "I live in Kothrud", "நங்கநல்லூர் ஏரியா": a sentence that gives the area, as part of the address. */
const LIVES_IN =
  /^(.+?)\s+(?:(?:me|mein|mai|pe|par|में|पर|पे)\s+)?(?:(?:reh|rah)t[aei]|shift(?:ed)?\s+h[ou]|रहत[ेाी]|शिफ्ट\s+हो)(?![\p{L}\p{M}])|^(?:मेरा|हमारा|mera|hamara)\s+(?:घर|मकान|ghar|makaa?n)\s+(.+?)\s+(?:में|पर|पे|me|mein|pe|par)\s+(?:है|hai)$|\b(?:live|living|stay|staying)\s+(?:in|at)\s+(.+)$|^(.+?)\s+(?:area|ilaka|एरिया|इलाका|ஏரியா)$/iu;
/** "Amit Sharma 98765 43210, A-17 ...", "S. Kavitha, 2/45 ...": who gets it, in front of the address. */
const NAME_IN_FRONT = /^([^\d]*?)(?:(?<=^|[,.;:]\s*)(?:\p{L}[\p{L}\p{M}.]*\s+){1,3};|(?<=^|[,.;:]\s*)(?:\p{Lu}\.\s?){1,2}\p{Lu}\p{Ll}{2,}\s*,)/u;

/** "31 Hill Crest Society, sorry not 31, its 13, Carter Road": the second number takes the place of the first. */
const NOT_THIS_BUT = /[\s,]+(?:sorry[\s,]+)?not\s+(\S*\d[^\s,]*)[\s,]+(?:its|it's|it\s+is|but)\s+(\S*\d[^\s,]*)/i;
function swapNumber(s: string): string {
  const m = NOT_THIS_BUT.exec(s);
  const before = m && s.slice(0, m.index);
  return m && before!.includes(m[1]) ? before!.replace(m[1], m[2]) + s.slice(m.index + m[0].length) : s;
}
/** "Papa ka phone mere paas hai": "with me", not "near". */
const WITH_ME =
  /(?:(?<![\p{L}\p{M}])(?:मेरे|आपके|तुम्हारे|उनके)\s+पास|\b(?:mere|aapke|apke|tumhare|unke)\s+pa+s+\b)(?!\s+(?:me|mein|में|hi|ही)(?![\p{L}\p{M}]))/giu;
/** "Name: Raghav" goes, "City: Pune" loses its label. */
const NAME_LABEL = /\b(?:name|naam)\s*:\s*[\p{L}. ]+?(?=\s*(?:[,;\n]|\b\p{L}+\s*:|$))/giu;
const CITY_LABEL = /\b(?:city|town|state|district|area|street)\s*:\s*|\b(?:and\s+)?(?:the\s+)?area\s+is\s+/gi;

const piecesOf = (s: string) => s.split(PIECE_END).map(clean).filter(Boolean);
export const hasTalk = (s: string) => words(s).some(isTalkWord);
const isSixDigitPin = (s: string) => /^[1-9]\d{5}$/.test(s);
const match = (pattern: string, s: string) => new RegExp(pattern, 'iu').exec(s);

/** "411 045" is one pincode. Joined only where a pincode is expected: after the word, or at the end. */
function joinSplitPin(s: string): string {
  return s
    .replace(/\bdouble\s+(\d)/gi, '$1$1')
    .replace(/^\s*(?:\d\s*){6}[.!]?$/, (all) => all.replace(/\s/g, '')) // "4 11 0 5 1"
    .replace(/([-–]\s*)([1-9]\d{2})\s(\d{3})(?=\s*(?:[.,;]|$))/g, '$1$2$3')
    .replace(new RegExp(`(${PIN_CUE}\\W*(?:is|hai|no\\.?)?\\W*)([1-9]\\d{2})[\\s-](\\d{3})(?!\\d)`, 'i'), '$1$2$3')
    .replace(/(^|[^\d\s-][\s,-]+)([1-9]\d{2})\s(\d{3})(?=\s*(?:hai|है)?[\s.!।]*$)/i, '$1$2$3');
}

/** Pulls the first pincode-like number out of a short reply such as "Sorry, 411021 hai". */
export function extractPincodeCandidate(text: string): string | undefined {
  const m = /(?<!\d)(\d{3,8})(?!\d)/.exec(joinSplitPin(text.replace(/\s+/g, ' ')));
  return m ? m[1] : undefined;
}

/** After a cue word, else a 5-7 digit number at the very end, else any 6-digit number. A piece ends where the pincode stood. */
function takePincode(s: string): { pin?: string; rest: string } {
  const hit =
    match(`[,\\s]*(?<!\\d)(\\d{5,7})\\s*(?:hai|is|है)?\\s*${PIN_CUE}(?:\\s*(?:hai|है))?(?![\\p{L}\\p{M}]|\\W*\\d)`, s) ?? // "560037 pin hai"
    match(`[,\\s]*${PIN_CUE}\\s*(?:${PIN_IS}\\s*)*[:\\-–=]?\\s*(\\d{3,8})(?:\\s*(?:hai|है))?`, s) ??
    /[,\s]+(\d{5,7})\s*(?:hai|है)?[.।]?\s*$/.exec(s) ??
    /(?<=\p{L}\p{M}*)[-–]([1-9]\d{5})(?!\d)/u.exec(s) ?? // "Chennai-600017"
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

const EASY_TO_FIND = new RegExp(`\\S\\s+${FINDABLE}$`, 'i');

const BUT_THIS = /;\s*(?:except(?:\s+for)?|but(?:\s+for)?|other\s+than|apart\s+from|besides|only|just|bas|sirf|बस|सिर्फ)\s+([^,.;!?।]+)/iu;
const KIND_ONLY = new RegExp(`^${FINDABLE}$`, 'iu');
/** "A Murugan temple at the corner. The temple is closer, use that": its name was said the first time. */
function fullerName(kind: string, text: string): string {
  const all = [...text.matchAll(new RegExp(`(?:([\\p{L}\\p{M}.]+)\\s+)?(?<![\\p{L}\\p{M}])${kind}(?![\\p{L}\\p{M}])`, 'giu'))];
  const name = all.length > 1 && all.map((m) => m[1] ?? '').find((w) => /^\p{Lu}/u.test(w) && namesSomething(w));
  return name ? `${name} ${kind}` : kind;
}

type Found = {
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
const CITY_AFTER = new RegExp(`(?<=${FINDABLE})\\s+${CITY_NAME}$`, 'iu');

/** The bare name of a landmark, as in every pilot sample: "near SBI ATM" and "opposite SBI ATM" -> "SBI ATM". */
function bareName(s: string): string {
  const said = clean(s)
    .split(CORRECTS)
    .pop()!
    .replace(LEFT_OVER, '')
    .replace(/(?<=\S{3})\s+k?ku$/i, '') // "grand mall ku opposite"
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

/**
 * "Gate ke bagal me medical store hai", "there's an ATM right next to the gate", "सामने सरकारी स्कूल है": the gate is where they
 * stand, and the other place is the landmark. Only a kind of place that people look out for counts.
 */
export function besideUs(text: string): string {
  const own = `(?:(?:my|our|the|mere|meri|hamare|hamari|apne|मेरे|मेरी|हमारे|हमारी|अपने|எங்க|என்)\\s+)?(?:main\\s+)?(?:gate|building|bldg|society|apartments?|house|home|flat|ghar|makaa?n|गेट|बिल्डिंग|सोसाइटी|सोसायटी|अपार्टमेंट|घर|मकान|கேட்|கேட்டுக்கு|வீட்டு|வீடு|பில்டிங்|அபார்ட்மெண்ட்)`;
  const side = '(?:right\\s+|just\\s+|exactly\\s+)?(?:near|next\\s+to|beside|opposite(?:\\s+to)?|behind|in\\s+front\\s+of|outside|across\\s+from)';
  const there = "there(?:'?s|\\s+is)",
    a = '(?:(?:an?|the|one|ek|एक|ஒரு)\\s+)?',
    is = '(?:(?:padta|padti|pad[dh]?ta|पड़ता|पड़ती|पड़ता|पड़ती)\\s+)?(?:hai|h|है|हैं|இருக்கு|இருக்குது|உள்ளது)';
  const point = `(?:(?:theek|bilkul|ekdam|just|ठीक|बिल्कुल|एकदम)\\s+)?${POINT_WORD}(?:\\s+(?:me|mein|mai|hi|pe|par|में|ही|पर))*`;
  const ways = [
    `^${own}(?:க்கு\\S*)?\\s+(?:(?:ke|k|के)\\s+)?${point}\\s+${a}(.+?)\\s+${is}$`,
    `^${side}\\s+${own},?\\s+(?:${there}|you(?:'ll|\\s+will|\\s+can)?\\s+(?:see|find))\\s+${a}(.+)$`,
    `^${there}\\s+${a}(.+?)\\s+(?:${side}\\s+${own}|(?:right\\s+|just\\s+)?(?:in\\s+front|opposite|nearby|outside|next\\s+door|beside|behind))$`,
    `^${a}(.+?)\\s+is\\s+${side}\\s+${own}$`,
    `^${a}(.+?)\\s+${is}\\s+(?:(?:ghar|gate|building|घर|गेट|बिल्डिंग)\\s+(?:ke|k|के)\\s+)?${point}$`,
    `^${point}\\s+${a}(.+?)\\s+${is}$`,
    `^${own}\\s+is\\s+${side}\\s+${a}(.+)$`,
  ];
  for (const piece of text
    .split(SENTENCE_END)
    .flatMap(piecesOf)
    .map((x) => clean(withoutCallingYou(x)))) {
    if (UPSTAIRS.test(piece) && /\s(?:ghar|makaa?n|flat|घर|मकान|फ्लैट)$/iu.test(piece)) return withoutTalk(piece)[0] ?? ''; // "किराने की दुकान के ऊपर वाला घर"
    const name = ways
      .map((way) => match(way, piece)?.[1])
      .find(Boolean)
      ?.split(/\s+(?:near|next to|beside|behind|opposite|(?:right )?in front|and|aur|और)\b/iu)[0];
    if (
      name &&
      !/^(?:no|any|koi|कोई|wal[aei]|waal[aei]|वाल[ाेी]|se|से)(?:\s|$)/iu.test(name) &&
      !OUR_OWN.test(name) &&
      !match(`^${own}()$`, name) &&
      LOOKED_FOR.test(name)
    )
      return name.replace(
        /^(?:(?:just|only|(?:bas|बस)(?!\s+(?:stand|stop|adda|depot|स्टैंड|स्टैण्ड|स्टॉप|अड्ड|डिपो))|big|bada|badi|बड़ा|बड़ी|பெரிய)\s+(?:(?:an?|ek|एक|ஒரு)\s+)?)+/iu,
        '',
      );
  }
  return '';
}

function findLandmark(whole: string): Found | undefined {
  const piece = withoutCallingYou(whole);
  const beside = besideUs(piece);
  if (beside) return { name: beside };
  const tell = TELL_HIM.exec(piece)?.[1];
  if (tell && MEETING_POINT.test(tell))
    return {
      name: words(tell)
        .slice(words(tell).findIndex((x) => !isTalkWord(x)))
        .join(' '),
    };
  const way = ON_THE_WAY.exec(piece);
  if (way && bareName(way[1])) return { name: bareName(way[1]) };
  // "... aur wahan pe Dreams Mall hai, uske piche": the place, then how to go from it.
  const from = match(
    `^(?:(.*?)\\s+)?(?:wahan|waha|yahan|udhar|वहाँ|वहां|यहाँ|यहां)\\s+(?:(?:pe|par|पर|पे)\\s+)?(.+?)\\s+(?:hai|है)\\s+(?:uske|उसके)\\s+${NEXT_TO}(?!\\p{L})`,
    piece,
  );
  if (from && bareName(from[2])) return { name: bareName(from[2]), before: from[1] };
  const word = match(`^(.*?)(?:^|\\s)${LANDMARK_WORD}(?:\\s+(?:ke\\s+liye|के\\s+लिए))?(?:[\\s:.–-]+(.*))?$`, piece);
  if (word) {
    const name = word[2] ? (findLandmark(word[2])?.name ?? bareName(word[2])) : '';
    return name ? { name, before: word[1], strong: true } : { name: bareName(word[1]), strong: true };
  }
  if (UPSTAIRS.test(piece)) return { name: withoutTalk(piece)[0] ?? '' };
  const known = KNOWN_BY.exec(piece)?.slice(1).find(Boolean);
  if (known && bareName(known)) return { name: bareName(known) };
  const see = YOU_SEE.exec(piece);
  if (see && bareName(see[2])) return { name: bareName(see[2]), before: see[1] };
  const sentence = IS_NEARBY.exec(piece);
  const near = sentence?.slice(1).find(Boolean) ?? '';
  const seen = OUR_OWN.test(near) ? '' : bareName(near); // empty for "It is close to City Mall", "the house is near City Mall"

  // "Uske paas SBI hai": the talk in front hides that the sentence starts with "paas".
  const w = words(piece);
  const said = w
    .slice(
      Math.max(
        0,
        w.findIndex((x) => !isTalkWord(x)),
      ),
    )
    .join(' ');
  const pointed = match(`^${POINTS_AT}\\s+(.+)$`, said);
  if (pointed && !DIRECTION.test(words(pointed[1])[0])) return { name: bareName(pointed[1]) };

  // "... flat number 302 neeche HDFC bank ka ATM hai", said in one breath.
  const inside = match(`^(.+?)\\s+${NEXT_TO}\\s+(.+?)\\s+(?:hai|है|இருக்கு|iruku|irukku)$`, piece);
  if (inside && hasPlaceWord(inside[1]) && !/(?:^|\s)(?:ke|k|के|se|से)$/i.test(inside[1])) return { name: bareName(inside[2]), before: inside[1] };
  const after = match(`^(.+?)\\s+${AFTER_NAME}(?:\\s+(.+))?$`, piece) ?? match(`^(.+?)\\s+${IS_CLOSE}(?:\\s.*)?$`, piece);
  const lane = after
    ? null
    : match('^((\\D+?)\\s+(?:wal[iea]|waal[iea]|वाली|वाले)\\s+(?:gali|lane|building|गली|लाइन))(?:\\s+(?:me|mein|pe|par|hai|में|पर|है))*$', piece);
  if (lane) return { name: bareName(lane[2]), before: lane[1], lane: true };
  if (after) {
    const { name, before } = splitHouse(after[1]);
    return { name, before: [before, behindIt(after[2], Boolean(before))].filter(Boolean).join(', ') || undefined };
  }
  const front = match(`^(.*?)(?:^|[\\s,])${BEFORE_NAME}\\s+(.+)$`, piece) ?? match('^(.*\\d.*?)\\s+(?:above|below)\\s+(.+)$', piece);
  // "There is a hospital behind our building."
  if (front && OUR_OWN.test(front[2]) && bareName(front[1])) return { name: bareName(front[1]) };
  if (front && !seen && bareName(front[2])) {
    const [, name = front[2], rest] = PLACE_THEN_AREA.exec(front[2]) ?? [];
    const area = rest && isArea(rest) ? rest : '';
    return { name: bareName(area ? name : front[2]), before: [front[1], area].filter(Boolean).join(', ') };
  }
  return seen ? { name: seen } : undefined;
}

/** "bhai shiv mandir ke paas", "anna pillaiyar kovil pakkathula": they say it to us. "Bhai Bhai Dhaba", "Bhai Veer Singh Marg" and "Anna Nagar" are names. */
const CALLING =
  /^(?:bhai|bhaiya|anna|भाई|भैया|அண்ணா)\s+(?!bhai\s|भाई\s|\S+$|(?:\S+\s+)?(?:singh|सिंह)(?!\S)|(?:veer|वीर|parmanand|परमानंद|nagar|salai|nagara|street|statue|arch|நகர்|சாலை|தெரு)(?!\S))/iu;
const withoutCallingYou = (s: string) => s.replace(CALLING, '');

/** "... के पास पानी की टंकी वाली गली इंदौर", "SBI ke paas wali gali me Flat 5": what follows the landmark, without the rest of the direction. */
function behindIt(said = '', house: boolean): string {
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
const PLACE_THEN_AREA = new RegExp(
  `^(.*?(?:${LOOKED_FOR.source}))(?![\\p{L}\\p{M}])\\s+(?!(?:stations?|gate|stand|main|स्टेशन|गेट|मेन|ஸ்டேஷன்|கேட்|நிலையம்)(?![\\p{L}\\p{M}]))(.+)$`,
  'iu',
);
const isArea = (s: string): boolean =>
  /^(?:sector|sec|block|phase|pocket|ward|सेक्टर|ब्लॉक|फेज|वार्ड)\s*-?\d/iu.test(s) ||
  (!isPlaceWord(words(s)[0]) &&
    !namesALandmark(s) &&
    !hasTalk(s) &&
    (hasPlaceWord(s) || (words(s).length > 1 && Boolean(cityNamed(s)) && !/^new\s\S+$/i.test(s))));

/** "Flat 302 Shanti Apartments SBI ATM ke paas": no comma, so the house line ends with its last building or street word, and its number. */
function splitHouse(s: string): Found {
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

/** `sure`: it has a house number, or is long enough to be an address somebody spoke: "flat number one zero four Sai Heights". */
type Line = { text: string; sure: boolean; talk: boolean };

/** "The guard sits at gate no 1": a gate, and nobody's house. */
const GATE_ONLY = /^(?:\D*\s)?(?:gate|गेट|கேட்)\s*(?:no\.?|number|नंबर|नं|எண்)?\s*\d+\D*$/iu;

const isOnlyATime = (s: string) => s.search(TIMES) >= 0 && !hasNumber(s.replace(TIMES, ''));

/** What a piece adds to the house line. Nothing when it is a note for the courier or about a time. */
function houseLines(whole: string): Line[] {
  const piece = hasNumber(whole) ? withoutCallingYou(whole) : whole;
  const said = piece.replace(NOT_THIS, ' ');
  if (isOnlyATime(said)) return [];
  // "Thursday works", "all good": everyday words alone are talk, also when none of them is on our list.
  const talk = words(said).some((w) => isTalkWord(w) && !LEADS_IN.test(w)) || (!hasNumber(said) && !hasPlaceWord(said) && !namesSomething(said));
  const parts = withoutTalk(said)
    .map((text) => (MY_HOUSE_IS.test(said) ? text.replace(/^house\s+/i, '') : text.replace(OUR_WORD_FOR_IT, '')))
    // "Uttam Nagar mein Om Vihar me H 14", "Pocket E 16 का मकान नंबर 45"
    .map((text) => text.replace(/(?<=\S)\s+(?:me|mein|में)\s+(?=\S)/giu, ' ').replace(/(?<=\d\S*)\s+(?:ka|का|ki|की)\s+/giu, ' '))
    .filter((text) => !isOnlyATime(text)) // "2nd floor pe hu 6 baje tak"
    .filter((text, i, all) => i > 0 || all.length < 2 || hasNumber(text) || hasPlaceWord(text) || !hasNumber(all[1])) // "yo its 44/2 Lake Road"
    // Nor "the flat is locked in the daytime".
    .filter(
      (text) => !(talk && (GATE_ONLY.test(text) || (!hasNumber(text) && isDoorWord(words(text)[0]) && !words(text).slice(1).some(isPlaceWord)))),
    )
    // "House number" with no number behind it, "yellow colour house with a neem tree", "my father".
    .filter(
      (text) =>
        !DOOR.test(text) &&
        !/(?<!\d\S*\s)(?<!\S)(?:no|number|नंबर|எண்|நம்பர்)[^\p{L}\p{M}\p{N}]*$/iu.test(text) &&
        !/^no\s+\p{L}+$/iu.test(text) &&
        !(words(text).some(isNoteWord) && (talk || !hasPlaceWord(text))) &&
        !(talk && !hasNumber(text) && /^(?:an?|ek|एक)\s/i.test(text)),
    ) // "in a village outside the city"
    .map((text) => ({ text, sure: hasNumber(text) || isHousePart(text) || (hasPlaceWord(text) && words(text).length > 4), talk }));
  return parts.some((p) => p.sure) ? parts.filter((p) => p.sure || !talk || hasPlaceWord(p.text)) : parts;
}

/** The area named in a sentence about living there. Not "I do not live in Kurla any more", not "we stay in a new house". */
function areaIn(piece: string): Line | undefined {
  const m = /\b(?:nahi+n?|nhi|not|don'?t|no longer)\b|नहीं|இல்ல/iu.test(piece) ? null : LIVES_IN.exec(piece);
  const text = m && (withoutTalk(m.slice(1).find(Boolean)!).pop() ?? '').replace(/^(?:ghar|घर)\s+/i, '');
  if (
    !text ||
    hasNumber(text) ||
    isBare(text) ||
    words(text).length > 4 ||
    words(text).some(isNoteWord) ||
    words(text).every((w) => isTalkOrName(w) || isDoorWord(w) || isGeneric(w))
  )
    return undefined;
  return { text, sure: false, talk: false };
}

/** "Landmark likhna bhul gaya tha, Ganesh mandir ke bagal me": the word "forgot" is no landmark. */
const LANDMARK_FORGOTTEN = new RegExp(
  `${LANDMARK_WORD}\\s+(?:(?:to|toh|bhi|hi|ka|ki|likhna|likhne|likh|dena|dene|batana|bata|daalna|dalna|mention|add|karna|karne|तो|भी|लिखना|लिखने|देना|बताना|डालना|எழுத|எழுதுறத|சொல்ல|போட|குடுக்க|கொடுக்க)\\s+)*(?:bh?(?:oo?|u)l\\w*|miss|re?h|rah|chh?[ou]+t\\w*|marand?h\\w*|भूल|रह|छूट|மறந்\\S*|விட்டு\\S*)(?![\\p{L}\\p{M}])(?:\\s+(?:gaya|gayi|gyi|gya|gaye|ho|tha|thi|hai|h|गया|गई|गयी|था|थी|है|போச்சு))*[\\s,.;:।-]*`,
  'giu',
);
/** "लैंडमार्क जोड़ दो पुराना पोस्ट ऑफिस": what to do with it, and then its name. */
const PUT_LANDMARK = new RegExp(
  `(${LANDMARK_WORD})\\s+(?:(?:ko|me|bhi|को|में|भी)\\s+)?(?:add|jod|jor|likh|da+l|laga|rakh|जोड़|ऐड|एड|लिख|डाल|लगा|रख)(?:\\s?(?:kar|do|de|dena|dijiye|lo|कर|दो|दे|देना|दीजिए|लो)(?![\\p{L}\\p{M}]))+`,
  'giu',
);
/** "Address maari pochu, puthu veedu, 5 Kamarajar Salai": it has changed. "Maari" alone is a goddess and her temple. */
const IT_CHANGED = /(?<![\p{L}\p{M}])ma+ri+\s*(?:po+(?:chu|chi|yiduchu|yiruchu)|(?:du|tu|t|d)?chu|vittathu|irukku?)(?!\p{L})/giu;
/** The number of the parcel is no part of where it goes: "change the address of awb DLV123 to 5 Hill Road". */
const OUR_NUMBER = /\b(?:(?:of|for) )?(?:(?:the |my )?(?:awb|tracking|order|parcel)(?: (?:no|number|id))?[.:]? *)?DLV\w*\d\w*(?: to\b)?/gi;
export function parseAddress(text: string): ParsedAddress {
  const out: ParsedAddress = {};
  const whole = withoutNeighbour(plainNumbers(text.replace(OUR_NUMBER, ' ')));
  const told = withoutRepeat(whole.replace(/^\s*no+[.!,]+\s+(?=\p{L})/iu, '').replace(NO_LANDMARK, ' ; ')); // "No. flat 203", but "No. 5"
  const { pin, rest } = takePincode(
    withoutOldPin(
      joinSplitPin(swapNumber(told.trim().replace(/\s+/g, ' ')).replace(PHONE, ' ; ').replace(NAME_IN_FRONT, '$1 ; ').replace(PART_OF_PIN, ' ; ')),
    ),
  );
  if (pin && isSixDigitPin(pin)) out.pincode = pin;
  else if (pin) out.pincodeCandidate = pin; // looks like a pincode but is malformed; the agent rejects it

  const s = rest
    .replace(OLD_THEN_NEW, ' ')
    .replace(/(?<=\b(?:shop|flat|plot|room|no)\.?\s)(\d{1,3})\s+to\s+(\d{1,3})\b/gi, '$1-$2') // "Shop 3 to 5"
    .replace(pin ? /$^/ : AT_THE_MOMENT, ' ; ')
    .replace(WITH_ME, ' ')
    .replace(LEFT_BEHIND, ' ; ')
    .replace(REST_SAME, ' ; ')
    .replace(LANDMARK_FORGOTTEN, ' ; landmark ')
    .replace(PUT_LANDMARK, '$1 ')
    .replace(IT_CHANGED, ' ; ')
    .replace(NAME_LABEL, ' ; ')
    .replace(CITY_LABEL, ' ; ')
    .replace(/\b(near|nr|opp|opposite|behind)\.(?=\S)/gi, '$1 ')
    .replace(/(?<=\S)\s+(?:the|my)\s+(?=(?:flat|house|door|room|plot|shop)\s+(?:number|no)\b)/gi, ' ; ') // "building name is Sai Darshan the flat number is 402"
    .replace(/\b(?:the\s+)?(?:building|society|apartment|shop|hostel)\s+(?:ka\s+)?(?:name|naam)\s+(?:is\s+)?/gi, ' ; ')
    .replace(new RegExp(`(${LANDMARK_WORD}|निकट|near|opposite|behind)\\s*[:,\\-–—]+\\s*`, 'giu'), '$1 ')
    .replace(new RegExp(`\\s+(?:and|aur|और|அப்புறம்|மற்றும்)\\s+(?=(?:\\S+\\s+)?${LANDMARK_WORD})`, 'giu'), ' ; ')
    .replace(/\s+(?:and|aur|और|அப்புறம்|மற்றும்)\s*(?=;|$)/giu, ' ');
  const lines: Line[] = [];
  const isPlain = (x: Line) => x.sure || (!x.talk && hasPlaceWord(x.text));
  let strong = false; // the customer used the word "landmark"
  let askedFor = false; // the word "landmark" stood there without a name
  let over = false; // talk after the house number: a lone name after it ("Thanks, Priya") is no part of the address
  const areas: Line[] = []; // "we live in Kankarbagh": counts only beside a house line
  let lane: Line | undefined; // "गरम मसाले वाली गली", and what it is called as a landmark
  let laneName = '';
  for (const sentence of s.split(SENTENCE_END)) {
    const said: Line[] = [];
    let talk = false;
    for (const piece of piecesOf(withoutLeadIn(sentence))) {
      const mark = findLandmark(piece);
      const next = askedFor && !mark && !hasNumber(piece) ? bareName(piece) : ''; // "Landmark kya likhu.. Mulund station likh do"
      // "The Aavin booth at the corner, that is the landmark"
      if (
        mark &&
        !mark.name &&
        !out.landmark &&
        said.length &&
        !hasNumber(said[said.length - 1].text) &&
        hasTalk(piece) &&
        match(LANDMARK_WORD, piece)
      ) {
        out.landmark = said.pop()!.text;
        strong = true;
        continue;
      }
      if (askedFor && !mark && NO_SUCH_THING.test(piece)) continue; // "change the landmark, railway station illa, Avadi bus depot"
      askedFor = Boolean(mark && !mark.name);
      if (next) {
        out.landmark ??= next;
        continue;
      }
      if (mark?.lane) {
        lane = { text: mark.before!, sure: true, talk: false };
        laneName = mark.name;
        said.push(lane);
        continue;
      }
      if (mark?.name) {
        if (!out.landmark || (mark.strong && !strong) || CORRECTS.test(piece)) out.landmark = mark.name;
        strong ||= Boolean(mark.strong);
        said.push(...houseLines(mark.before ?? '').filter((x) => isHouseBeforeLandmark(x, mark.before!)));
        continue;
      }
      // "Landmark - Kendriya Vidyalaya, Mother Dairy": one more of them.
      if (strong && !mark && out.landmark && !hasNumber(piece) && !hasTalk(piece) && SHOP_NAME.test(piece)) {
        out.landmark += `, ${piece}`;
        continue;
      }
      const area = areaIn(piece);
      if (area) areas.push(area);
      const found = area ? [area] : houseLines(piece);
      if (!area && piece.search(NOT_THIS) < 0 && found.every((x) => x.talk && !x.sure)) {
        talk = true;
        over ||= [...lines, ...said].some((x) => x.sure);
      }
      said.push(...found.filter((x) => !over || isPlain(x)));
    }
    // "Hi team, the courier could not find us." has a lone word in it, but no address.
    lines.push(...(!talk || said.some((x) => isPlain(x) && !areas.includes(x)) ? said : said.filter((x) => areas.includes(x))));
  }
  // The lane stands in the house line when the landmark is another place, and when there is a house line at all.
  if (lane && !(out.landmark && lines.some((x) => x !== lane && x.sure))) {
    lines.splice(lines.indexOf(lane), 1);
    out.landmark ??= laneName;
  }
  // "No 5, Gandhi Street, Murugan Temple": the temple at the end needs no "near" to be the landmark.
  if (!out.landmark && lines.length > 2 && lines[0].sure && !lines[lines.length - 1].sure && EASY_TO_FIND.test(lines[lines.length - 1].text))
    out.landmark = lines.pop()!.text;
  if (out.landmark && KIND_ONLY.test(out.landmark)) out.landmark = fullerName(out.landmark, told);
  // Where the message has a plain address, a piece of talk without a number is no part of it: "Send it to the factory: Plot 113".
  const plain = lines.some(isPlain);
  // "It is 3rd CROSS Street! Door No 18/7, 3rd Cross Street": said twice, kept once.
  // So is "I live in D block. D-128, Jahangirpuri".
  const block = (x: Line) => (x.talk && /^(\p{L}\p{M}*)\s+(?:block|ब्लॉक|பிளாக்)$/iu.exec(x.text)?.[1].toLowerCase()) || '-';
  const again = (x: Line, i: number) =>
    lines.slice(i + 1).some((y) => y.text.toLowerCase() === x.text.toLowerCase() || y.text.toLowerCase().startsWith(`${block(x)}-`));
  const known = lines
    .filter((x) => !areas.includes(x))
    .map((x) => x.text.toLowerCase())
    .join(', ');
  const isExtra = (x: Line) => areas.includes(x) && (known ? known.includes(x.text.toLowerCase()) : !hasPlaceWord(x.text));
  const house = lines.filter((x, i) => (x.sure || !x.talk || !plain) && !again(x, i) && !isExtra(x)).map((x) => x.text);
  if (house.length) out.line1 = house.join(', ');
  if (NO_LANDMARK.test(whole) && !out.landmark) {
    // "Nothing around except a petrol pump": then that is the one.
    const but = bareName(BUT_THIS.exec(told)?.[1] ?? '');
    if (namesSomething(but)) out.landmark = but;
    else out.noLandmark = true;
  }
  return out;
}

/** "In a meeting, quick: 1204 Sai Darshan", "Dukan ka pata likhiye - 23 Aminabad Road": the address starts after the colon. */
function withoutLeadIn(sentence: string): string {
  const m = /^([^:\d]*?)(:|\s[-–—])\s+(.*\d.*)$/su.exec(sentence);
  const drop = m && !findLandmark(m[1]) && (hasTalk(m[1]) || (m[2] === ':' && !hasPlaceWord(m[1])));
  return drop ? m[3] : sentence;
}

/** "Flat 5 Rose Villa near ..." is a house line. "The hostel gate is next to ..." and "in the lane beside ..." are not. */
function isHouseBeforeLandmark(x: Line, before: string): boolean {
  const w = words(before);
  return x.sure || (hasPlaceWord(x.text) && words(x.text).length > 2) || !(x.talk || isTalkOrName(w[0]) || COPULA.test(w[w.length - 1]));
}

/** A reply to "what is the nearest landmark?" is the landmark, with the words around it removed. Empty when there is nothing but talk. */
export function landmarkFromReply(text: string): string {
  // "There's a Decathlon, no that's further off. Say City Mall": what comes after the "no" counts, if anything does.
  const all = text.split(SENTENCE_END).flatMap(piecesOf);
  const no = all.map((x) => NO_SUCH_THING.test(x)).lastIndexOf(true);
  const pieces = no < all.length - 1 ? all.slice(no + 1) : all.filter((x) => !NO_SUCH_THING.test(x));
  const found = pieces.map(findLandmark).filter((x) => x?.name);
  if (found.length) return found[found.length - 1]!.name;
  const rest = pieces.map((x) => x.replace(new RegExp(LANDMARK_WORD, 'giu'), ' ').trim()).filter(Boolean);
  return (
    rest.filter((x) => !hasTalk(x) && !words(x).every((w) => isTalkOrName(w) || isPeople(w))).join(', ') ||
    rest.map(bareName).find(namesSomething) ||
    ''
  );
}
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

/** "Nr Hiranandani hospital. Can he call me?": the place in a sentence that says "near" and asks nothing. */
export function cuedLandmark(text: string): string {
  const told = takePincode(joinSplitPin(text))
    .rest.replace(NO_LANDMARK, ' ; ')
    .replace(/[^.!?।]*[?？]/g, '. ');
  return (
    told
      .split(SENTENCE_END)
      .flatMap(piecesOf)
      .map(findLandmark)
      .filter((x) => x?.name && namesSomething(x.name))
      .pop()?.name ?? ''
  );
}
/** "Koi khaas nahi, bas water tank hai": the first half names nothing. Nor does "what do you mean by landmark". */
const NO_SUCH_THING = /\b(?:nahi+n?|nhi|not|no|mean|matlab)\b|मतलब|नहीं|இல்ல/i;
