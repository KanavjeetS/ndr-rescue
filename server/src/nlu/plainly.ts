// Messages whose words say one thing and mean another. "The driver refused my note" refuses no parcel. "Cancel tomorrow's delivery,
// I want it Thursday" cancels no order. "Wed or thu evening, thu better" names two days and wants one.
// They are put in plain words, or sorted out, before the message is read, so that no later step has to know about them.
import type { DayRef, Slot } from '../types.ts';
import { dropNegatedDays, extractDay } from './dates.ts';
import { BEFORE_THEY_LEAVE, BEFORE_WORK, dropNegatedSlots, extractSlot } from './hours.ts';
import { withoutCourtesy } from './tidy.ts';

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
  R`\b(?:so|that'?s why|hence|therefore)(?: (?:that is|that'?s) why)? i (?:had to )?(?:refused?|rejected?|returned?|declined?|did ?n[o']?t (?:take|accept))\b(?: (?:it|to pay))?|\bisliye (?:maine |main ne |humne )?(?:mana|refuse|return|wapas) (?:kiya|kar diya|kr diya)\b(?: tha)?|इसलिए (?:मैंने |मैने |हमने )?(?:मना|रिफ्यूज|वापस) (?:किया|कर दिया)(?: था)?`,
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
  R`\b(?:wo|woh|usne|delivery wal[ae]|ladk[ae]|boy)(?: \S+){0,2} \d{2,5}(?: rs| rupa?ye| rupay)?(?: extra| zyada| jyada)? (?:maa?ng\w*)(?: ra?ha| rahe)?(?: th[ae])?`,
  R`(?:उसने|लड़के ने|लड़का|वो|वह|डिलीवरी वाले ने|कूरियर वाले ने|राइडर ने)(?: \S+){0,2} \d{2,5}(?: रुप\S*)?(?: एक्स्ट्रा| ज़्यादा| ज्यादा)? (?:मा[ंँ]ग|माँग)\S*(?: रहा| रहे)?(?: था| थे)?`,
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
const FAMILY_TA_LATIN = R`(?:amma|appa|wife|husband|akka|anna|thambi|thangachi|paiyan|ponnu|manaivi|father|mother|son|daughter|brother|sister)`;
const IN_FIGURES: [RegExp, string][] = [
  // English words in Hindi letters, and the spellings of a yes
  [/टु?मारो/gu, 'कल'],
  [/(?<![\p{L}\p{M}])टुडे(?![\p{L}\p{M}])/gu, 'आज'],
  [/(?<![\p{L}\p{M}])(?:येस|यस)(?![\p{L}\p{M}])/gu, 'हां'],
  [/(?<![\p{L}\p{M}])ठिक(?![\p{L}\p{M}])/gu, 'ठीक'],
  [/^([^\p{L}]*)(?:हाजी|हांजी|हाँजी)(?![\p{L}\p{M}])/u, '$1हां जी'],
  [/जी हु[जज़]़?ू?ु?र/gu, 'जी'],
  // "Saal ke aakhri din", "31 dhan varuven"
  [/साल के (?:आख़?ि?री|अंतिम|लास्ट) दिन|इकत्तीस दिसंबर/gu, '31 दिसंबर'],
  [/\bsaal ke (?:aa?kh?ri|last) din\b|\b(?:the )?last day of (?:the |this )?year\b|\bnew year'?s eve\b/giu, '31 dec'],
  [/(?<![\d.:])([12]?\d|3[01]) ?(?:தான்|தாங்க) (?=(?:வரு|வீட்ல|வீட்டில்|இருப்ப|வந்து|வாங்க|கிடைப்ப|ஃப்ரீ))/gu, '$1 தேதி '],
  [/(?<![\d.:])\b([12]?\d|3[01]) ?(?:dha+n|tha+n|than|dhan) (?=(?:varu|veet|iru|vandh|va+nga|free))/giu, '$1 thethi '],
  // "Amma veetla irupanga, avanga vaangipanga", "அம்மா வீட்ல இருப்பாங்க அவங்க வாங்கிப்பாங்க": one person, who takes it
  [
    new RegExp(
      R`\b${FAMILY_TA_LATIN} (?:veet(?:la|ula|le) )?iru(?:p+a(?:nga|ru|r)?)\b(?:[\s,.]*(?:ava\w*|avar\w*)? ?(?:kitta )?(?:va+ngi\w*|kudu\w*|kodu\w*))?`,
      'giu',
    ),
    'அம்மா வாங்கிப்பாங்க',
  ],
  [
    /(அம்மா|அப்பா|மனைவி|கணவர்|தம்பி|தங்கச்சி|அண்ணன்|அக்கா|பையன்|பொண்ணு|மகன்|மகள்) (?:வீட்ல|வீட்டில்|வீட்டுல) இருப்பா\S*[\s,.]*(?:அவங்க|அவர்|அவ|அவன்)\S* (?:வாங்கி|வாங்கு)\S*/gu,
    '$1 வாங்கிப்பாங்க',
  ],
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
const DAY = R`(?:aaj|kal|parso|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur)day)`;
const PART = R`(?:subah|dopahar|shaa?m|morning|afternoon|evening)`;
const NOT_IN = R`(?:nahi+n?|nhi) (?:rahung[ai]|rahenge|rahta|rahti|hoon|hu|milung[ai])`;
const THERE = R`(?:rahung[ai]|rahenge|milung[ai]|hoon|hu|free|available)`;
/** Sentences that people say in many ways, put in the words that the rules know. */
const OUT = R`(?:\b(?:bahar|out of|i(?:'?m| am) (?:out|away)|gaon|veliy?[ae]\w*|oorla illa\w*|ghar (?:pe|par) (?:nahi+n?|nhi))\b|बाहर|गाँव|गांव|घर (?:पर|पे) (?:नहीं|नही)|வெளிய|ஊர்ல இல்ல)`;
const SOON_DAY = R`(?:today|tomorrow|tmrw|tmw|(?:mon|tue|tues|wed|wednes|thu|thur|thurs|fri|satur)(?:day)?|sat|kal|parso)`;
const SAID_PLAINLY: [RegExp, string][] = [
  ...BEFORE_THEY_LEAVE,
  [/\bday after (?:the )?day after tomorrow\b/giu, 'in 3 days'],
  // "Kal subah 9 baje college jaane se pehle": before 9 in the morning. With no hour, the part of the day they named stands (below).
  [
    new RegExp(R`((?:\b${PART}\b|morning|सुबह|kaa?lai\w*|காலை[\p{L}\p{M}]*)(?: (?:ko|me|mein|को|में))?),?[\s]+(?:naan |நான் )?${BEFORE_WORK}`, 'giu'),
    '$1',
  ],
  // "First thing tomorrow", "tmrw early", "thurs am"
  [new RegExp(R`\bfirst thing (?:in the morning )?(?:on )?(${SOON_DAY})\b(?: morning)?`, 'iu'), '$1 morning'],
  [new RegExp(R`\b(${SOON_DAY}),? (?:very )?(?:early|am)(?=[^\p{L}\p{N}]*(?:$|[.,;!]|please|pls|plz|only))`, 'iu'), '$1 morning'],
  [/\b(?:at )?(?:the )?same time ((?:today|tomorrow|tmrw)) as (?:today|yesterday|now)\b/iu, '$1'],
  // "100%", "100% sure", "obviously", as an answer. "Haan, bol to raha hu" is impatient, and a yes.
  [/\b100 ?(?:%|percent) (?=(?:sure|pakka|yes|confirm\w*)\b)/iu, ''],
  [/(\b(?:send|take)) back(?=\W*$)/iu, '$1 it back'],
  [/^(\W*(?:(?:yes|yeah|haa?n|ok|sure)[\s,]+)?)100 ?(?:%|percent)(?=(?: (?:sure|pakka|yes|confirm\w*))?[^\p{L}\p{N}]*(?:$|,))/iu, '$1sure'],
  [/(?<=^\W*(?:haa?n|yes)[\s,]+(?:\w+ )?)(?:bol|keh|kah) (?:to|toh|hi to|hi toh) (?:ra?ha|ra?hi|rahe|diya) ?(?:hu|hoon|hun|hai|h|na|hain)?\b/iu, ''],
  // "Guarantee u will come?": will you surely come. Not the guarantee of the product.
  [/\b(?:(?:can|do) (?:you|u) )?guarantee (?:that )?(?=(?:you|u|it|he|they|someone)(?:'?ll| will| comes?)\b)/iu, 'sure '],
  // A house number the other way round: "ghar ka no B-17 hai", "B-17 hai ghar ka number"
  [
    /\b(?:(?:mera|mere|hamare|hamara) )?(?:ghar|makaa?n|flat|house) ka (?:no|num|number|nmbr|nambar)\b\.?[\s:]*(?:hai |is )?([a-z]?[-/ ]?\d[\w/-]*)(?: (?:hai|h)\b)?(?=[^\p{L}\d]*$)/iu,
    'house number $1',
  ],
  [
    /(?<![\w/-])([a-z]?[-/]?\d[\w/-]*) (?:hai|h) (?:mera |mere |hamare )?(?:ghar|makaa?n|flat|house) ka (?:no|num|number|nmbr|nambar)\b(?=[^\p{L}\d]*$)/iu,
    'house number $1',
  ],
  [/\b(?:lndmrk|lndmark|landmrk|landmrak|lanmark|landmak|landmarkk?|lndmrak)\b/giu, 'landmark'],
  // "Take it away": back to the seller.
  [/\b(?:adh?a |idh?a |parcel(?:a|ah)? )?(?:eduth?u?(?:t+u|kit+u|nd?u)|yeduthut?u) (?:po(?:nga\w*|idunga|yidunga|ngo)?)\b/giu, 'return pannunga'],
  [/(?:அதை |இதை |பார்சலை )?எடுத்து(?:ட்டு|க்கிட்டு|கிட்டு|க்கொண்டு)? ?(?:போங்க|போயிடுங்க|போய்டுங்க|செல்லுங்கள்)(?:ள்)?/gu, 'ரிட்டர்ன் பண்ணுங்க'],
  // "Hold the delivery now, I am out": not now. The parcel is wanted.
  [
    new RegExp(
      R`(?:\b(?:delivery|parcel|order)(?: ko)?(?: abhi)? (?:rok|hold)(?: (?:kar|kr))? ?(?:do|dijiye|lo|karo)\b|\bhold (?:the |my )?(?:delivery|parcel|order)\b|(?:डिलीवरी|पार्सल|ऑर्डर)(?: को)?(?: अभी)? (?:रोक|होल्ड)(?: कर)? ?(?:दो|दीजिए|लो|करो))(?=.*${OUT})`,
      'iu',
    ),
    'not today',
  ],
  [
    new RegExp(
      R`(?:\bippo\w*(?: (?:delivery|parcel))? v[ea]n+d?a+m?\b|(?:இப்போ|இப்ப|இப்போது)(?: (?:டெலிவரி|பார்சல்))? (?:வேண்டாம்|வேணாம்))(?=.*${OUT})`,
      'iu',
    ),
    'not today',
  ],
  // "A message will do, no phone": no call. With no word of a message beside it, the phone may be what they ordered.
  [/(?<=மெசேஜ்[^.?!]{0,24})(போன்|ஃபோன்|கால்) (வேண்டாம்|வேணாம்)/gu, '$1 பண்ண $2'],
  [/(?<=\b(?:message|msg|whatsapp)\b[^.?!]{0,24})\b(phone|call) (v[ea]n[dt]?a+m)\b/giu, '$1 panna $2'],
  // "Kal shaam office se aane ke baad", "tomorrow evening once I'm back from office": the evening is the time, the office explains it.
  [
    new RegExp(
      R`(\b${PART}\b(?: (?:ko|me|mein))?(?: \d{1,2} ?baje)?),? (?:\w+ (?:ke|ki) )?(?:office|work|school|college|kaam|duty|shop|duka+n) se (?:aa?ne|laut\w*|aa?ta|aa?ti|aa?te|free|chh?ut\w*|nikal\w*)(?: (?:hu|hoon|hun|hai|hain|ho\w*|kar))*(?: (?:us)?ke)? (?:ba+d|pe|par)\b`,
      'iu',
    ),
    '$1',
  ],
  [
    new RegExp(
      R`(\b${PART}\b),? (?:once|when|after|as soon as) (?:i(?:'?m| am| get| come| return| reach)?|we(?:'?re| are| get)?|my \w+(?: is| gets?| comes?)?) ?(?:back|home|return(?:ed)?|free)?(?: home)?(?: from (?:my |the )?(?:office|work|school|college|duty))?(?=\W*(?:$|[.,!]))`,
      'iu',
    ),
    '$1',
  ],
  [
    new RegExp(
      R`(\b${PART}\b(?: (?:ko|me|mein))?),? (?:mere |hamare |bachh?\w* ke |bacch?\w* ke )?(?:office|work|school|college|kaam|duty) (?:ja+ne|nikalne|leaving) (?:se|ke) pe?hle\b`,
      'iu',
    ),
    '$1',
  ],
  [/((?:सुबह|दोपहर|शाम)(?: को)?),? (?:\S+ (?:के|की) )?(?:ऑफिस|ऑफ़िस|काम|स्कूल|कॉलेज|ड्यूटी|दुकान) (?:से (?:आने|लौटने|छूटने) के बाद|(?:जाने|निकलने) से पहले)/gu, '$1'],
  // "बुधवार को शाम को ही मिलूंगा उससे पहले नहीं"
  [/[\s,]*(?:उससे|उस से|उसके) पहले (?:नहीं|नही|मत)(?: \S+)?(?=[^\p{L}]*$)/u, ''],
  [/[\s,]*\bus ?se pe?hle (?:nahi+n?|nhi|mat)(?: \w+)?(?=\W*$)/iu, ''],
  // "கல் ஷாம்... घर पर नहीं ऑफिस में": to the office, so we need its address. Not "I am not at home but in the office".
  [
    /घर (?:पर|पे|में) (?:नहीं|नही|मत)[\s,]*(?:बल्कि )?ऑफ़?िस (?:में|पर|पे)(?: (?:भेज|दे|ला|आ)\S*(?: (?:दो|देना|दीजिए|जाना))?)?(?=[^\p{L}]*$)/u,
    ', ऑफिस के पते पर भेज दो',
  ],
  [
    /\bghar (?:pe|par|me) (?:nahi+n?|nhi|mat)[\s,]*(?:balki )?office (?:me|mein|pe|par)(?: (?:bhej|de|la|aa)\w*(?: (?:do|dena|dijiye|jana))?)?(?=\W*$)/iu,
    ', office ke address pe bhej do',
  ],
  // "Kal shaam par office me": the "par" that joins day and place
  [/(शाम|सुबह|दोपहर) पर(?=[\s,]+(?:घर|ऑफिस|,))/u, '$1 को'],
  // "I'm home now, can he come back?"
  [
    /^\W*i(?:'?m| am) (?:at )?home (?:right )?now[\s,.]*(?:so )?(?:can|could|will) (?:he|you|u|they|the \w+) (?:please )?come(?: back| again| now)*\W*$/iu,
    'come today',
  ],
  [
    /^\W*(?:main )?(?:abhi|ab) (?:main )?ghar (?:pe|par) (?:hu|hoon|hun)[\s,.]*(?:kya )?(?:wo |woh |aap |bhaiya )?(?:wapas |dobara )?aa? ?(?:sakt\w*|jao|jayega|jayenge)(?: \w+)?\W*$/iu,
    'aaj aa jao',
  ],
  [/\bso (?:that )?(?:i|we) (?:do ?n[o']?t|dont|need not) (?:need|have) to be (?:at )?(?:home|there)\b/iu, ''],
  [/\bpay day\b/giu, 'payday'],
  // "Give me your UPI ID, I will send now": how, and no day
  [
    /\b(?:give|send|share|tell)(?: me)?(?: your| the| ur)? (?:upi|gpay|phonepe|paytm)(?: id| number| no)?[\s,.]*(?:and |so )?i(?:'?ll| will| can)? (?:send|pay|transfer|do)(?: it| the money| money)?(?: (?:right )?now| immediately)?/iu,
    'i want to pay online',
  ],
  // "Ok return, but don't charge me": a wish about money, and there is nothing to charge at the door
  [
    /(\b(?:return|cancel|take it back|wapas (?:le jao|kar do))\b(?: it)?)[\s,]*(?:but |and |par |lekin )?(?:please |pls )?(?:do ?n[o']?t|dont|without) charg\w*(?: me)?(?: anything| any ?thing| for it)?/iu,
    '$1',
  ],
  // "हां मगर ऊपर मत आना, गार्ड को दे देना": the guard takes it
  [/(?:मगर|लेकिन|पर|बस) ऊपर मत आ(?:ना|इएगा|ओ)[\s,]*(?:बस )?(?=\S+ को)/u, ''],
  [/\b(?:magar|lekin|par|bas|but) upar mat aa?(?:na|o|iyega)[\s,]*(?:bas )?(?=\w+ ko)/iu, ''],
  // "After new year only", "नए साल के बाद": our last day is before that, and the answer says so.
  [/\bafter (?:the )?new ?year\b|\bnew ?year (?:ke )?ba+d\b/giu, 'after 1 jan'],
  [/(?:नए|नये) साल के बाद|न्यू ?ईयर के बाद/gu, '2 जनवरी'],
  [/(?:நியூ ?இயர்|புத்தாண்டு)\S* (?:அப்புறம்|பிறகு)/gu, 'ஜனவரி 2'],
  [/^\W*no (?=(?:only )?after \d)/iu, 'no, '],
  // "Can you stop the courier from coming today", "there is a puja at my house today, not possible": not today.
  [/\b(?:can|could) (?:you|u) (?:please )?stop (?:the |your )?(?:\w+ ){1,3}(?:from )?coming (today|tomorrow)\b/iu, 'not $1'],
  [
    /\b(?:there(?:'s| is) |we have |i have )?(?:a |an |some )?(?:puja|pooja|function|wedding|party|event|ceremony|festival)(?: (?:at|in) (?:my|our) (?:home|house|place))? (today|tomorrow)\b[\s,.]*(?:so )?(?:it'?s )?(?:not possible|can'?t|cannot)\b/iu,
    'not $1',
  ],
  // "Tomorrow or day after, whichever": the first of the two.
  [
    /\b(today|tomorrow|kal|aaj) (?:or|ya) (?:the )?(?:day after(?: tomorrow)?|tomorrow|parso|kal)[\s,]*(?:whichever|whatever|any(?:one| one)?|either|koi bhi|jo bhi)\b(?: (?:is )?(?:fine|ok|okay|chalega|works))?/iu,
    '$1',
  ],
  [/\b(?:please |pls )?stop (?:this|my|the) (?:order|delivery)\b(?=[^\p{L}]*$)/iu, 'cancel this order'],
  [/\bi (?:wo ?n[o']?t|will not|do ?n[o']?t want to|can ?n[o']?t|cannot) pay (?:in |by |with )?cash\b/iu, 'i want to pay online'],
  // "Kal ghar pe nahi rahunga subah, shaam ko rahunga": tomorrow evening
  [
    new RegExp(
      R`\b(${DAY})\b(?: \w+){0,2} ${NOT_IN} ${PART}(?: ko| me| mein)?[\s,]+(?:par |lekin |but )?(${PART})(?: ko| me| mein)? ${THERE}\b`,
      'iu',
    ),
    '$1 $2 ko',
  ],
  [
    new RegExp(
      R`\b${PART}(?: ko| me| mein)? (?:ghar pe |ghar par )?${NOT_IN} (${DAY})[\s,]+(?:par |lekin |but )?(${PART})(?: ko| me| mein)? ${THERE}\b`,
      'iu',
    ),
    '$1 $2 ko',
  ],
  // "Kyu puch rahe ho bar bar? haan cancel": the question is anger, the yes is the answer.
  [
    /^\W*(?:kyu\w*|why|kitni ba+r|how many times)\b[^.?!]*\b(?:pu+ch\w*|ask\w*|bol\w*|bata\w*|tell\w*|say\w*)\b[^.?!]*[?!.]+\s*(?=(?:haa?n|yes|ok|no|nahi+)\b)/iu,
    '',
  ],
  [/^[^\p{L}]*(?:क्यों|क्यूं|क्यूँ|कितनी बार)(?![\p{L}\p{M}])[^।.?!,]*(?:पूछ|बोल|बता)\S*[^।.?!,]*[?!.।,]+\s*(?=(?:हां|हाँ|जी|ठीक|नहीं))/u, ''],
  [/^\W*n\W*$/iu, 'no'],
  // "Why do you need my address, is this fraud?": the fear comes first. What went wrong with the address follows in our question.
  [/^\W*why\b[^.,?!]*[.,?!]+\s*(?=(?:is|are) (?:this|it|you)(?: a)? (?:fraud|scam|fake)\b)/iu, ''],
  // "Stop calling me, I am driving, will reply later": only the "later" is for us. That it is no STOP is decided before (optout.ts).
  [
    /^\W*(?:please |pls )?(?:stop|do ?n[o']?t|quit) (?:calling|call)(?: me)?[\s,.]+(?=(?:i|i'?m|im|am)\b[^.?!]*\b(?:driving|busy|meeting|working|sleeping)\b)/iu,
    '',
  ],
  // "Stop ringing the bell at night, come in day time": the night is about the bell.
  [/(\b(?:bell|call(?:ing)?|phone)\b[^.,?!]{0,12}) (?:at|in the) night\b/giu, '$1'],
  // "There is a funeral at my home today": the day of the funeral, not of a delivery
  [
    /(\b(?:funeral|cremation|antim sanskar|shraddh|prayer meet(?:ing)?|death|died|expired|passed away)\b[^.,?!]{0,30}?) (?:today|aaj|tomorrow|kal)\b/giu,
    '$1',
  ],
  // "I want my money back, I paid online already": somebody has to look for the payment. There is no price to talk about.
  [
    /\b(?:i )?(?:want|need|give me|return) my money(?: back)?\b(?=.*\bpaid\b)|(?<=\bpaid\b.*)\b(?:i )?(?:want|need|give me|return) my money(?: back)?\b/giu,
    ' ',
  ],
  // "ஆமா ஆனா மழை பெஞ்சா வேண்டாம்": a condition, no refusal of the parcel
  [/மழை (?:பெஞ்சா|பெய்தா|வந்தா)\S* (?:வேண்டாம்|வேணாம்|வராதீங்க)|\bmazh?ai (?:penja|vandha)\w* (?:vendam|venam|varadh\w*)/giu, 'if it rains?'],
  // "हां तब आ जाना": at the time we read back
  [/^(\W*(?:haa?n|yes|ok|theek hai)[\s,]+)(?:tab|tabhi|then) (?=(?:aa|come|bhej|deliver)\w*)/iu, '$1'],
  [/^([^\p{L}]*(?:हाँ|हां|ठीक है)[\s,]+)(?:तब|तभी) (?=(?:आ|भेज))/u, '$1'],
  // "I bought it in another shop", in Tamil
  [/(?:வேற|வேறு) (?:கடை|இடத்து|எடத்து)\S* (?:ஏற்கனவே )?வாங்கி(?:ட்ட|யாச்ச|னே)\S*/gu, 'வேண்டாம்'],
  [/\b(?:already )?ver[aey] (?:kada|edath|idath|yedath)\w* va+ngi\w*/giu, 'vendam'],
  [/(?<!ஆமா.*)(?:தப்பா|தவறா)\S* ஆர்டர் (?:பண்ணி|போட்டு|செய்து)\S*/gu, 'வேண்டாம்'],
  [/(?<!\baama.*)\b(?:thappa|thavara)\w* order (?:pan+i|pot+u)\w*/giu, 'vendam'],
  // "QR code bhej do, payment kar deta hu"
  [/(?:क्यूआर|क्यू आर)(?: कोड)? (?:भेज\S*|दे)(?: (?:दो|दीजिए|दे))?/gu, 'ऑनलाइन पेमेंट का लिंक भेज दो'],
  // "The building name was wrong, the right one is Vinayak Tower, flat 501": what follows is the address.
  [
    /^[^\d,]*(?:\b(?:wrong|incorrect|galat)\b|गलत|ग़लत|தப்பு|தப்பா|தவறு|தவறா)[^\d,]*[,.]\s*(?:(?:the )?(?:right|correct)(?: (?:one|name|address))? is|sahi (?:pata |naam |address )?hai|सही (?:पता |नाम |एड्रेस )?है|(?:சரியான ?து|சரியான (?:பேர்|பெயர்|முகவரி|அட்ரஸ்)))\s+(?=[^,]+,)/iu,
    '',
  ],
];
/** "வேண்டாம் சாயங்காலம் வாங்க", after a read-back: no, and the time that suits. Without the comma it would forbid the evening. */
const NO_THEN_TIME = /^([^\p{L}]*)(?:(?:illa+|இல்ல|இல்லை)[\s,]+)?(v[ea]n+d?a+m?|வேண்டாம்|வேணாம்)\s+(?=\p{L})/iu;
const COMES = /\bva+(?:nga|rung\w*|ralam)\b|\bthare?n\b|வாங்க|வாருங்கள்|வரலாம்|வரவும்|தரேன்|தருகிறேன்/iu;

/** "Today only, I am leaving tomorrow morning", "tomorrow I am leaving for Delhi": the day they go, and no day for us. */
const LEAVES = (() => {
  const day = R`(?:today|tonight|tomorrow|tmrw|tmw|day after(?: tomorrow)?|(?:mon|tues|wednes|thurs|fri|satur|sun)day)`;
  const go = R`(?:leaving|going (?:out|to|away|home|back)|travell?ing|flying|heading|off to|moving out|(?:have|got) (?:a |my )?(?:flight|train|bus))`;
  return any(
    R`(?:\b(?:because|as|since|coz|cause|and|but|so)\s+)?(?:\b(?:i|we)(?:'?m| am|'?re| are|'?ll be| will be)?\s+)?\b${go}\b[^.,;!?]{0,20}?\b(?:on )?${day}(?: (?:early )?(?:morning|afternoon|evening|night))?(?: (?:for|to)(?: \w+){1,3})?(?=\W*(?:$|[.,;!?]))`,
    R`\b${day}(?: (?:early )?(?:morning|afternoon|evening|night))?,? (?:i|we)(?:'?m| am|'?re| are|'?ll be| will be)?\s+${go}\b[^.,;!?]*`,
  );
})();
/** "Out of town till tomorrow afternoon, evening will be fine", "not home till tomorrow 3pm. evening ok": later on that same day. */
const BACK_BY = (() => {
  const day = R`(?:today|tomorrow|tmrw|(?:the )?day after(?: tomorrow)?|(?:mon|tues|wednes|thurs|fri|satur)day)`;
  return new RegExp(
    R`(?:\b(?:i|we)(?:'?m| am|'?re| are|'?ll be| will be)?\s+)?(?:\b(?:not|won'?t be) (?:at )?(?:home|there|available|in)|\bout\b|\baway\b|\bbusy\b|\btravell?ing\b)[^.,;!?]{0,16}?\b(?:till|until|til|upto|up to) (${day}) (?:morning|noon|afternoon|lunch|\d{1,2}(?::\d\d)? ?(?:am|pm))\b[\s,.]*(?:so |but |then |and )*(?=(?:the )?(?:afternoon|evening)\b)`,
    'iu',
  );
})();

/**
 * "I am busy tomorrow evening please", "busy hu kal shaam ji": the "please" at the end sounds like a wish for that evening, and it is
 * the time they rule out. Not "busy now, please come tomorrow evening".
 */
const BUSY_THEN =
  /^[^.,;!?।]*(?:\bbusy\b|\b(?:in (?:a )?|meeting (?:me|mein) |at )(?:meeting|work|office|hu|hoon|hun)\b|\bdriving\b|बिजी|व्यस्त|பிஸி)[^.,;!?।]*$/iu;
const FREE_LATER =
  /\b(?:now|abhi|right now|currently|ippo\w*|today|aaj|but|so|then|to|toh|isliye|come|send|bring|deliver|aa\w*|bhej\w*|la\w*|yes|ok|haa?n)\b|अभी|आज|तो|इसलिए|आ(?:ना|ओ|इए|\s)|भेज|ला|இப்ப|வாங்க|வர|அனுப்ப/iu;
const busyThen = (text: string) =>
  BUSY_THEN.test(text) && !FREE_LATER.test(text) && extractSlot(text)
    ? withoutCourtesy(text)
        .replace(/\s+(?:ko|को)$/iu, '')
        .replace(/\b(?:meeting|office|duty) (?:me|mein) (?=hu|hoon|hun)|\b(?:in (?:a )?meeting|at work|driving)\b/iu, 'busy ')
    : text;

export function plainly(given: string, now: Date): string {
  const said = busyThen(given);
  let text = [...IN_FIGURES, ...SAID_PLAINLY].reduce((x, [re, plain]) => x.replace(re, plain), said);
  text = text.replace(BACK_BY, '$1 ');
  const stays = text.replace(LEAVES, ' ');
  if (stays !== text && extractDay(dropNegatedDays(stays), now)) text = stays;
  const no = NO_THEN_TIME.exec(text);
  const then = no ? text.slice(no[0].length) : '';
  if (no && COMES.test(then) && (extractDay(then, now) || extractSlot(then))) text = `${no[1]}${no[2]}, ${then}`;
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
