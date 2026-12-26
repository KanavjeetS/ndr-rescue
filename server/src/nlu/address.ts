// Local address parser. Address text never goes to the LLM, so this file does the whole job:
// it splits a customer message into line1 (house and street), landmark and pincode.
//
// The desk's rule: an address fix needs the house number, a landmark and the pincode.
// People write an address the way they talk, so the message is read piece by piece (sentences, then commas).
// Each piece names the landmark, or belongs to the house line, or is talk: "my shop, not the house", "call before coming".
// When the parser cannot find a part, the agent asks for that part on its own.
import { type ParsedAddress } from '../types.ts';
import { hasNumber, hasPlaceWord, isBare, isHousePart, plainNumbers, words } from './addressLine.ts';
import {
  AFTER_NAME,
  isDoorWord,
  isGeneric,
  isNoteWord,
  isPlaceWord,
  isTalkOrName,
  isTalkWord,
  LANDMARK_WORD,
  NO_LANDMARK,
  REST_SAME,
  SHOP_NAME,
  withoutNeighbour,
} from './addressWords.ts';
import {
  SENTENCE_END,
  CORRECTS,
  COPULA,
  DOOR,
  piecesOf,
  hasTalk,
  isSixDigitPin,
  match,
  joinSplitPin,
  takePincode,
  withoutTalk,
  bareName,
  withoutCallingYou,
  isOnlyATime,
  namesSomething,
} from './addressPieces.ts';
import { EASY_TO_FIND, BUT_THIS, KIND_ONLY, fullerName, findLandmark, NO_SUCH_THING } from './landmark.ts';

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
/** "My house is C-52", "ghar 22/B", but not "my house number is 45". */
const MY_HOUSE_IS = /(?:^|\s)house\s+is\s/i;
const OUR_WORD_FOR_IT = /^(?:ghar|घर|place|home|வீடு)\s+(?=(?:\p{L}\s+)?\S*\d)/iu;
/** "402 nahi", "26 இல்ல", "not 45", "your boy keeps going to 3rd Street", "they always write B-21", "B-21 is the wrong one": what is wrong. */
const NOT_THIS =
  /\b(?:they|he|people|every(?:one|body)|guys?|boys?|riders?|couriers?|always|keeps?)\s+(?:[^\s\d.,;!]+\s+){0,3}?(?:writ|wrote|read|typ|think|say|call|confus|mix)\w*\s+(?:[^\s\d.,;!]+\s+){0,3}?\S*\d\S*|(?<!\S)\S*\d\S*\s+(?:(?:is|was)\s+(?:the\s+)?(?:wrong|old|incorrect)(?:\s+one)?|galat(?:\s+(?:hai|h|tha))?|गलत(?:\s+(?:है|था))?|(?:likh|samajh|padh|bol)t[ea]\s+(?:hain?|h)|(?:लिखते|समझते|पढ़ते|बोलते)\s+हैं|(?:likh|लिख)\s+(?:dete|देते)\s+(?:hain?|h|हैं)|தப்பு|னு\s+(?:எழுத|போட)\S*)(?![\p{L}\p{M}])|\b(?:go(?:es|ing)?|went)\s+to\s+[^.,;!]*\d[^.,;!]*|(?<!\S)\S*\d\S*\s+(?:nahi+n?|nhi|नहीं|नही|இல்ல\S*)(?![\p{L}\p{M}])|\b(?:instead|in\s+place)\s+of\s+\S*\d[^\s,]*|\bnot\s+(?:(?:flat|house|wing|tower|block|sector|floor|plot|room)\s+)?(?:\S*\d\S*|\p{L}(?![\p{L}\p{M}'’]))/giu;

/** "The one you have is old (Flat 18, MG Road). New one is: Flat 63 ...": everything up to "new" is the wrong address. */
const OLD_THEN_NEW =
  /^(?=.*?(?:\bold\b|\bpuran[aei]\b|पुरान[ाीे]|பழைய)).*?(?:\b(?:new|naya|nayi|pudhu)\b|नया|नयी|नई|புது|புதிய)\s+(?:(?:one|address|addr|pata|place|house|flat|wal[ai]|ye|yeh|is)\b|पता|वाला|वाली|ये|यह|घर|முகவரி|வீடு)(?=.*\d)/isu;
/** "I vacated the Wakad flat last month so pls use B-703 ...": the place they left. */
const LEFT_BEHIND =
  /\b(?:vacated|left|moved\s+out\s+(?:of|from)|shifted\s+(?:out\s+)?(?:of|from))\s+[^\d,.;:]+?(?=\s+(?:so|now|and|please|pls|use)\b|[,.;:]|\s-)/gi;
/** "Kankarbagh mein rehte hain", "हम जनकपुरी शिफ्ट हो गए हैं", "I live in Kothrud", "நங்கநல்லூர் ஏரியா": a sentence that gives the area, as part of the address. */
const LIVES_IN =
  /^(.+?)\s+(?:(?:me|mein|mai|pe|par|में|पर|पे)\s+)?(?:(?:reh|rah)t[aei]|shift(?:ed)?\s+h[ou]|रहत[ेाी]|शिफ्ट\s+हो)(?![\p{L}\p{M}])|^(?:(?:bhaiya|bhai|sir|ji|naya|nya|abhi|ab|भैया|भाई|सर|मेरा|हमारा|नया|अभी|अब|mera|hamara)\s+)*(?:घर|मकान|फ्लैट|फ़्लैट|ghar|makaa?n|flat|room)\s+(.+?)\s+(?:में|पर|पे|me|mein|pe|par)\s+(?:है|hai)$|\b(?:live|living|stay|staying)\s+(?:in|at)\s+(.+)$|^(?:(?:my|our|the)\s+)?(?:house|flat|home|place|room|apartment)\s+is\s+in\s+(.+)$|^(.+?)\s+(?:area|ilaka|एरिया|इलाका|ஏரியா)$/iu;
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

/** `sure`: it has a house number, or is long enough to be an address somebody spoke: "flat number one zero four Sai Heights". */
type Line = { text: string; sure: boolean; talk: boolean };

/** "The guard sits at gate no 1": a gate, and nobody's house. */
const GATE_ONLY = /^(?:\D*\s)?(?:gate|गेट|கேட்)\s*(?:no\.?|number|नंबर|नं|எண்)?\s*\d+\D*$/iu;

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
/** Areas that people name behind a street number, and that end the house line: "12th main Indiranagar SBI ATM ke paas". */
const AREAS =
  '(?:indira ?nagar|koramangala|jaya ?nagar|j\\.? ?p\\.? ?nagar|btm(?: layout)?|hsr(?: layout)?|white ?field|rajaji ?nagar|malles[hw]+aram|banashankari|basavanagudi|hebbal|marathahalli|bellandur|kalyan nagar|electronic city|' +
  'rohini|dwarka|saket|janak ?puri|pitam ?pura|lajpat nagar|karol bagh|la[kx]+shmi nagar|laxmi nagar|vasant kunj|vasant vihar|mayur vihar|noida|gurgaon|gurugram|andheri(?: (?:east|west))?|bandra(?: (?:east|west))?|kurla|powai|malad|borivali|goregaon|' +
  'kothrud|aundh|baner|wakad|hinjewadi|viman nagar|hadapsar|anna nagar|t\\.? ?nagar|adyar|velachery|tambaram|mylapore|gachibowli|madhapur|kukatpally|salt lake|gomti nagar|aliganj|indirapuram)';
const PLACE_BEHIND = new RegExp(`^[^,;]*?\\S\\s+${AFTER_NAME}(?!\\p{L})`, 'iu');
/** No comma, and still two parts. "Indiranagar metro ke paas" is one name, and so is "Koramangala ke paas". */
function areaEndsTheLine(s: string): string {
  const m = new RegExp(
    `^(\\D{0,24}\\d[^,;]*?\\b${AREAS})\\s+(?!(?:metro|station|railway|bus|police|post|market|main|club|park|depot|stadium|circle|flyover|gate|head|east|west|north|south|sector|phase|block|road|extension|ke?|se|me|mein|ka|ki)\\b)(?=\\p{L})`,
    'iu',
  ).exec(s);
  return m && PLACE_BEHIND.test(s.slice(m[0].length)) ? `${m[1]}, ${s.slice(m[0].length)}` : s;
}
/** "12th main SBI atm ke pass": a numbered main or cross is a street, and never the start of a landmark. */
const NUMBERED_STREET = new RegExp(
  `(\\b\\d{1,3}(?:st|nd|rd|th)\\s+(?:main|cross)(?:\\s+(?:road|street|rd))?)\\s+(?=\\p{L}+(?:\\s+(?!nagar|layout|colony|road|puram)\\p{L}+){0,2}\\s+${AFTER_NAME}(?!\\p{L}))`,
  'giu',
);

/** The number of the parcel is no part of where it goes: "change the address of awb DLV123 to 5 Hill Road". */
const OUR_NUMBER = /\b(?:(?:of|for) )?(?:(?:the |my )?(?:awb|tracking|order|parcel)(?: (?:no|number|id))?[.:]? *)?DLV\w*\d\w*(?: to\b)?/gi;
/** "Pincode 226001 nahi 226010 hai", "226010, not 226001": the one that stays. */
const onePin = (text: string): string =>
  text
    // "Pincode 560035, no sorry 560034": they put it right in the same breath
    .replace(
      /(?<!\d)[1-9]\d{5}[\s,.!-]*(?=(?:(?:no+|nahi+n?|nhi|sorry|sry|oops|wait|actually|i mean|correction|my mistake|galti se|नहीं|नही|सॉरी|माफ़? ?कर\S*|இல்ல|இல்லை|சாரி|மன்னி\S*|illa+i?)[\s,.!-]+)+[1-9]\d{5}(?!\d))(?!\s*(?:nahi+n?|nhi|नहीं|नही)\s*[1-9])/giu,
      '',
    )
    .replace(/(?<!\d)[1-9]\d{5}\s*,?\s*(?:nahi+n?|nhi|नहीं|नही|இல்ல\S*)\s*(?:hai|है)?\s*,?\s*(?=[1-9]\d{5}(?!\d))/giu, '')
    .replace(/(?<=(?<!\d)[1-9]\d{5})\s*,?\s*(?:and )?not\s+[1-9]\d{5}(?!\d)/giu, '');
/** "Flat 1802 My Home Bhooja": a builder's name, and no "my home". Held together with a "_" while the message is taken apart. */
const MY_HOME =
  /(?<=\d\p{L}?[\s,]+(?:(?:tower|block|wing) \S+[\s,]+)?)(my) (home|nest|space|city|dream)\s(?=(?!(?:is|was|are|near|nr|in|at|on|and|behind|opp|opposite|beside|next|ka|ki|ke|hai|address|pin\w*|which|only|only|please|pls|from|to|for|i|we)\b)\p{L}{3,})/giu;
const apart = (s?: string) => s?.replace(/(?<=\bmy)_/giu, ' ');

export function parseAddress(said: string): ParsedAddress {
  const a = parsePieces(said.replace(MY_HOME, '$1_$2 '));
  if (a.line1) a.line1 = apart(a.line1);
  if (a.landmark) a.landmark = apart(a.landmark);
  return a;
}

function parsePieces(said: string): ParsedAddress {
  const text = onePin(said).replace(/(?<=\p{L}) ?\((w|e)(?:est|ast)?\)/giu, (_, side: string) => (/w/i.test(side) ? ' West' : ' East')); // "Andheri (W)"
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

  const s = areaEndsTheLine(rest)
    .replace(NUMBERED_STREET, '$1, ')
    .replace(
      /^\W*(?:(?:ye|yeh|mera|hamara|ये|यह|मेरा|हमारा|என்|எங்க) )?(?:naya|new|नया|नई|புது|புதிய) (?:pata|address|पता|एड्रेस|முகவரி|அட்ரஸ்)(?: (?:hai|h|is|है))?[\s:,-]+(?=\S)/iu,
      '',
    ) // "नया पता फ्लैट 302 ..."
    .replace(/(?<=\b(?:galat|wrong|sahi|changed|badal gaya|naya|new) )h\.\s+(?!no\b)/giu, 'hai. ') // "address galat h. makan 5"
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
    .replace(/\bl\s?\/\s?m\b\s*[.:\-]*\s*/gi, ' ; landmark ')
    .replace(/\b(near|nr|opp|opposite|behind)\.(?=\S)/gi, '$1 ')
    .replace(/(?<=\S)\s+(?:the|my)\s+(?=(?:flat|house|door|room|plot|shop)\s+(?:number|no)\b)/gi, ' ; ') // "building name is Sai Darshan the flat number is 402"
    // "என் வீடு எண் 7 நேரு தெரு பஸ் ஸ்டாண்ட் எதிரில்": the street ends the house line, also without a comma
    .replace(
      /(\d\S*(?:\s+[^\s,;]+){0,3}\s+(?:தெரு|சாலை|ரோடு|நகர்|வீதி))\s+(?=(?:[^\s,;]+\s+){1,2}(?:எதிரில்|எதிர்ல|அருகில்|அருகே|பக்கத்தில்|பக்கத்துல|பக்கம்|கிட்ட)(?![\p{L}\p{M}]))/giu,
      '$1, ',
    )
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
  // "हनुमान मंदिर के पीछे वाली गली, मकान 3": the lane behind the temple is another one than the lane in front of it.
  const laneThere = LANE_AT.exec(told)?.[0].trim();
  if (out.landmark && laneThere?.includes(out.landmark)) out.landmark = laneThere;
  if (NO_LANDMARK.test(whole) && !out.landmark) {
    // "Nothing around except a petrol pump": then that is the one.
    const but = bareName(BUT_THIS.exec(told)?.[1] ?? '');
    if (namesSomething(but)) out.landmark = but;
    else out.noLandmark = true;
  }
  return out;
}

const LANE_AT =
  /[^,.;:\d]+?\s(?:ke|k|के)\s+(?:pee?chh?e|samne|saamne|bagal|baju|पीछे|सामने|बगल|बाजू)(?:\s+(?:me|mein|में))?\s+(?:wal[ie]|वाली|वाले)\s+(?:gal[iy]|lane|गली|लेन)(?![\p{L}\p{M}])/iu;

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
