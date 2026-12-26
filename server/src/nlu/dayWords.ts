// The words for days and for the parts of a day, as customers type them in four languages, and the words around a day that
// change what it means. Lists only: dates.ts and hours.ts do the reading.
// Misspellings are listed because a missed day costs the customer another message.
import type { DayRef, Slot } from '../types.ts';

/** A list of words in any script (\b knows Latin letters only). */
export const word = (list: string): string => `(?<![\\p{L}\\p{M}])(?:${list})(?![\\p{L}\\p{M}])`;
export const TOKEN = '[^\\s.,;!?।]+';
export const re = (...sources: string[]): RegExp => new RegExp(sources.join('|'), 'giu');
// Every day named in a message becomes one sign, and every part of a day another, so that the patterns around them stay
// short: "not D", "D ko nahi", "D ya D". The signs are characters that no keyboard has.
export const FIRST_DAY = 0xe000,
  D = '[\uE000-\uEFFF]';
export const FIRST_SLOT = 0xf000,
  S = '[\uF000-\uF8FF]';
/** "நாளைக்கும் வேண்டாம், புதன்கிழமையும் வேண்டாம்": the "also" at the end of the word goes, or no "not" is found behind the sign. */
export const withoutAlso = (text: string): string =>
  text.replace(
    new RegExp(`(${D}|${S})(?:க்கு|லே?|ல)?(?:யும்|வும்|மும்|ும்|ம்)(?![\\p{L}\\p{M}])(\\s+(?=${D}|${S}))?`, 'giu'),
    (_, sign, next) => sign + (next ? ' and ' : ''),
  );

// ---- the parts of a day ------------------------------------------------------

export const SLOT_PATTERNS: { re: RegExp; slot: Slot }[] = [
  {
    re: /\bmo?r+n?i?n+i?g+s?(?:la|e|ku)?\b|\bm(?:rg|ng|orn|ornin)\b|\bsub(?:ah?|h|eh|he|ha|hah)\b|\bsbh\b|\bsa[vw]ere\b|first half|\bfore ?noon\b|before (?:noon|lunch)|லஞ்ச்\S* முன்\S*|प्रातः?|भोर|காலங்கா(?:த்தால|ர்த்தால|லையில?)|\bkaa?lang?ka+th?t?ha+la\b|\bka+lai(?:(?:yi)?l[ae](?:i?y[ae]e?)?|k+u)?\b|सुब(?:ह|े)|शु?ुब(?:ह|े)|सवेरे|म[ॉा]र्निंग|(?:காலை|மார்னிங்)(?:(?:யில்?|லயே|ல|யே|க்கு)(?![\p{L}\p{M}]))?/giu,
    slot: 'morning',
  },
  {
    re: /\baf+te?r+\s?-?no+n+s?(?:la)?\b|\baf+te?r*n(?:o+n*|u+n+|n*)\b|(?<!before )\bnoon\b|\bd[ou]p+[ae]?h[ae]?r\b|second half|(?:after|around|at|post) lunch|lunch ?time|लंच (?:के बाद|टाइम)|லஞ்ச்(?: டைம்| நேரம்)?\S*|\blunch ke baad\b|\bma(?:t+h?|d+h?)i?ya+(?:m|na)\w*\b|दोप(?:ह|े|ै)ह?र|दुपहर|आफ़?्टरनून|(?:மதிய|மத்[யத]?ி?யான)(?:ம்)?(?:(?:த்திலே?|த்துலே?|த்துக்கு|மே)(?![\p{L}\p{M}]))?|பிற்பகல்|ஆஃ?ப்டர்நூன்/giu,
    slot: 'afternoon',
  },
  {
    re: /\bev+e?n+i?n*gs?(?:la|e|ku)?\b|\bev(?:e?g|ing|nin|enin|eing|enig)\b|(?<!\b(?:years?|year's|yrs?|christmas|xmas) )\beve\b|\bsha*m(?:ko)?\b|\bshya+m\b(?= (?:ko|tak|me|mein)\b)|\bsaam\b|(?<=[\uE000-\uEFFF] )s(?:h?y)?a+m\b|\bni(?:ght|te)\b|\bnyt\b|\btoni(?:ght|te)\b|\braat\b|after (?:my |the )?(?:office|work)(?: (?:hours|hrs|time))?\b|ऑफिस के बाद|\bmaalai(?:la|ku)?\b|(?<=[\uE000-\uEFFF],? )malai(?:la|ku)?\b|(?<=\b(?:na+la?i|marun+a+l|inn?i?k|inn?aik|ki(?:zha|la)mai|(?:mon|tues|wednes|thurs|fri)day|tomorrow|today)\w*,? )malai(?:la|ku)?\b|\bsa+y[au]n[gk]a+la\w*\b|\bsa+y(?:a+)?n(?:th|dh?)[ia]?ra\w*\b|शाम|साम(?=\s+(?:को|तक|में)(?![\p{L}\p{M}])|[\s.,!?।]*$)|सायं|सांझ|साँझ|(?<!प्)रात|[इई]व(?:े)?निंग|(?:மாலை|(?:சாயங்கால|சாய(?:ந்தி|ந்த|ங்கா)ர|சாய்ந்தி?ர)(?:ம்)?|இரவு|ராத்திரி|நைட்|ஈவ[ி்]?னிங்)(?:(?:யில்?|த்திலே?|த்துலே?|த்துக்கு|ல|மே|யே|க்கு)(?![\p{L}\p{M}]))?/giu,
    slot: 'evening',
  },
];
export const SLOT_WORD = SLOT_PATTERNS.map((p) => p.re.source).join('|');
/** A clock time is written with one of these, or with a word such as "after" beside it. */
export const TIME_UNIT = "a\\.?m\\b|p\\.?m\\b|baje|bje|manik+[ui]\\b|mani\\b|बजे|மணி|o'?clock";

// ---- days ---------------------------------------------------------------------

// Not "tumara" (yours) and not the name Tomar. "Tom" alone is a name too.
export const TOMORROW = String.raw`\bto?m+[ou]?r+[ou]*w*\b|\btom+ar+ow\b|\btumm?[ou]r+ow\b|\btom+o\b|\btomm\b|\btmw\b|\b(?:2|two)m+[aou]?r*[ou]*w*\b|\btom\b(?=\s+(?:morning|afternoon|evening|eve|mrng|evng|by|at|after|before|\d))`;
/** A short name counts beside a time or a word that asks, or alone. Not "Sun City" and not "I sat at home". */
const SHORT = (name: string) =>
  String.raw`\b(?:${name})\b(?=\s+(?:m(?:o?r)?n|aft|ev|noon|ni(?:gh)?t|ko\b|k[ei] (?:sub|dop|sha|raat|morn|aft|eve)|ke ba|subah?|sha*m|dopah|tak\b|ya\b|or\b|and\b|aur\b|is\b|not\b|nahi|nhi|mat\b|better|works?\b|pls|please|ok\b|only|hi\b|itself|i have|(?:(?:at|by|before|after)\s+)?\d)|\s*[/&]|\W*$)`;
/** "मंगल को", "बुध शाम": the short Hindi name. Not "मंगल पांडे नगर". */
const SHORT_HI = (name: string) => `(?<![\\u0900-\\u097F])${name}(?=\\s+(?:को|की|सुबह|दोपहर|शाम|रात|या|तक)(?![\\u0900-\\u097F])|[\\s.,!?।]*$)`;
/** "Budhwar Peth" and "Itwari Bazar" are places. */
const NO_PLACE = '(?!\\s+(?:peth|pet|bazaa?r|market|wada|पेठ|बाज़?ार|वाड़?ा))';
/** Somwar, budhvaar, mangalbar. */
const VAR = (name: string) => `\\b${name}[vwb]aa?r\\b${NO_PLACE}`;
/** With its ending: "புதன்கிழமைக்கு வேண்டாம்". The end of the word belongs to the day, or no "not" is found behind it. */
const TA = (name: string) => `${name}(?:(?:க்கு|யில்?|ல்?|யே)(?![\\p{L}\\p{M}]))?`;
const KIZHAMAI = '\\w*\\s*ki[zl]h?amai\\b';

export type DayPattern = { re: RegExp; ref: DayRef };
const offset = (days: number, ...sources: string[]): DayPattern => ({ re: new RegExp(sources.join('|'), 'giu'), ref: { kind: 'offset', days } });
const weekday = (n: number, ...sources: string[]): DayPattern => ({ re: new RegExp(sources.join('|'), 'giu'), ref: { kind: 'weekday', weekday: n } });

// Order matters: longer phrases first, so "day after tomorrow" is not read as "tomorrow".
export const DAY_PATTERNS: DayPattern[] = [
  offset(
    2,
    `(?<!\\b(?:any|every|each|some) )\\bday ?af(?:te?r|t)(?: (?:${TOMORROW})|\\b(?!\\s*noon|\\s+(?:${TOMORROW})|\\s+(?:\\d|the\\b|my\\b|that\\b|new\\b|lunch|dinner|work|office|mon|tue|wed|thu|fri|sat|sun)))`,
    `\\baf(?:te?r|t) (?:${TOMORROW})`,
    'overmorrow',
    '\\b(?!persons?\\b)p[ae]?rs(?:o+[nh]?|u|aun)\\b',
    word('पर(?:स|्स)[ोौ]ं?'),
    'நாளை(?:க்கு)? மறுநாள்',
    'நாள[ாை]?(?:ன்ன|ண்ண|ன|ண)[ைி]?க்க[ுி]',
    'நாளை ?கழி(?:த்து|ச்சு)',
    '\\bna+la?i\\s*(?:k+u)?\\s*marun+a+l+(?:a?i?k+u)?\\b',
    '\\bna+l+a+n+a?i?k+[iue]\\b',
    '\\b(?:in|after|within) (?:2|two|a couple of) days?\\b',
    '\\bin a day or two\\b',
    '\\b(?:postpone|delay|push|shift|extend|move)(?: (?:it|the delivery|this))?(?: by| for)? (?:2|two) days?\\b',
    '\\b(?:2|do) din (?:(?:ke )?ba+d|mein|me)\\b',
    '\\b(?:2|two) days (?:later|after)\\b',
    '(?:2|दो) दिन (?:(?:के )?बाद|में)',
    '(?:2|இரண்டு|ரெண்டு) நாள்',
    '\\b(?:2|rendu|irandu|rand?u) na+l(?:u|aiku|aikku)? (?:k[ae][zl]?h?i[ck]*h?[uia]*|aprm|appuram|apuram|pinna\\w*|aagum|la)\\b',
  ),
  offset(
    3,
    '\\b(?:last|latest|farthest) (?:possible |available )?(?:day|date|slot)\\b',
    '\\b(?:do|2)[ -](?:teen|3) din\\b',
    '(?:दो|2)[ -](?:तीन|3) दिन',
    '(?:ரெண்டு|2)[ -](?:மூணு|3) நாள்',
    '\\b(?:2|two)[ -](?:3|three) days?\\b',
    '\\b(?:in|after) (?:3|three) days?\\b',
    '\\b(?:3|teen) din (?:ke )?ba+d\\b',
    '(?:3|तीन) दिन (?:के )?बाद',
    '\\b[nt]arson?\\b',
    '[नत]रसों?',
    '(?:3|மூன்று|மூணு) நாள்',
  ),
  offset(
    1,
    TOMORROW,
    '\\bk[ae]?l\\b',
    '\\bna+l+(?:ai|ei|[aei])k+[iue]y?\\b',
    '\\bna+lai\\b',
    '(?<![\\u0900-\\u097F])कल(?![\\u0900-\\u0963\\u0966-\\u097F])',
    'நாளைக்க[ுிே]',
    'நாள[ி]?க்க[ுி]',
    'நாளை',
    '\\b(?:next day|agle din)\\b',
    'अगले दिन',
  ),
  offset(
    0,
    '\\bto?da?y\\b',
    '\\b2day\\b',
    // "Abhi ghar pe hu, 1 ghante me bhej do"
    '\\b(?:in|within) (?:1|2|an|one|two|half an) h(?:ou)?rs?\\b(?=.*\\b(?:come|send|bring|deliver)|[\\s.!?]*$)',
    '\\b(?:1|2|ek|do|aadhe) gh?an?te (?:me|mein|ke andar)\\b(?= (?:bhej|aa|le|de|deliver))',
    '\\btoni(?:ght|te)\\b',
    '\\baa?j\\b',
    '\\bthis (?=morning|afternoon|evening)',
    '\\bin+(?:ai|[ai])k+[uie]\\b',
    '\\bindru\\b',
    '(?<![\\u0900-\\u097F])आज(?![\\u0900-\\u0963\\u0966-\\u097F])',
    'இன்று',
    'இன்றே',
    'இன்றைக்கு',
    'இன்ன[ைி]?க்க[ுிே]',
  ),
  weekday(
    0,
    '\\bs[ua]nda?y\\b',
    VAR('ra[vw]i'),
    VAR('[ei]t'),
    'रविवार',
    'इतवार',
    'संडे',
    'सन्डे',
    TA('ஞாயி(?:(?:ற்று|த்து|து)க்கிழம[ைெ]|று)'),
    '\\bg?nyaa?yi\\w*\\b',
    SHORT('sun'),
  ),
  weekday(
    1,
    '\\bm[ou]nda?y\\b',
    VAR('som'),
    'सोम[वब]ार',
    'मंडे',
    'मन्डे',
    SHORT_HI('सोम'),
    TA('திங்க(?:ட்கிழமை|ள்(?:கிழமை)?)'),
    `\\bthin[gk]a?${KIZHAMAI}`,
    SHORT('mon'),
  ),
  weekday(
    2,
    '\\bt(?:ue?|eu)s+e?da?y\\b',
    VAR('mangal'),
    SHORT('mangal'),
    'मंगल[वब]ार',
    SHORT_HI('(?:मंगल|ट्यूज?़?डे|ट्यूसडे)'),
    TA('செவ்வாய்(?:க்கிழமை)?'),
    '\\b[sc]h?ev+aa?i\\w*\\b',
    '\\btues?\\b',
  ),
  weekday(
    3,
    '\\bwed(?:nes|ns|enes)day\\b',
    '\\bw[ea][dn]+[ea]*[dsn]*[ea]*s+e?da?y\\b',
    '\\bwedn?e?day\\b',
    VAR('b(?:ud?h?|dh|udh)a?'),
    SHORT('budh'),
    'बुद?्?ध[वब]ार',
    SHORT_HI('(?:बुध|वेडनसडे|वेडनेसडे)'),
    TA('புத(?:ன்கிழமை|ன்?)'),
    `\\b[pb]u(?:dh?|th)a?${KIZHAMAI}`,
    '\\b[pb]u(?:dh?|th)an\\b',
    '\\bweds?\\b',
  ),
  weekday(
    4,
    '\\bjum+e? ?ra+t\\b',
    'जुमेरात',
    '\\bt(?:h[uir]+|hu?rs?|ur)s?e?da?y\\b',
    '\\bthursady\\b',
    VAR('gur[ua]?'),
    VAR('(?:veer|brihaspati)'),
    'गुर[ुू]?[वब]ार',
    'वीरवार',
    'बृहस्पतिवार',
    SHORT_HI('(?:गुरु|थर्सडे)'),
    TA('வியாழ(?:க்கிழமை|ன்?)'),
    `\\bv[iy]+a+[zl]h?a(?:n\\b|${KIZHAMAI})`,
    '\\bthu(?:rs?)?\\b',
  ),
  weekday(
    5,
    '\\bjum+[ae]h?\\b(?! (?:masjid|mosque|namaz))',
    'जु(?:म्)?म[ाे](?![\\u0900-\\u097F])',
    '\\bf(?:ri|r|ir|ry)da?y\\b',
    VAR('sh?ukra?'),
    'शुक्र[वब]ार',
    'फ्राइडे',
    SHORT_HI('शुक्र'),
    TA('வெள்ளி(?:க்கிழமை)?'),
    `\\bvell?i${KIZHAMAI}`,
    '\\bfri\\b',
  ),
  weekday(
    6,
    '\\bsat(?:[auoe]?r?[eu]?)da?y\\b',
    '\\bsturday\\b',
    '\\bweek ?end\\b',
    VAR('sh?ani'),
    'शन[िी][वब]ार',
    'सैट(?:र|र्)डे',
    SHORT_HI('शनि'),
    TA('சனி(?:க்கிழமை)?'),
    `\\bsani${KIZHAMAI}`,
    SHORT('sat'),
  ),
];

// "26 Dec", "Dec 26", "26 दिसंबर".
export const MONTHS = [
  'jan(?:uary)?|जनवरी|ஜனவரி',
  'feb(?:ruary)?|फ़रवरी|फरवरी|பிப்ரவரி',
  'mar(?:ch)?|मार्च|மார்ச்',
  'apr(?:il)?|अप्रैल|ஏப்ரல்',
  'may(?! (?:be|come|i|not)\\b)|मई|மே',
  'june?|जून|ஜூன்',
  'july?|जुलाई|ஜூலை',
  'aug(?:ust)?|अगस्त|ஆகஸ்ட்',
  'sept?(?:ember)?|सितंबर|சப்டம்பர்|செப்டம்பர்',
  'oct(?:ober)?|अक्टूबर|அக்டோபர்',
  'nov(?:ember)?|नवंबर|நவம்பர்',
  'dec(?:ember)?|दिसंबर|दिसम्बर|டிசம்பர்',
];
const ANY_MONTH = MONTHS.join('|');
export const DAY_MONTH = new RegExp(
  `(?<!\\d)\\d{1,2}(?:st|nd|rd|th)?\\s*(?:of\\s+)?(?:${ANY_MONTH})(?![\\p{L}\\p{M}])|\\d{1,2}\\s*(?:ஜனவரி|பிப்ரவரி|டிசம்பர்)(?=\\p{M}*(?:க்கு|ல))|(?<![\\p{L}\\p{M}])(?:${ANY_MONTH})\\.?\\s*\\d{1,2}(?:st|nd|rd|th)?(?!\\d)`,
  'giu',
);

/** "Since morning", "subah se wait kar raha hu": how long it has been, not when to come. "Subah se dopahar tak" is a time. */
export const SINCE =
  /\bsince (?:the )?(?:last |yesterday )?(?:morning|afternoon|evening|night|\w+day)\b|\b(?:subah|dopahar|shaam|sham|kal|raat) se\b(?!.{0,18}\btak\b|\s+pehle)|(?:सुबह|दोपहर|शाम|कल|रात) से(?!.{0,18}तक|\s+पहले)|(?:காலை|மதிய|நேத்து|நேற்று)\S*(?:லேருந்து|லயிருந்து|யிலிருந்து|லிருந்து)/giu;

// ---- the words around a day: "not D", "D is no good", "D I am away" ---------------

export const NOT =
  'nahi+n?|nhi|nai|mat|mt|नहीं|नही|मत|வேண்டாம்|வேணாம்|முடியாது|இல்லை|இல்ல|இல்லங்க|illai?|ille|v[ea]nda+m?|v[ea]na+m?|mudiya+(?:th|dh|t)u|mudiyala|[\\p{L}\\p{M}]+(?:ாதீங்க|ாதிங்க|ாதீர்கள்)|\\w+a+(?:th|dh)[ei]+nga|மாட்(?:டேன்|டோம்|டாங்க|டார்|டான்|டாள்)|ma+t+(?:e+n|o+m|a+nga)';
/** "I am in Delhi tomorrow": the cities people name when they are away. */
const CITY =
  'delhi|mumbai|bombay|pune|bangalore|bengaluru|chennai|hyderabad|kolkata|jaipur|lucknow|kanpur|nagpur|indore|bhopal|patna|ahmedabad|surat|goa|noida|gurgaon|agra|varanasi|chandigarh|ranchi|kochi|coimbatore|kovai|madurai|trichy|mysore|dubai';
const CITY_HI = 'दिल्ली|मुंबई|पुणे|बैंगलोर|चेन्नई|हैदराबाद|कोलकाता|जयपुर|लखनऊ|कानपुर|नागपुर|इंदौर|भोपाल|पटना|अहमदाबाद|सूरत|गोवा|आगरा';
export const AWAY = `(?:am|'?m|be) in (?:${CITY})|(?:${CITY}) (?:me|mein|main) (?:hu|hoon|hun|rahung[ai]|rahenge)|(?:${CITY_HI}) (?:में|मे) (?:हूँ|हूं|हू|रहूँगा|रहूंगा|रहूँगी|रहूंगी)|(?:சென்னை|மதுரை|கோவை|திருச்சி|பெங்களூர்)(?:ல|யில|ில) இருப்பேன்|mushkil|muskil|difficult|मुश्किल|கஷ்டம்|kash?tam|(?:ஊர்|வீட்)ல இல்ல[\\p{L}\\p{M}]*|(?:oor|veet)la illa\\w*|busy|bizy|away|out(?: of (?:town|station))?(?! for delivery)|travell?ing|outstation|unavailable|locked|closed|bahar|gaon|bandh?|ta+la|office leave|veliy[ae]|veliyoor\\w*|oorla iruk+\\w*|ooru?k+u po\\w*|व्यस्त|बिज़?ी|बाहर|गाँव|गांव|बंद|ताला|வெளிய|வெளியே|வெளியூர்|ஊர்ல இருக்[\\p{L}\\p{M}]*|ஊருக்கு போ[\\p{L}\\p{M}]*|பிஸி|பூட்டி`;
/** "I leave for the office in the morning": gone at that time. "By 5 I am gone" is an end, so these are no AWAY. */
export const GONE =
  'po(?:y|i)+duve+n|pore+n|poganum|போயிடுவேன்|போயிருவேன்|போறேன்|போகணும்|கிளம்பிடுவேன்|(?:nikal|chal[ai]) ja(?:unga|ungi|ta|ti)|(?:निकल|चला|चली) जा(?:ऊँगा|ऊंगा|ऊँगी|ऊंगी|ता|ती)';
export const OFFICE = 'office|ऑफिस|ऑफ़िस|ஆஃ?ப[ீி]ஸ்\\S*|college|school|कॉलेज|स्कूल';
/** What keeps people busy. "Meeting ke baad aana" is a time and no obstacle. */
export const EVENT =
  '(?:meeting|client visit|party|function|sha+di|wedding|marriage|mehe?ndi|exam|interview|flight|train|kalya+nam|मीटिंग|शादी|मेह[ंं]?दी|परीक्षा|फंक्शन|पार्टी|கல்யாணம்|மீட்டிங்|விசேஷம்)(?!\\s*(?:ke ba+d|के बाद|mudinj|முடிஞ்|hall|घर))';
/** An order to come. Behind it a "nahi" speaks about something else. */
export const ASK =
  'bhej\\w*|send|come|cum|aana|aao|aa ?ja\\w*|aa? ?iye\\w*|deliver\\w*|bring|drop|le ?aa\\w*|la ?do|de ?do|dena|book|k(?:a)?r ?d(?:o|e|ena|ijiye)|rakh\\w*|va+nga\\w*|vaanko|varala+m|anup\\w*|kudu\\w*|kondu|pls|plz|please|भेज\\S*|आना|आओ|आइए\\S*|आइये\\S*|आ जा\\S*|ले आ\\S*|ला दो|दे दो|कर दो|कर दीजिए|வாங்க|வரலாம்|அனுப்பு\\S*|கொண்டு|குடு\\S*|கொடு\\S*';
const FINE = 'ok|okay|fine|good|better|theek|thee?k|thik|sahi|chalega|free|available|possible|works?|suits?|ठीक|चलेगा|फ्री|ஓகே|சரி';
/** Words at which "D ... nahi" ends: from here on the no is about something else. */
export const STOP_AT = word(
  `${ASK}|(?:${FINE})(?!\\s+(?:${NOT}))|problem|dikkat|pareshani|issue|tension|baat|pata|दिक्कत|परेशानी|बात|before|after|till|until|pehle|baad|tak|से पहले|पहले|बाद|तक|வரை\\S*|varai\\w*|munnadi|mela|மேல|number|phone|mobile|online|link|upi|kya|kyu?n?|kyon?|क्यों|क्यूँ|क्यू|ஏன்`,
);
/** "Nahi chahiye" and "nahi aaya" speak of the order or of today's visit, not of a day to avoid. */
export const NOT_ABOUT_TIME =
  '(?!\\s+(?:cha+h?i+ye|lena|leni|lunga|lungi|rakhna|mang\\S*|order|pata|aa?y[aei]|aaye|mil[aei]|to+h?\\s|चाहिए|लेना|रखना|मंगा\\S*|ऑर्डर|पता|आया|आए|आये|मिला|தேவ\\S*))';
/** English says it with more words: "tomorrow won't work", "Thursday nobody is home". */
export const NOT_THERE = `(?:not|\\w*n[o']?t|wont|cant|nobody|no ?one)\\s+(?:(?!${STOP_AT})[^\\s.,;!?।]+\\s+){0,3}?(?:home|there|available|possible|around|free|in town|here|works?|suits?|ok|good|convenient|able)`;
/** "Y ki jagah", "Y badulaa": Y is the one they give up. */
export const REPLACED = '(?:ki jaga?h|ki jgh|ke badle|ke baja+ye?|k*u? ?(?:bath?il|badh?[iu]l|pathil)\\w*|की जगह|के बदले|के बजाय|(?:க்கு)?\\s*பதில\\S*)';
export const LEFT_OUT =
  '(?:ko )?(?:chh?od\\w*(?: k(?:e|ar))?|ke alawa|ke si[vw]a|ta[vw]ira|tha[vw]ira|को छोड़\\S*|छोड़\\S*(?: कर)?|के अलावा|के सिवा|தவிர)';
export const OR = `or|ya|ya (?:fir|phir)|या|या (?:फिर|फ़िर)|illan+a|illati|இல்ல(?:ன்னா|னா|ேன்னா|ாட்டி)|இல்லைன்னா|அல்லது|nahi+n? to+h?|nhi to+h?|नहीं तो|नही तो`;
