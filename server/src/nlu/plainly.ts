// Messages whose words say one thing and mean another. "The driver refused my note" refuses no parcel. "Cancel tomorrow's delivery,
// I want it Thursday" cancels no order. "Wed or thu evening, thu better" names two days and wants one.
// They are put in plain words, or sorted out, before the message is read, so that no later step has to know about them.
import type { DayRef, Slot } from '../types.ts';
import { dropNegatedDays, extractDay } from './dates.ts';
import { dropNegatedSlots, extractSlot } from './hours.ts';

const R = String.raw;
const any = (...parts: string[]) => new RegExp(parts.join('|'), 'iu');
const END = R`(?![\p{L}\p{M}])`;

const COURIER = R`(?:\b(?:the |my |your |that |ur )?(?:delivery|courier) ?(?:boy|guy|man|person|agent|partner|fellow|bhaiya|wal[ae])\b|\b(?:the |my |your |that )?(?:driver|rider|courier|security|guard|watchman|boy)\b)`;
const HE = R`(?:${COURIER}|\b(?:he|they)\b)`;
/** What a courier may refuse and a customer cannot. "He refused to take it" stays a refusal of the parcel. */
const HIS_PART = R`(?:to (?!(?:take|accept|receive|pay|keep|collect|have)\b)|to (?:take|accept) (?:the |my |a |our )?(?:\d+|cash|card|notes?|money|upi|gpay|change|otp)\b|(?:my |the |a |rs\.? ?|₹ ?)?(?:\d+ ?(?:rs\.? |rupees? )?(?:notes?|cash)|notes?|cash|change|card|upi)\b)`;
const COURIER_HI = R`(?:(?:डिलीवरी|डिलिवरी|कूरियर) ?(?:बॉय|ब्वॉय|वाल[ेा]|मैन)|ड्राइवर|राइडर|गार्ड|सिक्योरिटी|चौकीदार)`;
/** "He refused to give change", "the driver refused to come up", "delivery wale ne mana kar diya upar aane se": his refusal, not theirs. */
export const REFUSED_BY_HIM = any(
  R`${HE} (?:has |had |just |simply |also |was |is |then )*(?:refus(?:ed|es|ing)|den(?:ied|ies)|declined) ${HIS_PART}[^.,;!?]{0,40}`,
  R`\b(?:delivery|courier) ?(?:boy|guy|man|bhaiya|wal[ae]) ne\b(?: \S+){0,4} (?:mana|refuse|inkaa?r) (?:kar|kr)\w*(?: diya| di)?(?: tha)?(?: upar)?(?: aa?ne| lene| dene)?(?: se)?|\b(?:driver|rider|guard|security|watchman) ne\b(?: \S+){0,4} (?:mana|refuse|inkaa?r) (?:kar|kr)\w*(?: diya| di)?`,
  R`${COURIER_HI} ने(?: \S+){0,4} (?:मना|इनकार|इंकार) कर\S*(?: दिया)?(?: था)?`,
  R`(?:டெலிவரி ?(?:பாய்|பையன்|ஆள்)|டிரைவர்|செக்யூரிட்டி|வாட்ச்மேன்)\S*(?: \S+){0,4} (?:வரமாட்டேன்|தரமாட்டேன்|வர ?மாட்டேன்|தர ?மாட்டேன்|மறுத்து|முடியாது)\S*(?: சொன்னா\S*| சொல்லி\S*)?`,
);

/** "I refused because he asked 850", "maine mana kiya kyunki packet khula tha": the reason of last time. Whether they want it now is open. */
export const WHY_I_REFUSED = any(
  R`\bi (?:had |have )?(?:refused|rejected|returned|declined)(?: (?:it|the (?:parcel|order|delivery)))? (?:because|bcoz|becoz|bcz|coz|cause|cuz|as|since)\b`,
  R`\b(?:maine|main ne|humne) (?:isliye |tab |to )*(?:mana|refuse|return) (?:kiya|kar diya|kr diya)(?: tha)? (?:kyu?n?ki|kyonki|kyoki|q ?ki)\b`,
  R`(?:मैंने|मैने|हमने) (?:इसलिए |तब |तो )*(?:मना|रिफ्यूज|वापस) (?:किया|कर दिया)(?: था)? (?:क्योंकि|क्यूंकि|क्योकि)${END}`,
);
/** "The packet was open", "packet khula hua tha": what they saw at the door. */
export const OPENED = any(
  R`\b(?:packet|parcel|box|dabba|packing|package|seal)(?: \w+){0,2} (?:khul[aie]|phat[aie]|fat[aie]|toot[aie]|tut[aie]|torn|opened|open|tampered)\b(?: hu[aie])?`,
  R`(?:पैकेट|पार्सल|डिब्बा|पैकिंग|सील)(?: \S+){0,2} (?:खुल[ाीे]|फट[ाीे]|टूट[ाीे])(?: हु[आईए])?|(?:பாக்கெட்|பார்சல்|பெட்டி)\S*(?: \S+){0,2} (?:திறந்|கிழிஞ்|பிரிஞ்)\S*`,
);
/** "He was asking 850, my order is 799": an amount that somebody else named at the door. */
export const HE_ASKED_MORE = any(
  R`${HE} (?:was |is |were |had |just )*(?:asked|asking|demand\w*|charg(?:ed|ing))(?: me| for)*(?: (?:rs\.?|₹))? ?\d{3,5}\b(?! ?(?:am|pm|times?|min))(?:[^.?!]{0,16}\b(?:instead|not|but|and not)\b[^.?!]{0,12}\d{3,5}\b)?`,
  R`\b(?:wo|woh|usne|delivery wal[ae]|ladk[ae]|boy)(?: \S+){0,2} \d{3,5}(?: rs| rupa?ye)? (?:maa?ng\w*)(?: ra?ha| rahe)?(?: th[ae])?`,
);

/** "Someone stole my parcel", "parcel chori ho gaya": the desk looks into that, and no booking is offered. */
export const STOLEN = any(
  R`\b(?:stole|stolen|robbed|theft)\b[^.?!]{0,20}\b(?:parcel|order|package|item|product|it)\b|\b(?:parcel|order|package)\b[^.?!]{0,16}\b(?:stolen|theft|robbed)\b`,
  R`\b(?:parcel|order|sa+ma+n|packet)\b(?: \w+){0,2} chori\b|\bchori (?:ho ga?ya|kar li\w*)\b[^.?!]{0,16}\b(?:parcel|order|sa+ma+n|packet)\b`,
  R`(?:पार्सल|ऑर्डर|सामान|पैकेट)(?: \S+){0,2} चोरी|चोरी (?:हो गया|कर लि\S*)[^।?!]{0,16}(?:पार्सल|ऑर्डर|सामान)|(?:பார்சல்|ஆர்டர்)\S*(?: \S+){0,2} (?:திருடி\S*|திருடு)`,
);

/** "Cancel tomorrow's delivery, I want it Thursday", "kal ka cancel karke parso bhejo": the day goes, and another one comes. */
const DAY_WORD = R`(?:today|tomorrow|tmrw|tmw|tonight|(?:mon|tues|wednes|thurs|fri|satur)day)`;
const NOT_THAT_DAY: [RegExp, string][] = [
  [new RegExp(R`\bcancel (?:the |my |it |only )*(?:for |on )?(${DAY_WORD})(?:'?s)?(?: (?:delivery|visit|booking|slot|one))?\b`, 'iu'), 'not $1,'],
  [new RegExp(R`\bcancel (?:the |my )?(?:delivery|visit|booking|slot) (?:for |on |of )?(${DAY_WORD})\b`, 'iu'), 'not $1,'],
  [
    /\b(aaj|kal|parso)(?: (?:ka|ki|ke|wal[ai]))*(?: (?:delivery|booking|visit))? cancel (?:kar(?: ?ke| ?do| ?dijiye|o)|kr(?: ?ke| ?do|o))(?: (?:aur|and))?/iu,
    '$1 nahi,',
  ],
  [/(आज|कल|परसों)(?: (?:का|की|के|वाला|वाली))*(?: (?:डिलीवरी|बुकिंग))? कैं?[सन]सि?ल (?:कर ?के|कर (?:दो|दीजिए)|करो)(?: और)?/u, '$1 नहीं,'],
];
const IN_FIGURES: [RegExp, string][] = [
  [/(?:ஒன்னாம்|ஒண்ணாம்|ஒன்றாம்) தேதி/gu, '1 தேதி'],
  [/\bon+a+m th?e+d?th?i/giu, '1 thethi'],
  // "Pados wali dukaan pe de dena": with the neighbour, and to no other address
  [/पड़ोस (?:वाली|की|वाले) (?:दुकान|घर) (?:पर|में|पे|को)(?![\p{L}\p{M}])/gu, 'पड़ोसी को'],
  [/\bpad+os (?:wal[ie]|ki|ke) (?:duka+n|shop|ghar) (?:pe|par|me|mein|ko)\b/giu, 'padosi ko'],
  // "Mahine ki 5 tarikh ko", "I have exams till 31st", "abhi le aao, 2 baje tak"
  [/\bmahi?ne ki (?=\d)|महीने की (?=\d)/giu, ''],
  [/\b(?:my |have |got )*exams? (?:is |are |going on )*(?=(?:till|until|til|upto|up to)\b)/giu, 'busy '],
  [/\babhi (?=(?:le ?aa?o|aa? ?ja?o|bhej|la ?do)\b[^?!]*\b\d{1,2} ?baje (?:tak|se pehle)\b)/giu, 'aaj '],
];
export function plainly(said: string, now: Date): string {
  const text = IN_FIGURES.reduce((x, [re, plain]) => x.replace(re, plain), said);
  for (const [re, plain] of NOT_THAT_DAY) {
    const said = text.replace(re, plain);
    // "Cancel tomorrow's delivery" alone may mean the order. Only with another day behind it does the wish stand in the message.
    if (said !== text && extractDay(dropNegatedDays(said), now)) return said;
  }
  return text;
}

/** The word of a preference: "thu better", "evening is best", "शाम ही ठीक रहेगी", "சாயங்காலம் தான் சரி". What stands in front of it is meant. */
const BETTER = new RegExp(
  [
    R`\b(?:(?:is|will be|would be|works?|suits?(?: me)?|slot|time|ho to|hoga to|rahega to) )*(?:much |more |the )?(?:better|best|preferable|preferred)\b(?! (?:send|come|cancel|return|to|not)\b)`,
    R`\b(?:hi|he|zyada|jyada) (?:theek|thik|sahi|acch?a|behtar)\b|\bbehtar\b|\b(?:dh?an|dhaan|thaan|than) (?:seri|sari|ok|okay|nalladhu|nallathu)\b`,
    R`(?:ही|ज़्यादा|ज्यादा) (?:ठीक|सही|अच्छ[ाी]|बेहतर)|बेहतर|(?:தான்|தாங்க) (?:சரி|ஓகே|நல்லது|வசதி|பெட்டர்)\S*|பெட்டர்`,
  ].join('|'),
  'giu',
);
/** "Prefer Wednesday", "preferably in the evening": what stands behind it is meant. */
const PREFER = /\b(?:(?:i(?:'?d| would)? )?prefer(?:ably|red|ence(?: is)?)?|pasand)\b/giu;
const CUTS =
  /[.,;:!?।\n]+|\b(?:but|and|lekin|magar|par|than|over|instead of|rather than|because|coz)\b|लेकिन|मगर|पर(?![\p{L}\p{M}])|ஆனா(?:ல்)?(?![\p{L}\p{M}])/iu;

/** Two days or two times, and one of them is better: the better one. Whatever stands open beside it is taken from the rest. */
export function preferred(text: string, now: Date): { day?: DayRef; slot?: Slot } | undefined {
  const pieces: string[] = [];
  for (const m of text.matchAll(BETTER)) {
    const before = text.slice(0, m.index).split(CUTS).pop()!;
    pieces.push(before.trim() ? before : (text.slice(m.index + m[0].length).split(CUTS)[0] ?? ''));
  }
  for (const m of text.matchAll(PREFER)) pieces.push(text.slice(m.index + m[0].length).split(CUTS)[0] ?? '');
  const meant = pieces
    .filter((x) => !/\b(?:not|nahi+n?|nhi|which|what|kaun|kab)\b|नहीं|नही|कौन/iu.test(x))
    .map((x) => ({ day: extractDay(x, now), slot: extractSlot(dropNegatedSlots(x)), said: x }))
    .filter((x) => x.day || x.slot)
    .pop();
  if (!meant) return undefined;
  if (meant.day && meant.slot) return { day: meant.day, slot: meant.slot };
  // "Wed or thu evening, thu better": the evening was said for both.
  const rest = text.replace(meant.said, ' ');
  return meant.day
    ? { day: meant.day, slot: extractSlot(dropNegatedSlots(rest)) }
    : { slot: meant.slot, day: extractDay(dropNegatedDays(rest), now) };
}
