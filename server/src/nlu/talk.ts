// Everyday talk that asks for nothing we can write to the TMS: a greeting, a thank-you, a question about the order, a complaint.
// The agent answers it from the shipment and then asks its own question again. Without this file it answered "hi" with
// "Sorry, I did not understand that" and closed the chat on "is this a scam?".
//
// Talk is looked for last. It never stands in for a request, a no or a STOP: rules.ts takes the phrase out of the message
// (`withoutTalk`) and reads what is left before it answers.
//
// Every pattern is a whole phrase. A single word is not enough: "exchange" is also a landmark ("Telephone Exchange"), "status"
// a hotel and "track" a railway line. The text is lower case. \b works for Latin letters only, so Hindi and Tamil phrases are
// matched as they stand. One line per language: English, Hindi and Tamil in Latin letters, Hindi, Tamil.
import { withoutEmoji } from './tidy.ts';
import type { Topic } from '../types.ts';
import { notesIn, withoutNotes } from './notes.ts';
import { alone, any, FIRST, LAST } from './talkMore.ts';
import { CASH_OR_ONLINE } from './secondThoughts.ts';

/** One whole sentence that holds the phrase, asks nothing, and has none of the words that turn it round. */
const sentence = (phrase: RegExp, turnedBy: string) =>
  `(?:^|[.!?।\\n])(?![^.!?।\\n]*(?:[?？]|${turnedBy}))[^.!?।\\n]*(?:${phrase.source})[^.!?।\\n]*`;
/** The text with every match of the pattern taken out. */
export const strip = (re: RegExp, s: string): string => s.replace(new RegExp(re.source, 'giu'), ' ');

/** "I will tell you by evening", "kal batata hu": about telling, not about the delivery. It is taken out before a day or a slot is read. */
const WHEN = String.raw`(?:later|soon|in (?:a|an|some|few) (?:while|time|minutes?|mins?|hours?)|in the (?:evening|morning|afternoon)|by (?:the )?(?:evening|tonight|tomorrow|morning|afternoon|eod)|after (?:some|a) ?time|(?:tomorrow|tonight)(?: (?:morning|afternoon|evening|night))?)`;
const TELL = any(
  String.raw`\b(?:(?:will|i'll|i will|shall|let me|lemme) (?:tell|text|message|msg|reply|respond|inform|let you know|get back|confirm|check and tell|talk|speak|chat|call)(?: to)?(?: you| u)?(?: back)?|(?:tell|text|message|msg|inform|let) (?:you|u)(?: know)?) ${WHEN}\b`,
  /\b(?:kal|parso|aaj|shaam|sham|subah|raat|dopahar|ba+d|thodi der)(?: (?:subah|shaam|sham|raat|dopahar))?(?: ko| tak| me| mein| mai)? (?:soch ?(?:ke|kar) )?(?:b(?:a)?ta\w*|(?:baa?t|call|phone) kar(?:t[ai]|u+ng[ai]|enge))(?: hu| hoon| hun| hain)?\b|\b(?:naalaiku|naalaikku|saayangaalam|maalai|kaalai|apram|apuram|apparam|appuram)(?: ?la)? (?:sol|pes)\w+\b/,
  /(?:कल|परसों|आज|शाम|सुबह|रात|दोपहर|बाद)(?: को| तक| में)? (?:सोच ?(?:कर|के) )?(?:बता\S*|(?:बात|फ़?ोन|कॉल) कर(?:त[ाी]|ूँगा|ूंगा|ूँगी|ूंगी|ेंगे))(?: हूँ| हूं| हैं)?/,
  /(?:நாளைக்கு|நாளை|சாயங்காலம்|மாலை|காலை|அப்புறம்|அப்பறம்|பிறகு) (?:சொல்|பேசுற|பேசற|பேசுவ|பேசலா)\S+/,
);
export const TELL_LATER = new RegExp(TELL.source, 'giu');

/** The apology itself. What is left decides: "sorry, no" is a no, "sorry, I was not at home" explains. */
const SORRY =
  /\b(?:sorry|sry|my bad|maa?f(?:i| kijiye| karna| karo)?|apologi[sz]e|apologies)\b|सॉरी|माफ़? ?(?:कीजिए|करना|करें|करिए)|माफी चाहत\S*|சாரி|மன்னிக்க\S*/;

/** "If it is broken I will give it back": said of a parcel they have not seen. It returns nothing today, and it stops no booking. */
export const IF_BROKEN = any(
  /\bif\b[^.,?!]{0,24}\b(?:damaged?|broken?|defective|cracked|leak\w*|faulty|torn|bad|wrong|spoil\w*|not (?:good|ok|fine))\b[^.?!]{0,40}\b(?:give|send|return|take|refuse|reject|cancel|accept|pay|keep)\w*(?: (?:it|this))?(?: back)?|\b(?:give|send|return|take|refuse|reject|not (?:accept|pay|take))\w*(?: (?:it|this|for it))?(?: back)? if\b[^.,?!]{0,24}\b(?:damaged?|broken?|defective|cracked|leak\w*|faulty|torn|bad|wrong|spoil\w*)\b/,
  /(?:\bagar )?\b(?:toot\w*|tut\w*|phoot\w*|kharab|damaged?|galat|leak|broken)\b[^.?!]{0,24}\bto+h?\b[^.?!]{0,30}\b(?:wapas|vapas|vapis|return|lauta\w*|cancel|refuse|(?:nahi+n?|nhi) l\w+)(?: (?:kar|de|bhej|ho)\w*(?: d\w+)?)?/,
  /(?:अगर )?(?:टूट\S*|फूट\S*|खराब|ख़राब|डैमेज|गलत|ग़लत|लीक)[^।.?!]{0,24} तो[^।.?!]{0,30} (?:वापस|लौटा\S*|रिटर्न|कैंसिल|(?:नहीं|नही) ल\S+)(?: (?:कर|दे|भेज)\S*(?: द\S+)?)?/,
  /(?:உட[ைஞ]|டேமேஜ்|damage|கெட்ட?ு|சேத)\S*(?: \S+){0,2}?(?<=ந்தா|ந்தால்|ன்னா|னா)[^.?!\p{L}\p{M}][^.?!]{0,30}(?:திருப்பி|ரிட்டர்ன்|return|வாங்க ?மாட்ட|எடுத்துக்க ?மாட்ட)\S*(?: (?:குடு|கொடு|அனுப்பி|பண்ணி)\S*)?|\b(?:udanj|udainj|damage)\w*(?: \w+)?(?<=ndh?a|nna)\b[^.?!]{0,30}\b(?:thirup\w*|return)(?: \w+)?/u,
);

const BROKEN =
  '(?:damaged?|broken?|defective|cracked|faulty|fake|kharab|toot\\w*|tut\\w*|galat|खराब|ख़राब|टूट\\S*|डैमेज|नकली|உடைஞ்ச\\S*|டேமேஜ்\\S*|கெட்ட\\S*|டூப்ளிகேட்\\S*)';
const MONEY_BACK = '(?:refund\\w*|money back|pais[ae] (?:wapas|vapas)|रिफंड|पैस[ेा] वापस|ரீஃபண்ட்\\S*|(?:பணம்|பணத்த\\S*|காசு) திரு(?:ம்ப|ப்பி)\\S*)';
/** "Will you refund if it is damaged?": the seller's rules again, and no wish for money back today. */
export const REFUND_IF_BROKEN = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${BROKEN}(?![\\p{L}\\p{M}])[^.!?।]{0,40}${MONEY_BACK}|${MONEY_BACK}[^.!?।]{0,40}(?<![\\p{L}\\p{M}])${BROKEN}(?![\\p{L}\\p{M}]))`,
  'giu',
);

/** "How do I return it if it does not fit?" asks about the seller's rules. It is no refusal of this parcel. */
/** "If I pay online and don't like it, do I get my money back?": the seller's rule. We promise nothing. */
export const IF_DISLIKED = any(
  /\b(?:do ?n[o']?t|dont|did ?n[o']?t|not) (?:like|want) (?:it|this|the \w+)?\b[^.?!]{0,40}\b(?:money|refund|amount)\b(?: back)?|\bpasand (?:nahi+n?|nhi|na) (?:aa?ya|aa?yi|aa?ye)?\b[^.?!]{0,40}\b(?:pais[ae]|refund)\b(?: \w+){0,3}/,
  /पसंद (?:नहीं|नही|न|ना)(?: आ\S*)?[^।.?!]{0,40}(?:पैस[ाे]|रिफंड)(?: \S+){0,3}/,
  /(?:பிடிக்கல|பிடிக்கவில்ல|புடிக்கல)\S*[^.?!]{0,40}(?:பணம்|காசு|ரீஃபண்ட்)(?: \S+){0,3}|\b(?:pudi|pidi)k+al\w*[^.?!]{0,40}\b(?:panam|kaa?su|refund|amount)\b(?: \w+){0,3}/,
);
export const RETURN_RULES = any(
  IF_BROKEN,
  IF_DISLIKED,
  /\bhow (?:do|can|to|will|would) (?:i |we |one )?(?:return|exchange)\b|\b(?:can|could|may) (?:i|we) (?:return|exchange)\b.{0,30}\b(?:later|after|if|afterwards)\b|\bis (?:return|exchange) (?:possible|available|allowed)\b|\breturn (?:policy|it later|later if|it if|if it)\b|\bif (?:it|this|the \w+) (?:does ?n[o']?t|doesnt|is not|isn'?t|won'?t|will not) (?:fit|work|suit|match)\b/,
  /\bbaad (?:me|mein) (?:return|wapas|badal)\b|\b(?:return|wapas|exchange)(?: \w+)? (?:kaise|kar sakt[aei]|ho (?:jayega|jaega|sakta))\b|\b(?:return|wapas|exchange) karna ho to\b|\b(?:size|fit|pasand|colou?r|quality)\b[^.?!]{0,40}\b(?:to|toh) (?:return|wapas|exchange|badal)\w*(?: kar\w*)?/,
  /(?:बाद में|कैसे) (?:वापस|रिटर्न|बदल)|(?:पसंद|साइज़?|फिट)[^।.?!]{0,30}तो (?:वापस|रिटर्न|बदल)\S*(?: कर\S*)?/,
  /(?:பிறகு|அப்புறம்) (?:திருப்பி|ரிட்டர்ன்|மாத்த)|(?:பிடிக்கல\S*|சைஸ் சரியில்ல\S*) (?:திருப்பி|ரிட்டர்ன்|மாத்த)\S*/,
);

/** "What time is evening?", "kitne baje aaoge": what a slot means. Such a clause names no slot, and an exact hour is not ours to promise. */
export const WINDOW = any(
  /\bexact(?:ly)? (?:kab|kitne|when|hour|ah)\b|\bexact ah\b|\d[^.?!]{0,18}\b(?:pakka|sure|confirm(?:ed)?|guarantee\w*|fix(?:ed)?)\s*[?？]|\b(?:what|which|at what) time\b(?= ?(?:$|[?.!,]|(?:will|would|can|do|does|should|is|are) (?:you|u|he|she|they|it|the (?:delivery|courier|parcel|order|slots?|rider)|delivery|morning|afternoon|evening)\b|(?:is|means?) (?:the )?(?:morning|afternoon|evening)|today|tomorrow|tonight|exactly|slot))|\b(?:exact|specific|fixed) time\b|\bwhat (?:is|are|does) (?:the )?(?:morning|afternoon|evening|slots?|timings?)\b|\bwhat time (?:does|do|is) (?:your |the |ur )?(?:morning|afternoon|evening)\b|\bhow many (?:mins|min|minutes|hours|hrs)\b|\b(?:morning|afternoon|evening) means?\b|\btimings?\s*[?？]/,
  /\b(?:subah|dopahar|shaam|sham|morning|afternoon|evening) (?:matlab|kab (?:se|tak)|kitne ba?je)\b|\bkitne ba?je\b(?! (?:hai|h|hain|hue|ho gaye))|\bkis (?:time|samay|waqt)\b|\bkya time\b|\btim(?:e|ing) kya\b|\beth+an[ae] mani(?:k+u)?\b|\benna time\b/,
  /कितने बजे(?! (?:है|हैं|हुए))|(?:एग्ज़ैक्ट|एग्जैक्ट|पक्का|सही) (?:टाइम|समय) (?:बता|क्या)|किस (?:समय|टाइम|वक्त)|टाइम क्या|(?:सुबह|दोपहर|शाम) (?:मतलब|का समय|कब)/,
  /எத்தனை மணி|எந்த நேரம்|என்ன டைம்|டைம் என்ன|(?:காலை|மதியம்|மாலை)(?:ன்னா| என்றால்)/,
  alone('time|timing'),
);

// ---- phrases that hold the words of a request but do not make it. rules.ts takes them out before it looks for requests ----

/** "Who said I refused?", "cancel mat karo", "மறுக்கவே இல்ல": they want the parcel. The words "refuse" and "cancel" alone would send it back. */
export const KEEP = any(
  /\bwhen did (?:i|we)(?: ever)? (?:say|refus\w*|cancel|return|reject|tell)\b[^.?!]{0,24}|\bwhy (?:did |has |have |is |was )?(?:he|she|they|you|u|it|(?:the |your |ur )?(?:boy|guy|courier|rider|driver))(?: \w+)? (?:put|puts|write|wrote|written|mark(?:ed)?|say|says|said|updated?)(?: \w+){0,3} (?:refus|reject|cancel)\w*|\b(?:cancel|stop) (?:the |my |this )?return\b|\breturn (?:ko |ka )?cancel\b(?: kar\w*(?: do| dijiye)?)?|\bwho (?:said|told)(?: (?:you|u))?(?: that)?(?: (?:i|we))?(?: (?:have|had|want(?:ed)?(?: to)?))? (?:refus|cancel|return|reject|do ?n[o']?t want|not want)\w*(?: (?:it|this))?|\b(?:i|we)(?: \w+)? (?:did ?n[o']?t|didnt|did not|never|have ?n[o']?t|had ?n[o']?t|have not) (?:refus|reject|cancel|return)\w*(?: (?:it|this|anything|the (?:order|parcel)))?|\b(?:do ?n[o']?t|dont|do not|never|not) (?:cancel|return|reject|send (?:it|this) back|take (?:it|this) back)\b(?: (?:it|this|the (?:order|parcel)|my order))?/,
  /\b(?:maine|mene|main ?ne|hamne|humne) (?:kab|kb) (?:mana|refuse|cancel|bola|kaha|return)\w*(?: (?:kiya|kiye|kari|kar\w*|th?a|ki|nahi+n?|nhi|chahiye|lena))*|\bmana (?:to |toh |hi )?(?:kiya )?(?:hi |bhi |to |toh )?(?:nahi+n?|nhi|nai)(?: kiya| kari| kara)?(?: th?a| hai| h)?\b|\b(?:cancel|return|wapas|wapis)(?: \w+)? (?:mat|mt|nahi+n?|nhi|na) ?(?:kar\w*|kr\w*|bhej\w*|le ja\w*)(?: (?:hai|h|tha))?\b|\b(?:mat|mt) (?:cancel|return|wapas)(?: kar\w*| kr\w*)?|\bkisne (?:bola|kaha|bataya|kha)(?: ki| ke)?(?: \w+){0,3} (?:mana|cancel|nahi+n? chahiye|nhi chahiye|refuse)\w*(?: kiya| kar diya)?/,
  /(?:मैंने|मैने|हमने) कब (?:मना|कैंसिल|कैंसल|बोला|कहा|वापस)(?: (?:किया|कि|की|था|नहीं|नही|चाहिए|लेना))*|मना (?:तो |ही )?(?:किया )?(?:ही |भी |तो )?(?:नहीं|नही)(?: किया| करा)?(?: था| है)?|(?:रद्द|कैंसिल|कैंसल|वापस|रिटर्न)(?: \S+)? (?:मत|न|ना|नहीं|नही) (?:कर|भेज|ले जा)\S*(?: (?:है|था))?|किसने (?:कहा|बोला|बताया)(?: कि)?(?: \S+){0,3} (?:मना|कैंसिल|नहीं चाहिए)(?: \S+)?/,
  /(?:எப்ப|எப்போ)(?: \S+)? (?:வேண்டாம்|வேணாம்) ?(?:னு|ன்னு) சொன்னே\S*|(?:வேண்டாம்|வேணாம்) ?(?:னு|ன்னு) (?:நான் )?(?:எப்ப|எப்போ) சொன்னே\S*|(?:வேண்டாம்|வேணாம்) ?(?:னு|ன்னு|என்று) (?:யார் சொன்\S*|நான் சொல்ல\S*|சொல்ல(?:ல|வே இல்ல|வில்லை)\S*)|(?:மறுக்க|ரிஜெக்ட் பண்ண|ரிஃப்யூஸ் பண்ண)(?:ல|லை|வே இல்ல|வில்லை)\S*|(?:கேன்சல்|(?<![\u0B80-\u0BFF])ரத்து|ரிட்டர்ன்)(?: (?:பண்ண|செய்ய))?(?:ாதீ\S*| வேண்டாம்| வேணாம்| இல்ல\S*)|(?:கேன்சல்|(?<![\u0B80-\u0BFF])ரத்து|ரிட்டர்ன்) (?:பண்ணாதீ|செய்யாதீ)\S*|\b(?:vendam|venam) ?nu (?:yaa?ru? sonn\w*|naan soll\w*)|\bcancel (?:pannadh?i\w*|pannadhee\w*|vendam|illa)\b/,
);
const MEANS =
  '(?:upi|g ?pay|google pay|phone ?pe|paytm|card|scan(?:ner|ning)?|qr|क्यू ?आर|यूपीआई|फ़?ोन ?पे|गूगल ?पे|जी ?पे|पेटीएम|कार्ड|स्कैन|யுபிஐ|ஜி ?பே|போன் ?பே|கார்டு|ஸ்கேன்)';
const AT_DOOR =
  '(?:(?:rider|guard|watch ?man|ladke|boy|courier wale|usko|unko|use) ?(?:ko|se|ke pa+s)\\b|(?:लड़के|लड़के|राइडर|गार्ड|उस|उन)\\S* ?(?:को|के पास)|(?:பையன்|பாய்|ரைடர்|ஆள்|அவர்)\\S* ?கிட்ட|at (?:the |my )?door|at (?:the )?(?:time of )?delivery|(?<!cash )on delivery|when (?:he|she|you|they|u|it|the \\w+) (?:come|arrive|deliver|reach)\\w*|(?:to|with) (?:the |your |ur )?(?:delivery|courier|rider|him)|delivery (?:ke (?:time|waqt|samay|wakt)|boy|wale|wala|pe|par)|डिलीवरी (?:के (?:टाइम|समय|वक़?्त)|पर|बॉय|वाले)|வரும்போது|வர்றப்போ|நேர்ல|நேரில்|டெலிவரி (?:அப்போ|போது|பாய்)|varumbodhu)';
/** "Will he have change?", "2000 ka note hai", "छुट्टा रखना". */
const CHANGE = any(
  /\bchange (?:available|for \d+|milega|hoga|hai kya|rakhna|rakhiye|laana|with him)\b|\b(?:have|hav|got|has|get|bring|carry|keep|exact|need) (?:the )?change\b/,
  /\bchange (?:iruk+\w*|venum|vechu\w*)\b/,
  /\b(?:chh?utt?[ae]|khull?[ae])\b(?: (?:paise|pese|paisa|hai|h|nahi+n?|nhi|honge|milenge|rakhna|rakhiyega|lana|laana|hoga))*|\b(?:2000|500) (?:ka |ki |rs |rupee )?note\b|\b\d+ (?:rs |rupa?ye? |rupya )?(?:wapas|vapas) (?:milega|milenge|doge|denge|karoge)\b|\bsillarai?\b/,
  /छुट्ट[ाे](?: (?:रखना|रखिएगा|लाना|है|होगा|मिलेगा|नहीं))*|खुले पैसे|சில்லறை|சில்லர/,
);
const PAID_BY = `(?:cash|online|कैश|नकद|ऑनलाइन|கேஷ்|காசு|ஆன்லைன்\\S*|${MEANS})`;
const A_PART = '(?:half|rest|remaining|balance|some|part|aadh[aei]|thod[aei]|ba+ki|आध[ाेी]|थोड़?[ाेी]|बाकी|பாதி|மீதி|கொஞ்சம்)';
/** "Can I scan and pay the delivery boy?", "1000 cash and 800 gpay", "half half": how the money is handed over. No wish to pay online now. */
export const DOOR_PAY = any(
  `(?:\\b(?:boy|rider|ladke|(?:delivery|courier) wale)|(?:लड़के|लड़के|राइडर|वाले|बॉय)) (?:ke|के) ${MEANS}`, // his own scanner
  `${MEANS}[^.?!]{0,30}${AT_DOOR}|${AT_DOOR}[^.?!]{0,30}${MEANS}`,
  `\\b(?:will|can|does|do|would) (?:he|she|they|you|u|the courier|(?:the |your )?(?:delivery|courier) \\w+)(?: \\w+)? (?:accept|take|have|carry)\\w*[^.?!]{0,12}${MEANS}|${MEANS} (?:accept\\w*|lete|le lenge|le lega|लेते|ले लेंगे)(?: \\w+)?|\\b(?:accept|take) (?:cards?|upi)\\b[^.!]{0,8}[?？]`,
  /\bpay (?:₹|rs\.? ?|rupees )?\d{2,5}(?: rs| rupees)? (?:now|today|first|at the door|advance)\b[^.!]{0,30}\b(?:rest|remaining|balance|later|baaki|other)\b/,
  /\bhalf\b[^.!]{0,25}\b(?:pay|now|cash|online|later|delivery)\b|\bpart(?:ial)? pay\w*|\baadh[ae] (?:paisa|paise|payment|abhi|cash|online)\b/,
  /आधे? (?:पैसे|पेमेंट|अभी|कैश)|பாதி (?:பணம்|பேமெண்ட்|இப்போ)|\b(?:half|aadha) (?:half|aadha)\b|आधा आधा|பாதி பாதி/,
  `(?:${A_PART}|\\d{2,5})[^.?!]{0,14}${PAID_BY}[^.?!]{0,16}(?:${A_PART}(?:[^.?!]{0,8}${PAID_BY})?|\\d{2,5}[^.?!]{0,8}${PAID_BY})|${A_PART} \\d{2,5}[^.?!]{0,10}${PAID_BY}`,
);
/** "Is there a cancellation charge?", "refund kab milega?", "will I be charged again?": this is about money already owed or paid. Asking for money off is PROMISE. */
export const CHARGES = any(
  /(?:பணம்|காசு) (?:எப்ப|எப்போ|எப்போது) (?:வரும்|கிடைக்கும்)|\b(?:panam|kaa?su) epp?[ou](?:dhu|thu)? (?:varum|kedaikum|kidaikum)\b|पैसे कब (?:मिलेंगे|आएंगे|आएँगे)/,
  /\bwill (?:i|we) (?:be|get) charged\b(?: (?:for|extra|anything|something|any)\b(?: \w+)?)?|\b(?:will|does|do|is) (?:this|that|it|the|changing|a)(?: \w+){0,3} (?:cost|charge)(?: me)?(?: (?:extra|anything|more|money))?\b/,
  /\b(?:extra|delivery|cod|cancel\w*|return)? ?(?:charges?|kaa?su|panam) (?:irukk?a+|undaa?|aaguma|varuma|evl[ao]\w*|evv?ala\w*)\b/,
  /(?<!\b(?:remove|waive|cut|skip|less|reduce|no|without|take off|drop)(?: the| my| ur| your)? )\b(?:any|extra|additional|cancell?ation|cancel|delivery|cod|hidden|re-?delivery|return)(?: \w+)? (?:charges?|fees?)\b(?= *(?:$|[?？]|are|is|will|extra|also|too|lagega|lagenge|hai|h\b|kitna|for))|\b(?:is|are) there (?:any |an )?(?:extra |other )?charges?\b|\bcharges? (?:extra|lagega|lagenge|lgega|kitna|kitne|hai kya|included)\b|\bextra (?:charge|paisa|paise|pese|money|amount) (?:\w+ )?(?:lagega|lagenge|lgega|dena|hai|hoga)\b|\b(?:will|do|should|must) (?:i|we) (?:have to |need to |be )?(?:pay|charged)(?: anything)? (?:extra|again|for (?:the )?(?:return|cancel|re-?delivery)\w*|more|twice)\b|\bany (?:charges?|fees?|money|amount|cost)\b[^.?!]{0,30}\b(?:on me|from me|for (?:me|that|this|it)|give|pay|cut|deduct\w*)\b|\b(?:cut|deduct|charge) (?:me )?(?:any|some|my) ?(?:money|amount|thing)\b|^\W*(?:(?:but|and|any|ok|then|what about|the) )*charges?\W*$/,
  /\b(?:when|will|how|do|can|where)(?: \w+){0,4} (?:refund|money back)\b|\brefund\b[^.!]{0,16}(?:\b(?:kab|kb|kaise|when|status|milega|aayega)\b|[?？])|\b(?:pais[ae]|pese|charges?|kuchh?) (?:to |toh )?(?:(?:nahi+n?|nhi) )?(?:kat+|lag|lg)(?:enge|ega|e|ega na)\b|\bkuchh? (?:dena|pay karna)(?: \w+){0,2} (?:padega|parega|hoga)\b|\bpais[ae] (?:(?:kab|kb) (?:wapas|milenge|aayenge|milega|aayega)|(?:wapas|vapas) (?:kab|kb))\b|\bpais[ae] (?:wapas|vapas) (?:mil|aa)\w*(?: kya)?\b|पैसे वापस (?:मिल|आ)\S*|(?:பணம்|காசு) திரும்ப (?:கிடை|வரு)\S*|\bwapas (?:kab|kb) milenge\b|\bpay (?:hi |to |toh )?(?:nahi+n?|nhi) kiya\b/,
  /(?:कैंसिल|डिलीवरी|एक्स्ट्रा|अलग से)(?: का)?(?: कोई)? चार्ज (?:लगेगा|है|कितना)|चार्ज (?:तो )?(?:(?:नहीं|नही) )?(?:लगेगा|लगता|कितना)|(?:कोई|कुछ) (?:और |एक्स्ट्रा )?चार्ज|पैस[ेा] (?:तो )?(?:नहीं|नही) (?:कट|लग)\S*|रिफंड (?:कब|कैसे|मिलेगा|मिल)|(?:पैस[ेा] (?:कब |वापस )+|^पैस[ेा] )(?:मिलेंगे|मिलेगा|आएंगे|आएँगे|आएगा|आयेगा|कटेंगे|कटेगा)|पैस[ेा] (?:कब वापस|वापस कब)/,
  /(?:ரீஃபண்ட்|ரிஃபண்ட்) (?:எப்போ|எப்ப|கிடைக்குமா|வருமா|எப்படி)|பணம் (?:எப்போ |எப்ப )?திரும்ப (?:கிடைக்குமா|வருமா|எப்போ)|(?:ஏதாவது|எக்ஸ்ட்ரா|தனியா)(?: \S+)? (?:பணம்|சார்ஜ்|காசு)(?: \S+)? ?(?:கட்டணுமா|இருக்கா|ஆகுமா|குடுக்கணுமா)|(?:சார்ஜ்|charge)(?: \S+)? (?:ஆகுமா|இருக்கா|எவ்வளவு|வருமா|(?:வராது|ஆகாது)(?: தானே)?|இல்ல\S*)|(?:பணம்|காசு)(?: \S+)? (?:பிடிப்பீங்களா|பிடிக்க மாட்டீங்க\S*)|செலவா(?=\W*$)/,
);
/** "Kisne order kiya?", "why was it sent then?": they ask which order this is. "Nobody ordered this" refuses it, and is not here. */
const WHO_ORDERED = any(
  /\bwho (?:has )?(?:ordered|booked|placed)(?: (?:it|this|that|the order))?\b(?!.*\bnot\b)|\bwhy (?:did (?:you|u) )?(?:sen[dt]|was it sent)\b/,
  /\b(?:kisne|kis ne|kaun)(?: ye| yeh)? (?:order|mang[wv]?a+ya|bheja|book)(?: kiya| kia)?(?: (?:h|hai|tha))?(?: ye| yeh)?\b|\byaa?ru? order pann\w*\b/,
  /किसने (?:ऑर्डर|भेजा|म[ंँ]गवाया|म[ंँ]गाया)(?: किया)?(?: है)?(?: ये| यह)?|(?:फिर|तो) क्यों भेजा|யார்(?: \S+)? (?:ஆர்டர்|அனுப்பி)\S*(?: \S+)?[?？]/,
);
/** "I was in hospital", "main mandir gaya tha": where they were when we came. No address, although it names a place. */
export const WAS_AWAY = any(
  /\bi (?:was|had gone|went) (?:in|at|to|out|inside|near)\b/,
  /\b(?:main|mai|mein|hum|me)(?: \w+){1,3} (?:me|mein|mai|main|pe|par|gay[aie]|gaye|gyi|gya) th[aei]\b|^(?!(?:tell|give|show|send|call|let|help) )(?:sorry |arre |yaar )?\w+ (?:me|mein|mai|main|pe|par) th[aei]\b|\b\w+(?:la|il|le) irundh?en\b/,
  /(?:मैं|मै|हम)(?: \S+){1,3} (?:में|मे|पर|पे|गया|गयी|गई|गए) (?:था|थी|थे)(?![\p{L}\p{M}])|^\S+ (?:में|मे|पर|पे) (?:था|थी|थे)(?![\p{L}\p{M}])/u,
  /\S+(?:ல|லே|இல்|ில்) (?:இருந்தேன்|இருந்தோம்)/,
);
/** "Tracking link", "tracking id": where the parcel is, not how to pay. */
const TRACKING =
  /\b(?:live )?track(?:ing)? (?:link|id|number|no|details?|url|status|karna|kaise|my|the|it|order|parcel)\b|\btracking\b|\blive location\b|ट्रैकिंग(?: (?:लिंक|नंबर|आईडी))?|ट्रैक|லைவ் லொகேஷன்|டிராக்(?:கிங்)?(?: (?:லிங்க்|நம்பர்|ஐடி))?/iu;
/** The words of a request, used for something else. */
/** "If nobody comes this time I will cancel": a warning. They still want it. */
export const THREAT = any(
  // "Iss baar nahi aaya to dekh lena", "this is the last chance"
  /\b(?:nahi+n?|nhi)(?: \w+){0,2} (?:to|toh) (?:dekh (?:lena|lunga|lungi)|complain\w*(?: \w+){0,2})|\b(?:last|final) chance\b|\baa?khiri (?:mauka|baar)\b/,
  /(?:नहीं|नही)(?: \S+){0,2} तो (?:देख (?:लेना|लूँगा|लूंगा|लूँगी|लूंगी)|शिकायत(?: \S+){0,2})|(?:आख़िरी|आखिरी|लास्ट) (?:मौका|मौक़ा|बार|चांस)|(?:வரல|வரலை)\S*(?:ன்னா|னா) (?:பார்|கம்ப்ளைன்)\S*|கடைசி (?:சான்ஸ்|வாய்ப்பு)/,
  /\bif (?:you|u|he|they|nobody|no ?one|it|the \w+)\b[^,.?!]*[, ]+(?:then )?(?:i|we)(?:'ll| will| shall)? (?:cancel|return|refuse|reject)\w*(?: (?:it|this|the order|the parcel))?/,
  /\b(?:nahi+n?|nhi|late)(?: \w+){0,2} (?:to|toh)(?: \w+){0,3} (?:cancel|wapas|return|mana) (?:kar|kr) ?(?:d(?:u|oo)?ng\w+|denge)/,
  /(?:नहीं|नही|लेट)(?: \S+){0,2} तो(?: \S+){0,3} (?:कैंसिल|कैंसल|वापस|रद्द|मना) कर ?(?:दू[ँं]?ग\S*|देंगे)|(?:வரல|வரலை|வரலே|லேட்)\S*(?:ன்னா|னா)(?: \S+){0,2} (?:கேன்சல்|(?<![\u0B80-\u0BFF])ரத்து|ரிட்டர்ன்) (?:பண்ணி|செய்)\S*/,
);
/** "Will returning it cost me anything?" Only the seller knows its own return charge. */
const RETURN_COST = any(
  /\bcancel pan+[ai]+(?:l|na)?\b[^.?!]{0,16}\b(?:ka+su|panam|charge)\b[^.?!]{0,16}|கேன்சல் பண்ணா(?:ல்)?[^.?!]{0,16}(?:காசு|பணம்|சார்ஜ்)[^.?!]{0,16}/,
  /\b(?:return|returning|send(?:ing)? (?:it )?back)\b[^?!]{0,30}\b(?:charges?|fees?|cost|pay)\b|\b(?:charges?|fees?|cost|pay|cut|deduct\w*)\b[^.?!]{0,30}\b(?:return|returning|send(?:ing)? (?:it )?back)\b/,
  /\b(?:return|wapas|vapas|vapis)\b[^.?!]{0,24}\b(?:charge|paisa|paise|pese|kharcha)\b(?: \w+){0,2} ?(?:lagega|lagenge|lgega|lagta|dena|hai|katega|katenge)?|\b(?:charge|paisa|paise|pese|kuchh? dena)\b(?! (?:abhi )?(?:nahi+n?|nhi) (?:hai|h|hain)\b)[^.?!]{0,20}\b(?:return|wapas|vapas) (?:kar|karne|krne|bhej|ka|ke|pe|par)\w*/,
  /(?:वापस|वापसी|रिटर्न)[^।.?!]{0,24}(?:पैस[ाे]|चार्ज|खर्चा?)(?: \S+){0,3} ?(?:लगेगा|लगेंगे|कटेगा|देना|है)?|(?:पैस[ाे]|चार्ज)(?! (?:अभी )?नहीं (?:है|हैं))[^।.?!]{0,20}(?:वापस|रिटर्न) (?:कर|करने|भेज)\S*(?: का)?/,
  /(?:ரிட்டர்ன்|return|திருப்பி|வாபஸ்)[^.?!]{0,30}(?:(?:சார்ஜ்|charge|கட்டணம்|காசு|பணம்)[^.?!]{0,16}(?:ஆகுமா|உண்டா|இருக்கா|கட்டணுமா|குடுக்கணுமா|பிடிப்பீங்களா|வருமா)|செலவ(?:ா|ு))/,
);
/** "Agar kal nahi aaye to cancel kar dena": an instruction for a case that has not come. We cannot take it, and it is no refusal today. */
const IN_THAT_CASE = any(
  /\b(?:if|agar)\b[^.?!]{0,40}\b(?:not|n[o']?t|nahi+n?|nhi|na|late|nobody|no ?one)\b[^.?!]{0,30}\b(?:cancel|return|wapas)\b(?: (?:it|this|kar\w*|kr\w*|bhej\w*|d\w+))*/,
  /(?:अगर|यदि)[^।?!]{0,40}(?:नहीं|नही|न|लेट)[^।?!]{0,30}(?:कैंसिल|कैंसल|वापस|रद्द)(?: (?:कर|भेज|दे)\S*)*/,
);
/** "How many days will you take to pick it?", "wapas lene kaun aayega?": they think that somebody has to come for the return. */
const PICKED_UP = any(
  /\b(?:when|how (?:long|many days)|who|will|can)\b[^.?!]{0,24}\b(?:you|u|he|they|courier|someone|somebody|anyone|boy|who will)\b[^.?!]{0,30}\b(?:pick|collect|take (?=(?:it|this) back))\b[^.?!]{0,14}\b(?:it|this|up|parcel|return|order|back)\b/,
  /\b(?:pick ?up|(?:wapas |parcel )?(?:lene|uthane))\b(?: \w+){0,3} (?:aa?ye?g[ai]|aaeg[ai]|aaoge|aa?ye?nge|hoga)\b/,
  /(?:पिकअप|(?:वापस )?(?:लेने|उठाने))(?: \S+){0,3} (?:आएगा|आयेगा|आओगे|आएंगे|आएँगे|होगा)/,
  /(?:பிக்கப்|pickup|எடுக்க|எடுத்துட்டு போக)(?: \S+){0,2} (?:வருவீங்க|வருவாங்க|வருவாரா?|எப்போ?|யார்)\S*/,
);
/** Something else they do not want: the old address, a street we read wrongly. And "if the salary does not come, cancel it". */
const NOT_THE_PARCEL = any(
  /\b(?:\w+ )?(?:address|adress|addr|pat[ae]|jagah|location) (?:pe|par|pr|mein|me|ko)? ?(?:mat|mt|na|nahi+n?|nhi) (?:bhej|la|aa|de|deliver|kar)\w*|\b(?:do ?n[o']?t|do not|dont) (?:send|deliver|bring)(?: (?:it|this))? (?:to|at) (?:the |my |that |this )?(?:old|previous|earlier|wrong|same|that|this|other)(?: \w+)?/,
  /(?:\S+ )?(?:पते|एड्रेस|अड्रेस|जगह) (?:पर|पे|में)? ?(?:मत|न|ना|नहीं) (?:भेज|ला|आ|दे|कर)\S*/,
  /\S+ (?:தெரு|ரோடு|நகர்|அட்ரஸ்\S*|முகவரி\S*)(?:க்கு)? (?:வேண்டாம்|வேணாம்|அனுப்பாதீ\S*)|\b(?:\w+ )?(?:street|theru|nagar|road|address)(?:ku|kku)? (?:vendam|venam|anuppadh?\w*)/,
  /\b\w+(?:l[ae]na|lanna|illana|illena)\b[^.?!]{0,20}\b(?:cancel|return)(?: pann\w*)?|\S+(?:லன்னா|லைன்னா|லேன்னா|ல்லைன்னா|ல்லனா)[^.?!]{0,20}(?:கேன்சல்|(?<![\u0B80-\u0BFF])ரத்து|ரிட்டர்ன்|cancel|return)(?: (?:பண்|செய்)\S*)?/,
  /(?:फोन|फ़ोन|कॉल|लेट|देर)[^।.?!]{0,16} तो[^।.?!]{0,20}(?:नहीं|नही) (?:लूँग|लूंग|लेंग)\S*|\b(?:phone|call|late|der)\b[^.?!]{0,16} to(?:h)?\b[^.?!]{0,20}\b(?:nahi+n?|nhi) (?:lu+ng|leng)\w*/,
);
export const NO_REQUEST = any(
  NOT_THE_PARCEL,
  THREAT,
  IN_THAT_CASE,
  KEEP,
  DOOR_PAY,
  CHANGE,
  RETURN_COST,
  CHARGES,
  PICKED_UP,
  WHO_ORDERED,
  TRACKING,
  // "I had no cash that day, so I did not take it"
  /(?:காசு|பணம்|கேஷ்) இல்லாத\S* வாங்க(?:ல|லை|வில்லை|முடிய)\S*/,
  // "Also cancel the other order" is not about this one. "இப்போ வேண்டாம், அப்புறம் சொல்றேன்" puts it off.
  /இப்(?:போதைக்கு|போது|போ|ப)(?:க்கு)? (?:வேண்டாம்|வேணாம்)(?=.*(?:அப்(?:புற|பற)ம்|பிறகு|சொல்(?:ற|லு)|யோசி))|\bipp?o(?:dhaiku|thaiku)? (?:vendam?|venam)\b(?=.*(?:ap+[ua]?r[ao]m|solr|solu))/,
  // "If I cancel, is there a charge?", "நாளைக்கு திருப்பி கொண்டு வாங்க" (bring it again): no refusal.
  /\b(?:cancel|return) (?:the |my |that )*(?:other|another|second) (?:order|parcel|one)s?\b|\b(?:dus[r]?a|doosra|dusre|doosre) (?:wala )?(?:order|parcel)(?: (?:bhi|ko|bhi ko))? (?:cancel|return|wapas)\w*(?: (?:kar|kr)\w*)?(?: (?:do|dena|dijiye))?|(?:दूसरा|दूसरे|दुसरा) (?:वाला )?(?:ऑर्डर|पार्सल)(?: (?:भी|को))* (?:कैंसिल|कैंसल|वापस|रद्द)(?: कर\S*)?(?: (?:दो|दीजिए))?|(?:இன்னொரு|வேற|மத்த) (?:ஆர்டர|பார்சல)\S*(?: \S+)? (?:கேன்சல்|ரத்து|ரிட்டர்ன்)(?: (?:பண்|செய்)\S*)?|\bif (?:i|we) (?:cancel|return|refuse|reject|do ?n[o']?t take)\b[^,.?!]*|\b(?:cancel|wapas|return|mana) (?:kiya|karu|karun|kar du|krdu|kar dun|karne) (?:to|toh|par|pe)\b|(?:कैंसिल|वापस) (?:किया|करूँ|करूं|करने) (?:तो|पर)/,
  /திருப்பி(?= (?:கொண்டு ?வா|எடுத்துட்டு வா|வாங்க|வாருங்))|\bthiruppi(?= (?:kondu ?va|vaa?nga))/,
);

const BAD =
  '(?:worst|bad|pathetic|useless|bakwas|bakwaas|beka+r|ghatiya|rubbish|nonsense|third class|ridiculous|terrible|horrible|बेकार|बकवास|घटिया|खराब|रद्दी|மோசம\\S*|மோசமான|மட்டம\\S*|கேவலம\\S*)';
const SERVICE =
  '(?:(?:courier |delivery )?(?:tracking|website|app|service|servic|delivery|experience|system|company|support|सर्विस|सेवा|डिलीवरी|कंपनी|சர்வீஸ்|சேவை|டெலிவரி))';
/** "Pathetic service", "this is rubbish", "சர்வீஸ் ரொம்ப மோசம்": an angry customer, and one we can still help. An insult at people is abuse and ends the chat. */
export const BAD_SERVICE = any(
  `${BAD} (?:\\S+ )?${SERVICE}|${SERVICE}(?: (?:is|h|hai|very|so|really|total|bahut|bohot|ekdum|tumhari|aapki|बहुत|एकदम|है|आपकी|ரொம்ப|உங்க)){0,3} ${BAD}`,
  /\b(?:this|it|that|what|all|total|absolute) (?:is |are |a )?(?:(?:total|complete|absolute|utter|such) )?(?:rubbish|nonsense|bakwas|ridiculous|pathetic)\b/,
  /\bworst (?:courier|delivery|company|service|experience|app|brand)(?: \w+)?(?: ever)?\b/,
  /தொல்லையா?(?:ப்| )?(?:போச்சு|இருக்கு)/,
);

/** The law, the police or the press, in a message about money. */
export const TAKES_IT_FURTHER =
  /\b(?:consumer (?:court|forum|case|complaint)|court (?:case|me|mein|jaunga|jaungi)|(?:go|going|take you|see you) (?:to|in) (?:the )?(?:consumer )?court|legal (?:action|notice|case)|lawyer|vakil|sue you|police (?:complaint|case|me|mein)|fir (?:file|karunga|karungi|darj)|(?:file|lodge) (?:a |an )?(?:case|fir|complaint))\b|कंज़?्यूमर|कोर्ट(?! (?:के|रोड))|कानूनी|वकील|पुलिस(?! ?(?:चौकी|स्टेशन|थान|लाइन|कॉलोनी|कालोनी|क्वार्टर))|கன்ஸ்யூமர்|நுகர்வோர்|கோர்ட்(?! ?(?:எதிர|பக்க|ரோடு))|நீதிமன்ற|போலீஸ்(?! ?(?:ஸ்டேஷ|நிலைய|குவார்ட்|காலனி))|வழக்கு/iu;
/** "The boy was rude", "लड़के ने बदतमीज़ी की", "delivery boy asingama pesinaan": the customer is the one who was insulted. They get an apology and a person. */
const STAFF = String.raw`(?:\b(?:delivery|courier) ?(?:boy|guy|man|wal[ae]|person|fellow|partner|agent|staff)|\brider|\bdriver|\b(?:the|your|aapka|aapke|apka|apke|unga) (?:boy|guy|man|staff|ladk[ae]|a+dmi|aal|paiyan)|(?<!\b(?:mer[aei]|hamar[aei]|apn[aei]) )\bladk[ae]|\bpaiyan|(?:डिलीवरी|डिलिवरी|कूरियर) ?(?:वाल\S*|बॉय|ब्वॉय|मैन)|राइडर|लड़क[ाे]|लड़क[ाे]|டெலிவரி ?(?:பாய்|பையன்|ஆள்|மேன்)\S*|பையன்|(?:அந்த|உங்க) ஆள்)`;
export const RUDE_TO_ME = any(
  /(?:டெலிவரி|கூரியர்|பையன்|அவர்|அவன்)[^.?!]{0,30}(?:மோசமா|கேவலமா|அசிங்கமா|திமிரா|மரியாதை ?இல்லாம)\S* (?:பேசு|பேசி|நடந்து)\S*|\b(?:mosama|kevalama|asingama|thimira) (?:pes|nadanth?u)\w*/,
  `${STAFF}[^.?!।]{0,40}(?:\\b(?:rude\\w*|misbehav\\w*|abus\\w+|insult\\w*|shout\\w*|yell\\w*|bad?ta?m(?:i+|ee?)[jz]i|ga+li\\w*|chilla\\w*|jhagda|asinga\\w*|kevalama|mari?ya?dh?a[iy]? ?illa\\w*|thit+(?:inan|inaan|inaru|inar|uran|uraan)|sandai|bad (?:words?|language|behaviou?r)|(?:very |so )?(?:badly|rudely))\\b|बदतमीज़?ी|गाली|गालियाँ|गालियां|झगड़|चिल्ला|बुरा बर्ताव|अभद्र|மரியாத\\S* ?(?:இல்ல|கெட்ட|குறைவ)\\S*|அசிங்கமா|திட்டின|திட்டுன|கேவலமா பேசி|சண்ட)[^.?!।]{0,60}`,
  /\b(?:he|she|they|usne|unhone|uska behaviou?r)\b[^.?!]{0,16}\b(?:rude\w*|misbehav\w*|abused me|insulted me|shouted|yelled|bad?ta?m(?:i+|ee?)[jz]i|ga+li (?:di|de|diya))\b|(?:उसने|उन्होंने)[^।?!]{0,16}(?:बदतमीज़?ी|गाली|चिल्ला)\S*(?: \S+)?|\b(?:avan|avar)\b[^.?!]{0,16}\b(?:asingama|kevalama|mari?ya?dh?a[iy]? ?illama)\b(?: \w+)?/,
);
/** They want it on record, or taken further. "I will complain" and "complaint number?" get the same answer. */
const COMPLAINT = any(
  /\bcomplain\w*|\bescalat\w*|\bconsumer (?:court|forum)\b|\b(?:his|the boy'?s|that guy'?s) name\b/,
  /\bshikaa?yat\b(?: \w+){0,3}|\b(?:us|uska|uski)(?: \w+)? (?:naam|nam|name) (?:batao|bata|do|dijiye)\b/,
  /शिकायत(?: (?:का नंबर|दर्ज|करनी|लिख)\S*)?|(?:उस|उसका)(?: \S+){0,2} नाम (?:बता|दो|दीजिए)\S*/,
  /(?<!\p{L}\p{M}*)புகார்\S*|கம்ப்ளை\S*/u,
);
/** "I am his sister", "ये मम्मी का नंबर है, मैं उनका बेटा हूँ": somebody else answers for the customer. */
const RELATIVE = '(?:sister|brother|son|daughter|wife|husband|mother|father|friend|roommate|akka|anna|thambi|thangachi)';
const FOR_THEM = any(
  `\\b(?:i am|i'm|im) (?:his|her|their|the) ${RELATIVE}\\b|\\b(?:i am|i'm|im) not (?:the )?(?:buyer|customer|one who ordered)\\b|\\bthis is (?:my )?${RELATIVE}(?:'?s)? (?:number|phone)\\b|\\b(?:its|it'?s|it is|parcel is|order is) (?:my ${RELATIVE}'?s|hers|his) ?(?:only|parcel|order)?\\b`,
  /\b(?:main?|mai|mein) (?:uska|uski|unka|unki|inka|inki) (?:bhai|behen|bahan|beta|beti|pati|patni|biwi|husband|wife)\b|\b(?:ye|yeh) (?:mummy|papa|bhai|didi|husband|wife)(?: ji)? ka (?:number|phone|order)\b|\bnaan (?:avan|avanga|avar|ava) (?:akka|anna|thambi|thangachi|amma|appa|wife|husband)\b|\b(?:avan|avar|ava) (?:oda |odo )?(?:order|number)\b/,
  /(?:मैं|मै) (?:उनका|उनकी|उसका|उसकी|इनका|इनकी) (?:बेटा|बेटी|भाई|बहन|पति|पत्नी)|(?:यह|ये) (?:मम्मी|पापा|भाई|दीदी|पति|पत्नी)(?: जी)? का (?:नंबर|फोन|फ़ोन|ऑर्डर)/,
  /நான் (?:அவன்|அவர்|அவங்க|அவ)\S* (?:அக்கா|அண்ணன்|தம்பி|தங்கச்சி|மனைவி|கணவர்|பையன்|பொண்ணு)|(?:இது )?(?:அவன்|அவர்|அவங்க|அவளோட)\S* ஆர்டர்/,
);

/** Words for a swindler or a swindle. Asked or feared they are a doubt; said to our face they are an insult (ABUSE in abuse.ts). */
const SWINDLE =
  '(?:\\b(?:scam(?:m?ers?|sters?|ming)?|fraud\\w*|frod|cheat(?:s|ers?|ing)?|tha+gi?|dhokh?a|dhokhe?ba+[zj]|chor(?= (?:to|ho|log|company|hai)\\b)|(?<=\\b(?:you|u|people|guys|all) )(?:thief|thieves))\\b|(?:फ्रॉड|फ्राड|स्कैम|ठगी?|धोखा|धोखेबाज़?|चोर)(?![\\u0900-\\u097F])|(?:ஃ?பிராடு?|ஃப்ராடு?|மோசடி|ஏமாத்து|ஏமாற்று|திருட்டு)[\\u0B80-\\u0BFF]*)';
const DOUBT = any(
  `${SWINDLE}[^.!।\\n?？]{0,40}[?？]`,
  `\\b(?:kya|kahi+n?|(?:are|r|is) (?:you|u|this|it|these|they)|i (?:think|feel|guess|hope|doubt)|(?:look|seem|sound|feel)s?(?: like)?)\\b[^.?!]{0,24}${SWINDLE}(?: (?:to+h? )?(?:nahi+n?|nhi)\\b)?|(?:क्या|कहीं|शायद)[^।?!]{0,24}${SWINDLE}`,
  `(?:\\b(?:ye|yeh|this|it|idhu)\\b|(?:यह|ये|இது)(?![\\p{L}\\p{M}]))[^.?!।]{0,14}${SWINDLE}(?! (?:company|people|log)\\b)`,
  `${SWINDLE}(?: \\S+){0,2} (?:(?:kya|na|to+h? (?:nahi+n?|nhi)|a+h?|lag\\w*)\\b|(?:क्या|ना|तो (?:नहीं|नही)|लग\\S*)(?![\\p{L}\\p{M}]))`,
);

// The first topic that matches is the answer we give, so the order matters: a doubt about us comes before "who is this?".
const TOPICS: [Topic, RegExp][] = [
  ['product', IF_DISLIKED],
  ...FIRST,
  [
    'wrong_person',
    any(
      /\bwrong (?:number|no|num|person)\b|\b(?:this|the) (?:number|phone) (?:is|belongs to) (?:now )?(?:mine|not (?:his|hers|\w+'?s)|someone else)\b|\b(?:i am|i'm|im) not \w+[.,!]? .{0,30}\bmy (?:number|phone)\b/,
      // Not "kisi ne galat number daal diya": that is about the order.
      /\b(?:galat|galt|wrong) (?:number|no|num|insaan|aa?dmi|bande)\b(?! (?:da+l|de|di))|\bmain? koi \w+ (?:nahi+n?|nhi)\b|\b(?:ye|yeh) (?:number|no|phone) (?:ab )?(?:kisi aur|mera)\b|\bnumber (?:kisi aur|dusre) ka\b|\b(?:thappana|rong) (?:number|nambar)\b/,
      /(?:गलत|ग़लत) (?:नंबर|नम्बर|आदमी)(?! (?:डाल|दे|दि))|मैं कोई \S+ (?:नहीं|नही)|रॉन्ग नंबर|(?:यह|ये) (?:नंबर|नम्बर) (?:अब )?(?:किसी और|मेरा)/,
      /(?:தப்பான|தவறான|ராங்) (?:நம்பர்|எண்)|(?:நம்பர்|எண்) (?:இப்ப\S* )?(?:தப்பு|தவறு|என்னோடது|மாறி)/,
    ),
  ],
  // The TMS says "not delivered", the customer says it came. A person has to look: writing an outcome now would send it again.
  [
    'received',
    any(
      // "My wife received it already", "bhai ne le liya", "my maid took it by mistake"
      /\b(?:my |the |our )?(?:wife|husband|mother|father|mom|mum|dad|brother|sister|son|daughter|maid|guard|watch ?man|security|neighbou?r|cousin|friend|roommate|family|someone at home)(?: has| have|'s)?(?: already| just)? (?:received|collected|got|took|accepted|taken) (?:it|the (?:parcel|order|delivery|package)|my (?:parcel|order))\b(?! (?:back|wrong|to (?:the|a) ))(?: (?:already|by mistake|yesterday|today|in the \w+|last \w+))*/,
      /\b(?:wife|bhai|behen|maid|kaamwali|guard|papa|mummy|biwi|bete|beti|padosi|pati)(?: \w+)? ne (?:(?:parcel|order|to|toh|already|pehle|hi|kal|ye|yeh|isko) )*(?:le liy?a|receive kar? ?liya|rakh liya)\b|(?:भाई|बहन|पत्नी|पति|पापा|मम्मी|गार्ड|बेटे|बेटी|पड़ोसी|मेड) ने (?:(?:पार्सल|ऑर्डर|तो|पहले|ही|कल|ये|यह) )*(?:ले लिया|रिसीव कर लिया)/,
      // "Parcel nethe vandhuduche", "already vaangiten", "delivery aayiduchu": it has come. Not "vandhuducha?"
      /\b(?:parcel|order|delivery)(?: (?!late|cancel|return|delay)\w+){0,2} (?:van[dt]?h?u?[dt]*uch|k[ei]da?i?ch\w*ch)(?:u|e|i)\w*\b|\b(?:delivery|parcel)(?: \w+)? (?:aay?i?du?ch|aagid\w*ch)(?:u|e|i)\w*\b(?!.*\b(?:late|cancel|return))|\balready (?:va+ngit\w+|va+ngiyach\w*|k[ei]da?i?ch\w*)\b/,
      // Not "got the message", "paise mil gaye", "the courier came and I was out", and not "I got it" for "I see".
      sentence(
        /\b(?:already|i|we|have|yesterday)(?: \w+)? (?:received|got|collected|taken) (?:already|mine|(?:(?:my|the|this|our) )?(?:order|parcel|package|delivery))\b|\b(?:(?:already|have)(?: \w+)? (?:received|got|collected|taken)|(?:i|we) (?:received|collected)) it\b|\bgot it (?:already|yesterday|today|last|on|this|itself|\d)|\b(?:it|order|parcel|package) (?:is|was|has been|got) (?:already )?(?:delivered|received)\b|\balready (?:received|delivered|collected)\b|\b(?:it|order|parcel|package) (?:has )?(?:already )?reached (?:me|us|home|my (?:home|house|place))\b/,
        '\\b(?:not|never|nobody|no ?one|if|when|once)\\b',
      ),
      sentence(
        /\b(?:parcel|order|sa+ma+n|packet)\b[^.?!]{0,20}\b(?:mil|aa|le) (?:ga?y[ai]|chuk[ai]|gy[ai]|liya)\b|\b(?:parcel|sa+ma+n|delivery|deliver(?:ed)?) (?:\w+ )?ho (?:ga?y[ai]|chuk[ai]|gy[ai])\b|(?<!\b(?:message|msg|sms|link|otp|pais[ae]|payment|cash|salary|chutti|time|number|address|ghar|call|refund)(?: \w+)? )\bmil (?:ga?ya|chuka|gya)(?: (?:h|hai|parcel|order|sa+ma+n|mujhe|already|tha)\b|(?<=\b(?:mujhe|hume|kal|parso|pe?hle|\w+day)\b.{0,16}))|\bparcel vandh\w*\b/,
        '\\bkya\\b|nahi|nhi|\\bgalti\\b|\\bcancel\\b|\\bagar\\b|\\bjab\\b',
      ),
      sentence(
        /(?:पार्सल|ऑर्डर|सामान|पैकेट)[^।?!]{0,20}(?:मिल|आ|ले) (?:गया|चुका|गई|लिया)|(?<!(?:मैसेज|मेसेज|लिंक|ओटीपी|पैस[ेा]|पेमेंट|कैश|सैलरी|छुट्टी|टाइम|नंबर|कॉल|रिफंड)(?: \S+)? )(?:मिल|ले) (?:गया|चुका|लिया)(?: (?:था|है|मुझे|हमें|पार्सल|ऑर्डर)|(?<=(?:मुझे|हमें|कल|परसों|पहले).{0,16}))|डिलीवर हो (?:चुका|गया)|डिलीवरी हो (?:चुकी|गई)/,
        'क्या|नहीं|नही|अगर|जब',
      ),
      sentence(
        /(?:பார்சல்|ஆர்டர்|parcel|order)[^.?!]{0,16}(?:வந்து(?:டு|ரு|ட்)\S*|வந்திருச்சு|வந்தாச்சு|கிடைச்சி\S*|கிடைச்சுடு\S*|வாங்கிட்டே(?:ன்|னே)|வாங்கிட்டோ(?:ம்|மே)|வாங்கியாச்சு)/,
        'வந்த(?:ா|ால்)(?![\\p{L}\\p{M}])',
      ),
    ),
  ],
  ['relative', FOR_THEM],
  ['keep', KEEP],
  // "I paid nothing, so nothing to refund, right?"
  [
    'charges',
    /\b(?:i|we)(?: have|'ve)? (?:paid nothing|not paid (?:anything|any money)|didn'?t pay(?: anything)?|haven'?t paid(?: anything| yet)?)\b|\bnothing to refund\b|\bmaine (?:kuch|paise|paisa) (?:to |toh )?(?:nahi+n?|nhi) (?:diya|diye|di)\b|मैंने (?:तो )?(?:कुछ|पैसे|पैसा) (?:तो )?(?:नहीं|नही) (?:दिया|दिए)|நான் (?:எதுவும்|பணம்|காசு) (?:கட்டல|குடுக்கல|கொடுக்கல)\S*/iu,
  ],
  // Before `door_pay`: "I paid the delivery boy by gpay" is no question.
  [
    'paid',
    any(
      // "நான் ஏற்கனவே பணம் கட்டிவிட்டேன்", "already online-la pay panniten": done, and not "I will pay"
      /(?:பணம்|பணத்த|காசு|பேமெ?ண்ட்|பேமெ?ன்ட்|தொகை|ஆன்லைன்|ஏற்கனவே|ஜி ?பே|யுபிஐ)\S*[^.?!]{0,28}?(?:கட்டி|செலுத்தி|குடுத்து|கொடுத்து|(?:பே|பேமெ?ண்ட்) ?பண்ணி)(?:ட்டேன்|விட்டேன்|ட்டோம்|விட்டோம்|யாச்சு?(?![\p{L}\p{M}]))|(?:பணம்|காசு|பேமெ?ண்ட்)\S*[^.?!]{0,20}(?:குடுத்தாச்சு|கொடுத்தாச்சு|போட்டாச்சு)/u,
      /\b(?:pay(?:ment)?|panam|kaa?su|gpay|upi|amount)\b[^.?!]{0,20}?\b(?:pan+i|kat+i|anup+i|kuduthu|kodutthu)(?:t+en|yachu?|vit+en|t+om)\b/,
      // "Payment received or not?", "paid just now, did you get it?", "money got debited"
      /\b(?:payment|money|amount)\b[^.?!]{0,16}\b(?:rece?i?e?ved|reached|debited|credited)\b|\b(?:did|have) (?:you|u) (?:get|got|receive|received|recieved?) (?:my |the )?(?:payment|money)\b|\bpaid (?:just now|already|it|online|now|today|yesterday|by|via|through|on)\b|\bjust paid\b|(?<!n[o']?t (?:yet )?)\b(?:made|did|completed) (?:the |my )?(?:full |online |whole )?payment\b/,
      /\bpayment (?:to |toh )?(?:hu[ai]|aa?ya|mila|mil ga?ya|pahu\w*)\b|\bpais[ae](?: \w+){0,6} (?:de|bhej|transfer kar) (?:diye|diya|dia|chuk[aei])\b(?! ja)|\b(?:gpay|phone ?pe|google pay|paytm|upi|online)(?: \w+){0,3} (?:kar|kr) (?:di[ya]+|diye|chuk[aei])\b(?! ja)/,
      /पैस[ेा](?: \S+){0,5} (?:दे|भेज|कट|ट्रांसफर कर) (?:दिए|दिये|दिया|गए|चुक[ाीे])|(?:दे|कर|भेज) चुक[ाीे] (?:हूँ|हूं|हैं|है) (?:पैसे|पैसा|पेमेंट)|(?:फ़?ोन ?पे|गूगल ?पे|जी ?पे|यूपीआई|पेटीएम|ऑनलाइन)(?: \S+){0,3} कर (?:दिए|दिये|दिया|चुक[ाीे])/,
      /(?:பேமெண்ட்|payment|பணம்|காசு|gpay|ஜி ?பே|upi|யுபிஐ)(?! (?:ரெடி|தயார்|ready))[^.?!]{0,20}(?:பண்ணியாச்சு|கட்டியாச்சு|அனுப்பியாச்சு|கொடுத்துட்ட|குடுத்துட்ட|குடுத்தாச்சு|பண்ணிட்ட|கட்டிட்ட|அனுப்பிட்ட|வந்துச்சா|வந்ததா)\S*/,
      /\b(?:payment|transaction)\b[^.?!]{0,25}\b(?:screen ?shot|done|completed?|success\w*|ho ga?y[ai]|ho gy[ai]|kar di(?:ya)?|reflect\w*|deducted|failed)\b|\b(?:i|we)(?: have| already| 've)* paid\b(?! (?:the|him|cash))|\b(?:already|online) (?:already )?paid\b|\bpais[ae] (?:to |toh )?(?:bhej|kat|kt|de|transfer kar) (?:diye|ga?y[ae]|gy[ae]|diya|dia|chuk[ae])\b|\b(?:upi|online|gpay|phonepe|paytm)(?: \w+){0,2} (?:pay|payment)(?: \w+)? (?:kar|kr) (?:di[ya]+|di|chuk[aie])\b|\b(?:pay|payment) (?:kar|kr) (?:di[ya]+|di|chuk[aie])\b|\b(?:kar|kr) chuk[aie] (?:hu|hoon|hun|hai) (?:payment|pay)\b|\b(?:paid|gave|given|pay)\b[^.?!]{0,16}\badvance\b|\badvance\b[^.?!]{0,24}\b(?:paid|refund|back|wapas|diya|di|kudu\w*)\b/,
      // "gpay la anupiten already", "online la pay panniten"
      /\b(?:gpay|google pay|phone ?pe|paytm|upi|online|payment|panam|kaa?su|amount)\b(?! ready)(?: \w+){0,3} (?:anup+i(?:t+en|yachu)|pan+i(?:t+en|yachu)|kat+i(?:t+en|yachu)|kudut?h?u?t+en)\b/,
      // "Payment to ho chuka hai pehle hi", "gpay kiya tha maine", "online kiya tha"
      /\b(?:payment|pay) (?:to |toh )?(?:pe?hle (?:hi |se )?)?(?:ho|kar) chuk[aei]\b|\b(?:gpay|google pay|phone ?pe|paytm|upi|online|payment)(?: se| to| toh| maine)* (?:kiya|ki|kr diya|kar diya) (?:tha|thi|hai)\b(?! (?:kya|ya))|(?:ऑनलाइन|गूगल ?पे|फ़?ोन ?पे|पेटीएम|पेमेंट)(?: से| तो| मैंने)* (?:किया|की|कर दिया) (?:था|थी|है)(?! क्या)/,
      /(?:पेमेंट|भुगतान)[^।?!]{0,30}(?:हो गय?ा|कर दिया|हो चुका|कर चुक[ाी]|स्क्रीनशॉट)|पैसे (?:दे दिए|कट गए|भेज दिए)|एडवांस[^।?!]{0,20}(?:दिया|वापस|का क्या)/,
      /(?:பேமெண்ட்|பணம்|காசு)[^.?!]{0,15}(?:பண்ணிட்ட|கட்டிட்ட|அனுப்பிட்ட|போயிடுச்சு|ஆயிடுச்சு)\S*|(?:கட்டின |குடுத்த |கொடுத்த )?அட்வான்ஸ்\S*/,
    ),
  ],
  ['door_pay', DOOR_PAY],
  [
    'price',
    any(
      /\b(?:can|could|will) (?:you|u) (?:please )?(?:reduce|lower|decrease|bring down)\b[^.?!]{0,24}/,
      /\b\d{2,5} (?:ka|ki|rs ka) (?:order|parcel|sa+ma+n) (?:th?a|kiya|tha)\b|\b(?:amount|price|bill|total|rate|cod)\b[^.?!]{0,20}\b(?:wrong|incorrect|galat|zyada|jyada|too much|too high|different|not (?:correct|right|matching))\b|\b(?:i|we) ordered (?:it )?(?:for|at) (?:rs\.? ?|₹ ?)?\d+\b(?!.{0,4}(?:pm|am))|\b\d+ (?:rs\.? |rupa?ye? |rupees? )?(?:zyada|jyada|extra|more)\b|\b(?:extra|more) (?:rs\.? ?|₹ ?)?\d+\b/,
      /\bwhy (?:is it |is this )?(?:rs\.? ?|₹ ?)?\d{3,5}\b|\b(?:website|site|app|online)\b[^.?!]{0,16}\b(?:said|says|shows?|showed|was|dikha\w*|me|mein)\b[^.?!]{0,10}(?<!\d)\d{3,5}\b|\b\d{3,5} (?:kyu?n?|kyon) /,
      /\b(?:zyada|jyada) (?:paisa|paise|le ra?h\w*|lag ra?h\w*|lg rh\w*|maang\w*)\b|\bpaisa? (?:zyada|jyada)\b|\bitna (?:to |toh )?(?:nahi+n?|nhi) th?a\b/,
      /(?:अमाउंट|पैसे|रकम|कीमत|दाम|बिल)[^।?!]{0,14}(?:ज़्यादा|ज्यादा|गलत|ग़लत)|(?:ज़्यादा|ज्यादा) पैसे|इतना (?:तो )?नहीं था/,
      /(?:அமௌண்ட்|விலை|பணம்|தொகை|காசு)[^.?!]{0,14}(?:தப்பு|தவறு|அதிகம்|அதிகமா|ஜாஸ்தி|கூடுதல்)/,
    ),
  ],
  ['product', REFUND_IF_BROKEN],
  ['return_cost', RETURN_COST],
  ['charges', CHARGES],
  // Only after a payment switch or with a payment in the sentence: see rules.ts. "Send me the link" is a request.
  [
    'link',
    /\b(?:when|where|how|which|will|does|do)\b[^.?!]{0,30}\blink\b|\blink\b[^.?!]{0,16}\b(?:come|be sent|sms|whatsapp)\b[^.!]*[?？]|\b(?:link|whats ?app|sms|e?mail|(?<!\b(?:ka|ki|his|rider|driver|boy|guy|man) (?:phone |mobile )?)number)(?: \w+){0,4} (?:aa?ye?g[ai]|aaeg[ai]|aat[aie]|mileg[ai])\b|लिंक(?: \S+){0,4} (?:आएगा|आयेगा|मिलेगा|आता)|(?:லிங்க்|link)(?: \S+){0,3} (?:எப்ப|எப்போ|எங்க|வரும்|வருமா|வரல|அனுப்புவீங்க)\S*|\blink (?:kb|kab|kaha+n?|kidhar|kitn[ie] der|kis (?:number|no)|enga|abhi tak|(?:has |did )?not|has ?n[o']?t|did ?n[o']?t|nahi+n?|nhi|eppo|epo|innum|varala)\b|\b(?:did ?n[o']?t|not|no) (?:get|got|receive|received|see)(?: \w+){0,2} link\b|लिंक (?:कब|अभी तक|नहीं|नही|कहाँ)|लिंक (?:कहां|किधर|कितनी देर|किस नंबर)|லிங்க் (?:எப்போ|எப்ப|எங்க|இன்னும்|வரல)/iu,
  ],
  [
    'receiver',
    any(
      /\b(?:leave|give|hand|drop|deliver|keep)(?: \w+){0,4} (?:with|to|at|near)(?: \w+){0,2} (?:security|watch ?man|guard|neighbou?r\w*|reception|gate|caretaker|maid)\b|\b(?:neighbou?r|security|watch ?man|guard|maid|caretaker)(?: \w+){0,3} (?:collect|take|receive|accept|pay)s?\b|\b(?:can|could|will|ok|okay|fine|possible)(?: \w+){0,3} (?:someone else|somebody else|anyone|my \w+)(?: \w+){0,2} (?:collect|take|receive|accept)s?\b|\b(?:give|hand) (?:it )?to (?:my |our )?(?:neighbou?r|sister|brother|mother|father|wife|husband|son|daughter)\w*\b/,
      /\b(?:security|watch ?man|guard|pad+osi|neighbou?r|gate)(?: \w+){0,2} (?:de|chh?od|rakh)(?:na|o|do|de| do| dena| dijiye| sakte)?\b|\b(?:mummy|mumm[yi]|papa|bhai|behen|didi|biwi|wife|pati|beta|koi aur|ghar wale)(?: \w+){0,2} (?:le (?:lega|legi|lenge|lengi|sakt\w*)|de (?:dega|degi|denge|dengi))\b/,
      /(?:पड़ोसी|पड़ोस|सिक्योरिटी|गार्ड|वॉचमैन|चौकीदार|गेट)(?: \S+){0,3} (?:दे|छोड़|रख)\S*|(?:मम्मी|पापा|भाई|दीदी|पत्नी|पति|बेटा|बेटी|कोई और|वही)(?: \S+){0,2} (?:ले )?(?:लेगा|लेगी|लेंगे|लेंगी|ले सकत\S*)|\S+ (?:भी )?ले सकत[ीेा] (?:है|हैं) (?:ना|न|क्या)/,
      /(?:பக்கத்து வீட்\S*|செக்யூரிட்டி\S*|வாட்ச்மேன்\S*)(?: \S+){0,2} (?:குடு|கொடு|விட்டு)\S*|(?:அம்மா|அப்பா|கணவர்|மனைவி|தம்பி|அண்ணன்|யாராவது|வேற யாரும்)(?: \S+){0,2} (?:வாங்கிப்பா|வாங்கிக்கு|வாங்கிக்கலாம|வாங்கலாம)\S*/,
    ),
  ],
  [
    'rider',
    any(
      /\b(?:number|contact|no) of (?:the |your |my )?(?:(?:delivery|courier) )?(?:boy|guy|man|rider|person|driver|agent)\b|\b(?:delivery|courier) (?:boy|guy|man|person|agent|partner|wale|wala|bhaiya)(?:'?s)?(?: (?:ka|ki|oda))?(?: (?:contact|phone|mobile))? (?:number|no|num|contact|nambar)\b|\b(?:his|rider'?s?|driver'?s?) (?:contact |phone |mobile )?(?:number|no|num|contact)\b|\blive location\b|\b(?:ladke|boy|wale|rider|bhaiya) (?:ka|ki) (?:phone |mobile )?(?:number|no|num|nambar)\b|\bwhat(?:'s| is) (?:his|the rider'?s?) name\b|\bwho will (?:come|deliver)\b|\bwill (?:he|they|someone|somebody|the (?:\w+ ){0,2}(?:boy|guy|man|person|rider|courier)) (?:call|ring|phone)\b/,
      /(?:डिलीवरी|कूरियर) (?:बॉय|वाले|वाला|पार्टनर)(?: (?:का|की))?(?: फ़?ोन)? (?:नंबर|नम्बर)|(?:लड़के|लड़के|बॉय|वाले) का (?:फ़?ोन )?(?:नंबर|नम्बर|नं)(?: (?:दे ?)?(?:दो|दीजिए|बता\S*))?|(?:नंबर|नम्बर) (?:तो )?(?:दे ?)?(?:दो|दीजिए) (?:लड़के|लड़के|बॉय|वाले) का|लाइव लोकेशन/,
      /(?:டெலிவரி )?(?:பாய்|பையன்|மேன்|ஊழியர்)\S*(?: \S+)? (?:நம்பர்|எண்|நம்பரை)|லைவ் லொகேஷன்/,
    ),
  ],
  [
    'pickup',
    any(
      /\b(?:collect|pick(?: \w+)? up|pickup|take)(?: \w+){0,4} (?:from|at)(?: (?:your|ur|the|nearest|a))?(?: \w+)? (?:office|hub|cent(?:re|er)|warehouse|branch|godown)\b|\bself[- ]?pick ?up\b/,
      /\b(?:office|hub|cent(?:re|er)|branch|godown)(?: \w+){0,2} (?:se|aa ?(?:ke|kar)|jaa?(?: ?ke|kar))(?: \w+){0,3} (?:le|utha)\w*|\bkhud (?:aa ?(?:ke|kar)|jaa? ?(?:ke|kar))\b[^.?!]{0,16}\ble\b/,
      /(?:ऑफिस|सेंटर|हब|ब्रांच) (?:से|आकर)(?: \S+){0,3} (?:ले|उठा)\S*|(?:खुद|ख़ुद) (?:आकर|आ ?के|जाकर)/,
      /(?:ஆபீஸ்|ஆஃபீஸ்|சென்டர்|ஹப்|பிராஞ்ச்)\S*(?: \S+){0,3} (?:வாங்கிக்க|எடுத்துக்க|கலெக்ட்)\S*/,
      /\bnaane vandhu (?:va+ng|edu)\w*|\b(?:office|hub|branch|godown) (?:enga|engae?|yenga)\b/,
      PICKED_UP,
    ),
  ],
  [
    'limits',
    any(
      /\bwhy (?:only|just) (?:3|three|\d) days?\b|\bwhy (?:not|no)(?: delivery)? (?:on )?sundays?\b|\b(?:which|what) (?:days?|dates?|slots?) (?:are|is|do you|can)\b|\bhold (?:it|the (?:order|parcel)|my (?:order|parcel))\b(?! for (?:now|a (?:sec|min|bit|moment)))|\bkeep (?:it|the parcel|my (?:order|parcel)) (?:till|until|for (?:a|some|few|\d)|with you)\b|\b(?:how long|till when|until when) (?:can|will) (?:you|u) (?:hold|keep)\b/,
      /\b(?:sunday|itwar|ravivar)(?: \w+){0,2} ky(?:u|un|on|o)\b|\b(?:sirf|bas) (?:3|teen) din\b|\b(?:kaun ?se|konse|kis kis) din\b|\brok (?:ke|kar) rakh\w*|\bhold (?:pe|par|me|mein|kar\w*)\b/,
      /(?:संडे|रविवार|इतवार)(?: को)? क्यों|(?:सिर्फ़?|बस) (?:3|तीन) दिन|कौन ?से दिन|किस किस दिन|रोक ?(?:कर|के) रख/,
      /ஏன் (?:3|மூணு|மூன்று) நாள்|(?:ஞாயிறு|ஞாயிற்றுக்கிழமை|3 நாள்|மூணு நாள்) (?:ஏன்|மட்டும்)|எந்த நாள்\S* (?:வர முடியும்|கிடைக்கும்|இருக்கு)/,
    ),
  ],
  [
    'why',
    any(
      /\bwhy(?: \w+)? (?:was|is|did|were|has|have|could|not|didnt|wasnt|didn'?t|wasn'?t|couldn'?t)\b[^.]{0,45}\b(?:deliver\w*|come|came|attempt\w*|fail\w*|parcel|order|happen\w*|reach\w*)\b|\bwhat (?:happened|went wrong|(?:is|was)(?: the)? (?:problem|issue|matter|wrong|reason))\b|\bwhy not delivered\b|\bwhy (?:do|are|should) (?:you|u|ya|i) (?:need|want|ask\w*|send|give)\b[^.?!]{0,20}\b(?:address|location)\b|\b(?:address|pata) (?:phir se |dobara |fir se )?(?:kyu|kyun|kyon) (?:chahiye|mang\w*|pu?u?ch\w*)\b/,
      /\bky(?:u|un|on|o)(?: \w+)? (?:nahi+n?|nhi)\b[^.?!]{0,10}\b(?:hu[ia]|aa?y[aei]|diya|mila|ho|ki|de|paa?y\w*)\b|\b(?:delivery|order|parcel)(?: \w+){0,2} ky(?:u|un|on|o)\b|\bkya (?:hua|problem|dikkat|issue|gadbad)\b/,
      /\b(?:address|pat[ae]|pin ?code|mugavari)\b[^.?!]{0,12}\b(?:kya|enna) (?:galat|wrong|kami|problem|dikkat|thappu|kora?i|kurai)\b|\b(?:kya|enna) (?:galat|wrong|kami|thappu) (?:hai |h |irukku )?(?:\w+ )?(?:address|pat[ae]|us ?me|isme|mugavari)\b/,
      /(?:पत[ेा]|एड्रेस|पिन ?कोड)[^।?!]{0,30}क्या (?:गलत|ग़लत|कमी)|क्या (?:गलत|ग़लत|कमी) है(?: (?:पते|एड्रेस|इसमें|उसमें|इस|उस))|(?:முகவரி|அட்ரஸ்)\S*(?: \S+)? என்ன (?:குறை|தப்பு|தவறு|பிரச்ச)\S*|என்ன (?:குறை|தப்பு|தவறு)\S* (?:முகவரி|அட்ரஸ்)\S*/,
      /क्यों (?:नहीं|नही) (?:हुई|हुआ|हो|आए|आया|आई|दी|मिला|कर)|क्या (?:हुआ|दिक्कत|परेशानी|प्रॉब्लम|गड़बड़|समस्या)/,
      /ஏன் (?:டெலிவரி|வரல|வரவில்லை|கொண்டு)|என்ன (?:பிரச்சனை|பிரச்சினை|ஆச்சு)|\byen (?:delivery|varala)\b/,
    ),
  ],
  // "Is it fraud? How did you get my number?": the answer to the second question covers the first.
  [
    'who',
    any(
      /\b(?:from )?where (?:did )?(?:you|u) (?:get|got) my (?:number|no|contact)\b|\bhow (?:did |do )?(?:you|u) (?:get|got|have) my (?:number|no|num|contact)\b|\bwho gave (?:you |u )?my (?:number|no|contact)\b/,
      /\bmera (?:number|no|nambar) (?:aapko |tumko |tumhe |apko )?(?:kaha|kahan|kaise|kisne)\b|मेरा (?:नंबर|नम्बर) (?:आपको |तुमको )?(?:कहाँ|कहां|कैसे|किसने)|என் (?:நம்பர்|எண்) (?:உங்களுக்கு )?(?:எப்படி|யார்)/,
    ),
  ],
  // A doubt, not an insult: "is this a scam?", "fraud to nahi", "OTP nahi dunga".
  [
    'safe',
    any(
      DOUBT,
      /\bis (?:this|it) (?:a )?(?:fraud|scam|fake)\b/,
      /\b(?:link|payment|online|upi)\b[^.?!]{0,20}\b(?:safe|secure|genuine|asli|surakshit)\b|\b(?:safe|secure)\b[^.?!]{0,15}\b(?:link|online|pay)|(?:लिंक|ऑनलाइन|पेमेंट)[^।?!]{0,15}(?:सेफ|सुरक्षित|असली)|(?:லிங்க்|ஆன்லைன்)[^.?!]{0,15}(?:சேஃப்|பாதுகாப்ப)/iu,
      // "So many scams these days", "my uncle lost money to a scam": about the world, not about us.
      /\b(?:aa?j ?kal|nowadays|these days|(?:so|too) many|lots? of|bahut|bohot|itne|itna|dar|afraid|scared|worried|some|an?)\b[^.?!]{0,24}\b(?:scam|fraud|frod|dhokh?a)s?\b(?! (?:company|log|ho\b(?! ra?h)))|\b(?:scam|fraud|frod|dhokh?a)s?\b[^.?!]{0,20}\b(?:aa?j ?kal|these days|nowadays|ho ra?he|chal ra?he|se dar|calls?|aat[ei])\b|\bdhokh?a (?:to|toh|kya|na)\b|\b(?:this|it|ye|yeh|sab)(?: is|'?s)? (?:a |all |sab )?(?:scam|fraud|fake)\b/,
      // "Are you really from the courier?", "sach me courier se ho?"
      /\b(?:really|actually) (?:from |with )?(?:the |a )?(?:courier|dell?h?ivery|delivery|company)\b|\b(?:sach(?:i|chi)? ?(?:me|mein|mai)|asli|sahi me)\b[^.?!]{0,20}\b(?:courier|dell?h?ivery|delivery|company|aap)\b(?: (?:se|wale|log|ka))? ?(?:ho|h|hai|hain|ka|ke|ki|na)\b/,
      /(?:सच में|सही में|सचमुच|वाकई)[^।?!]{0,20}(?:कूरियर|कंपनी|डिलीवरी)|धोखा|(?:ऐसे|फर्जी|नकली) (?:मैसेज|कॉल)|(?:நிஜமா|உண்மையா)\S*[^.?!]{0,12}(?:கூரியர்|கம்பெனி)\S*|மோசடி|ஏமா(?:த்து|ற்று)(?:றாங்க|றீங்களா|வாங்க)\S*/,
      /\b(?:is|are|r) (?:this|it|that|you|u)(?: \w+){0,2} (?:a )?(?:scam|spam|fraud|fake|real|genuine|legit|safe)\b|\b(?:looks?|seems?|sounds?|feels?) like (?:a )?(?:scam|fraud|fake)\b|\bi (?:think|feel|guess) (?:this|it) is (?:a )?(?:scam|fraud|fake)\b|\b(?:scam|fraud|fake)\b.*[?？]|[?？].*\b(?:scam|fraud|fake)\b|\b(?:will not|won'?t|not|never)(?: \w+){0,3} otp\b|\botp(?: \w+){0,2} (?:nahi+n?|nhi)(?: \w+)?\b|\botp\b|\bhow (?:do|can|will|would) i (?:know|trust|believe)\b|\b(?:can|should|why should) i trust\b|\b(?:will not|won'?t|not going to|never|not)\b[^.?!]{0,16}\bclick(?:ing)?\b(?: \w+){0,3}|\bwhat (?:fraud|scam) (?:people|companies|calls?) do\b|\bclick (?:nahi+n?|nhi) (?:kar|kr)(?!\w* pa)|क्लिक (?:नहीं|नही) कर(?!\S* पा)|கிளிக் (?:பண்ண|செய்ய) ?மாட்ட/,
      /\b(?:scam|spam|fraud|fake|genuine|asli|nakli|farzi)\b(?: \w+){0,2} (?:kya|na|to (?:nahi+n?|nhi)|lag(?:ta| raha| rha)|ya (?:asli|nakli|fake))\b|\bkya\b.{0,20}\b(?:scam|fraud|fake|asli|nakli|farzi)\b|\b(?:trust|bharosa|vishwas) kaise\b|\bidhu (?:fraud|fake|scam) ?a+h?\b|\bsafe (?:to )?(?:hai|h|hain|rahega)(?: \w+)? ?(?:kya|na|\?)|\bsafe ?a+h?\?/,
      /(?:फ्रॉड|फ्राड|फ्राॅड|फर्जी|फ़र्ज़ी|नकली|असली|धोखा).{0,24}(?:क्या|तो (?:नहीं|नही)|है ?[?？])|क्या.{0,20}(?:फ्रॉड|फर्जी|फ़र्ज़ी|नकली|असली)|ओटीपी|(?:सुरक्षित|सेफ) (?:तो )?है ?(?:क्या|ना|न)?(?:[?？]|$)|भरोसा (?:कैसे|कर सक)/,
      /(?:மோசடி|போலி|ஏமாத்து|ஏமாற்று).{0,12}(?:யா|ஆ|தானா)|உண்மையா|நம்ப(?:லாமா| முடியுமா)|ஓடிபி|பாதுகாப்பா(?:னதா)?(?:[?？]|$)|சேஃ?பா(?:[?？]|$)/,
    ),
  ],
  // "Nobody came", "koi call nahi aaya", "I was at home".
  [
    'not_attempted',
    any(
      /\b(?:nobody|no ?one|no ?body|none|courier|delivery (?:boy|guy|man|person|agent)|he|they|you|u)(?: \w+){0,3} (?:never|did ?n[o']?t|didnt|has ?n[o']?t|have ?n[o']?t|not) (?:even )?(?:come|came|call(?:ed)?|ring|rang|visit(?:ed)?|show(?:ed)? up|turn(?:ed)? up)\b|\b(?:nobody|no ?one|no ?body) (?:came|called|visited|rang|turned up|showed up|has come|contacted)\b|\bno (?:call|attempt|delivery)(?: was)? (?:received|came|made|done|attempted)\b|\b(?:did ?n[o']?t|didnt|never) (?:get|got|receive|received) (?:any |a )?(?:call|phone call|missed call)\b|\b(?:fake|false|wrong) (?:attempt|update|remark|status)\b|\bmy phone was (?:always )?on\b|\bi was home\b|\bi was (?:at )?(?:my )?home\b|\bwhy (?:did ?n[o']?t|didnt|did (?:nobody|no ?one)) (?:(?:you|u|he|they|anyone|anybody|someone) )?(?:call|ring|phone|knock)\b/,
      /\b(?:koi|kisi ne|delivery (?:wala|boy|wale)|courier (?:wala|boy)|wo|woh)(?: \w+){0,2} (?:nahi+n?|nhi|nai|ni) (?:aa?y[ae]|kiya|kiye|kari)\b|\b(?:call|phone|fone) (?:bhi |tak )?(?:nahi+n?|nhi|nai|ni) (?:aa?y[aei]|kiya|kiye|kari)\b|\b(?:call|phone)(?: \w+){0,3} (?:nahi+n?|nhi|nai) (?:aa?y[aei]|kiya)\b|\bphone (?:to |toh |pura din |poora din )?(?:on|chalu) th[ai]\b|\bghanti\b[^.]{0,12}\bnahi+n?\b|\bnaan veetla\w* (?:dh?an |thaan )?irundh?en\b|\b(?:oru )?(?:call|phone) kooda (?:varala|pannala)\b|\baa?ya hi (?:nahi+n?|nhi)\b|\b(?:galat|jhootha|fake) (?:update|status|remark)\b|\b(?:main?|mein|hum) (?:to |toh )?ghar (?:pe|par) (?:hi )?th[aei]\b|\byaa?rum(?:e)? (?:varala|varla|varale|(?:call|phone) pannala)\b|\bnaan veetla ?(?:dh?an|thaan)? irundh?en\b|\bdelivery (?:boy|man) varala\b/,
      /(?:कोई|किसी ने|लड़के ने|डिलीवरी (?:बॉय|वाला)|कूरियर वाला)(?: भी)?(?: \S+){0,2} (?:नहीं|नही) (?:आया|आई|किया|की)|(?:कॉल|फ़ोन|फोन) (?:भी |तक )?(?:नहीं|नही) (?:आया|आई|किया)|फ़?ोन तो (?:चालू|ऑन) था|(?:पूरा|सारा) दिन घर|आया ही (?:नहीं|नही)|(?:मैं|हम) (?:तो )?घर (?:पर|पे) (?:ही )?(?:था|थी|थे)/,
      /(?:யாரும(?:்|ே)|டெலிவரி பாய்)(?: வீட்டுக்கு| இங்க| இங்கே)? (?:வரல|வரலை|வரவில்லை|வரவே இல்ல)|யாரும் (?:கால்|போன்|ஃபோன்) (?:பண்ணல|பண்ணலை|செய்யவில்லை)|நான் வீட்ல\s?(?:தான் )?இருந்தேன்/,
    ),
  ],
  [
    'who',
    any(
      /\bwho(?:'?s| is| are| r)? (?:this|dis|you|u|it|speaking|calling|messaging|texting|there)\b|\bare (?:you|u) a (?:bot|robot|machine|real person|human)\b|\b(?:with )?wh?om (?:am )?i(?: am)? (?:speaking|talking|chatting)\b|\bis (?:this|it) (?:from|really) \w+\s*[?？]|\b(?:from )?where (?:did )?(?:you|u) (?:get|got) my (?:number|no|contact)\b|\bhow did (?:you|u) get my\b|\b(?:bot|robot|machine|ai|human)\s*[?？]|\bare (?:you|u) (?:real|human|ai)\b|\b(?:ur|your) (?:good )?name\b|\bwho (?:sent|gave)\b|\bwhich (?:company|courier)\b/,
      /\b(?:aap|ap|tum|tu|ye|yeh|yah)(?: log)? k(?:au|o)n\b|\bk(?:au|o)n (?:hai|ho|h|hain|bol|baat|sa courier|si company)\b|\baap(?:ka|ki)? (?:naam|nam|name)\b|\b(?:bot|robot|machine|ladk[ai]|insaan|computer) (?:ho|hai|h|hain)\b|\bmera number (?:kaha|kahan|kaise|kisne)\b|\byaa?ru idhu\b|\bkahan? se (?:bol|baat|ho|hai)\b|\b(?:kis|k(?:au|o)n ?si) company\b|\bkiska number\b|\byaa?ru? pesura\w*\b|\byaa?ru? (?:neenga|idhu|pesura)\b|\bneenga yaa?ru?\b/,
      /कौन (?:है|हो|हैं|बोल|सी कंपनी)|किस कंपनी|(?:किसका|कहाँ का|कहां का) (?:नंबर|नम्बर)|(?:कहा|कहाँ|कहां) से (?:बोल|बात)|(?:रोबोट|मशीन|बॉट|इंसान) (?:हो|हैं|है)|आपका नाम|मेरा नंबर (?:कहाँ|कहां|कैसे|किसने)|आप कौन|कहाँ से (?:बोल|बात)/,
      /யார(?:்|ு) (?:நீங்க|நீங்கள்|இது|பேசுற|பேசுவது)|(?:நீங்க|நீங்கள்|இது) யார(?:்|ு)/,
      /(?:ரோபோ|மெஷின்|பாட்)\S* ?[?？]|(?:உங்க|உங்கள்) பேர்|என் நம்பர் (?:எப்படி|யார்)/,
      alone('kaun|kon|कौन|कोन|யார்|யாரு'),
    ),
  ],
  [
    'order',
    any(
      /\b(?:which|what|wich) (?:order|parcel|package|item|product)\b|\bwhat(?:'s| is| was) (?:in|inside) (?:it|this|that|the (?:parcel|order|box|package))\b|\bwhat (?:did|have) i order|\bwhat(?:'s| was| is) (?:the |my )?(?:item|order|product)\b|\bmy order\s*[?？]|\bwhat is this (?:regarding|about|for)\b/,
      /\bwhat is this (?:order|parcel)\b|\bi (?:do ?n[o']?t|dont|can'?t) remember (?:(?:this|the|my|which|what|any) )*(?:order|ordering|parcel)\w*\b/,
      /\b(?:order|parcel) (?:kons[ai]|kaun ?s[ai])\b|\b(?:kons[ai]|kaunsa|kaun ?s[ai]|kya) (?:order|parcel|package|item|product|sa+ma+n|cheez|chiz)\b|\b(?:order|parcel|sa+ma+n|is ?me) (?:me |mein )?kya\b|\bkya hai is ?me\b|\b(?:kis site|kahan? se) (?:se )?(?:order|aa?ya)\b|\bkya (?:mang[wv]?a+ya|order kiya) (?:tha|hai|h)\b|\bkis cheez\b|\b(?:enna|endha) (?:order|parcel|porul)\b|\b(?:parcel|order) ?la enna\b/,
      /कौन ?स[ाी] (?:ऑर्डर|पार्सल|सामान)|क्या (?:ऑर्डर|सामान|मंगवाया|मंगाया|पार्सल)|(?:ऑर्डर|पार्सल|इसमें|इस में) (?:में )?क्या/,
      /என்ன (?:ஆர்டர்|பார்சல்|பொருள்)|எந்த (?:ஆர்டர்|பார்சல்)|(?:பார்சல்|ஆர்டர்)(?:ல| உள்ள| உள்ளே) என்ன/,
      WHO_ORDERED,
      // "My son ordered it, I don't know much": what the parcel is, and what it costs.
      /\bmy (?:son|daughter|wife|husband|brother|sister|father|mother|dad|mom|friend|roommate)(?: \w+){0,2} (?:ordered|placed)\b|\bmer[aeiy]+ (?:bete|beti|pati|patni|biwi|wife|husband|bhai|behen|papa|mummy) ne\b[^.?!]{0,14}(?:order|mang)|\ben (?:paiyan|ponnu|husband|wife|magan|magal)\b[^.?!]{0,14}order/,
      /मेर[ेी] (?:बेटे|बेटी|पति|पत्नी|भाई|बहन|पापा|मम्मी) ने[^।?!]{0,14}(?:ऑर्डर|म[ंँ]ग)|என் (?:மகன்|மகள்|மனைவி|கணவர்|பையன்|பொண்ணு|தம்பி|அண்ணன்)[^.?!]{0,16}ஆர்டர்/,
    ),
  ],
  // A pin on a map: we cannot read it, so we ask for the address in words. "Send me the live location" asks where the parcel is.
  [
    'location',
    any(
      /\bmaps\.app\b|\bgoo\.gl\b|google\.\w+\/maps|\b(?:i|we|main|mai|hum|naan)\b[^.?!]{0,16}\b(?:share|send|bhej|anupp)\w*(?: \w+){0,3} location\b|\b(?:sharing|sending) (?:my |the |you )*location\b|\b(?:current |live |my )?location (?:share|bhej|send|anupp)\w* ?(?:kar|kr|raha|rahi|deta|deti|du|dunga|dungi|karu|karta|karti|pann|hu|kya|ren)/,
      /लोकेशन (?:भेज|शेयर|सेंड)\S* ?(?:कर|रहा|रही|दूँ|दूं|देता|देती|हूँ|क्या)|லொகேஷன் (?:அனுப்பு|ஷேர்|அனுப்ப)/,
    ),
  ],
  // "How much" about this order, not "how much is petrol today".
  ['change', CHANGE],
  [
    'amount',
    any(
      // "Haan, 799 ready rakhunga", "I will keep 799 ready"
      /(?:rs\.? ?|₹ ?)?(?<![\d:/])\d{2,5}(?![\d:/])(?: (?:rs|rupees|rupaye|cash))? (?:ready|taiya+r) (?:rakh\w*|hai|h|rahega|rahenge)\b|\b(?:i (?:will|'ll) |will )?keep (?:rs\.? ?|₹ ?)?\d{2,5}(?: (?:rs|rupees|cash))? ready\b|(?<!\d)\d{2,5}(?: रुपये)? (?:तैयार|रेडी) (?:रख\S*|है|रहेंगे)/,
      new RegExp(CASH_OR_ONLINE.source),
      // "799 only na?", "799 hi dena hai na?", "799 தானே?"
      /(?:rs\.? ?|₹ ?)?(?<![\d:/])\d{2,6}(?![\d:/])(?: (?:rs|rupees|rupaye|rupay|रुपये|रुपए|ரூபாய்))? (?:only|hi|ही|மட்டும்|மட்டுமே)(?: (?:dena|pay|lagega|देना|लगेगा|hai|h|है|hoga|होगा|கொடுக்கணும்))* (?:na|right|correct|kya|ना|न|क्या|தானே?)(?=\W*$)|(?<![\d:/])\d{3,5}(?: (?:rs|rupees|rupaye|रुपये))?,? (?:right|correct|na|ना)(?=\s*[?？])|(?<![\d:/])\d{2,6} (?:ரூபாய் )?தானே?(?: கொடுக்கணும்)?(?=\s*[?？])/,
      /\b(?:amount|price|total|bill|cost|cod|paisa|paise)(?: (?:is|to|toh|bhi|still|also|the))* (?:same|wahi|utna hi)\b(?: (?:hai|h|na))*|\b(?:is it |it'?s )?(?:still )?(?:the )?same (?:amount|price|total|cost)\b|(?:अमाउंट|पैसे|दाम|कीमत) (?:तो |भी )?(?:वही|उतने ही|सेम)(?: (?:है|हैं|ना|न))*|(?:அமௌண்ட்|விலை|பணம்|காசு) (?:அதே(?: தானே?| தான்)?|அதேதானே?)/,
      /\b(?:i |we )?(?:do ?n[o']?t|dont|do not) (?:have|hav|need) to pay\b(?: (?:anything|any \w+|now|extra))*/,
      /\bdo (?:i|we) (?:need|have) to (?:pay|give)(?: it)?(?: in| by)? cash\b|\bcash (?:hi )?(?:dena|lagega|rakhna) (?:hai|h|hoga|padega|kya)\b(?=.*[?？])|(?:कैश|नकद) (?:ही )?(?:देना|रखना) (?:है|होगा|पड़ेगा)(?=.*[?？])|(?:கேஷ்|காசு)\S* (?:தானே? )?(?:கொடுக்கணும்(?=\s*[?？])|தான் கொடுக்கணுமா|கொடுக்கணுமா|குடுக்கணுமா|தரணுமா)/,
      /\bhow much\b(?= ?(?:$|[?.!,]|is it|is this|is that|was it|(?:do|should|will|must|shall) (?:i|we)\b|i (?:have|need|should|must)|to pay|to give|to keep|money|cash|amount|(?:is|for) (?:the |my )?(?:cod|amount|bill|total|order|parcel|payment|price|cost|balance|due|it|this)))|\bwh?at (?:is )?(?:the )?(?:total|amount|amt|cod)\b|\b(?:cod )?(?:amount|amt|money|cash)\b[^.?!]{0,12}\b(?:payable|to pay|to be paid|due|required|needed)\b|\bhow much (?:is )?(?:payable|due)\b|\bhow much (?:rs|rupees|cash|exactly|total|i|do|for)\b|\b(?:exact|total|cod) (?:amount|amt)\b|\bwhat(?:'s| is) (?:the )?(?:amount|price|cost|total|bill|cod)\b/,
      /\b(?:amount|price|total|bill|cod|payment|paisa|paise|pese|rupa?ye|rupees?|kaa?su)(?: \w+)? (?:kitn[aei]|kya hai|how much|evlo|evvalavu|evalo|batao)\b|\bkitn[aei] (?:ka|ke|ki) (?:parcel|order|sa+ma+n|hai|h|tha)\b|\bkitn[aei] (?:lag|lg|cash|ready|rakh)\w*|\b(?:amount|amt) (?:batao|btao|bata|bolo|sollunga)\b|\bkitn[aei] (?:(?:paisa|paise|pese|rupa?ye|rupya|rupees?|rs|amount|cash)(?! (?:mil|kama))|ka (?:hai|h|pada|hua)|dena|dene|hua|lage(?:ga|nge)|bharna|pay|hai|h)\b|\b(?:evlo|evvalavu|evalavu|evalo)\b(?! (?:neram|naal|naalu|time|dhooram|days?))/,
      /कितन[ाेी] (?:का|के|की) (?:था|थे|पार्सल|ऑर्डर|सामान|है)|कितन[ाेी] (?:अमाउंट|कैश|चाहिए|रख)|अमाउंट (?:बता|क्या)|(?:कुल|टोटल) कितन|कितन[ाेी] (?:पैस|रुप|पेमेंट|देन|लग|का है|हुआ|है)|(?:अमाउंट|पैसे|रकम|बिल|टोटल) कित/,
      /(?:எவ்வளவு|எவ்ளோ)(?! (?:நாள்|நேரம்|தூரம்|சீக்கிரம்))/,
      alone('(?:cod )?(?:amount|amt)|price|total|cod|kitn[ae]|अमाउंट|कितना|कितने|எவ்வளவு'),
    ),
  ],
  // Before `status`: "when will the new one come?"
  ['product', RETURN_RULES],
  // "The box was torn, send another one": we deliver this one, and a new one is for the seller to give.
  [
    'product',
    any(
      /\b(?:torn|damaged|broken|opened|leaking)\b[^?!]{0,40}\b(?:send|give|want|need) (?:me )?(?:another|a new|a fresh|a replacement|a different)\b(?: \w+)?/,
      /\b(?:phat|fat|toot|tut|kharab|damage)\w*\b[^?!]{0,40}\b(?:dus[r]?a|doosra|naya) (?:bhej|de|chahiye)\w*(?: (?:do|dijiye))?/,
      /(?:फट|टूट|खराब|ख़राब|डैमेज)[^?!।]{0,40}(?:दूसरा|दुसरा|नया) (?:भेज|दे|चाहिए)\S*(?: (?:दो|दीजिए))?/,
      /(?:கிழிஞ்|உடைஞ்|டேமேஜ்|கிழிந்|உடைந்)[^?!]{0,40}(?:வேற|புதுசு?|புதிய)\S*(?: ஒண்ணு)? (?:அனுப்பு|குடு|கொடு)\S*/,
    ),
  ],
  [
    'product',
    any(
      /\bopen (?:the |my |this )?(?:box|parcel|package|order|it)\b|\bopen and (?:check|see)\b|\bopen[- ]box\b|\b(?:box|parcel|package|packet|order|it) (?:can|could|may|should|must|to|will) be (?:opened|checked|inspected)\b|\bopen delivery\b|\b(?:check|see|inspect|try)(?: \w+){0,3} (?:first|before (?:paying|payment|i pay|accepting))\b|\bbefore (?:paying|payment|i pay)\b|\b(?:can|could|may|how|want to|will you|do you)\b.{0,24}\b(?:exchange|replace)\b|\b(?:exchange|replacement|return) policy\b|\bwarr[ae]nt?y\b|(?<!\b(?:come|deliver\w*|reach|aa?ye?ga|aaoge)\b[^.?!]{0,24})\bguarantee\b(?! (?:me|us|do\b|de\b|that|for|it|you|that|he|they|delivery|a+h?\b))|\breturnable\b|\b(?:new|another|replacement|different|dus[r]?a|naya) (?:piece|item|product)\b|\b(?:new|another|fresh|sealed) (?:sealed )?one\b|\b(?:will|wo n?[o']?t|does|is|can)\b[^.?!]{0,30}\b(?:melt|spoil|leak|break|expire|get damaged)\w*\b|\bsafe in (?:the |this )?(?:heat|sun|van|rain)\b|\bexpiry\b|(?:दूसरा|नया) (?:पीस|प्रोडक्ट|सामान)|(?:வேற|புது) (?:பீஸ்|பொருள்|ஒண்ணு)|புதுசு (?:எப்ப|அனுப்ப|தர|கிடை|வரு)\S*|\bwrong (?:size|colou?r|item|product)\b/,
      /\b(?:khol|open) ?(?:ke|kar|kar ?ke) (?:dekh|check)\b(?: (?:kar|kr))?(?: (?:sakt\w*|le|lu|lun))*|\b(?:dekh|check kar) ?(?:ke|kar) (?:lunga|lungi|lenge|paise|payment|dunga|dungi)\b|\b(?:pehle|pahle) (?:dekh|check|khol)\w*\b|\bbadal (?:sakt[aei]|doge|denge)\b|\b(?:kharab|pighal|toot|leak)\b(?: \w+){0,3} (?:hog[ai]|jaa?ye?g[ai]|jaeg[ai])\b|\b(?:replacement|exchange) (?:mileg[ai]|milta|hoga)\b|\bthirandhu paar|\bopen panni paa|\b(?:maa?tha|return panna|exchange panna) mudiyuma\b/,
      /खोल ?(?:कर|के) (?:देख|चेक)|(?:एक्सचेंज|रिप्लेसमेंट|रिटर्न) (?:हो जाएगा|मिलेगा|हो सकता)|पहले (?:देख|खोल|चेक)|(?:खराब|पिघल|टूट)(?: \S+){0,3} (?:जाएगा|जाएगी|जायेगा|होगा|होगी)|बदल (?:सकते|सकता|देंगे)|वारंटी|(?<!(?:आए|आओ|पहुँ|पहुं|मिले|डिलीवर)[^.?!]{0,24})गारंटी(?![^.?!]*(?:आए|आओ|पहुँ|पहुं|मिले|डिलीवर))/,
      /\bthap+a+na (?:porul|item|product|parcel)\b|\b(?:vera|ve+re) (?:porul|item|product) (?:van\w+|iru\w+)|\b(?:galat|dus[r]?a) (?:item|product|sa+ma+n|cheez|chij)\b|(?:गलत|ग़लत|दूसरा) (?:सामान|आइटम|प्रोडक्ट|चीज़?)|(?:தப்பான|வேற) (?:பொருள்|ஐட்டம்|ப்ராடக்ட்)/,
      /(?:திறந்து|பிரிச்சு|பிரித்து) ?(?:பார்|பாத்து|பாக்க)|\b(?:pirichu|thirandhu) ?pa+(?:thu|kka|kalama)\w*|(?:உருகி|கெட்டு|உடைஞ்சு) ?(?:போகுமா|போயிடுமா|போகாதா?)|மாத்த (?:முடியுமா|லாமா)|மாற்ற முடியுமா|வாரண்டி/,
    ),
  ],
  ['window', WINDOW],
  // "Will it come tomorrow evening, is that guaranteed?"
  ['window', /गारंटी|\bguarantee/iu],
  // Where the parcel is and when it comes. "When will it rain" and "where is the nearest ATM" are somebody else's questions.
  [
    'status',
    any(
      /\bwhere(?:'?s| is| are| r)? (?:(?:my|the|this) (?:order|parcel|package|item|product|courier|delivery|shipment|stuff)|it|my)\b|\btrack(?:ing)? (?:my|the|this|it|order|parcel|id|number|no|link|details)\b|\b(?:order|parcel|delivery|courier|shipment|current|the) status\b|\bstatus (?:of|update|kya|batao|bata)\b|\bwhich day (?:will|are|can) (?:you|u|it|he|they)\b|\bwhen (?:is|are|r) (?:the |my |u |you )?(?:delivery|coming)\b|\bout for delivery\b|\bany update\b|\bwhen (?:will|would|can|do|does|is|are) (?:it|you|u|he|they|the|my|i|we)\b(?: \w+){0,3}? (?:come|coming|arriv\w+|reach\w*|deliver\w*|get|receive|bring|be here|dispatch\w*|ship\w*)\b|\bhow (?:long|much time|many days)\b|\b(?:is|was|has)(?: \w+){0,3} (?:saved|booked|confirmed|updated|changed|scheduled|noted)\b|\b(?:is|the) (?:address|booking|delivery|date|day|time) (?:is )?(?:saved|booked|confirmed|updated|changed|fixed)\b|\b(?:not|have ?n[o']?t|did ?n[o']?t|didnt) (?:yet )?(?:received?|got|get|delivered)\b/,
      /\bk(?:a)?b(?: t(?:a)?k)?(?: \w+)? (?:aa? ?(?:jaa?y?eg[ai]|jaeg[ai]|y?eg[ai]|oge|oo?ge|enge|yenge)|mil(?:eg[ai]| jaa?y?eg[ai])|pahu[nc]+h\w*|la(?:oge|yenge)|bhej\w*|de? ?(?:oge|nge))\b|\b(?:epo|eppo|eppa|eppodhu) (?:varu\w*|kedai\w*|kidai\w*|deliver\w*)|\b(?:din|day) kab\b|\bka?b (?:tak )?(?:aa?y?eg[ai]|mileg[ai]|aaog[ei]|pahu[nc]+h?eg[ai]|deliver\w*|doge|denge|aane|aa rah[aie]|hog[ai])\b|\b(?:delivery|order|parcel) kab\b|\bkab tak\b|\bkitn[aei] (?:time|din|der|samay)\b|\b(?:parcel|order|sa+ma+n|courier)(?: abhi)? (?:kaha|kahan|kidhar)\b|\b(?:kaha|kahan|kidhar) (?:hai|h|pahu[nc]+ha|tak)\b|\babhi tak (?:nahi+n?|nhi) (?:aa?ya|mila)\b|\b(?:eppo|epo|eppa) (?:varum|varuveenga|kedaikum|kidaikum)\b|\benga iruk+u\b|\binnum varala\b|\b(?:evlo|evvalavu) (?:neram|naal)\b/,
      /(?:बुक|सेव|कन्फर्म|अपडेट) (?:हो (?:गया|गई)|हुआ|हुई|है)(?: (?:है|ना|न|क्या))*[?？]|कब (?:तक )?(?:आएगा|आयेगा|आएंगे|मिलेगा|आओगे|पहुँचेगा|पहुंचेगा|होगी)|कब (?:तक )?(?:डिलीवर|लाओगे|लाएंगे|लाएँगे|भेज|दोगे|देंगे|आ जाएगा|मिल जाएगा)|कहा (?:है|तक|पहु)|डिलीवरी कब|कब तक|कितन[ाे] (?:समय|दिन|देर|टाइम)|(?:कहाँ|कहां) (?:है|तक|पहुँचा|पहुंचा)|(?:पार्सल|ऑर्डर|सामान) (?:कहाँ|कहां)|अभी तक (?:नहीं|नही) (?:आया|मिला)/,
      /(?:எங்க|எங்கே|எங்கு) (?:இருக்கு|இருக்கிறது|உள்ளது)|(?:டெலிவரி|பார்சல்|ஆர்டர்|delivery|parcel) (?:எப்போ(?:து)?|எப்ப|எப்பொ)|(?:எப்போ(?:து)?|எப்ப) (?:டெலிவரி|கொண்டு|வருவீர்கள்|வந்து|தருவீங்க|குடுப்பீங்க)|பார்சல் எங்க|(?:எப்போ(?:து)?|எப்ப) (?:வரும்|வருவீங்க|கிடைக்கும்|வருது)|எத்தனை நாள்|(?:எவ்வளவு|எவ்ளோ) (?:நாள்|நேரம்)|இன்னும் வரல/,
      /\b(?:is|was|has|got|been|my|the)\b[^.?!]{0,20}\b(?:stolen|lost|missing)\b[^.!]{0,8}[?？]|\bchori\b|\b(?:kho|gum) (?:to )?(?:nahi+n? )?(?:ga?ya|ho ga?ya)\b|चोरी|(?:खो|गुम) (?:तो )?(?:नहीं )?(?:गया|हो गया)|திருடு|தொலைஞ்சு/,
      TRACKING,
      alone('track|tracking|status|update|when|kab|kb|eppo|epo|कब|எப்போ|எப்ப'),
    ),
  ],
  // "Very bad service, I told him to wait 5 min": the complaint, not the five minutes.
  ['upset', BAD_SERVICE],
  // "Wah kya service hai, teen din se wait kar raha hu": no question, and they deserve a sorry.
  [
    'upset',
    any(
      /\b(?:i(?:'?ve| have|'?m| am)? )?(?:been )?waiting (?:for|since)(?: (?:the|last|past|so))* (?:\w+ )?(?:days?|weeks?|long|hours?)\b/,
      /\bwah\b[^.?!]{0,12}\bservice\b(?: hai)?|\b\w+ (?:din|dino+n?|haft[ae]|ghant[ae]) se (?:wait|int[ei]?za+r)\b(?: (?:kar|kr) (?:ra?h[aie]|rh[aie]) (?:hu|hoon|hun|hain?))?/,
      /वाह[^.?!।]{0,12}सर्विस(?: है)?|\S+ (?:दिन|दिनों|हफ़्ते|हफ्ते|घंटे) से (?:इंतज़ार|इंतजार|वेट)(?: कर (?:रह[ाेी]) (?:हूँ|हूं|हैं))?/,
      /\S+ (?:நாளா|நாளாக|வாரமா|மணி நேரமா) (?:வெயிட்|காத்துட்டு|காத்துக்கிட்டு|காத்திரு)\S*(?: (?:பண்றேன்|பண்ணிட்டு|இருக்கேன்|இருக்கோம்))*/,
    ),
  ],
  // "I am in a meeting", "baad mein batata hu", "ek minute": they will answer, but not now. "Station se do minute" is a place.
  [
    'later',
    any(
      TELL,
      /\b(?:msg|message|text|ping|write to|contact) me (?:later|after ?wards?|after some ?time|in some time|in (?:an?|\d+) h(?:ou)?rs?)\b/,
      /\b(?:i am|i'm|im|am) (?:a bit |a little |little |very |too |quite )?(?:busy|driving|travell?ing|in (?:a |the )?(?:meeting|office|class|hospital)|at (?:work|office)|out of (?:town|station))\b|\bout of (?:town|station)\b|\blet me (?:check|see|think|ask|confirm)\b|\b(?:i |we )?(?:will|'ll) (?:see|let (?:you|u) know)\b|\b(?:need|have|want|got|must|should|gotta)(?: to)? (?:ask|check with|check|think|discuss|confirm with)\b(?: (?:my|him|her|them))?|\bi(?:'ll| will)? (?:tell|inform|check|ask|think|see|confirm)(?: (?:u|you|n|and|my|with|about|it|later|then|soon|once|him|her))+\b|\bwill (?:tell|inform|let|check|ask|confirm)\b|\b(?:not sure|no idea) (?:yet|now|right now|about)\b|\b(?:bye|good ?bye|gn|cu|ttyl)\b|\bwait (?:a|some|for) \w+\b|\b(?:will|i'll|i will|let me) (?:let you know|check and (?:tell|let you know)|get back|ask my \w+)\b|\b(?:talk|chat|speak|message|ping|text) (?:to you |you )?later\b|\bgive me (?:some|a little|a few|a|5|10|two|2|five|ten) (?:time|minutes?|mins?|moment)\b|\b(?:one|a|1|two|2|five|5|10) (?:min|mins|minute|minutes|sec|moment)\b(?! (?:walk|away|far|from|door))|^(?:(?:please|pls|plz|ok|okay)[ ,]+)*(?:wait|hold on|hang on)(?: (?:a|one|1|2|5) (?:min\w*|sec\w*|moment)| please| pls| sir)*[ .!,]*$/,
      /^\W*(?:i(?:'?ll| will)|ill|will) (?:send|give|share|tell)(?: (?:it|you|u|the address|address))* (?:later|afterwards|tomorrow|tonight|after some ?time|in some time|soon)\W*$|\bba+d (?:me|mein|mai) (?:bhej|likh|de|du|send)\w*|\babhi (?:nahi+n?|nhi)[ ,]+ba+d (?:me|mein)\b/,
      /\bitn[ai] jaldi (?:nahi+n?|nhi)\b|\b(?:shehar|sheher|city|gaon) (?:se bahar|me|mein) (?:hu|hoon|hun)\b|\bbahar (?:hu|hoon|hun)\b|\bveliyoor(?:la|le)? iruk\w+|\babhi (?:(?:mat|nahi+n?|nhi) (?:kar\w*|kr\w*|book)|busy|time nahi+n?|baat nahi+n?)\b|\b(?:puch|pooch|puchh?|soch|dekh|check kar)(?: ?(?:ke|kar|kr))?(?: \w+)? ?(?:b(?:a)?ta\w*|bol\w*)\b|\b(?:puch|pooch|puchh?)(?:ti|ta|unga|ungi|ke) ?(?:hu|hoon|hun)?\b|\bdekh(?:ta|ti|te) (?:hu|hoon|hun|hain?)\b|\bpa+(?:k|r)kalam\b|\bruko? b(?:a)?ta\w*|\bsoch(?:ne|ta|ti|ke|kar|kr|ungi|unga)\b|\b(?:check|kekka|kettu) (?:pannitu|panni) ?sol\w*|\bkettu sol\w*|\baprom sol\w*|\bbusy (?:hu|hoon|hun|hai)\b|\bmeeting (?:me|mein) (?:hu|hoon|hun)\b|\bba+d (?:me|mein|mai) (?:b(?:a)?ta\w*|baat|call|kart[aei]|dekh\w*|message|reply)\b|\babhi (?:nahi+n?|nhi) ba+d (?:me|mein)\b|\bpuch ?(?:ke|kar) bata\w*\b|\bkonjam wait\b|\bthodi der (?:me|mein|baad|ruk)\b|(?<!\bse )\b(?:ek|do|paanch|\d+) (?:min|mins|minute|minutes|sec)\b(?! (?:aage|pehle|peeche|door|dur|ki doori|ka rasta|se|walk|away))|^(?:(?:arre|are|bhai|ji|sir|ok)[ ,]+)*(?:ruko|rukiye|ruk jao)(?: (?:ek|1|2|5|do) (?:min\w*|sec\w*)| zara| karo| kijiye| ji| bhai| sir)*[ .!,]*$|\b(?:apram|apparam|appuram|apuram) (?:solren|pesuren|pakren)\b|\bipp?o busy\b|\boru nimisham\b/,
      /इतन[ाी] जल्दी (?:नहीं|नही)|(?:शहर|गाँव|गांव) (?:से बाहर|में) (?:हूँ|हूं|हैं)|(?<!घर से )बाहर (?:हूँ|हूं)|வெளியூர்(?:ல|ில்) இருக்க\S*|बाद में (?:बता|बात|देख)|अभी (?:व्यस्त|बिज़ी|बिजी|समय नहीं|टाइम नहीं)|(?:पूछ|सोच|देख|चेक) ?(?:कर|के|लूँ|लूं|लेती|लेता)?(?: \S+)? ?(?:बता|बोल)\S*|(?:पूछ|सोच) (?:लूँ|लूं|कर|के|लेता|लेती|रहा|रही)\S*|(?:देखता|देखती|पूछता|पूछती|सोचता|सोचती) (?:हूँ|हूं)|रुको|थोड़ी देर (?:में|बाद)|(?:एक|दो|पाँच|पांच) मिनट(?! (?:की दूरी|दूर|का रास्ता|आगे|पहले))/,
      /(?:அப்புறம்|அப்பறம்) (?:சொல்ற|பேசு|பாக்க)|(?:இப்போ|இப்ப) (?:பிஸி|முடியாது)|(?:கேட்டு|யோசிச்சு|பார்த்து|செக் பண்ணி\S*)(?: \S+)? ?சொல்\S*|யோசி(?:க்க|ச்சு)\S*|கொஞ்ச நேரம்|ஒரு நிமிஷம்(?! (?:தூரம்|நடை))/,
      /\bhold (?:it |on )?for (?:now|a (?:sec\w*|min\w*|bit|moment))\b/,
      alone(
        '(?:busy|driving|later|not now|in (?:a )?meeting)(?: (?:right )?now| bro| sir)?|रुको|रुकिए|wait|ruko|(?:ok |okay )?(?:bye|gn|good night|tata)(?: gn)?',
      ),
    ),
  ],
  ['complaint', COMPLAINT],
  ['complaint', RUDE_TO_ME],
  // "No money right now", with no day named: when would it be ready?
  [
    'no_cash',
    any(
      /\b(?:no|do ?n[o']?t have|dont have|have ?n[o']?t got|not having)(?: \w+){0,3} (?:cash|money)\b(?! (?:problem|issue))|\b(?:cash|money) (?:is )?not (?:ready|available|there|with me)\b/,
      /\b(?:cash|pais[ae]|pese|paisay)(?: (?:abhi|to|toh|ready|mere paas))* (?:nahi+n?|nhi|nai) (?:h|hai|hain|he|tha|the|hoga)\b|\babhi (?:cash|pais[ae]|pese) (?:nahi+n?|nhi)\b|\b(?:kaa?su|panam|cash) (?:ippo |ippa |kaila |ready )*(?:illa|illai|ille)\b/,
      // "I have only 500 rupees", with 799 to pay: when will the rest be there?
      /\b(?:i |we )?(?:(?:have|got) only|only have|only got) (?:rs\.? ?|₹ ?)?\d{2,5}\b(?! ?(?:rs |rupees? )?notes?)|\bonly (?:rs\.? ?|₹ ?)?\d{2,5} ?(?:rs|rupees?|rupa?ye|bucks)?\b[^.?!]{0,8}\bwith me\b|\bmere pa+s (?:to |abhi )?(?:sirf |bas |only |abhi )+(?:rs\.? ?|₹ ?)?\d{2,5}\b|\ben ?(?:kitta|kitte) (?:ippo )?\d{2,5} ?(?:rs|rupees?|rub\w+|rup\w+|rooba\w*)? ?(?:dh?h?aa?n|mattum)\b/,
      /मेरे पास (?:तो |अभी )?(?:सिर्फ़?|बस|केवल) ?(?:₹ ?)?\d{2,5}|(?:என்கிட்ட|என்னிடம்)(?: இப்போ| இப்ப)? \d{2,5} ?(?:ரூபா\S*|ரூபாய்)? ?(?:தான்|மட்டும்)/,
      /(?:पैस[ेा]|कैश|नकद)(?: (?:अभी|तो|तैयार|मेरे पास))* (?:नहीं|नही) (?:है|हैं|था|थे|होंगे|होगा)|अभी (?:पैसे|कैश) (?:नहीं|नही)/,
      /(?:காசு|பணம்|கேஷ்)(?: (?:இப்போ|இப்ப|கைல|ரெடியா))* (?:இல்லாத\S*(?: வாங்க(?:ல|லை|வில்லை|முடிய)\S*)?|இல்ல|இல்லை)/,
    ),
  ],
  // A complaint without an insult. Insults are in ABUSE in abuse.ts and end the chat.
  // "Box odanju irundhuchu", "dabba phata hua tha isliye nahi liya": why it was not taken
  [
    'upset',
    any(
      BAD_SERVICE,
      /\b(?:box|dabb?a|packet|parcel|packing|pack|seal|item|porul)\b(?: \w+){0,2} (?:o+danj\w*|kizhinj\w*|kilinj\w*|odainj\w*|damage\w*|phata|fata|phati|fati|phta|toota|tuta|tooti|khula|khuli|open)(?: (?:aay?i\w*|a+gi\w*|irun\w*|hu[ai]|tha|thi|mila))*(?:[, ]+(?:isliye|is liye|to|adhan+ala|adhan|adh?u?na+la) (?:\w+ )?(?:nahi+n?|nhi|va+ngala|edukka?la|vendam) ?(?:liya|li|lia|nu)?)?(?: \w+anen)?/,
      /\b(?:useless|nonsense|rubbish|pathetic|beka+r|bakwa+s|ghatiya)\b|\bwaste of (?:my )?time\b|\bwast(?:e|ed|ing) (?:my|our|a|the)(?: \w+)? (?:time|day|leave)\b|बेकार|बकवास|घटिया|மோசம்|கேவலம\S*|தொல்லை\S*/,
      /\b(?:subah|kab|kal|parso|\d+ (?:din|ghante|days?|hours?)|itne din)(?: \w+)? se (?:wait|intezaa?r|intzaa?r)\w*|(?:सुबह|कब|कल|दिन|घंटे) से (?:इंतज़?ार|वेट)/,
      /\b(?:\d+(?:st|nd|rd|th)?|second|third|fourth|fifth|so many|how many|many) times?\b|\b(?:very |really |so |too |such )?(?:bad|poor|terrible|horrible|slow|late) (?:service|experience|delivery|response|support)\b|\bevery ?time\b|\bsame (?:excuse|story|thing)\b|\b(?:rude|misbehaved?|shouted|unprofessional)\b|\b(?:asked|asking|demand\w*|wanted)(?: \w+){0,3} (?:extra|bribe|tip)\b|\b(?:box|packet|parcel|package|packing)(?: \w+){0,2} (?:torn|damaged|broken|open|opened|wet)\b|\b(?:torn|damaged|broken) (?:box|packet|parcel|package|packing)\b|\b(?:is (?:this|it)|what|this is) a joke\b|\bjoking\b|\bnot (?:happy|satisfied|acceptable|fair)\b|\b(?:disappoint\w*|frustrat\w*|fed up|annoy\w*|irritat\w*|harass\w*|unacceptable|ridiculous)\b|\bsince (?:morning|yesterday|last (?:week|month)|\d+ (?:days?|weeks?))\b|\b(?:still )?waiting (?:for|since)\b|\b(?:so|too|very) late\b|\btaking (?:so|too) long\b|\b(?:that'?s|this is|it'?s|it is|all) (?:a |all )?(?:lies?|false|untrue|not true)\b|\b(?:are|is|r) lying\b|\b(?:do ?n[o']?t|dont|stop) (?:lie|lying)\b/,
      /\b(?:kitni|kitne|kai|bahut|teesri|doosri|dusri|chauthi|baar) (?:baa?r|dafa)\b|\b(?:har|hr) baa?r\b|\b\d+ baa?r (?:bol|bata|keh|kah)\w*|\bbaa?r baa?r (?:msg|message|call|phone|mess?age)\b|\bkaam (?:koi |to )?(?:nahi+n?|nhi) (?:kar|kr)\w*|\b(?:mazak|mazaak|majak)\b|\bbadta?mi[zj]\w*|\b(?:box|packet|parcel|packing|sa+ma+n)(?: \w+){0,2} (?:fat|fata|phat|toot|tut|khul|kharab|tuta|toota)\w*|\bfaltu\b|\bpareshaa?n (?:kar|kr|ho|mat|mt|na)\w*|\b(?:thol+ai|kastam|mosam)\b|\b(?:kab se|kitne din se|itne din|\d+ din se)\b|\bpareshan (?:ho|hu|hoon|kar diya|kiya)\b|\btang (?:aa|kar)\b|\bintezaa?r kar\b|\b(?:bahut|bohot|itna|kitna) late\b|\b(?:bahut )?(?:kharab|faltu) service\b|\bdelay ky[ou]n?\b|\bthak ga?y[ai]\b|\bpareshaa?n kar diya\b|\bromba late\b|\beth?ana thadava\b|\bjh(?:oo|u)th?[ae]?(?: (?:mat|na|kyu|kyun|kyon))?(?: (?:bol|likh)\w*)?\b|\bpoi sol\w*\b/,
      /बहुत (?:खराब|बुरा|देर|लेट)|खराब सर्विस|बार बार (?:मैसेज|मेसेज|कॉल)|हर बार|(?:बदतमीज़?ी|बद्तमीजी)|(?:पैकेट|डिब्बा|बॉक्स|पार्सल|सामान)(?: \S+){0,2} (?:फटा|टूटा|खुला|खराब)|(?:दो|तीन|\d+) बार (?:बोल|बता|कह)\S*|मज़?ाक|परेशान (?:हो|हूँ|हूं|कर दिया|मत|न)|कब से|कितनी बार|इंतज़ार|इंतजार|दिन से|झूठ\S*(?: (?:मत|न|ना|क्यों))?(?: (?:बोल|लिख)\S*)?/,
      /எத்தனை (?:தடவ|முறை)|(?:பெரிய )?தொல்லையா|(?:பாக்ஸ்|பேக்கிங்|பார்சல்)(?: \S+)? (?:கிழிஞ்ச|உடைஞ்ச|டேமேஜ்)\S*|ரொம்ப லேட்|காத்திரு|பொய்(?: சொல்\S*)?/u,
    ),
  ],
  // "Sorry, I was in a meeting", "phone silent tha": why they missed the courier.
  [
    'missed',
    any(
      SORRY,
      WAS_AWAY,
      /\bi was (?:in|at|out|busy|sleeping|asleep|not (?:at )?home|away|travell?ing|on (?:a |another )?call|driving)\b|\bwas ?n[o']?t (?:at )?home\b|\bwas not (?:at )?home\b|\bcould ?n[o']?t pick ?up\b|\b(?:nobody|no ?one) was (?:at )?home\b|\b(?:my |the )?phone (?:was |is )?(?:off|switched off|silent|dead|on silent|not working)\b|\b(?:missed|could ?n[o']?t (?:pick|take|answer|attend)|did ?n[o']?t (?:see|hear|pick|notice)) (?:up )?(?:the |his |your |that )?(?:call|phone)\b/,
      /\b(?:(?:main|mai|mein|hum) )?(?:bahar|office (?:me|mein)|meeting (?:me|mein)|kaam (?:pe|par)|out of station) (?:gaya |gayi )?th[aei]\b|\b(?:veliya|veliye) poi\w+\b|\bcall pak+ala\b|\bso (?:raha|rahi|gaya|gayi) th[aei]\b|\b(?:call|phone) (?:nahi+n? )?(?:utha|dekh|sun) (?:nahi+n? )?(?:pa+y[ai]|sak[ai])\b|\b(?:call|phone) miss ho\b|\b(?:phone|mobile) (?:band|silent|off|switch off) th[ai]\b|\bghar (?:pe|par) (?:koi )?(?:nahi+n?|nhi) th[ai]\b|\b(?:veetla illai?|phone off|thoongitu)\b/,
      /फ़?ोन (?:बंद|साइलेंट)(?: पर)? था|(?:मीटिंग|मीटिंग) में (?:था|थी)|घर (?:पर|पे) (?:कोई )?(?:नहीं|नही) (?:था|थी)|(?:बाहर|ऑफिस में|सो रहा|सो रही) (?:था|थी)|कॉल (?:नहीं|नही) उठा/,
      /வீட்ல இல்ல|வீட்டில் இல்லை|போன் (?:ஆஃப்|சைலண்ட்)|தூங்கி|(?:வெளியே|வெளிய) (?:இருந்தேன்|போயிருந்தேன்)|கால் பாக்கல/,
    ),
  ],
  // Nothing but a thank-you. "Ok thanks" after a read-back is a yes, and confirm.ts sees it first.
  [
    'thanks',
    /^[\s.,!]*(?:(?:ok|okay|okk|great|fine|oh|haan|ji|हाँ|जी|ओके|மிக்க|oky|k|acha|accha|achha|theek hai|thik hai|sari|seri|many|bahut|bohot|romba|ठीक है|अच्छा|बहुत|சரி|ஓகே|ரொம்ப)[\s.,!]+)?(?:thanks?|thank ?(?:you|u)|thankyou|thx|thnx|thnks|tnx|tks|thks|thanku|thank u|ty|tysm|tq|shukriya|dhanya?[vw]aa?d|nandri|धन्यवाद|शुक्रिया|थैंक्स|थैंक ?यू|थैंक्यू|நன்றி(?:ங்க)?|தேங்க்ஸ்|🙏+)(?:[\s.,!]+(?:so much|very much|a lot|alot|for (?:the |your |ur )?(?:info|information|help|update|reply|support)|(?:god )?bless(?: you)?|take care|bye|beta|bahut|khush raho|aapka|आपका|बेटा|ஐயா|bhai|bhaiya|yaar|sir|ji|madam|anna|akka|dear|bro|सर|जी|भैया|भाई|சார்|அண்ணா|🙏+))*[\s.,!]*$/iu,
  ],
  // They did not follow us. We say it again, simpler.
  [
    'explain',
    any(
      /\b(?:did ?n[o']?t|do ?n[o']?t|dont|not|can ?n[o']?t|unable to) (?:understand|get (?:it|you|what)|got (?:it|you)|getting)\b|\bwhat (?:do (?:you|u) mean|should i do|to do|do i (?:do|have to|need to)|(?:do )?(?:you|u) want|is the matter)\b|\bwhat(?:'s| is) (?:this|that|it)\b(?: message| all)?(?: about)?\W*$|\bexplain\b|\bmeans\?/,
      /\bsama?jh? ?(?:me |mein )?(?:nahi+n?|nhi|ni)\b(?! aa ra?ha (?:hai )?(?:ki )?(?:lu|lun|le|lein) )|\bsa?ma?jh[ae] (?:nahi+n?|nhi)\b|\bkya (?:bol|keh|kah|kh) (?:ra?he|rhe) (?:ho|hain?)\b|\bmatlab kya\b|\bkya matlab\b|\bkya (?:karna|krna|karu|karun|kru) (?:hai|h|hoga|padega|ab|mujhe)\b|\bkya (?:h|hai) (?:ye|yeh)\b|\b(?:ye|yeh) kya (?:h|hai)\b|\bkis (?:baare|bare) me(?:in)?\b|\bpuriya(?:la|lai|vilai)\b|\benna (?:vishayam|solr\w*|sollu\w*)\b|\benna (?:\w{1,3} )?idhu\b/,
      /समझ (?:में )?(?:नहीं|नही)(?! आ रहा (?:है )?(?:कि )?(?:लूं|लूँ|लें|लू) )|समझ[ाी] (?:नहीं|नही)|क्या मतलब|क्या (?:बोल|कह) रहे|क्या करना (?:है|होगा|पड़ेगा)|किस बारे में|(?:यह|ये) क्या है/,
      /புரியல|புரியவில்லை|என்ன (?:விஷயம்|மேட்டர்|சொல்ற\S*)|என்ன (?:பண்ண|செய்ய)(?:ணும்| வேண்டும்)|(?:இது என்ன|என்ன இது)/,
      alone('matlab|mtlb|meaning|means|what|huh|kya|मतलब|क्या|சொல்லுங்க(?:ள்)?|என்ன|enna|sollunga'),
    ),
  ],
  // "Hmm", "??", an emoji: no answer yet and no question either. The open question is put once more, without an apology.
  // "Naya pata bheju?": yes please, and that is what our question says.
  [
    'nudge',
    any(
      alone(
        '(?:shall|should|can|may) i (?:send|give|share|type)(?: you)?(?: (?:my|the|a))?(?: (?:new|full|correct|right|complete))* address(?: here| now)*|(?:(?:naya|nay[ai]|sahi|poora|pura|apna) )*(?:pata|address) (?:bhej?u+n?|du+n?|bata+u+n?|likhu+n?)(?: kya)?|(?:(?:नया|सही|पूरा|अपना) )*(?:पता|एड्रेस) (?:भेजूँ|भेजूं|भेजू|दूँ|दूं|बताऊँ|बताऊं|लिखूँ|लिखूं)(?: क्या)?|(?:புது |சரியான |முழு )?(?:அட்ரஸ்|முகவரி|address) (?:அனுப்பவா|அனுப்பட்டுமா|தரவா|சொல்லவா|anuppava|anuppattuma)',
      ),
    ),
  ],
  [
    'nudge',
    /^(?:[\s?？!.…,]|[\u{1F300}-\u{1FAFF}\u2600-\u27BF\uFE0F])+$|^[^\p{L}\p{N}]*(?:h+m+|m{2,}|pls|please|plz|so|then|and|yes or no|no reply|any ?one(?: there)?|reply|हम्म*|(?:ம்)+)[^\p{L}\p{N}]*$/iu,
  ],
  ...LAST,
];

/** "I get paid on the 31st", "I got paid today": their salary, and not our bill. */
const GETS_PAID =
  /\b(?:get|gets|got|getting|be|being)(?: \w+)? paid\b(?! (?:online|via|through|by (?:upi|card|gpay|phone)))|\b(?:i|we)(?:'?m| am| are|'?re) paid (?:on|every|by the)\b/giu;

/** The topic of a message that asks for nothing, if we have an answer for it. `s` is the tidied text in lower case. */
export function topicOf(s: string): Topic | undefined {
  s = withoutEmoji(s) || s; // "thanks 😊"
  const wishes = notesIn(s),
    notes = wishes.length > 0;
  const first = (text: string) => TOPICS.find(([topic, re]) => re.test(topic === 'paid' ? text.replace(GETS_PAID, ' ') : text))?.[0];
  // "Mummy le lengi" is a note too, but it has an answer of its own: who may take the parcel, and the cash they will need.
  const rest = notes && (first(s) !== 'receiver' || wishes.includes('only_me')) ? first(withoutNotes(s)) : first(s);
  // "எனக்கு கால் வரவே இல்ல": the note reader takes it for "no call please". It says that nobody called.
  const topic = rest ?? (notes ? (['not_attempted', 'rider'] as const).find((t) => t === first(s)) : undefined);
  return notes && (!topic || topic === 'nudge' || topic === 'greeting' || topic === 'thanks') ? 'note' : topic;
}
/** The message without its everyday phrase. What is left may still be a no, a STOP or a request. */
export const withoutTalk = (s: string, topic: Topic): string =>
  TOPICS.filter(([t]) => t === topic).reduce((rest, [, re]) => strip(re, rest), notesIn(s).length ? withoutNotes(s) : s);
