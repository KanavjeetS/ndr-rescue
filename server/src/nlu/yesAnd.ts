// "Yes. And when will he come?" People agree and say one thing more in the same message.
// confirm.ts finds the yes in front. This file decides whether the rest may stand beside it, and only what we recognise may:
// a wish for the courier (notes.ts), a question we have an answer for (talk.ts), a courtesy. A condition, an amount, another
// wish or words we do not know keep the message from being a yes, and the agent asks once more.
import type { Pending, Topic } from '../types.ts';
import { afterYes, isCourtesy, isYes, takesItBack } from './confirm.ts';
import { extractDay, hoursInside, sameHours, withoutDayAndSlot } from './dates.ts';
import { GATE, notesIn, withoutNotes } from './notes.ts';
import { withoutStop } from './optout.ts';
import { IF_BROKEN, strip, THREAT, topicOf, withoutTalk } from './talk.ts';
import { wordsOf } from './tidy.ts';

/** Answering these leaves the yes as it is. A doubt ("who is this?", "is it a fraud?") or "I will tell you later" does not. */
const BESIDE_YES: Topic[] = [
  'status',
  'window',
  'amount',
  'door_pay',
  'change',
  'charges',
  'receiver',
  'relative',
  'rider',
  'note',
  'product',
  'limits',
  'thanks',
  'upset',
  'complaint',
  'missed',
  'not_attempted',
  'link',
  'greeting',
];
/** A return is final, so only what cannot be about the parcel itself. "Yes, sorry, I missed it" may well mean that they want it. */
const BESIDE_RETURN: Topic[] = ['thanks', 'upset', 'complaint'];

const IF_POSSIBLE =
  /\bif (?:possible|(?:you|u) can)\b|\b(?:ho sake|agar ho sake|possible ho) (?:to|toh)\b|(?:अगर )?हो सके तो|முடிஞ்சா(?:ல்)?|முடிந்தால்/giu;
const CONDITION =
  /\b(?:if|unless|until|provided|otherwise|or else|as long as|agar|yadi|tabhi|tab hi|warna|varna|jab tak)\b|(?<![\p{L}\p{M}])(?:अगर|यदि|तभी|वरना|जब तक)(?![\p{L}\p{M}])|(?:ன்னா|(?<!ஆ)னா|(?<!ஆன)ால்)(?![\p{L}\p{M}])/iu;
/** Beside a question these mean that they are not sure they want it: "how much? too much, leave it". */
const LOSING_INTEREST =
  /\b(?:changed|leave|forget|skip|stop|never|expensive|costly|too much|me?hen?ga|mahanga|chh?od\w*|chh?oro|rehne|rahne|cancel|return|wapas|decide|believe|trust|bharosa|guarantee|why should|(?:i(?:'?ll| will)|i shall) (?:see|tell|confirm|inform|think)|(?:bata|soch|dekh)(?:unga|ungi|enge|ta hu|ti hu))\b|(?:बता|सोच|देख)(?:ूंगा|ूँगा|ूंगी|ूँगी|ेंगे|ता हू|ती हू)|சொல்(?:லு|றே)|பார்க்க|யோசி|भरोसा|यकीन|நம்ப|छोड|महंगा|महँगा|रहने|वापस|कैंस|விடு|விட்டு|கேன்சல்|திருப்பி/iu;
/** "Her name is Ritu", "Ritu naam hai": who will take the parcel. */
const NAMED =
  /\b(?:her |his |their )?name (?:is )?\w+|\b(?:naam|nam) (?!hai\b)\w+|\b\w+ (?:naam|nam) (?:hai|h|ka|ki)\b|(?<![\p{L}\p{M}])नाम \S+(?: है)?|(?:பேரு|பேர்|பெயர்) \S+/giu;
const PLACE =
  /\b(?:in|at|to|near|from|mein|me|pe|par|wale|wali)\b|(?<![\p{L}\p{M}])(?:में|पर|पे|वाले|वाली)(?![\p{L}\p{M}])|(?:ல|இல்|க்கு)(?![\p{L}\p{M}])/iu;
/** What is left of "6 ke baad hi" without its slot word. */
const HOUR_LEFT =
  /(?<!\d)\d{1,2}(?!\d)|\b(?:after|before|by|around|between|and|to|till|until|only|[ap]m|baje|bje|ke?|ba+d|se|pe?hle|tak|hi|na)\b|(?:बजे|के बाद|से पहले|तक|ही)|மணி\S*|மேல்?|முன்|அப்புறம்/giu;
/** What withoutStop leaves of "aur ab ye message band kar". */
const LEFT_OF_A_STOP = new Set(
  'please pls and aur ab ye yeh kar karo kr kro do और अब ये यह कर करो दो किया இனி raat rat night at me mein ko la रात में को ராத்திரி ராத்திரில நைட் இரவு'.split(
    ' ',
  ),
);
/** Words that only hold a question or a wish together. */
const GLUE = new Set(
  (
    'a an the and or of in on at for with by from about he she him her they them who what which when where how will would is was does did should could may let know tell say ask inform come comes coming get by there here fast quick quickly soon asap ' +
    'we our your ur u delivery boy guy man person courier rider parcel order package time sure also too just day today even any anything something then only sir ' +
    'ka ki ke k ko mein main par pe aur or bhi wo woh vo us usko unko unka uska mera meri mujhe hume hum aap ap apka aapko kya kab kb kaun kitna kitni kitne aayega aayegi aayenge ayega ayenge aana aa ga gi batao bata bta bolo bolna dena wala wale ladka ladke kaha kahan der jaldi abhi ' +
    'का की के को में पर और भी वो वह उस उसको उनको मेरा मेरी मुझे हमें आप आपको क्या कब कौन कितना कितनी कितने आएगा आएंगे आयेगा आना बता बताओ बोलो बोलना देना वाला वाले लड़का लड़के कहाँ कहां देर मे जल्दी डिलीवरी बॉय पार्सल ऑर्डर तो ना न ' +
    'நான் எனக்கு நீங்க நீங்கள் அவர் அவங்க எப்ப எப்போ என்ன யார் எவ்வளவு வருவீங்க வரும் வருவாங்க டெலிவரி பாய் பார்சல் ஆர்டர் சொல்லுங்க கொஞ்சம் அப்புறம் இன்னும் ' +
    'naan enakku neenga avar eppo eppa enna evlo varuveenga varum sollunga konjam'
  ).split(' '),
);

const HE_WILL =
  /\b(?:will|can|could) (?:he|they|the (?:boy|rider|driver|courier|delivery boy)) (?=(?:please )?(?:call|ring|phone)\b[^?]*\b(?:before|first|when|once)\b)/giu;
/** The same in Hindi and Tamil, "haan, wo phone karega na?": answered like any question about the courier. */
const WILL_HE_CALL =
  /\b(?:(?:delivery|courier) (?:wala|boy|man|waala)|wo|woh|rider|driver) (?:mujhe |humein )?(?:phone|call|fone) (?:karega|krega|karenge|kar lega)(?: na| kya)?\s*\?|(?:(?:डिलीवरी|कूरियर) (?:वाला|वाले|बॉय)|वो|राइडर) (?:मुझे |हमें )?(?:फोन|फ़ोन|कॉल) (?:करेगा|करेंगे|कर लेगा)(?: ना| न| क्या)?\s*\?|(?:(?:டெலிவரி|கூரியர்) (?:பாய்|ஆள்|பையன்)|அவர்|அவரு|ரைடர்) (?:எனக்கு )?(?:போன்|ஃபோன்|கால்) (?:பண்ணுவாரா|பண்ணுவாங்களா|செய்வாரா|பண்ணுவாரு?ல்ல)\s*\?|\bdelivery boy (?:enakku )?(?:phone|call) pannuva(?:ra|ngala)\s*\?/giu;
const THAT_MUCH =
  /[\s,.]+(?:₹|rs\.?)? ?\d{3,5} ?(?:rs|rupees|ரூபா\S*|रुपये|रुपए)? ?(?:cash |கேஷ் )?(?:தானே|தான|dhaa?n[ae]+|thaa?n[ae]+|only na|right|hi na|ही ना|ही न|na|ना) ?\??\s*$/iu;
/** "Yes, will keep 799 cash ready", "haan 799 hi dunga": the amount once more. Only the right one: "haan 500 dunga" bargains. */
const CASH_READY =
  /[\s,.]+(?:(?:i|we|and|aur|main|will|shall|have|got|i'll|i've|keep|keeping|give|pay|with|ready|exact|rs\.?|cash|me|to|toh|naan)\s+)*₹? ?\d{3,5}(?: ?(?:rs\.?|rupees|rupa?ye|रुपये|रुपए|ரூபா\S*|\/-))?(?:\s+(?:cash|is|hai|h|hi|only|in|ready|ready ah|rakhung[ai]|dung[ai]|denge|de|taiyar|tayyar|pay|karung[ai]|keep|kept|rakha|है|ही|कैश|तैयार|दूंगा|दूँगा|दूंगी|दूँगी|रखूंगा|रखूँगा|रेडी|கேஷ்|ரெடி\S*|தரேன்|vechiruken|tharen))+[\s.!]*$/iu;
const BY_THE_WAY =
  /(?<=^\W*(?:yes|yeah|yep|haa?n|ha|aama)[\s,.!]+)(?:(?:and|but|aur|par|also)\s+)?(?:what(?:'?s| is| did i)? (?:there )?(?:in|inside|order)\b(?: (?:the|my|this|it))*(?: (?:parcel|order|package|packet|box))?|(?:parcel|order|packet|box) (?:me|mein) (?:kya )?(?:hai )?kya(?: hai)?|(?:parcel|order|packet|box) (?:me|mein) kya hai)\s*\?*\s*$|[\s,.]*\b(?:waise|by the way|btw)\b[^.?!]*\b(?:parcel|order|package|packet|box)\b[^.?!]*\??|[\s,।]*(?:वैसे)(?![\p{L}\p{M}])[^।?!]*(?:पार्सल|ऑर्डर|डिब्बे|पैकेट)[^।?!]*\??/giu;

/** What stands beside the yes: `ok` with the question that came with it, or not ok, when a yes was there and we could not read all of the rest. */
export type YesAnd = { ok: boolean; topic?: Topic };

export function yesAnd(text: string, echoed: Pending, restated: boolean, due?: number): YesAnd | undefined {
  // "Koi extra charge to nahi?" asks whether there is one. That "nahi" is no no.
  text = text.replace(/ (?:to+h?|तो) (?:nahi+n?|nhi|नहीं|नही)(?: (?:hai|h|na|है|ना))?(?= *\?)/iu, '');
  // "Haan kar do, waise parcel me kya hai?": a question by the way, and no doubt whose parcel it is.
  const aside = echoed.action === 'reattempt' ? text.replace(BY_THE_WAY, ' ') : text;
  if (aside !== text && (isYes(aside, echoed, restated) || yesAnd(aside, echoed, restated, due)?.ok)) return { ok: true, topic: 'order' };
  const called = echoed.action === 'reattempt' ? text.replace(WILL_HE_CALL, ' ').trim() : text;
  if (called !== text && isYes(called, echoed, restated)) return { ok: true, topic: 'rider' };
  // "Yes but will he call before coming?": a wish for the courier, put as a question.
  text = text.replace(HE_WILL, '').replace(/(?<=\bcall\b[^?]*)\?\s*$/i, '');
  // "சரி, 799 தானே?", "ok, 799 only na?": they name the amount and ask us to nod. Whether it is the right one, the engine checks.
  const priced =
    echoed.action === 'reattempt'
      ? text
          .replace(THAT_MUCH, ' ')
          .replace(CASH_READY, (x) => (Number(/\d{3,5}/.exec(x)![0]) === due ? ' ' : x))
          .trim()
      : text;
  if (priced !== text && isYes(priced, echoed, restated)) return { ok: true, topic: 'amount' };
  const cuts = afterYes(text, echoed, restated);
  // "Call me before you come. Yes, evening is ok"
  if (!cuts.length)
    return echoed.action !== 'rto' && notesIn(text).length && isYes(withoutNotes(text), echoed, restated) ? { ok: true, topic: 'note' } : undefined;
  const read = cuts.map((yes) => beside(yes, echoed));
  return read.find((r) => r?.ok) ?? read[0];
}

/** Questions and complaints that change nothing in what we book, whatever words they are put in. */
const HARMLESS: Topic[] = ['amount', 'change', 'window', 'status', 'rider', 'not_attempted', 'complaint', 'door_pay'];
/** "Last time the boy went back from downstairs": what happened then. */
const LAST_TIME =
  /(?:\b(?:last|previous) time\b|\b(?:pichh?li|pichh?le|last) (?:baa?r|time)\b|पिछली (?:बार|दफ़?ा)|(?:போன|கடந்த) (?:தடவை|முறை)|\bpona (?:thadava|vaati|murai)\b)[^.?!।]*/giu;
/** "My son will be at home, he will take it", "main gate is closed so use the side gate". */
const AT_THE_DOOR =
  /(?:मैं |मै )?(?:घर (?:पर|पे|में) )?(?:नहीं|नही|न) (?:रह(?:ूंगा|ूँगा|ूंगी|ूँगी)|हो(?:ऊंगा|ऊँगा|ऊंगी|ऊँगी)|मिल(?:ूं|ूँ|ूंगा|ूँगा|ूंगी|ूँगी)),? तो (?:मेरी |मेरा |मेरे )?(?:बीवी|वाइफ|पत्नी|पति|हसबैंड|मम्मी|पापा|भाई|बहन|बेटा|बेटी|कोई और|पड़ोसी|पड़ोसी) (?:उसे |पार्सल )?ले (?:लेगी|लेगा|लेंगे|लेंगी)|\b(?:main |mai |me )?(?:ghar (?:pe|par) )?(?:nahi+n?|nhi) (?:rahunga|rahungi|hua|hui|mila|mili|milunga|milungi),? to+h? (?:meri |mera |mere )?(?:biwi|wife|pati|husband|mummy|papa|bhai|behen|bahan|beta|beti|koi aur|padosi) (?:parcel )?le (?:legi|lega|lenge|lengi)\b|\b(?:(?:my |the |a |our )?(?:baby|kid|child|son|daughter)(?: is|'s| will be)? (?:sleeping|asleep)|(?:(?:ghar (?:pe|par|me) )?(?:mera |meri )?(?:baccha|bachcha|bacche|bachche|baby|beta|beti) (?:so (?:rah\w*|raha|rahi)|sota|soya)(?: (?:hai|h|hota|hoga))?)|(?:kozhandh?a|kuzhandh?a|paapa|baby) thoong\w*)|(?:बच्चा|बच्ची|बच्चे|बेबी) (?:सो (?:रहा|रही|रहे)|सोता|सोती|सोया)(?: (?:है|हैं|होगा))?|(?:குழந்தை|கொழந்த|பாப்பா|பேபி) தூங்\S*|(?:\b(?:my|our) )?\b(?:wife|husband|mother|father|mom|dad|son|daughter|brother|sister|maid|guard|security)\b (?:will|'ll) (?:be (?:there|home|at home))(?: to (?:collect|take|receive)(?: it)?)?|\b(?:main |front )?gate is (?:closed|locked)(?: so)?(?: (?:please )?(?:use|come (?:by|from|through)) the (?:side|back) (?:gate|door))?|\bguard ko (?:main |mai )?bol (?:dunga|dungi|diya)(?: (?:hai|h))?(?: andar aane de(?:ga|na|gi))?|\bbell (?:is not working|not working|kharab hai|work aagala)\b|\b(?:(?:meri|mere|mera|ghar (?:pe|par)) )*(?:mummy|mumma|papa|mom|dad|mata ?ji|pita ?ji|bhaiya?|bhabhi|didi|beta|beti|wife|husband|dadi|dada ?ji|nani|chacha|chachi|bahu) (?:ghar (?:pe|par) )?(?:hai|hain|h|hog[ai]|honge|hongi|rahegi|rahega|rahenge|rahengi)(?:,? (?:wo|woh|vo) (?:le|lel?) (?:leng[ei]|leg[ai]|leg[ei]))?|(?:मेरा |मेरी |मेरे )?(?:बेटा|बेटी|पति|पत्नी|मम्मी|पापा|भाई|बहन) घर (?:पर|पे) (?:रहेगा|रहेगी|रहेंगे|होगा|होगी|होंगे)/giu;

/** "Yes that's right, I said evening earlier, now the plan has changed": tested before a question in it is cut out. */
const PLANS_CHANGED =
  /\bplans?\b.{0,15}\b(?:chang\w*|cancel\w*|badal\w*|maari\w*|maathi\w*)|\b(?:chang\w*|badal\w*)\b.{0,15}\b(?:my|our|mera|humara) (?:plan|mind)\b|\bchanged (?:my|our) mind\b|(?:प्लान|प्रोग्राम|इरादा).{0,12}(?:बदल|चेंज|कैंसिल)|(?:பிளான்|ப்ளான்|திட்டம்).{0,12}(?:மாறி|மாத்தி|சேஞ்ச்)/iu;

/** "Haan kitna dena hai, paise khatam ho gaye mere", "yes, when? I have a train in the evening": they may not be there, or cannot pay. */
const OTHER_PLANS =
  /\b(?:broke|(?:no|out of) money|(?:paisa|paise|pese) (?:khatam|khtm|nahi+n?|nhi)|(?:(?:train|flight|bus) (?:hai|h|pakad\w*|at|is)|(?:have|got|catch\w*|take|taking) (?:a |my |the )?(?:train|flight|bus))|(?:nikal|ja|jaa) (?:raha|rahi|rahe|rha|rhi|rhe)|leaving|travell?ing|out of (?:town|station)|gaon (?:ja\w*|ke liye)|(?:ooruk+u|veliyoor\w*) po\w*)\b|पैसे (?:खत्म|ख़त्म|नहीं|नही)|(?:ट्रेन|फ्लाइट|फ़्लाइट) (?:है|पकड़|पकड़)|(?:निकल|जा) (?:रहा|रही|रहे)(?! है ना)|(?:गाँव|गांव) (?:जा|के लिए)|(?:பணம்|காசு) (?:இல்ல|தீர்ந்)|(?:ட்ரெயின்|ட்ரைன்|ரயில்|ஃப்ளைட்|பஸ்) (?:இருக்கு|பிடிக்)|ஊருக்கு (?:போ|கிளம்)|கிளம்ப/iu;

/** "Yes, half online and half in cash" is not the payment we read back. */
const HALF = /\b(?:half|aa?dh[aei]|partly|baaki|remaining|pa+dhi)\b|(?:आध|बाकी|बाक़ी)\S*|பாதி|மீதி/iu;

/** "Haan aap jhooth bolte ho", "sure sure, last time also same drama": the yes of somebody who does not believe us. */
/** "Yes I'm angry, three days I have been waiting": the yes is to being angry. */
const ANGRY =
  /\b(?:court|police|lawyer|legal|case kar\w*|fir)\b|कोर्ट|पुलिस|वकील|கோர்ட்|போலீஸ்|வக்கீல்|\b(?:angry|annoyed|furious|fed up|gussa)\b|गुस्सा|ग़ुस्सा|கோவ|கடுப்ப/u;
const DISBELIEF =
  /\b(?:jh?oo?th(?:e|a|i)?(?= (?:ho|hai|bol\w*|log|company|bahut)\b|\W*$)|lying|lies|liars?|lie|drama|as usual|every ?time|heard (?:that|this|it)|(?:said|told|say|promised) (?:the )?(?:same|that|this|so)|same (?:thing|story|answer|excuse)|never (?:come|came|show|deliver)|(?:yahi|yehi|wahi|aisa hi) (?:bola|kaha|bolte|kehte))\b|झूठ|ड्रामा|(?:यही|वही) (?:बोल|कह|कहा)|பொய்|நாடகம்|இதே(?:தான்|தானே)? சொன்ன|\bpoi (?:sol|pes)\w*/iu;

/** After "shall we send it back?": "don't bring it again", "dobara mat bhejna". Not "don't send it back". */
const DONE_WITH_IT = new RegExp(
  [
    // "Yes return. Wrong colour also": the reason
    "\\b(?:(?:it'?s|its|it is|it was|the|also|and|because|galat|a) )*(?:wrong|different|bad|galat) (?:colou?r|size|item|product|piece|design|one|rang)(?: (?:also|too|bhi|hai|tha|was|sent|came))*\\b",
    "\\b(?:(?:please|so|and) )?(?:do ?n[o']?t|dont|never|no need to) (?:bring|send|deliver|come|try)(?: (?:it|this|anyone|here|to me))*(?: (?:again|any ?more|ever))\\b(?! back)",
    // "Haan, baad me dusra order kar dunga", "I will order again later"
    "\\b(?:i(?:'?ll| will) |will )?(?:order|buy|get)(?: it| another| one| a new one)*(?: again)?(?: later| next time| some other time| another time)(?: again)?\\b",
    '\\b(?:baa?d (?:me|mein) |agli baa?r |phir (?:kabhi )?)?(?:(?:dus[r]?a|doosra|naya|phir se|wapas) )(?:order )?(?:kar|kr|mang[wv]?a) ?(?:lu|du|lo|do)?(?:u?ng[ai]|enge)\\b',
    '(?:बाद (?:में|मे) |अगली बार |फिर (?:कभी )?)?(?:दूसरा|दुसरा|नया|फिर से) (?:ऑर्डर )?(?:कर|मंगा|मंगवा) ?(?:दूं|दूँ|लूं|लूँ|ूं|ूँ|दे|ले)?(?:गा|गी|ंगे)',
    '\\bi never (?:wanted|ordered|asked for) (?:it|this)\\b',
    '\\b(?:dobara|dubara|phir se|fir se|wapas se) (?:mat|na|nahi) (?:bhej|la|aa)\\w*',
    '(?:अब )?(?:दोबारा|दुबारा|फिर से) (?:मत|न|ना) (?:भेज|ला|आ)\\S*',
    '(?:மறுபடி|திரும்ப|மீண்டும்)\\S*(?: கொண்டு)? (?:(?:வர|அனுப்ப|கொண்டுவர)ாதீ\\S*|(?:வர|அனுப்ப) ?(?:வேண்டாம்|வேணாம்))',
  ].join('|'),
  'giu',
);
/** "Guarantee do", "give me a guarantee": they do not believe us yet, whatever yes-word stands in front. */
export const WANTS_A_GUARANTEE =
  /\b(?:g[ua]+r+[ae]n?tee?|garanti|waada|vaada) (?:do|do+ge|de do|dedo|dijiye|dena|de sakte|kar(?:o|te)|kudu\w*|kodu\w*|tharuv\w*)\b|\b(?:give|need|want) (?:me |us )?(?:a |your |some |full |100% )*(?:guarantee|assurance)\b|(?:गारंटी|गारन्टी|वादा) (?:दो|दोगे|दे दो|दीजिए|देना|कर(?:ो|ते))|(?:கேரண்டி|கியாரண்டி|உத்தரவாதம்) (?:குடு|கொடு|தருவ|தாங்க)\S*/iu;
/** "Pakka aayega na kal? guarantee do", "sahi me aayega na? jhooth mat bolna": the "sure" in it asks us, and agrees to nothing. */
export const DOUBTS_US =
  /^\W*(?:(?:are|r|so) )*(?:you|u) (?:sure|certain|serious)(?: (?:about (?:it|this|that)|he will come|na|no))?\W*$|^\W*(?:(?:please|pls|sir|bhai|bhaiya|yaar|arre|kal|haan?|to|toh|aap|ab|is baar) )*(?:pakka|pakk[ie]|sahi (?:me|mein)|sach (?:me|mein)|sach ?much|confirm|sure|zaroor|jarur|पक्का|सच में|सही में|ज़रूर|जरूर) (?:[\p{L}\p{M}]+ ){0,2}(?:(?:aa?ye?g|aaeg|mileg|hog|aa jaa?ye?g)[ai]|aa?o?ge|aa?ye?nge|आएगा|आयेगा|आएंगे|आओगे|मिलेगा|होगा)(?: (?:na|kya|kal|ना|न|क्या))*\s*[?？]/iu;

/** "Yes, I'll be home all day", "please come as soon as possible", "any time is fine": the time we read back suits them. */
/** "Papa paise de denge", "phone chalu rakhunga", "cash ready ah vechiruken", "koi na koi ghar pe rahega": they get ready for the visit. */
const GETS_READY =
  /(?:पैसे|पैसा|कैश|पेमेंट) (?:भी |तो )?(?:पापा|मम्मी|माँ|मां|भाई|भैया|दीदी|पत्नी|पति|बेटा|बेटी|वो|वह) (?:ही |भी )?(?:दे|कर )(?:ंगे|ंगी|देंगे|देंगी|गा|गी)|\b(?:paise|paisa|cash|payment) (?:bhi |to )?(?:papa|mummy|maa|bhai|bhaiya|didi|wife|husband|beta|beti|wo|woh) (?:hi |bhi )?(?:deng[ei]|de deng[ei]|degi|dega)\b|(?:(?:அப்பா|அம்மா|அண்ணன்|அக்கா|தம்பி|மனைவி|கணவர்|அவங்க|அவர்) )?(?:பணம்|பணமும்|காசு|காசும்|கேஷ்|கேஷும்) (?:(?:அப்பா|அம்மா|அண்ணன்|அக்கா|தம்பி|மனைவி|கணவர்|அவங்க|அவர்) )?(?:குடு|கொடு|தரு)\S*|(?:கரெக்ட்|சரியான) (?:டைம்|நேரத்த)\S* வாங்க|\bcorrect time ?(?:ku|la)? (?:vaanga|vanga)\b|\b(?:papa|mummy|maa|bhai|bhaiya|didi|wife|husband|beta|beti|dad|mom|mum|father|mother|brother|sister|amma|appa|anna|akka|thambi) (?:(?:paise|paisa|cash|amount|payment|panam|kaa?su|money) )?(?:de (?:denge|dega|degi|deng[ei])|kar deng[ei]|will pay|will give(?: the)? (?:cash|money)|kuduppa\w*|kudupp\w*|tharuva\w*)\b|(?:पापा|मम्मी|माँ|मां|भाई|भैया|दीदी|पत्नी|पति|बेटा|बेटी) (?:(?:पैसे|पैसा|कैश|पेमेंट) )?(?:दे|कर) (?:देंगे|देंगी|देगा|देगी)|\b(?:cash|paise|paisa|change|amount|panam|kaa?su) (?:ready |tayyar |taiyar )?(?:rakh(?:unga|ungi|enge|a hai|i hai)|(?:ah |a )?ve[ck]h?h?i(?:ru|du)\w*)\b|(?:कैश|पैसे|पैसा|खुल्ले|छुट्टे) (?:तैयार |रेडी )?रख(?:ूंगा|ूँगा|ूंगी|ूँगी|ेंगे|ा है|े हैं)|\bphone (?:chalu|on|paas|saath|switch(?:ed)? on)(?: (?:me|mein|la|pe))? (?:rakh(?:unga|ungi|enge)|rahega|ve[ck]h?h?i(?:ru|du)\w*|irukkum)\b|\bi(?:'?ll| will) keep (?:my |the )?phone (?:on|with me|near me)\b|(?:फोन|फ़ोन|मोबाइल) (?:चालू|ऑन|पास|साथ)(?: में)? (?:रखूंगा|रखूँगा|रखूंगी|रखूँगी|रखेंगे|रहेगा)|\b(?:ghar (?:pe|par|me) )?koi (?:na|n) koi (?:to |toh )?(?:ghar (?:pe|par|me) )?(?:hoga|rahega|milega|mil jayega)\b|(?:घर (?:पर|पे|में) )?कोई (?:न|ना) कोई (?:तो )?(?:घर (?:पर|पे|में) )?(?:होगा|रहेगा|मिलेगा|मिल जाएगा)|\b(?:some ?(?:one|body)) will be (?:at )?(?:home|there)\b|\bwait pan+(?:r[ae]n|uren|uven|rom)\b|வெயிட் (?:பண்றேன்|பண்ணுறேன்|பண்றோம்)|காத்திருக்(?:கேன்|கிறேன்)|\b(?:main |mai )?(?:wait|intezaa?r) kar(?:unga|ungi|enge)\b|(?:मैं )?(?:वेट|इंतज़?ार) कर(?:ूंगा|ूँगा|ूंगी|ूँगी|ेंगे)|(?:கேஷ்|காசு|பணம்) (?:ரெடியா |தயாரா )?வெ?ச்சிரு\S*|(?:வீட்ல|வீட்டில்) யாராவது இருப்பாங்க|\bveetl?a yaara[vw]adh?u irup+anga\w*|(?:पैसे|पैसा|कैश) निकाल (?:लिए|लिया|रखे|के रखे) ?(?:हैं|है|हूं|हूँ)?|\b(?:paise|paisa|cash) nikaa?l (?:liye|liya|ke rakhe)(?: (?:hai|hain))?\b/giu;
const ANY_TIME =
  /\b(?:and )?i(?:'?ve| have)? (?:just |finally |also )*(?:got|get) (?:paid|my salary)(?: (?:today|now|just now|yesterday))?\b|\b(?:i(?:'?ll| will| have|'?ve)? )?(?:keep|have|got|arrange)(?:ing)? (?:the |my |exact |full )*(?:cash|money|amount|change) (?:ready|with me|in hand)\b|\b(?:(?:please|pls|and) )*(?:do|send|bring|deliver|come|make)(?: it)? (?:fast|quick(?:ly)?|soon)\b|\b(?:i |we )?need (?:it|this|that) (?:urgently|badly|for (?:a |the |my |our |an )?(?:\w+ ){0,2}(?:wedding|function|party|birthday|festival|marriage|trip|gift|event|pooja|puja|exam|interview))\b|\b(?:tension|chinta|fikar) (?:mat|na) (?:lo|le|lena|lijiye|kar\w*)\b|(?:टेंशन|चिंता|फ़?िक्र) (?:मत|न|ना) (?:लो|लेना|लीजिए|कर\S*)|\b(?:(?:thoda|thora|zara|jara|please|pls) )+jaldi (?:aana|aa ?jana|aaiye\w*|bhejna|bhej dena|lana|le aana|karna|kar dena)\b|(?:(?:थोड़ा|थोड़ा|ज़रा|जरा|प्लीज) )+जल्दी (?:आना|आ जाना|आइए\S*|भेजना|भेज देना|लाना|ले आना|करना|कर देना)|(?:கரெக்ட் |சரியான |கரெக்டா )?டைமுக்கு (?:வாங்க|வந்துடுங்க|வந்திடுங்க|வாருங்கள்)|\b(?:correct )?time ?(?:ku|kku) (?:correct ?ah? )?(?:vaa?nga|vandhu?dunga|vandh?idunga)\b|(?:कैश|पैसे|पैसा|रुपये|नकद) (?:तैयार|रेडी) (?:(?:रहेंगे|रहेगा|रखूंगा|रखूँगा|रखूंगी|रखूँगी|रखेंगे|रखा|रखे)(?: (?:है|हैं|हूँ|हूं))?|है|हैं)|\b(?:cash|pais[ae]|pese|panam|kaa?su) (?:ready|taiya+r|redy)(?: ?(?:a|ah))?(?: (?:rahenge|rahengi|rahega|irukk?um|iruku|irukku|va?ch?i?rukk?en|vechuruken|r[ak]*kh\w*|hai|h|hain))*(?![\p{L}\p{M}])|\b(?:panam|kaa?su|cash) (?:eduthu |ready ah )?(?:vech\w*|vach\w*)|\b(?:the |my )?address (?:is |to |toh |bhi )*(?:the )?(?:same|correct|right|wahi|wohi|sahi)(?: (?:hai|h|only|one))*\b|(?:पता|एड्रेस) (?:तो |भी )?(?:वही|सही) है|(?:அட்ரஸ்|முகவரி) (?:அதே|சரி)\S*|(?:சரியான |கரெக்ட் )?நேரத்துக்கு (?:வாங்க|வந்துடுங்க)|\b(?:(?:and|please|pls|but) )*(?:do ?n[o']?t|dont|never) be late\b(?: (?:like|as) (?:the )?(?:last|previous) time| again| this time| please| pls)*|\b(?:late|der) (?:mat|na) (?:kar\w*|kr\w*|hona)\b(?: (?:pichh?li|pichh?le|last) (?:baa?r|time) (?:ki tarah|jaise?))?|(?:देर|लेट) (?:मत|न|ना) (?:कर\S*|होना)(?: (?:इस बार|अब की बार|फिर से))?|\b(?:(?:and|please|pls) )*(?:(?:be|come) )?on time\b(?: please| pls)?|\b(?:(?:the|my|sab|full|exact) )?(?:ab |abhi |cash |pais[ae] |pese |money |amount |change )+(?:bhi |is |are |will be )*(?:ready|taiya+r|rakh (?:lunga|lungi|lenge))(?: (?:hai|h|hain|rakhunga|rakhungi|rakhenge|rahega|rakha))*\b|(?:कैश|पैसे|पैसा|रुपये)(?: भी)? (?:तैयार|रेडी)(?: (?:है|हैं|रखूँगा|रखूंगा|रखूँगी|रखूंगी|रहेगा))*|(?:காசு|கேஷ்|பணம்) (?:ரெடி|தயார்)\S*|(?:லேட்|தாமத\S*) (?:பண்ணா|ஆக்கா|செய்யா)த\S*|\blate (?:pannadh?\w*|aakadh?\w*)|\btime (?:pe|par) (?:aa ?jana|aana|aa jaiye)\b|(?:समय|टाइम) (?:पर|पे) (?:आ जाना|आना|आइएगा)|\b(?:(?:i(?:'?ll| will| am|'?m)|we(?:'ll| will| are)) (?:be )?)?(?:at )?(?:home|available|free|here|there) (?:all|the whole|whole) day(?: long)?\b|\b(?:all day|any ?time)(?: (?:i(?:'?ll| will) be (?:at )?(?:home|there|available)|(?:is|will be) (?:fine|ok|okay|good)|works))?\b|\b(?:please )?(?:come|send it|bring it|deliver it) as (?:soon|early) as (?:possible|(?:you|u) can)\b|\bas (?:soon|early) as possible\b|\b(?:main |mai |me )?(?:poora|pura|poore|pure|sara) din (?:main |mai )?(?:ghar (?:pe|par|me|mein) )?(?:hi )?(?:hu|hoon|hun|rahunga|rahungi|hai|rahenge)\b|(?:मैं )?(?:पूरा|पूरे|सारा) दिन (?:मैं )?घर (?:पर|पे|में)?(?: ही)? ?(?:हूँ|हूं|रहूँगा|रहूंगा|रहूँगी|रहूंगी|रहेंगे|है)|நாள் ?(?:முழுக்க|முழுவதும்|பூரா\S*) (?:நான் )?(?:வீட்ல|வீட்டில்|வீட்டுல) ?(?:தான் )?(?:இருப்பேன்|இருக்கேன்|இருப்போம்)/giu;
/** "Yes, I'll pay as soon as I get the link." */
const PAYS_THEN =
  /\b(?:i(?:'?ll| will) |and |will )*pay(?: it)?(?: immediately| right away| at once)? (?:as soon as|when|once|after) (?:i (?:get|receive) (?:the |your )?(?:payment )?(?:link|it)|(?:the |your )?(?:payment )?link (?:comes|arrives|is here))\b|\blink (?:aa?te|milte|mil te) hi (?:pay(?:ment)? )?(?:kar|kr|de) ?(?:dunga|dungi|denge|deta|deti)\w*(?: (?:hu|hoon))?|लिंक (?:आते|मिलते) ही (?:पे(?:मेंट)? )?(?:कर|दे) (?:दूँगा|दूंगा|दूँगी|दूंगी|देंगे)|லிங்க் (?:வந்ததும்|வந்தவுடனே?|கிடைச்சதும்) (?:பே |பேமெண்ட் )?(?:பண்ணிடு|பண்ணு|கட்டிடு|கட்டு)\S*/giu;
const I_AM_SURE =
  /\b(?:(?:poora|pura|full) )?(?:yakeen|yakin) (?:hai|h)\b|(?:पूरा |पक्का )?यक़?ीन है|\b(?:i(?:'?m| am) )?looking forward(?: to (?:it|that|the delivery))?\b|\b(?:i(?:'?m| am) )?(?:(?:very|quite|100%|absolutely) )?(?:sure|certain)\b/giu;

function beside(yes: { more: string; sure: boolean; but: boolean }, echoed: Pending): YesAnd | undefined {
  // "Not before 7", after we said "after 7": the same hour.
  yes = { ...yes, more: yes.more.replace(/\b(?:but )?not before (?=\d)/i, 'after ') };
  // "Haan, 6 ke baad", after we said that we pass "after 6" on and cannot fix it: agreed.
  if (
    echoed.action === 'reattempt' &&
    echoed.hours &&
    !extractDay(yes.more, new Date()) &&
    sameHours(hoursInside(yes.more, echoed.slot!), echoed.hours)
  )
    yes = { ...yes, more: withoutDayAndSlot(yes.more).replace(HOUR_LEFT, ' '), sure: true, but: false };
  // "Yes. But if nobody comes this time, I will cancel": agreed, with a warning for the next time. "Yes, and no more messages" is
  // agreed too: a STOP has been heard before we get here, so this one wants the parcel. The desk is told (engine.ts).
  const plain = { rto: DONE_WITH_IT, prepaid: PAYS_THEN, reattempt: ANY_TIME, address: ANY_TIME }[echoed.action];
  // "Yes, gate no 3 se aana": the number is a gate's, and the time stands.
  const gate = echoed.action === 'reattempt' && yes.more.search(GATE) >= 0;
  if (gate) yes = { ...yes, more: yes.more.replace(GATE, ' ').replace(/^[\s.,]+|[\s.,]+$/g, '') };
  if (gate && !yes.more) return yes.sure ? { ok: true, topic: 'note' } : { ok: false };
  if (echoed.action === 'reattempt') yes = { ...yes, more: strip(GETS_READY, yes.more) };
  const said = strip(IF_BROKEN, strip(THREAT, strip(plain, strip(I_AM_SURE, yes.more.toLowerCase().replace(IF_POSSIBLE, ' ')))));
  const more = withoutStop(said);
  const notes = echoed.action === 'rto' ? [] : notesIn(more);
  let rest = (echoed.action === 'rto' ? more : withoutNotes(more)).trim();
  // "Call me first and don't give it to the guard": the "and" between two notes. Alone, "and?" is an impatient customer.
  if ((notes.length || gate) && /^[\s.,]*(?:and|&|aur|और)[\s.,]*$/.test(rest)) rest = '';
  if (
    echoed.action === 'reattempt' &&
    yes.sure &&
    !DISBELIEF.test(rest) &&
    !OTHER_PLANS.test(rest) &&
    !/[?？]/.test(rest) &&
    !LOSING_INTEREST.test(rest) &&
    !CONDITION.test(rest)
  ) {
    const seen = strip(LAST_TIME, strip(AT_THE_DOOR, rest));
    const topic = topicOf(rest);
    if (seen !== rest && wordsOf(seen).every((w) => isCourtesy(w) || GLUE.has(w)) && !takesItBack(seen))
      return { ok: true, topic: topic && HARMLESS.includes(topic) ? topic : 'note' };
  }
  if (
    CONDITION.test(rest) ||
    (echoed.action === 'reattempt' && OTHER_PLANS.test(rest)) ||
    DISBELIEF.test(rest) ||
    ANGRY.test(rest) ||
    PLANS_CHANGED.test(rest) ||
    HALF.test(rest)
  )
    return { ok: false };
  const topic = /[?？]/.test(rest) || wordsOf(rest).some((w) => !isCourtesy(w)) ? topicOf(rest) : undefined;
  if (topic && !(echoed.action === 'rto' ? BESIDE_RETURN : BESIDE_YES).includes(topic)) return undefined;
  // "Ok, how much is it?": a mild word in front of a question only says that they have read us.
  if (topic && !yes.sure && !['thanks', 'missed', 'rider'].includes(topic)) return undefined;
  if (more !== said && !/\d/.test(more) && wordsOf(more).every((w) => LEFT_OF_A_STOP.has(w)) && echoed.action !== 'rto') return { ok: true };
  // "Ok but call me first": first, before we book anything? Then we ask.
  // "Ok but don't be late" holds nothing that we could wait for: the time stands.
  if (!yes.sure && yes.but && (notes.length || /[\p{L}\p{N}]/u.test(rest) || said === yes.more.toLowerCase())) return { ok: false };
  // "Yes and", "yes my order": nothing in the rest that we know. Half a sentence is no yes.
  if (!topic && rest === yes.more.toLowerCase()) return { ok: false };
  if (!rest.replace(/[^\p{L}\p{N}]+/gu, '')) return { ok: true, topic: notes.length ? 'note' : undefined };
  const left = topic ? withoutTalk(rest, topic).replace(/[?？]/g, ' ') : rest;
  if (LOSING_INTEREST.test(left) || takesItBack(left)) return { ok: false };
  const unknown = wordsOf(left.replace(NAMED, ' ')).filter((w) => !isCourtesy(w) && !GLUE.has(w)).length;
  // A word or two may be a name. Not after an address was read back, and not behind "in" or "to": it could be another place.
  if (yes.sure && topic && HARMLESS.includes(topic) && echoed.action === 'reattempt' && unknown <= 5) return { ok: true, topic };
  if (unknown > (yes.sure && (topic || notes.length) && echoed.action !== 'address' && !PLACE.test(left) ? 2 : 0)) return { ok: false };
  return { ok: true, topic: topic ?? (notes.length ? 'note' : undefined) };
}
