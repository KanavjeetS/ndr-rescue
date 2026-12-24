// Local address parser. Address text never goes to the LLM, so this file does the whole job:
// it splits a customer message into line1 (house and street), landmark and pincode.
//
// The desk's rule: an address fix needs the house number, a landmark and the pincode.
// People write an address the way they talk, so the message is read piece by piece (sentences, then commas).
// Each piece names the landmark, or belongs to the house line, or is talk: "my shop, not the house", "call before coming".
// When the parser cannot find a part, the agent asks for that part on its own.
import type { ParsedAddress } from '../types.ts';
import { AFTER_NAME, BEFORE_NAME, IS_CLOSE, isNoteWord, isParticle, isPlaceWord, isTalkOrName, isTalkWord, LANDMARK_WORD, NEXT_TO, POINTS_AT } from './addressWords.ts';

const PIN_CUE = '(?:(?:area\\s+)?pin\\s*code|postal\\s*code|zip\\s*code|zip|pin|पिन\\s*कोड|पिन|பின்\\s*கோடு|அஞ்சல்\\s*குறியீடு|பின்(?=[\\s:.-]*\\d))';
const PIN_IS = '(?:is|hai|no\\.?|number|है|नंबर|வந்து)';

/** "+91 98765 43210", with the words that announce it. Never a part of an address. */
const PHONE = /(?:\b(?:my|mera|and|aur)\s+)?(?:\b(?:phone|mobile|mob|contact|whatsapp|call|number|no|ph)\b[\s.:-]*)*(?:\+?91[\s-]?)?(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)/gi;
/** "2pm", "10.30 to 9", "after 6", "5 baje", "3 din baad": numbers that are no house number. */
const TIME = /\b\d{1,2}([.:]\d\d)?\s*(am|pm|baje|bje|o'?clock|mins?|minutes?|hours?|hrs?|days?|years?|weeks?|months?|times?|baar|din|hafte?|ghante?|mahine?)\b|\b\d{1,2}([.:]\d\d)?\s*to\s*\d{1,2}([.:]\d\d)?\s*(am|pm)?$|\d{1,2}\s+(?:ke|के)\s+(?:baad|pehle|बाद|पहले)|\b(after|before|till|until|around)\s+(the\s+)?\d{1,2}(st|nd|rd|th)?\b|\d{1,2}\s*(बजे|मिनट|बार|दिन|घंटे|हफ्ते|மணி\S*|நிமிட\S*|தடவை|நாள\S*|நாள்)/gi;

/** "Rd. 5", "H.No. 12" and "स्व. रामाशीष" are not the end of a sentence. */
const SENTENCE_END = /(?<!(?:^|[\s.])(?:no|rd|st|opp|apt|bldg|dr|mr|mrs|sri|shri|smt|sec|flr|ph|nr|blk|h|s|p|plot|स्व|डॉ|नं|श्री|\p{L}\p{M}*))\.\s+|[।?？!]\s*/iu;
/** Where one piece ends inside a sentence. "Flat no: 5" stays together, "write this: Flat 5" does not. */
const PIECE_END = /[,;()]\s*|\s+[-–—]\s+|(?<!(?:no|number|flat|shop|plot|room|door|नंबर|नं|எண்|நம்பர்)\s*):\s+/iu;

/** "SBI ATM, no wait, say HDFC": what follows replaces what was said. */
const CORRECTS = /\b(?:no\s+wait|wait|sorry|i\s+mean|nahi\s+nahi|no\s+no)\b/i;
/** Whole sentences about a landmark: "the bakery is just opposite", "City Mall is 2 mins walk from here", "you'll see a big temple on your left". */
const IS_NEARBY = /^(.+?)\s+(?:(?:just|right)\s+)?(?:opposite|nearby|next\s+door|close\s+by|in\s+front)$|^(.+?)\s+(?:is|are)\s+(?:(?:just|right|very|really|also)\s+)*(?:(?:\S+\s+){1,2}away\s+from|opposite|behind|nearby|near|close|next\s+door|beside|across|adjacent|in\s+front|on\s+(?:the|your|my)\s+(?:left|right)|(?:a|\d+|two|five)\s+(?:mins?|minutes?|short|steps?|m|metres?|meters?)\b).*$/i;
const YOU_SEE = /\b(?:see|find|cross|passing|pass)\s+(?:(?:a|an|the)\s+)?(.+?)\s+on\s+(?:your|the)\s+(?:left|right)\b/i;
/** "Ask anyone for Ajmeri Gate", "the one everybody knows is Cyber Towers", "सबसे आसान है शिव मंदिर", "metro station hai paas me". */
const KNOWN_BY = /\bask\s+(?:anyone|anybody|around)\s+for\s+(.+)$|\b(?:everyone|everybody)\s+knows\s+is\s+(.+)$|(?:sabse|सबसे)\s+\S+\s+(?:hai\s+|है\s+)?(.+)$|^(.+?)\s+(?:hai|है)\s+(?:pa+s+|sa+mne|ba+gal|पास|सामने|बगल|नज़दीक|नजदीक)(?:\s+(?:me|mein|hi|में|ही))*$/iu;
/** "JNTU se aaoge to right me Vijetha supermarket dikhega", "Hawa Mahal se andar aate hi Jain mandir hai": the last place named. */
const ON_THE_WAY = /(?<=\s)(?:se|से)\s+(?:\S+\s+)?(?:aa(?:te|oge|yenge|ne)|ja(?:te|oge)|chalte|आते|आओगे|आएंगे|जाते|चलते)\s+(?:(?:hi|to|par|ही|तो|पर)\s+)*(?:(?:right|left|seedhe|दाएं|बाएं)\s+(?:side\s+)?(?:(?:me|mein|pe|में|पर)\s+)?)?(.+?)\s+(?:hai|dikhe\S*|mile\S*|है|दिखे\S*|मिले\S*)(?!\S)/iu;
const OUR_OWN = /^(?:our|my|the|this)\s+(?:own\s+)?(?:house|home|building|place|flat|society|apartments?|gate|shop|office)$/i;
/** "Above the bakery" says which door it is, so there the word stays. */
const UPSTAIRS = /^(?:above|below)\s+.+$|^.+\s+(?:ke\s+upar|ke\s+ne+che|ke\s+niche|के\s+ऊपर|के\s+नीचे|மேலே|கீழே)(?:\s+(?:hai|है|உள்ளது|இருக்கு))?$/i;
/** "... ke bagal wali gali", "... के सामने वाली लाइन": the rest of a direction. */
const DIRECTION = /^(?:wal[iea]|waal[iea]|gali|lane|line|building|makaa?n|side|वाली|वाला|वाले|गली|लाइन|मकान|தெரு|லெஃப்ட்|ரைட்)$/i;

/** After "my new place is" or "नया पता" comes the address itself, so these are no sign of talk. */
const LEADS_IN = /^(?:now|ab|अब|இப்போ|இப்ப|address|addr|adress|addrs|pata|is|its|it's|hai|likho|likhiye|पता|एड्रेस|अड्रेस|ऐड्रेस|है|लिखो|लिखिए|முகவரி|விலாசம்|அட்ரஸ்)[^\p{L}\p{M}\p{N}]*$/iu;
const COPULA = /^(?:is|hai|hain|है|हैं)$/i;
const DOOR = /^(?:flat|room|door|house|plot|shop|dukaa?n|gali|h\.?no\.?|फ्लैट|मकान|रूम|गली|दुकान|பிளாட்|வீட்டு)$/i;
/** "Bhai 2nd floor", "anna room no 45": a form of address, unlike the "Anna" of "Anna Nagar". */
const CALLS_YOU = /^(?:anna|bhai|भाई|அண்ணா)$/i;
/** "My house is C-52", "ghar 22/B", but not "my house number is 45". */
const MY_HOUSE_IS = /(?:^|\s)house\s+is\s/i;
const OUR_WORD_FOR_IT = /^(?:ghar|घर|place|home|வீடு)\s+(?=(?:\p{L}\s+)?\S*\d)/iu;
/** "402 nahi", "26 இல்ல", "not 45", "your boy keeps going to 3rd Street": what is wrong. */
const NOT_THIS = /\b(?:go(?:es|ing)?|went)\s+to\s+[^.,;!]*\d[^.,;!]*|(?<!\S)\S*\d\S*\s+(?:nahi+n?|nhi|नहीं|இல்ல\S*)(?![\p{L}\p{M}])|\bnot\s+\S*\d\S*/giu;

/** "The one you have is old (Flat 18, MG Road). New one is: Flat 63 ...": everything up to "new" is the wrong address. */
const OLD_THEN_NEW = /^(?=.*?(?:\bold\b|\bpuran[aei]\b|पुरान[ाीे]|பழைய)).*?(?:\b(?:new|naya|nayi|pudhu)\b|नया|नयी|नई|புது|புதிய)\s+(?:(?:one|address|addr|pata|place|house|flat|wal[ai]|ye|yeh|is)\b|पता|वाला|वाली|ये|यह|घर|முகவரி|வீடு)(?=.*\d)/isu;
/** "31 Hill Crest Society, sorry not 31, its 13, Carter Road": the second number takes the place of the first. */
const NOT_THIS_BUT = /[\s,]+(?:sorry[\s,]+)?not\s+(\S*\d[^\s,]*)[\s,]+(?:its|it's|it\s+is|but)\s+(\S*\d[^\s,]*)/i;
function swapNumber(s: string): string {
  const m = NOT_THIS_BUT.exec(s);
  const before = m && s.slice(0, m.index);
  return m && before!.includes(m[1]) ? before!.replace(m[1], m[2]) + s.slice(m.index + m[0].length) : s;
}
/** "Papa ka phone mere paas hai": "with me", not "near". */
const WITH_ME = /(?:(?<![\p{L}\p{M}])(?:मेरे|आपके|तुम्हारे|उनके)\s+पास|\b(?:mere|aapke|apke|tumhare|unke)\s+pa+s+\b)(?!\s+(?:me|mein|में|hi|ही)(?![\p{L}\p{M}]))/giu;
/** "Name: Raghav" goes, "City: Pune" loses its label. */
const NAME_LABEL = /\b(?:name|naam)\s*:\s*[\p{L}. ]+?(?=\s*(?:[,;\n]|\b\p{L}+\s*:|$))/giu;
const CITY_LABEL = /\b(?:city|town|state|district|area|street)\s*:\s*/gi;

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const clean = (s: string) => s.replace(/^[\s,.:;\-–—]+|[\s,.:;।\-–—]+$/g, '').trim();
const piecesOf = (s: string) => s.split(PIECE_END).map(clean).filter(Boolean);
export const hasTalk = (s: string) => words(s).some(isTalkWord);
const hasPlaceWord = (s: string) => words(s).some(isPlaceWord);
const hasNumber = (s: string) => /\d/.test(s);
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
function withoutTalk(piece: string): string[] {
  const parts: string[][] = [[]];
  for (const w of words(piece)) {
    if (!isTalkWord(w)) parts[parts.length - 1].push(w);
    else if (!COPULA.test(w)) parts.push([]);
  }
  return parts.map((p) => clean(trimEnds(p).join(' '))).filter(Boolean);
}

/** "Naya flat 302" loses its "naya", "Naya Bazaar" keeps it. "Sector 5 me" loses its "me". */
function trimEnds(w: string[]): string[] {
  if (w[0] === 'anna' && isTalkOrName(w[1] ?? '')) w = w.slice(1);
  while (w.length && isTalkOrName(w[0]) && (w.length === 1 || isTalkOrName(w[1]) || DOOR.test(w[1]))) w = w.slice(1);
  if ((CALLS_YOU.test(w[0] ?? '') || w[0] === 'ab') && (DOOR.test(w[1] ?? '') || hasNumber(w[1] ?? ''))) w = w.slice(1);
  while (w.length > 1 && isParticle(w[0]) && !/^(?:block|ब्लॉक)$/i.test(w[1])) w = w.slice(1); // "के ब्लॉक" is block K
  while (w.length > 1 && isParticle(w[w.length - 1])) w = w.slice(0, -1);
  return w;
}

type Found = { name: string; before?: string; strong?: boolean };

/** The bare name of a landmark, as in every pilot sample: "near SBI ATM" and "opposite SBI ATM" -> "SBI ATM". */
function bareName(s: string): string {
  const name = withoutTalk(clean(s).split(CORRECTS).pop()!)[0] ?? '';
  return name.replace(/^(?:ghar|घर|வீடு)\s+/i, '').replace(/^(?:the|an?|ek|एक)\s+(?=\S{2})/iu, '').replace(/\s+the$/i, '').replace(/^(?:aage|peeche|आगे|पीछे)\s+(?=\S+\s)/i, '').replace(/^(?:by|as|for|of|with)$/i, '');
}

function findLandmark(piece: string): Found | undefined {
  const way = ON_THE_WAY.exec(piece);
  if (way && bareName(way[1])) return { name: bareName(way[1]) };
  const word = match(`^(.*?)(?:^|\\s)${LANDMARK_WORD}(?:\\s+(?:ke\\s+liye|के\\s+लिए))?(?:[\\s:.–-]+(.*))?$`, piece);
  if (word) {
    const name = word[2] ? (findLandmark(word[2])?.name ?? bareName(word[2])) : '';
    return name ? { name, before: word[1], strong: true } : { name: bareName(word[1]), strong: true };
  }
  if (UPSTAIRS.test(piece)) return { name: withoutTalk(piece)[0] ?? '' };
  const known = KNOWN_BY.exec(piece)?.slice(1).find(Boolean);
  if (known && bareName(known)) return { name: bareName(known) };
  const sentence = YOU_SEE.exec(piece) ?? IS_NEARBY.exec(piece);
  const near = sentence?.[1] ?? sentence?.[2] ?? '';
  const seen = OUR_OWN.test(near) ? '' : bareName(near); // empty for "It is close to City Mall", "the house is near City Mall"

  // "Uske paas SBI hai": the talk in front hides that the sentence starts with "paas".
  const w = words(piece);
  const said = w.slice(Math.max(0, w.findIndex((x) => !isTalkWord(x)))).join(' ');
  const pointed = match(`^${POINTS_AT}\\s+(.+)$`, said);
  if (pointed && !DIRECTION.test(words(pointed[1])[0])) return { name: bareName(pointed[1]) };

  // "... flat number 302 neeche HDFC bank ka ATM hai", said in one breath.
  const inside = match(`^(.+?)\\s+${NEXT_TO}\\s+(.+?)\\s+(?:hai|है|இருக்கு|iruku|irukku)$`, piece);
  if (inside && hasPlaceWord(inside[1]) && !/(?:^|\s)(?:ke|k|के|se|से)$/i.test(inside[1])) return { name: bareName(inside[2]), before: inside[1] };
  const after =
    match(`^(.+?)\\s+${AFTER_NAME}(?:\\s+(.+))?$`, piece) ??
    match(`^(.+?)\\s+${IS_CLOSE}(?:\\s.*)?$`, piece) ??
    match('^(\\D+?)\\s+(?:wal[iea]|waal[iea]|वाली|वाले)\\s+(?:gali|lane|building|गली|लाइन)$', piece);
  if (after) {
    const rest = words(after[2] ?? '').filter((x) => !DIRECTION.test(x)).join(' ');
    return { ...splitHouse(after[1]), ...(hasPlaceWord(rest) ? { before: rest } : {}) };
  }
  const front = match(`^(.*?)(?:^|[\\s,])${BEFORE_NAME}\\s+(.+)$`, piece);
  // "There is a hospital behind our building."
  if (front && OUR_OWN.test(front[2]) && bareName(front[1])) return { name: bareName(front[1]) };
  if (front && !seen && bareName(front[2])) return { name: bareName(front[2]), before: front[1] };
  return seen ? { name: seen } : undefined;
}

/** "Flat 302 Shanti Apartments SBI ATM ke paas": no comma, so the house line ends with its last building or street word, and its number. */
function splitHouse(s: string): Found {
  const w = words(s);
  const place = w.map(isPlaceWord);
  const word = place.lastIndexOf(true);
  const last = hasNumber(w[word + 1] ?? '') ? word + 1 : word;
  const both = last > 0 && last < w.length - 1 && (hasNumber(w.slice(0, 2).join(' ')) || (hasNumber(s) && place.filter(Boolean).length > 2));
  return both ? { name: bareName(w.slice(last + 1).join(' ')), before: w.slice(0, last + 1).join(' ') } : { name: bareName(s) };
}

/** `sure`: it has a house number, or is long enough to be an address somebody spoke: "flat number one zero four Sai Heights". */
type Line = { text: string; sure: boolean; talk: boolean };

/** What a piece adds to the house line. Nothing when it is a note for the courier or about a time. */
function houseLines(piece: string): Line[] {
  const said = piece.replace(NOT_THIS, ' ');
  if (said.search(TIME) >= 0 && !hasNumber(said.replace(TIME, ''))) return [];
  const talk = words(said).some((w) => isTalkWord(w) && !LEADS_IN.test(w));
  const parts = withoutTalk(said)
    .map((text) => (MY_HOUSE_IS.test(said) ? text.replace(/^house\s+/i, '') : text.replace(OUR_WORD_FOR_IT, '')))
    // "House number" with no number behind it, "yellow colour house with a neem tree", "my father".
    .filter((text) => !DOOR.test(text) && !/(?:^|\s)(?:no|number|नंबर|எண்|நம்பர்)[^\p{L}\p{M}\p{N}]*$/iu.test(text) && !/^no\s+\p{L}+$/iu.test(text) && !(words(text).some(isNoteWord) && (talk || !hasPlaceWord(text))))
    .map((text) => ({ text, sure: hasNumber(text) || (hasPlaceWord(text) && words(text).length > 4), talk }));
  return parts.some((p) => p.sure) ? parts.filter((p) => p.sure || !talk || hasPlaceWord(p.text)) : parts;
}

export function parseAddress(text: string): ParsedAddress {
  const out: ParsedAddress = {};
  const { pin, rest } = takePincode(joinSplitPin(swapNumber(text.trim().replace(/\s+/g, ' ')).replace(PHONE, ' ; ')));
  if (pin && isSixDigitPin(pin)) out.pincode = pin;
  else if (pin) out.pincodeCandidate = pin; // looks like a pincode but is malformed; the agent rejects it

  const s = rest
    .replace(OLD_THEN_NEW, ' ')
    .replace(WITH_ME, ' ')
    .replace(NAME_LABEL, ' ; ')
    .replace(CITY_LABEL, ' ; ')
    .replace(/\b(near|nr|opp|opposite|behind)\.(?=\S)/gi, '$1 ')
    .replace(/\b(?:the\s+)?(?:building|society|apartment|shop|hostel)\s+(?:ka\s+)?(?:name|naam)\s+(?:is\s+)?/gi, '')
    .replace(new RegExp(`(${LANDMARK_WORD}|निकट|near|opposite|behind)\\s*[:,\\-–—]+\\s*`, 'giu'), '$1 ')
    .replace(new RegExp(`\\s+(?:and|aur|और|அப்புறம்|மற்றும்)\\s+(?=(?:\\S+\\s+)?${LANDMARK_WORD})`, 'giu'), ' ; ')
    .replace(/\s+(?:and|aur|और|அப்புறம்|மற்றும்)\s*(?=;|$)/giu, ' ');
  const lines: Line[] = [];
  const isPlain = (x: Line) => x.sure || (!x.talk && hasPlaceWord(x.text));
  let strong = false; // the customer used the word "landmark"
  let askedFor = false; // the word "landmark" stood there without a name
  let over = false; // talk after the house number: a lone name after it ("Thanks, Priya") is no part of the address
  for (const sentence of s.split(SENTENCE_END)) {
    const said: Line[] = [];
    let talk = false;
    for (const piece of piecesOf(withoutLeadIn(sentence))) {
      const mark = findLandmark(piece);
      const next = askedFor && !mark && !hasNumber(piece) ? bareName(piece) : ''; // "Landmark kya likhu.. Mulund station likh do"
      askedFor = Boolean(mark && !mark.name);
      if (next) {
        out.landmark ??= next;
        continue;
      }
      if (mark?.name) {
        if (!out.landmark || (mark.strong && !strong) || CORRECTS.test(piece)) out.landmark = mark.name;
        strong ||= Boolean(mark.strong);
        said.push(...houseLines(mark.before ?? '').filter((x) => isHouseBeforeLandmark(x, mark.before!)));
        continue;
      }
      const found = houseLines(piece);
      if (found.every((x) => x.talk && !x.sure)) {
        talk = true;
        over ||= [...lines, ...said].some((x) => x.sure);
      }
      said.push(...found.filter((x) => !over || isPlain(x)));
    }
    // "Hi team, the courier could not find us." has a lone word in it, but no address.
    if (!talk || said.some(isPlain)) lines.push(...said);
  }
  // Where the message has a plain address, a piece of talk without a number is no part of it: "Send it to the factory: Plot 113".
  const plain = lines.some(isPlain);
  // "It is 3rd CROSS Street! Door No 18/7, 3rd Cross Street": said twice, kept once.
  const again = (x: Line, i: number) => lines.slice(i + 1).some((y) => y.text.toLowerCase() === x.text.toLowerCase());
  const house = lines.filter((x, i) => (x.sure || !x.talk || !plain) && !again(x, i)).map((x) => x.text);
  if (house.length) out.line1 = house.join(', ');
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

const UNIT = "(?:flat|house|makan|makaan|plot|door|h\\.?\\s?no|floor|gali|lane|street|road|sector|block|tower|wing|फ्लैट|फ़्लैट|मकान|गली|सेक्टर|பிளாட்|வீட்டு|தெரு)";
const NUMBER = '[\\p{L}]?-?\\d[\\p{L}\\d/-]*';

/**
 * "Flat 204 hai, 402 nahi": swap one number inside the line we just read back. Returns nothing unless it is plain
 * which number is wrong: one number of the message is in the line and one is not, or both name the same unit.
 */
export function fixOneNumber(line1: string, text: string): string | undefined {
  const all = (s: string) => s.match(new RegExp(NUMBER, 'giu')) ?? [];
  const has = (n: string) => all(line1).some((x) => x.toLowerCase() === n.toLowerCase());
  const said = all(text);
  if (/(?<!\d)\d{6}(?!\d)/.test(text) || said.length < 1 || said.length > 2) return undefined;
  const fresh = said.filter((n) => !has(n));
  if (fresh.length !== 1) return undefined;
  const old = said.find(has) ?? sameUnit(line1, text);
  return old ? line1.replace(new RegExp(`(?<![\\p{L}\\d])${old.replace(/[/]/g, '\\/')}(?![\\p{L}\\d])`, 'iu'), fresh[0]) : undefined;
}

/** "Flat number is 204" and the line says "Flat 402": the 402 is the one to replace. */
function sameUnit(line1: string, text: string): string | undefined {
  const unit = new RegExp(`(${UNIT})`, 'iu').exec(text)?.[1];
  return unit && new RegExp(`${unit}\\W*(?:no\\.?|number)?\\W*(${NUMBER})`, 'iu').exec(line1)?.[1];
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
  return rest.filter((x) => !hasTalk(x)).join(', ') || rest.map(bareName).find(Boolean) || '';
}
/** "Koi khaas nahi, bas water tank hai": the first half names nothing. Nor does "what do you mean by landmark". */
const NO_SUCH_THING = /\b(?:nahi+n?|nhi|not|no|mean|matlab)\b|मतलब|नहीं|இல்ல/i;
