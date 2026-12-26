// What a customer says about an address we already hold: leave it as it was, take this out, add that, "203 not 302".
// Only the piece they talk about changes. Whatever cannot be placed for sure is left alone, and we read the address back again.
import { withoutTalk } from './addressPieces.ts';
import type { AddressPart, ParsedAddress } from '../types.ts';
import { cuedLandmark, landmarkFromReply } from './landmark.ts';
import { namesSomething, TIMES } from './addressPieces.ts';
import { parseAddress } from './address.ts';
import {
  clean,
  fixOneNumber,
  hasDoor,
  hasNumber,
  hasPlaceWord,
  isBare,
  isHousePart,
  joinLines,
  namesALandmark,
  otherStreet,
  words,
} from './addressLine.ts';
import {
  CITY_NAME,
  cityNamed,
  inCity,
  isDoorWord,
  isGeneric,
  isNoteWord,
  isParticle,
  isPeople,
  isPlaceWord,
  isTalkOrName,
  isTalkWord,
  LANDMARK_WORD,
  VILLAGE,
} from './addressWords.ts';

const any = (...patterns: string[]) => new RegExp(patterns.map((p) => `(?:${p})`).join('|'), 'iu');
const ADDRESS = '(?<![\\p{L}\\p{M}])(?:address|addr|adress|addrs|pata|पता|[एऐअ]ड्रेस|முகவரி|விலாச|அட்ரஸ|அட்ரெஸ)[\\p{L}\\p{M}]*';
const NO = '(?:nahi+n?|nhi|mat|mt|na|नहीं|नही|मत|ना|न)(?![\\p{L}\\p{M}])';
const NOT_CHANGED = `(?!\\s+(?:${NO}|illa|இல்ல))`;

/** "Don't change the address", "forget address", "address mat badlo", "முகவரி மாத்த வேண்டாம்": what we collected goes. */
const LEAVE_IT = any(
  `\\b(?:don'?t|dont|do not|never|no need to)\\s+(?:change|update|edit|touch)\\s+(?:(?:my|the|this|that|any)\\s+)*${ADDRESS}`,
  `\\b(?:forget|ignore)\\s+(?:about\\s+)?(?:(?:my|the|this|that|new)\\s+)*${ADDRESS}`,
  `\\b(?:keep|use|stick\\s+(?:to|with)|go\\s+with)\\s+(?:(?:my|the)\\s+)?(?:old|same|previous|original|earlier|existing)\\s+(?:one|${ADDRESS})`,
  `(?<![\\p{L}\\p{M}])(?:puran[aei]|wahi|पुराना|पुराने|वही)\\s+(?:wal[aei]\\s+|वाला\\s+|वाले\\s+)?(?:${ADDRESS}\\s+)?(?:(?:hi|ही)\\s+)?(?:rehne|rahne|rakho|rakhna|rakhiye|रहने|रखो|रखना|रखिए)(?![\\p{L}\\p{M}])`,
  // "Old address is fine", "purana hi theek hai", "பழைய அட்ரஸே போதும்"
  `(?<!(?:that|this|it)(?:'?s|\\s+is|\\s+was)\\s+(?:my|our|the)\\s+)\\b(?:old|previous|original|earlier|existing)\\s+(?:one|${ADDRESS})\\s+(?:itself\\s+)?(?:(?:is|was|will\\s+be)\\s+)?(?:only\\s+)?(?:fine|ok|okay|good|correct|right|enough|works)(?![\\p{L}\\p{M}])`,
  `(?<![\\p{L}\\p{M}])(?:puran[aei]|pehle\\s?wal[aei]|पुराना|पुराने|पहले\\s?वाला)\\s+(?:wal[aei]\\s+|वाला\\s+|वाले\\s+)?(?:${ADDRESS}\\s+)?(?:(?:hi|to|toh|ही|तो)\\s+)?(?:theek|thik|sahi|ok|chalega|ठीक|सही|चलेगा)(?![\\p{L}\\p{M}])(?!\\s+${NO})`,
  `(?:பழைய|\\b(?:pazhaya|palaya))\\s+${ADDRESS}\\s*(?:(?:e|ye|dhan|than|தான்)\\s+)?(?:போதும்|சரி|ஓகே|podhum|pothum|ok|seri|sari)`,
  `${ADDRESS}\\s+(?:\\S+\\s+){0,2}?${NO}\\s+(?:bada?l|change|बदल|चेंज)`,
  `${ADDRESS}\\s+(?:\\S+\\s+){0,2}?(?:badal|change|बदल|चेंज)\\S*\\s+(?:kar\\S*\\s+|कर\\S*\\s+)?${NO}(?!\\s+(?:sakt|सकत))`,
  `${ADDRESS}\\s+(?:\\S+\\s+){0,2}?(?:badal|change|बदल|चेंज)\\S*\\s+(?:\\S+\\s+){0,2}?(?:za?r+oo?ra?t|jaroo?ra?t|need|ज़रूरत|ज़रूरत|जरूरत)\\s+${NO}`,
  `${ADDRESS}\\s+(?:\\S+\\s+){0,2}?(?:மாத்த|மாற்ற|மாறல|மாறவில்ல|மாத்தா|மாற்றா)(?:\\S*\\s+(?:வேண்டாம்|வேணாம்|தேவையில்ல|இல்ல)|ாதீ|தீ|ல|வில்ல)`,
  `${ADDRESS}\\s+(?:\\S+\\s+){0,2}?ma+(?:th?|r)\\w*\\s*(?:vendam|venam|venda|ve?ndaam|the+nga|dhe+nga|thinga|ala)(?!\\w)`,
);
/** "That is no address", "athu address illa": they never meant to give one. */
const NO_ADDRESS = any(
  `\\b(?:that|this|it)(?:'?s|\\s+is|\\s+was)?\\s+(?:no|not\\s+an?|not\\s+any)\\s+${ADDRESS}`,
  `(?<![\\p{L}\\p{M}])(?:wo|woh|ye|yeh|वो|वह|ये|यह)\\s+(?:koi\\s+|कोई\\s+)${ADDRESS}\\s+${NO}`,
  `(?<![\\p{L}\\p{M}])(?:ath?u|adhu|ith?u|idhu|அது|இது)\\s+${ADDRESS}\\s+(?:illa|இல்ல)`,
);
/** "Address is the same", "address wahi hai", "पता वही है", "same address", "correct already": the one on the order. */
const SAME = any(
  `${ADDRESS}\\s+(?:(?:is|remains|will\\s+be|to|toh|hi|bhi|bilkul|the|still|also|all|ellam|தான்|எல்லாம்|तो|भी|बिल्कुल|मेरा|mera)\\s+)*(?:same|unchanged|wahi|wohi|vahi|वही|adhe|ath?e|அதே(?:தான்)?)(?![\\p{L}\\p{M}])${NOT_CHANGED}`,
  `(?<![\\p{L}\\p{M}])(?:same|wahi|wohi|vahi|usi|वही|उसी|adhe|ath?e|அதே)\\s+${ADDRESS}${NOT_CHANGED}`,
  `${ADDRESS}\\s+(?:\\S+\\s+){0,2}?(?:as\\s+(?:before|earlier|it\\s+was)|(?:pa?e?hle|पहले)\\s+(?:jais[aei]|wal[aei]|जैसा|जैसे|वाला|वाले)(?![\\p{L}\\p{M}])${NOT_CHANGED})`,
  `(?<![\\p{L}\\p{M}])(?:pazhaya|palaya|பழைய)\\s+${ADDRESS}\\s*(?:ke|kke|u?kke)(?![\\p{L}\\p{M}])|(?:பழைய)\\s+(?:முகவரிக்கே|அட்ரஸுக்கே|அட்ரஸ்க்கே|விலாசத்துக்கே)`,
  `(?<![\\p{L}\\p{M}])(?:purane|पुराने)\\s+${ADDRESS}\\s+(?:pe|par|पर|पे)\\s+(?:hi|ही)(?![\\p{L}\\p{M}])(?!\\s+${NO})`,
  // "Address was never the problem", "पते में कोई दिक्कत नहीं"
  `${ADDRESS}\\s+(?:\\S+\\s+){0,2}?(?:never|not|isn'?t|wasn'?t)\\s+(?:\\S+\\s+){0,2}?(?:problem|issue|wrong)`,
  `(?:nothing|no\\s+(?:problem|issue|mistake))\\s+(?:\\S+\\s+){0,2}?(?:with|in)\\s+(?:(?:the|my)\\s+)?${ADDRESS}`,
  `${ADDRESS}\\s+(?:\\S+\\s+){0,2}?(?:dikkat|problem|galti|gadbad|issue|दिक्कत|गलती|प्रॉब्लम|परेशानी|பிரச்ச\\S*|ப்ராப்ளம்|தப்பு|prachana\\w*)\\s+(?:${NO}|illa|இல்ல)`,
  `${ADDRESS}\\s+(?:is\\s+)?(?:already\\s+(?:correct|right|fine|ok)|(?:correct|right|fine|ok)\\s+already|pehle\\s+se\\s+(?:sahi|theek|thik)|पहले\\s+से\\s+(?:सही|ठीक))`,
);
/** "The address you have is right", "I already gave my address": nothing to fix, as long as they have not begun to give another one. */
const FINE = any(
  // "पता तो बिल्कुल सही है", "address galat nahi hai", "அட்ரஸ் கரெக்ட் தான்"
  `${ADDRESS}\\s+(?:(?:is|to|toh|hi|bhi|bilkul|ekdum|ekdam|totally|absolutely|perfectly|तो|भी|बिल्कुल|बिलकुल|एकदम)\\s+)*(?:(?:sahi|theek|thik|सही|ठीक)\\s+(?:hi\\s+|ही\\s+)?(?:hai|h|है)|correct(?:\\s+(?:hai|h|only|thaan|dhan))?|கரெக்ட்\\S*(?:\\s+தான்)?|சரியா\\S*\\s+(?:தான்\\s+)?இருக்கு)(?![\\p{L}\\p{M}])(?!\\s+(?:kar|karo|karna|कर|करो|नहीं|नही|nahi|nhi))`,
  `${ADDRESS}\\s+(?:to\\s+|तो\\s+)?(?:(?:galat|wrong|गलत|ग़लत)\\s+(?:nahi+n?|nhi|नहीं|नही)|(?:is\\s+)?not\\s+wrong|isn'?t\\s+wrong)`,
  `${ADDRESS}\\s+(?:you\\s+have|on\\s+(?:the\\s+)?order|with\\s+you)\\s+is\\s+(?:correct|right|fine|ok|okay|same)`,
  `\\balready\\s+(?:gave|given|sent|shared|told|entered|filled)\\s+(?:you\\s+|u\\s+)?(?:(?:my|the|full|this)\\s+)*${ADDRESS}`,
  `${ADDRESS}\\s+(?:(?:to|toh|pehle|already|तो|पहले)\\s+)+(?:(?:hi|se|ही|से)\\s+)*(?:diya|de\\s+diya|bheja|bhej\\s+diya|दिया|दे\\s+दिया|भेजा|भेज\\s+दिया)`,
);

/**
 * What to do with an address we have begun to collect, when they say that it was none. `order`: the one on the order is right,
 * so only the day is open. `none`: the words were no address. `held` is where we stand: after a read-back "the address is the same"
 * may mean ours, so there only a plain "don't change it" counts.
 */
export const isTheSame = (text: string): boolean => SAME.test(text);

export function dropsAddress(text: string, held: 'nothing' | 'a part' | 'read back'): { what: 'order' | 'none'; rest: string } | undefined {
  const hit = LEAVE_IT.exec(text) ?? (held === 'read back' ? null : SAME.exec(text)) ?? (held === 'nothing' ? FINE.exec(text) : null);
  const none = hit ? null : NO_ADDRESS.exec(text);
  const said = hit ?? none;
  if (!said) return undefined;
  // "Address is the same, only the pincode is wrong: 411046" fixes a part, and so does "wahi address, bas flat 204".
  const rest = text.slice(0, said.index) + ' ; ' + text.slice(said.index + said[0].length);
  const a = parseAddress(rest);
  if (
    a.pincode ||
    a.pincodeCandidate ||
    cuedLandmark(rest) ||
    (a.line1 && hasPlaceWord(a.line1) && (hasNumber(a.line1) || (!LEAVE_IT.test(text) && isPiece(a.line1))))
  )
    return undefined;
  return { what: none ? 'none' : 'order', rest };
}

const PIN = '(?:pin\\s*code|pin|पिन\\s*कोड|पिन|பின்\\s*கோடு?|பின்)';
const MARK = LANDMARK_WORD;
const THAT = '(?:that|this|it|wo|woh|vo|ye|yeh|yah|वो|वह|ये|यह|அது|இது|ath?u|adhu|idhu)';
/** "The pincode is not that one", "pincode wo nahi hai", "பின்கோடு அது இல்ல": the part is wrong, and the right one is not said. */
const NOT_THAT_ONE = (part: string) =>
  any(
    `(?<![\\p{L}\\p{M}])${part}[^.,;!?\\d]{0,12}?(?<![\\p{L}\\p{M}])(?:not\\s+${THAT}|${THAT}\\s+(?:${NO}|illa\\w*|இல்ல\\S*))(?!\\s+(?:pata|malum|maloom|yaad|पता|मालूम|याद))`,
    `(?<![\\p{L}\\p{M}])${THAT}(?:'?s|\\s+is)?\\s+(?:not\\s+(?:my|the|our)\\s+${part}|(?:mera\\s+|मेरा\\s+)?${part}\\s+(?:${NO}|illa\\w*|இல்ல\\S*))(?!\\s+(?:pata|malum|maloom|yaad|पता|मालूम|याद))`,
  );
const HOUSE =
  '(?:(?:house|flat|door|plot|makaa?n|ghar|मकान|घर|फ्लैट|வீட்டு|கதவு)(?:\\s+(?:no\\.?|number|नंबर|எண்|நம்பர்))?|street|gali|road|area|गली|सड़क|தெரு)';
/** "Everything is right except the pincode", "pincode ke alawa sab sahi", "பின்கோடு தவிர", "pincode thappu". */
const EXCEPT = (part: string) =>
  any(
    `\\b(?:except(?:\\s+for)?|other\\s+than|apart\\s+from|but\\s+not|only)\\s+(?:(?:the|my|that|this)\\s+)?${part}(?!\\s+(?:is|hai)\\s+(?:right|correct|ok|fine))`,
    `(?<![\\p{L}\\p{M}])${part}\\s+(?:(?:ke|के)\\s+(?:alawa|siwa\\S*|अलावा|सिवा\\S*)|(?:ko\\s+|को\\s+)?(?:chh?od|छोड़|छोड़)\\s?(?:ke|kar|कर|के)|தவிர)`,
    `(?<![\\p{L}\\p{M}])${part}\\s+(?:\\S+\\s+)?(?:tt?hap+u|thavaru)\\b`,
  );
const WRONG: [AddressPart, RegExp[]][] = [
  ['pincode', [NOT_THAT_ONE(PIN), EXCEPT(PIN)]],
  ['landmark', [NOT_THAT_ONE(MARK), EXCEPT(MARK)]],
  ['line1', [EXCEPT(HOUSE)]],
];

/** "Only the pincode is wrong, it should be 560034", "pincode galat hai bas": with it, all the rest of the address is said to be right. */
/** "I don't know the pincode", "पिनकोड नहीं पता", "pincode theriyala" */
export const NO_PINCODE = any(
  `\\b(?:do ?n[o']?t|dont|do not|not sure|no idea|forgot|cannot|can'?t) (?:know |remember |sure )?(?:of |about |what )*(?:the |my |our )?${PIN}`,
  `${PIN}(?: (?:mujhe|to|toh|yaad|मुझे|तो|याद|enakku|எனக்கு))* (?:nahi+n?|nhi|नहीं|नही) (?:pata|malum|maloom|yaad|पता|मालूम|याद)`,
  `(?:mujhe|मुझे) (?:nahi+n?|nhi|नहीं|नही) (?:pata|malum|पता|मालूम) ${PIN}|${PIN} (?:pata|malum|yaad|पता|मालूम|याद) (?:nahi+n?|nhi|नहीं|नही)`,
  `${PIN}\\S*(?: (?:enakku|எனக்கு))? (?:theriya+\\w*|therla|theryala|marandh?u\\w*|தெரிய(?:ல|லை|ாது|வில்லை)|மறந்து)`,
);
/** "45, not 54", "502 hai, 205 nahi", "45 instead of 54": one number for another, and what stands around it is right. */
const N1 = '(?<![\\p{L}\\d])\\p{L}?-?\\d[\\d/-]*\\p{L}?(?![\\p{L}\\d])';
export const SWAPS_NUMBER = any(
  `${N1}[\\s,]+(?:hai[\\s,]+|h[\\s,]+|है[\\s,]+|and[\\s,]+)?(?:not|instead of|in place of)[\\s,]+(?:\\p{L}+\\s+)?${N1}`,
  `${N1}[\\s,]+(?:hai[\\s,]+|h[\\s,]+|है[\\s,]+)?${N1}[\\s,]+(?:nahi+n?|nhi|नहीं|नही|illa|illai|இல்ல|இல்லை)(?![\\p{L}\\p{M}])`,
);
export const HOUSE_WORD = /\b(?:flat|house|makaa?n|ghar|door|plot|h\.? ?no|veedu|ve+t+u)\b|फ़?्?लैट|फ्लैट|मकान|घर|பிளாட்|வீட்டு|கதவு/iu;
export const ONLY_THE_PIN = any(
  `(?<![\\p{L}\\p{M}])(?:only|just|sirf|bas|सिर्फ़?|बस|केवल)\\s+(?:(?:the|my|that|this)\\s+)?${PIN}`,
  `${PIN}\\S*\\s+(?:only|mattum|மட்டும்|hi|ही)(?![\\p{L}\\p{M}])`,
  `except\\s+(?:for\\s+)?(?:(?:the|my)\\s+)?${PIN}`,
  // "Pincode 226001 nahi 226010 hai", "pin is 226010 not 226001": the one mistake, put right
  `${PIN}\\s*(?:is|hai|है)?\\s*[1-9]\\d{5}\\s*,?\\s*(?:nahi+n?|nhi|not|नहीं|नही|இல்ல)\\s*,?\\s*[1-9]\\d{5}`,
);

/** "Pincode galat dal diya tha, 411034 hai sahi wala": the pincode was the mistake. Unlike above, they say nothing about the rest. */
export const PIN_WAS_WRONG = any(
  `${PIN}\\S*\\s+(?:\\S+\\s+){0,2}?(?:wrong|galat|galti|गलत|ग़लत|गलती|தப்ப\\S*|t?thapp\\w*)(?![\\p{L}\\p{M}])`,
  `(?:wrong|galat|गलत|ग़लत|தப்பான)\\s+${PIN}`,
);

const HOUSE_NO =
  '(?:(?:house|door|flat|ghar|makaa?n|घर|मकान|दरवाज़े|வீட்டு(?:க்கு)?|கதவு|vee?t+u(?:k+u)?|kadhavu)\\s+(?:(?:ka|का)\\s+(?:(?:koi|कोई)\\s+)?)?(?:no\\.?|numbers?|नंबर|नं|எண்|நம்பர்))';
/** "There is no house number in our village", "घर का नंबर नहीं होता गांव में". Not "no house number is 12", nor "the number is not known". */
export const NO_HOUSE_NUMBER = any(
  `\\b(?:no|without|(?:don'?t|doesn'?t|do\\s+not|does\\s+not)\\s+have)\\s+(?:(?:an?|any|such|proper)\\s+)*${HOUSE_NO}(?![\\p{L}\\p{M}]|\\s+(?:is|hai)(?!\\s+there)|[\\s:]*\\S*\\d)`,
  `(?<![\\p{L}\\p{M}])${HOUSE_NO}\\s+(?:(?:koi|kuch|to|hi|bhi|कोई|कुछ|तो|ही|भी)\\s+)*(?:nahi+n?|nhi|नहीं|नही)\\s+(?:hai|h|hota|hote|है|हैं|होता|होते)(?![\\p{L}\\p{M}])`,
  `(?<![\\p{L}\\p{M}])${HOUSE_NO}\\s*(?:(?:எல்லாம்|எதுவும்|onnum|ellam)\\s+)?(?:இல்ல|கிடையாது|illa|k[ei]daiya)`,
);
/** "Same address, only the pincode changed", "correct, only pincode was wrong": said of the new one they have given. "Only the pincode is wrong" still asks. */
export const ONLY_THE_PIN_CHANGED = any(
  `(?:only|just|sirf|bas|सिर्फ़?|बस|केवल)\\s+(?:(?:the|my|that)\\s+)?${PIN}\\s+(?:(?:is|was|has|had|been|got|ko|to|galat|wrong|different|गलत|ग़लत)\\s+)*(?:changed|different|was wrong|badl\\w*|(?:change|galat|wrong) (?:kiya|hua|tha|thi)|बदल\\S*|(?:चेंज|गलत|ग़लत) (?:किया|हुआ|था))`,
  `(?:only|just)\\s+(?:(?:the|my|that)\\s+)?${PIN}\\s+(?:was|had been)\\s+(?:wrong|different|incorrect)`,
  `${PIN}\\s*(?:மட்டும்|mattum)\\s+(?:மாற\\S*|மாத்தி\\S*|தப்பா\\s+இருந்த\\S*|ma+r\\w*|thappa irundh?u\\w*)`,
);
/** "Yes, that's the correct pincode", when we ask on for a landmark: they have said what was wrong. Read back, never written. */
export const THE_PIN_IS_RIGHT = any(
  `^\\W*(?:(?:yes|yeah|haan?|ha|ji|हाँ|हां|जी|aama|ஆமா\\S*)[ ,.]+)?(?:(?:that|this|it)(?:'?s| is)\\s+)?(?:the\\s+|my\\s+)?(?:(?:correct|right|new)\\s+${PIN}|${PIN}\\s+(?:is\\s+|ab\\s+|now\\s+)*(?:correct|right|fine|sahi|theek|सही|ठीक|சரி))(?:\\s+(?:now|hai|है|h))?\\W*$`,
);
/** "House of Ramesh Yadav", "रामलाल यादव का घर पूछ लेना": in a village this is what a courier asks for. Not "my brother's house". */
const HOUSE_OF = [
  /\b(house\s+of\s+)((?:[\p{L}.]+(?:\s+|$)){1,4})/iu,
  /^()(.+?)('s\s+(?:house|home))\b/iu,
  /^()(.+?)(\s+(?:ka|का)\s+(?:ghar|makaa?n|घर|मकान))(?![\p{L}\p{M}])/iu,
  /^()(.+?)((?:ோட|oda)?\s+(?:வீடு|veedu))(?![\p{L}\p{M}])/iu,
];
export function houseOf(text: string): string | undefined {
  for (const clause of text.split(/[.,;!?।\n]+/u).map(clean)) {
    const m = HOUSE_OF.map((re) => re.exec(clause)).find(Boolean);
    const name = (m && withoutTalk(m[2]).pop()) ?? '';
    if (m && namesSomething(name) && !hasPlaceWord(name) && !words(name).some((w) => isPeople(w) || isGeneric(w)))
      return clean(m[1] + name + (m[3] ?? ''));
  }
  return undefined;
}

/** "City is Hyderabad, not Pune", and nothing else: the city they say. */
function onlyTheCity(text: string): string | undefined {
  const rest = text
    .replace(new RegExp(`(?:\\bnot\\s+(?:in\\s+)?${CITY_NAME}|${CITY_NAME}\\s+(?:nahi+n?|nhi|नहीं|नही|illa|இல்ல\\S*))(?![\\p{L}\\p{M}])`, 'giu'), ' ')
    .replace(/\s+(?:hai|h|है|dhan|than|தான்)\s*$/iu, '')
    .trim();
  const said = rest.replace(new RegExp(`(?<![\\p{L}\\p{M}])${CITY_NAME}(?![\\p{L}\\p{M}])`, 'giu'), ' ');
  return words(said.replace(/[^\p{L}\p{M}\s]/gu, ' ')).every(
    (w) => isTalkWord(w) || isTalkOrName(w) || isGeneric(w) || isParticle(w) || /^(?:city|dhan|than|தான்|शहर|நகரம்|ஊர்)$/iu.test(w),
  ) && !hasNumber(text)
    ? cityNamed(rest)?.en
    : undefined;
}

/** "Remove shivaji nagar", "sry is not part of the address", "भाई हटा दो": the words to take out. */
const TAKE_OUT = [
  /(?:^|\s)(?:remove|delete|drop|leave\s+out|take\s+(?:out|off|away)|cut)\s+(.+?)(?:\s+(?:from|in)\s+(?:the\s+)?(?:address|landmark|line|it|there))?$/iu,
  /^(.+?)\s+(?:is|was)\s*(?:not|n't)\s+(?:a\s+|the\s+|my\s+|any\s+)?(?:(?:part|piece)\s+of\s+(?:the\s+|my\s+)?)?(?:address|landmark|name|street|area)(?!\p{L})/iu,
  /\b(?:don'?t|dont|do\s+not)\s+(?:put|write|add|include|mention)\s+(.+?)\s+(?:in|on|to)\s+(?:the\s+|my\s+)?address/iu,
  /^(?:.*\s)?(\S*\d\S*)\s+(?:is|was)\s+(?:the\s+|a\s+)?wrong(?:\s+one)?$/iu,
  /^(.+?)\s+(?:(?:ko|को|bhi|भी)\s+)?(?:hata|hta|nikal|हटा|निकाल)\S*(?:\s+(?:do|de|dena|dijiye|दो|दे|देना|दीजिए))?/iu,
  /^(.+?)\s+(?:எடுத்து|எடுங்க|நீக்கு|நீக்கி|remove\s+pann|eduthu)\S*/iu,
];
/** "Add Pancard Club Road", "burari bhi jod do", "4th floor missing", "Marathahalli also", "வேளச்சேரினு சேத்துக்கோங்க": the words to put in. */
const PUT_IN = [
  /(?:^|\s)(?:add|include|mention|also\s+(?:write|put|say))\s+(.+?)(?:\s+(?:to|in)\s+(?:the\s+)?address)?$/iu,
  /\b(?:u|you|i|we)\s+(?:forgot|missed|left\s+out)\s+(?:to\s+(?:add|write|mention|say|tell)\s+)?(.+)$/iu,
  /^(.+?)\s+(?:(?:is|was|hai|h)\s+)?(?:missing|left\s+out|not\s+there|also|too|as\s+well)(?:\s+(?:hai|h|है))?$/iu,
  /^(.+?)\s+(?:(?:bhi|v|भी)\s+)?(?:jod|jor|add|जोड़|जोड़|ऐड|एड)\S*(?:\s+(?:kar\S*|do|de|dena|dijiye|lo|कर\S*|दो|दे|देना|दीजिए|लो))*$/iu,
  /^(.+?)\s+(?:bhi|v|भी)\s+(?:likh|da+l|laga|लिख|डाल|लगा)\S*(?:\s+(?:do|de|dena|dijiye|lo|दो|दे|देना|दीजिए|लो))*$/iu,
  /^(.+?)\s+(?:reh|rah|chh?u+t|रह|छूट|छुट)\s+(?:gaya|gayi|gya|गया|गयी|गई)/iu,
  // "Rajendra Nagar kyu nahi likha?", "why did you not write MG Road?"
  /^(.+?)\s+(?:kyu+n?|kyo+n?|क्यों|क्यूँ|क्यूं|ஏன்|yen|en)\s+(?:(?:nahi+n?|nhi|नहीं|नही)(?:\s+(?:likh|da+l|लिख|डाल)\S*)?|எழுதல\S*|போடல\S*|(?:ezhudh?a|po+da)l\w*|இல்ல\S*|illa)/iu,
  /^why\s+(?:(?:did\s+(?:you|u)\s+not|didn'?t\s+(?:you|u)|(?:you|u)\s+(?:did\s+not|didn'?t))\s+(?:write|put|add|mention)|(?:have\s+)?(?:you|u)\s+(?:left\s+out|missed))\s+(.+)$/iu,
  /^(.+?)(?:ன்னு|னு|யும்)?\s+(?:சேத்து|சேர்த்து|சேருங்க|சேர்க்க|சேக்க|add\s+பண்ண|விட்டுட்ட|விட்டு ?போச்சு|விட்டு ?போயிடுச்சு|விடுபட்)\S*/iu,
  /^(.+?)(?:nnu|nu|yum)?\s+(?:se+r?thu|serunga|add\s+pann|vittu\s*(?:po+chu|poyi\w*))\S*/iu,
];
/** "Change the landmark to HDFC Bank", "landmark ko HDFC Bank kar do", "लैंडमार्क बदलकर शिव मंदिर कर दो". */
const SET_MARK = [
  new RegExp(`${MARK}\\s+(?:to|as|into)\\s+(.+)$`, 'iu'),
  new RegExp(
    `${MARK}\\s+(?:ko\\s+|को\\s+)?(?:(?:badal|change|बदल|चेंज)\\S*\\s+)?(?:(?:ke|kar|karke|ko|के|कर|करके|को)\\s+)?(.+?)\\s+(?:kar|kr|rakh|कर|रख)\\s*(?:do|de|dena|dijiye|lo|दो|दे|देना|दीजिए|लो)`,
    'iu',
  ),
  new RegExp(`${MARK}\\S*\\s+(.+?)(?:ன்னு|னு|\\s+ஆ)?\\s+(?:மாத்து|மாற்று|போடு)\\S*`, 'iu'),
  new RegExp(`^(?:no|nope|nahi+n?|nhi|नहीं|नही|இல்ல\\S*)[\\s,]+${MARK}\\s+(?:is|hai|है)\\s+(.+)$`, 'iu'), // "no landmark is school"
  new RegExp(
    `${MARK}\\s+(?:is\\s+)?(?:wrong|galat|गलत|ग़लत|தப்பு)\\s+(?:(?:hai|h|tha|है|था)\\s+)?(?:it\\s+is\\s+|its\\s+|it's\\s+)?(.+?)(?:\\s+(?:hai|h|है))?$`,
    'iu',
  ), // "लैंडमार्क गलत है पुलिस चौकी है"
];
const allHeard = (clause: string, patterns: RegExp[]) => patterns.map((re) => re.exec(clause)?.[1]).filter((x): x is string => Boolean(x));
const heard = (clause: string, patterns: RegExp[]) => allHeard(clause, patterns)[0];
/** The words that count in "the word sry also": without quotes and small words around them. */
const inside = (s: string) =>
  clean(
    s
      .replace(/["'“”‘’]/g, ' ')
      .replace(/^(?:\s*(?:the|word|words|also|bhi|and|aur|bas|area|its|usme\s+se|isme\s+se|बस|एरिया)\s)+/iu, '')
      .replace(/\s+(?:also|too|please|pls|plz|lol|bhi|भी|wala|वाला|word|bit|part|ko|को|nu|னு|ன்னு)\s*$/iu, ''),
  );

/** The value with other words, or none, in the place of these. Nothing when they are not in it. "Gali 2" finds "gali no 2". */
function replaced(value: string, said: string, by = ''): string | undefined {
  const w = value.replace(/,/g, ' , ').split(/\s+/).filter(Boolean);
  const bare = (x: string) => x.toLowerCase().replace(/[.,]/g, '');
  const counts = (x: string) => !/^(?:no|number|नंबर|नं|எண்|நம்பர்)?$/iu.test(bare(x));
  const want = words(said).filter(counts).map(bare);
  for (let i = 0; want.length && i < w.length; i++) {
    let end = i;
    let k = 0;
    while (end < w.length && k < want.length && (bare(w[end]) === want[k] ? ++k : k > 0 && w[end] !== ',' && !counts(w[end]))) end++;
    if (k === want.length)
      return clean(
        [...w.slice(0, i), by, ...w.slice(end)]
          .join(' ')
          .replace(/\s+,(?:\s*,)*/g, ',')
          .replace(/^\s*,/, '')
          .replace(/\s+/g, ' '),
      );
  }
  return undefined;
}

const NOT_NAMED = [
  /(?:^|\s)not\s+(?:in\s+|at\s+)?(\D+)$/iu,
  /\b(?:don'?t|dont|do\s+not)\s+(?:put|write|use|say|take)\s+(\D+)$/iu,
  /^(?:.*?\s)?(\S+(?:\s+\S+)?)\s+(?:nahi+n?|nhi|नहीं|नही|illa\w*|இல்ல\S*)(?:\s+(?:hai|h|है))?$/iu,
];
/** "Change Baner to Pashan", "Baner ki jagah Pashan likho", "instead of Baner put Pashan", "शर्मा लॉज नहीं वर्मा लॉज है": the old name and the new one. */
const FOR_THAT = [
  /\b(?:instead\s+of|in\s+place\s+of)\s+(.+?)(?:\s*,\s*|\s+(?=(?:put|write|use|its|it's|make)\s))(.+)$/iu,
  /\b(?:change|replace)\s+(.+?)\s+(?:to|with|by|into)\s+(.+)$/iu,
  /^(.+?)\s+(?:ki\s+jaga?h|ke\s+badle|की\s+जगह|के\s+बदले)\s+(.+)$/iu,
  /^(.+?)\s+(?:nahi+n?|nhi|नहीं|नही|illa|இல்ல\S*)[\s,]+(.+?)(?:\s+(?:hai|h|है))?$/iu,
];
/** "No, McDonald is wrong", "McDonald galat hai": the name of the landmark we read back. */
const IS_WRONG =
  /^(?:(?:no|nahi+n?|nhi|nope|नहीं|नही|இல்ல|இல்லை)[\s,]+)?(.+?)\s+(?:(?:is|was)\s+(?:wrong|incorrect|not\s+(?:right|correct))|galat(?:\s+(?:hai|h))?|(?:sahi|theek|thik)\s+(?:nahi+n?|nhi)(?:\s+(?:hai|h))?|गलत(?:\s+है)?|सही\s+(?:नहीं|नही)(?:\s+है)?|(?:தப்பு|தவறு)\S*)$/iu;
/** One name of the value for another. Both have to be said, and the old one has to be in it. */
function otherName(value: string, sentence: string, clauses: string[], whole = false): string | undefined {
  const pairs = FOR_THAT.map((re) => re.exec(sentence))
    .filter((m) => m !== null)
    .map((m): [string, string[]] => [m[1], [m[2]]]);
  for (const [i, clause] of clauses.entries()) {
    const old = heard(clause, NOT_NAMED);
    if (old) pairs.push([old, [clause.slice(0, clause.search(/\s+not\s/iu) + 1 || 0), ...clauses.filter((_, k) => k !== i)]]);
  }
  for (const [old, beside] of pairs) {
    if (hasNumber(old)) continue;
    const said = inside(old);
    const out = [said, words(said).slice(-2).join(' '), words(said).pop() ?? ''].find(
      (x) => replaced(value, x) !== undefined && (whole || namesSomething(x)),
    );
    // "McDonald nahi KFC ke paas": the name without its "near".
    const now = beside
      .map((x) => (whole && cuedLandmark(x)) || x)
      .flatMap((x) => withoutTalk(inside(x)))
      .map(inside)
      .filter((x) => (isPiece(x) || (whole && namesSomething(x))) && !hasNumber(x) && replaced(value, x) === undefined)
      .pop();
    if (out && now) return whole ? now : replaced(value, out, now);
  }
  return undefined;
}

/** "Wrong", "not", "its", "sorry": a lone "flat 203" is read as a part, this says that it replaces a number. */
const SAYS_NOT = /^\W*no\b(?!\W*\d)|\b(?:not|sorry|sry|wrong|instead|typo|galat|nahi+n?|nhi|illa)\b|नहीं|नही|गलत|இல்ல|தப்பு/iu;

/** "Street name is Nehru Street", "தெரு பேர் நேரு தெரு": another street, with the same door. */
const STREET_WORD = '(?:street|road|gali|lane|theru|salai|गली|रोड|सड़क|தெரு|சாலை|ரோடு)';
const STREET_NAMED = new RegExp(
  `${STREET_WORD}(?: (?:ka|का|oda))? (?:name|naam|peru|per|pe+r|नाम|பேர்|பெயர்|பேரு)\\s*(?:is|hai|:|-|vandhu|வந்து)?\\s+((?:[^\\s,.;!?।]+\\s+){1,3}${STREET_WORD})(?![\\p{L}\\p{M}])`,
  'iu',
);

/**
 * Corrections of a piece, beside whatever else the message says: "its 203 not 302. near nift college". Undefined when the
 * message corrects nothing. An empty answer means: nothing to change, so the same address is read back.
 */
export function fixAddress(held: { line1?: string; landmark?: string; pincode?: string }, text: string): ParsedAddress | undefined {
  if (NO_HOUSE_NUMBER.test(text)) {
    const whose = houseOf(text);
    // The village, the pincode and the landmark may stand in the same message. "Noted", and then the old pincode, is how a parcel gets lost.
    const also = parseAddress(text);
    const village = text
      .split(/[.,;!?।\n]+/u)
      .map(clean)
      .find((x) => VILLAGE.test(x) && !NO_HOUSE_NUMBER.test(x) && words(x).length > 1);
    if (whose)
      return {
        ...(also.pincode ? { pincode: also.pincode } : {}),
        ...(also.landmark ? { landmark: also.landmark } : {}),
        line1: [whose, village, held.line1].filter(Boolean).join(', '),
      };
    return held.line1 && (houseOf(held.line1) || hasDoor(held.line1)) ? {} : { wrong: 'line1' }; // "Sharma ji ka makan, Boring Road" is all there is
  }
  const city = held.pincode && onlyTheCity(text);
  if (city) return inCity(held.pincode!, city) ? {} : { wrong: 'pincode' };
  let line = held.line1 ?? '';
  let mark = held.landmark ?? '';
  // "51 was wrong. 15, Begur Road, Bommanahalli, Bangalore 560068": all of it again, and no piece.
  const all = parseAddress(text);
  if (all.pincode && all.line1 && hasDoor(all.line1) && all.line1.includes(',') && hasPlaceWord(all.line1) && !SWAPS_NUMBER.test(text))
    return undefined;
  const street = line && STREET_NAMED.exec(text)?.[1];
  if (street && hasPlaceWord(line)) return { line1: otherStreet(line, street) };
  let heardOne = false;
  const rest: string[] = [];
  let announced = false; // "you missed the road name. Varthur Road"
  let near = cuedLandmark(text);
  const corrects = SAYS_NOT.test(text);
  if (mark && words(IS_WRONG.exec(clean(text))?.[1] ?? '').length && replaced(mark, IS_WRONG.exec(clean(text))![1]) !== undefined)
    return { wrong: 'landmark' };
  for (const sentence of text.split(/[.;!?।\n]+(?:\s+|$)/u).filter((x) => x.trim())) {
    const swapped = line && corrects ? fixOneNumber(line, sentence.replace(TIMES, ' ')) : undefined;
    if (swapped) {
      line = swapped;
      heardOne = true;
      continue;
    }
    const clauses = sentence
      .split(/,\s*|\s+(?:and|aur|और)\s+/iu)
      .map(clean)
      .filter(Boolean);
    const newLine = otherName(line, sentence, clauses);
    const newMark = newLine ? undefined : otherName(mark, sentence, clauses, true);
    if (newLine || newMark) {
      line = newLine ?? line;
      mark = newMark ?? mark;
      if (newMark) near = ''; // it may have found the old name
      heardOne = true;
      continue;
    }
    for (const clause of clauses) {
      const set = landmarkFromReply(heard(clause, SET_MARK) ?? '');
      if (set && namesSomething(set)) {
        mark = set;
        near = ''; // it would read "Lucky Hotel kar do" as the name
        heardOne = true;
        continue;
      }
      const out = inside(heard(clause, TAKE_OUT) ?? '');
      if (out && !new RegExp(`^${LANDMARK_WORD}$`, 'iu').test(out)) {
        const newLine = replaced(line, out);
        const newMark = newLine === undefined ? replaced(mark, out) : undefined;
        if (hasNumber(out) && hasDoor(line) && newLine !== undefined && !hasDoor(newLine)) return { wrong: 'line1' }; // "302 is wrong": and what is right?
        if (newLine !== undefined || newMark !== undefined || hasNumber(out) || words(out).every((w) => isTalkWord(w) || isTalkOrName(w))) {
          line = newLine ?? line;
          mark = newMark ?? mark;
          heardOne = true;
          continue;
        }
      }
      // "सीकर के बाद राजस्थान भी लिखो": only what comes after is new.
      const adds = allHeard(clause, PUT_IN)
        .map((x) => x.replace(/^.*\s(?:ke\s+baad|के\s+बाद)\s+(?=\S)/iu, ''))
        .map((x) => withoutTalk(inside(x)).pop() ?? '')
        .filter(Boolean);
      const more = adds.find(isPiece);
      if (!more && adds.some(hasPlaceWord)) {
        announced = true;
        continue;
      }
      if (more) {
        const isMark = new RegExp(LANDMARK_WORD, 'iu').test(clause) || namesALandmark(more);
        if (isMark) mark = mark && !mark.toLowerCase().includes(more.toLowerCase()) ? `${mark}, ${more}` : more;
        else line = joinLines(line, more);
        heardOne = true;
        continue;
      }
      rest.push(clause);
    }
  }
  const a = parseAddress(rest.join(' ; '));
  if (!heardOne && !(announced && a.line1 && isPiece(a.line1))) return undefined;
  if (a.line1 && !near && (isHousePart(a.line1) || (hasPlaceWord(a.line1) && !words(a.line1).every(isPlaceWord)))) line = joinLines(line, a.line1);
  const landmark = near || a.landmark || mark;
  return {
    ...(line && line !== held.line1 ? { line1: line } : {}),
    ...(landmark && landmark !== held.landmark ? { landmark } : {}),
    ...(a.pincode ? { pincode: a.pincode } : a.pincodeCandidate ? { pincodeCandidate: a.pincodeCandidate } : {}),
    // All of it was taken out: that part has to come again.
    ...(held.line1 && !line ? { wrong: 'line1' as const } : held.landmark && !landmark ? { wrong: 'landmark' as const } : {}),
  };
}

/** "Ek zero reh gaya" is about the pincode, and "add this too:" comes before the piece. */
const NO_PIECE = /(?:^|\s)(?:zeros?|digits?|numbers?|this|these|ye|yeh|isko|जीरो|ज़ीरो|शून्य|अंक|ये|यह|சைபர்|இலக்க\S*|இதை\S*)(?=\s|$)/iu;
/** "4th floor", "Marathahalli", but not "street" ("the street is missing") and not "call me" ("call me also"). */
const isPiece = (s: string): boolean =>
  words(s).length < 7 &&
  !NO_PIECE.test(s) &&
  !words(s).every((w) => isPlaceWord(w) || isDoorWord(w) || isParticle(w) || isNoteWord(w)) &&
  (isHousePart(s) || (hasNumber(s) && !isBare(s) && hasPlaceWord(s)) || (!hasNumber(s) && namesSomething(s)));

/** The part they call wrong without saying what is right. */
export const namedWrong = (text: string): AddressPart | undefined =>
  hasNumber(text) ? undefined : WRONG.find(([, ways]) => ways.some((re) => re.test(text)))?.[0];
