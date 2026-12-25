// Deterministic understanding: word lists for four languages, no model involved.
// The rules answer first. They are exact on the things that must never be guessed
// (opt-out, yes/no, dates, pincodes) and they keep the system working when the LLM is down.
// When they are not sure, they say so, and understand.ts may ask the LLM.
import { isOutcome, type AddressPart, type ConvState, type Intent, type ParsedAddress, type Pending, type Topic, type Understanding } from '../types.ts';
import { detectLanguage, languageAskedFor } from './language.ts';
import { IS_BACK, aboutMoney, dropNegatedDays, dropNegatedSlots, extractDay, extractSlot, hoursInside, namesALateHour, onTheDay, plainTime, resolveDay, sameHours, saysAnyTime, saysEarliest, withoutDayAndSlot } from './dates.ts';
import { cuedLandmark, extractPincodeCandidate, hasName, hasTalk, landmarkFromReply, parseAddress } from './address.ts';
import { dropsAddress, fixAddress, namedWrong, ONLY_THE_PIN } from './addressFix.ts';
import { canBeFound, continuesLine, fixOneNumber, hasDoor, isBare, isHousePart, hasPlaceWord, joinLines, namesABuilding, namesALandmark } from './addressLine.ts';
import { ELSEWHERE, MEETING_POINT, NO_LANDMARK, REST_SAME, saysNothing } from './addressWords.ts';
import { agreesInOwnWords, doNotReturn, namesItAgain, hasNo, isComplete, isMild, isNo, isYes, leavesItOpen, startsWithNo, startsWithYes, withoutGreeting } from './confirm.ts';
import { hasAddressWord, looksLikeAddress, namesAPlace, saysAddress } from './mask.ts';
import { ABUSE, NAMED } from './abuse.ts';
import { MEANS_WHAT } from './hours.ts';
import { isOptOut } from './optout.ts';
import { notesIn, withoutNotes } from './notes.ts';
import { asksForACall } from './phoneBell.ts';
import { tidy, wordsOf } from './tidy.ts';
import { yesAnd } from './yesAnd.ts';
import { BAD_SERVICE, CHARGES, NO_REQUEST, RETURN_RULES, strip, TELL_LATER, topicOf, WINDOW, withoutTalk, WAS_AWAY } from './talk.ts';

export type RuleContext = { state: ConvState; pending: Pending | null; reason: string; now: Date };
export type RuleResult = {
  u: Understanding;
  /** false = the rules are guessing; the LLM may overrule. */
  confident: boolean;
  /** true = the message contains address text and must never be sent to the LLM. */
  noLlm: boolean;
};

// A request for something nobody may promise: discount, refund, free delivery.
export const PROMISE =
  /discount|refund|cash\s?back|coupon|voucher|free (delivery|shipping)|% ?off|percent off|\b(rs|rupees?|rupa?y\w*|₹) ?(\d+ )?(off|less|kam)\b|\d+ ?(rs|rupees?|rupa?y\w*|₹)? (off|less|kam ka?r\w*)\b|\boffers?\b|paise? wapas|paisa wapas|money back|compensation|\bchh?(?:oo|u)t\b(?! (?:ga?y|gai|ja))|price kam|paise? kam|\bkam ka?r ?(do|o|ke|dijiye|dena|doge|sakte|skte)|\bsasta\b|\bmuft\b|\bfree (mein|me|of cost)\b|for free|\b(?:something|anything|koi cheez|kuchh?) free\b|\bfree (?:gift|kuchh?)\b|\bwaive|concession|(reduce|lower|less) (the )?(price|amount|cost)|charges? (to |toh |hi |bhi )?(ha?ta|kam|maa?f|mat lo|remove|cut)|(remove|waive|cut|skip|less|take off|drop) (the |my |ur |your )?(cod |delivery |extra )?(charges?|fees?)|\bkam ho (ja|sak|sk)|\bkuch kam\b|\d+ ?(?:rs|rupees?|rupa?y\w*|₹)? (?:bhi |to )?kam\b|\bkam (?:bhi )?(?:nahi+n?|nhi) (?:ho|kar)\w* ?(?:sak|sk)\w*|(चार्ज|पैसे|दाम)(ेज)? (तो |कुछ )?(हटा|माफ़?|कम)|मुफ़्त|मुफ्त|फ्री में|कम कर(ो|िए| दो| दीजिए| देंगे| सकते)|सस्ता|ऑफर|இலவச|விலை.{0,8}குறை|छूट(?! (?:ग|जा))|डिस्काउंट|रिफंड|पैसे वापस|தள்ளுபடி|கம்மி (பண்ண|செய்)|குறைச்சு|குறைக்க|ஆஃபர்|(?:பணம்|பணத்த|காச|ரூபா)\S* திரு(?:ம்ப|ப்பி)|ரீஃபண்ட்|கேஷ் ?பேக்/i;

/** "Send me my refund and take it back": they think that they have paid. That returns the parcel. "Refund do phir lunga" bargains. */
const REFUND = /\b(?:my |the |full )?(?:refund|money back|pais[ae] (?:wapas|vapas))\b(?: (?:my|the) money)?|रिफंड|पैस[ेा] वापस(?: (?:कर|दे|दो)\S*)?|ரீஃபண்ட்|(?:பணம்|பணத்த|காச)\S* திரு(?:ம்ப|ப்பி)/iu;
const BARGAINS = /\b(?:or|else|if|unless|until|then|first|before|warna|varna|phir|fir|tab|tabhi|pe?hle|pahle|(?:nahi+n?|nhi) to+h?)\b|वरना|फिर|पहले|तभी|नहीं तो|முதல்ல|அப்புறம்|இல்ல/iu;

const REFUSAL =
  /never ordered|\b(?:take|carry) (?:it|this|that|the (?:parcel|order)) (?:back\b|away\b(?! from))|\b(?:no|what) (?:use|point)(?: (?:is|of))?(?: it| this)? now\b|\bwhat for now\b|\bwhat(?:'?s| is) the (?:use|point)(?: of (?:it|this))? now\b|(?<!\b(?:cash|pais[ae]|pese|payment)(?: \w+)? )\ble ja(?:o|iye)\b(?!(?: \w+){0,2} (?:nay[ai]|dus[r]?[ai]|badal))|\b(?:kis|kya) kaam k[aei]\b|(?<!(?:कैश|पैस[ेा])(?: \S+)? )ले जा(?:ओ|इए)(?![\p{L}\p{M}])(?!(?: \S+){0,2} (?:नय[ाी]|दूसर[ाी]|बदल))|किस काम (?:का|की|के)|(?:இனிமே|இனி|இப்ப)\S* எதுக்கு|(?<!(?:காசு|பணம்|கேஷ்)\S* )எடுத்துட்டு போ(?:ங்க|யிடு|ய்டு)\S*|\bedu?thu?ttu po(?:nga|idu)\w*|(nobody|no ?one|none of us) (\w+ ){0,4}order|kisi ne (order |kuch )?(bhi )?(order )?nahi|किसी ने (भी )?(ऑर्डर )?(नहीं|नही)|யாரும்.{0,12}ஆர்டர்|not ordered|did ?n[o']?t (order|place)|didnt order|not my order|not mine|no longer (need|want|require)|(don'?t|do not|dont) need|not needed|already le liya|already (bought|purchased)|bought (it )?(elsewhere|from)|mera order nahi|maine nahi+n? kiya|mera koi order (?:nahi|nhi)|(zaroorat|jarurat|zarurat) nahi|nahi+n? (mang[wv]?a+ya|kharida)|mang[wv]?a+ya (hi )?nahi|\b(nahi+n?|nhi|nai|ni) len[ai]|\b(nahi+n?|nhi) lu+ng[ai]|\b(?:won'?t|will not|not going to|not gonna) (?:take|accept|receive|buy)\b|\bnot required\b|\bno need\b|\bdo not send\b|\bdon'?t send\b|\brehne (?:do|dijiye|de)\b|\b(?:dus[r]?i|kisi aur|other) (?:site|jagah|shop|store) se le\b|mat bhej|wrong order|order nahi+n? kiya|order hi nahi|order nhi kiya|\bcancel|return (it|this|the|kar|back)|take it back|send it back|don'?t want|do not want|dont want|not interested|\b(nahi+n?|nhi|nai|ni) cha+h?i+ye|wapas (le|kar|bhej)|\bl[ao]+uta (do|di|de)|\blautao\b|mana kar|\brefuse|\breject|\bvenda+m?\b|\bvenam\b|order pannala|order pannave? ?illa|\b(?:return|cancel) (?:pann\w+|kar ?d\w+)|ऑर्डर नहीं|ऑर्डर ही नहीं|म[ंँ]ग(वा)?ाया (ही )?नहीं|म[ंँ]गवाया (ही )?नहीं|नहीं म[ंँ]ग(वा|ा)या|खरीदा (ही )?नहीं|(?:नहीं|नही) (?:लेना|लेनी|रखना|लूँगा|लूंगा|लूँगी|लूंगी|लेंगे)|रहने (?:दो|दीजिए|दे)(?![\p{L}\p{M}])|nahi+n? rakhna|ज़रूरत नहीं|जरूरत नहीं|मत भेज|தேவையில்லை|தேவை இல்லை|வாங்கவே? ?(இல்லை|இல்ல|வில்லை)|வாங்கவில்லை|வாங்கலை?(?![\p{L}\p{M}])|ஆர்டர்.{0,6}(பண்ண|செய்ய)(ல|வில்லை|வே இல்ல)|(?:नहीं|नही) चाहिए|वापस|लौटा|मना कर|रद्द|कैंसिल|कैंसल|(?:எடுத்துக்க|வாங்கிக்க|வாங்க) ?மாட்டேன்|வேண்டாம்|வேண்டாங்க|வேணாம்|வேணாங்க|(?<![\u0B80-\u0BFF])ரத்து|கேன்சல்|திருப்பி|ஆர்டர் செய்யவில்லை/iu;
/** Beside a read-back of an address and a time: only the address, please. */
const NOT_THE_VISIT = new RegExp([
  '\\b(?:only|just|sirf|bas) (?:the |my )?(?:address|pata)\\b(?: (?:hi|only|now|for now|abhi|save|update|kar\\w*|kr\\w*|do))*',
  '\\b(?:the )?(?:booking|delivery|day|date|time|timing|din|baaki|baki|rest|slot) (?:no|nahi+n?|nhi|mat|later|vendam|baad (?:me|mein|mai)|i(?:\'?ll| will) (?:tell|decide|confirm))\\b(?: (?:you|u|later|now|abhi|bata\\w*|karunga|karungi|dekhenge|karo|karna))*',
  '(?:सिर्फ़?|बस) (?:पता|एड्रेस)(?: (?:ही|अभी|सेव|कर|दो))*|(?:बुकिंग|डिलीवरी|दिन|टाइम|बाकी)(?: का)? (?:नहीं|मत|बाद में)(?: \\S*(?:बता|कर|देख)\\S*)?',
  '(?:அட்ரஸ்|முகவரி) மட்டும்(?: (?:போதும்|மாத்து\\S*|சேவ்))?|(?:நாள்|டைம்|புக்கிங்|டெலிவரி) (?:வேண்டாம்|வேணாம்|அப்புறம்|பிறகு)(?: சொல்\\S*)?',
].join('|'), 'giu');
const REFUSAL_NEGATED =
  /\b(don'?t|do not|dont|never)\s+(cancel|return|send it back|take it back)|(cancel|return|wapas) (mat|mt|na|nahi)\b|(रद्द|वापस|कैंसिल) (मत|न|ना)(?![\p{L}\p{M}])|((?<![\u0B80-\u0BFF])ரத்து செய்ய|திருப்பி (அனுப்ப|எடுக்க)|கேன்சல் (பண்ண|செய்ய)) ?(வேண்டாம்|ாதீ)/iu;

const PREPAID =
  /\bupi\b|\bonline\b|pay now|payment link|\bqr\b|\bscanner\b|\bscanning\b|\bprepaid\b|pre-paid|gpay|google pay|phonepe|phone pe|paytm|net ?banking|\bbhim\b|(pay|payment) (it )?(with|by|via|using|through) (my |a |the )?(card|phone|bank|upi|wallet)|card payment|advance payment|pay in advance|by card|card se|debit card|credit card|link (?:bhej|anup|send|share|de|do|dijiye|dedo|chahiye|kud)|(?:send|share)(?: me)?(?: the| a)? link|(?:abhi|ippov?[ea]|ippo) pay|ऑनलाइन|यूपीआई|पेटीएम|पेटीऍम|फ़?ोन ?पे(?![\p{L}\p{M}])|गूगल ?पे|जी ?पे(?![\p{L}\p{M}])|नेट ?बैंकिंग|कार्ड से|(पेमेंट|भुगतान).{0,6}लिंक|लिंक (?:भेज|दे|दीजिए|चाहिए|शेयर)|பேமெண்ட்|லிங்க்|ஆன்லைன|யுபிஐ|ஜி ?பே|கூகுள் ?பே|போன் ?பே|பேடிஎம்|கார்டு/iu;

// Words that show the customer is talking about receiving the parcel.
const DELIVERY =
  /can we|how about|make it|schedule|bhijwa|भिजवा|aaoge|deliver|redeliver|re-?attempt|\bcome\b|\bsend\b|\bbring\b|\bdrop\b|available|\bhome\b|be there|\bfree\b|\bready\b|\bworks\b|\bfine\b|\bplease\b|\bpls\b|\bok\b|bhej|aa ?jao|aa ?jaiye|\baao\b|\baana\b|\blao\b|de do|chahiye|theek|\bthik\b|ghar pe|ghar par|milunga|rahunga|मिलू[ँं]?ग|रहू[ँं]?ग|रहेंगे|aaiye|aana|aa ?jana|\baaye|aaiyega|\bdijiye|\blaiye|pahu[nc]+h?|\b(?:aa|a)u+ng[ai]\b|\bjau+ng[ai]\b|\baa jau+ng|\blau+t|\bruk ?(?:jao|jaiye|sakte|na)\b|\b(?:wait|hold)\b|\bback (?:on|by|in)\b|\bvar(?:uven|en|a mudiyum)\b|\biru(?:pp|kk)en\b|वापस आ|लौट|रुक|आऊँग|आऊंग|பிறகு|வருவேன்|வர்றேன்|இருப்பேன்|இருக்கேன்|வர முடியா|(same|usi|wahi|us) (time|samay|waqt|slot)|vaa?nga\b|kudunga|anupp?unga|venum|आ जाइए|आ जाओ|आइए|आना|आ ?जा|ले आ|दे दो|दे देना|दे जा|दे दीजिए|पहुँचा|पहुंचा|डिल[ीि]वर|उसी समय|भेज|चाहिए|ठीक|घर पर|வாருங்கள்|வாங்க|வரலாம்|தாங்க|கொடுங்க|அனுப்புங்க|வரவும்|அனுப்புங்கள்|வேண்டும்|வேணும்|கொண்டு|குடுங்க|தரவும்|வந்து|டெலிவரி|அதே நேர/i;

/** They want the parcel. After "shall we return it?" this is a no, however it starts: "yes I want it". */
const WANTS_IT = /\b(i )?(do |still )?(want|need|keep|take) (it|this|(my|the) (order|parcel))\b(?! back)|\bi('ll| will) (keep|take|accept)\b|^[\s.,!]*(?:please |pls |ok |then |so )?(?:send|bring|deliver) (?:it|this|the parcel|my (?:order|parcel))(?: please| pls| then| again)?[\s.,!।]*$|^[\s.,!]*(?:ok |theek hai |thik h |ha |haan |to |toh )?(?:bhej|la|de) (?:do|dijiye|dena)(?: ji| pls| please| na| phir| fir)?[\s.,!।]*$|^[\s.,!]*(?:ठीक है |हाँ |हां )?(?:भेज|ला|दे) (?:दो|दीजिए|देना)[\s.,!।]*$|(?<!\b(?:nahi+n?|nhi|nai|ni) )\bchahiye\b|\b(rakh|le) (lunga|lungi|lenge)\b|(?<!नहीं )चाहिए|रख (लूँगा|लूंगा|लूँगी|लूंगी)|வேண்டும்|வேணும்|\bvenum\b/i;
/** "My son refused it by mistake": they are telling us what went wrong, not refusing now. "I ordered by mistake" is a refusal. */
const MISTAKE = /\bby mistake\b|\bmistakenly\b|\baccident(al)?ly\b|\bgalti se\b|गलती से|ग़लती से|தெரியாம|தவறுதலா|தப்பா/i;
const REFUSED_THEN = /\b(?:mana|refus\w*|reject\w*|cancel\w*)\b|मना|रिजेक्ट|कैंस[िल]\S*|மறுத்|வேண்டாம்னு|கேன்சல்/iu;
const ORDERED = /\border|ऑर्डर|म[ंँ]गा|ஆர்டர்/i;
/** Where one thought ends and the next begins. */
const CLAUSE = /[.,;!?।\n]+|\b(?:but|lekin|magar|instead|rather|or else|otherwise|warna)\b|वरना|लेकिन|मगर|ஆனால்|ஆனா(?![\p{L}\p{M}])/iu;

const PAY_WORD = '(?:online|upi|g ?pay|google pay|phone ?pe|paytm|card|link|scanner|prepaid|net ?banking)';
/** "I do not use online payment", "gpay chalana nahi aata", "online லாம் தெரியாது": the way they do not want to pay, or cannot. */
export const NOT_ONLINE = new RegExp([
  `\\b(?:don'?t|dont|do not|not|(?<!\\bno\\W+)no(?! no\\b| make it\\b)|never|can'?t|cannot|won'?t|without)\\s+(?:(?:use|have|want|do|pay|paying|like|trust|need|know|click(?:ing)?|open(?:ing)?|press(?:ing)?|tap(?:ping)?|on|your|this|that|such|payment|to|the|any|by|via|with|through|a|an|my|send|make|how|it)\\s+){0,4}${PAY_WORD}\\b(?:\\s+pay(?:ment|ing)?)?`,
  `\\b${PAY_WORD}\\s+(?:(?:pay|payment|transaction|transfer|se|wala|wali|kar|karna|krna|karne|mein|me|mode|ka|ki|hi|to|toh|app|is|will|use|chalana|chalani|mujhe|hume|mere|bas|wa?ge?rah?|sab|ellam|laa?m|enakku)\\s+){0,4}(?:nahi+n?|nhi|nai|mat|mt|not|na|venda+m|vena+m|illa|illai|mudiyathu|mudiyadhu|theriyathu|theriyadhu)\\b(?:\\s+chahiye)?`,
  "(?:ऑनलाइन|यूपीआई|पेटीएम|कार्ड|लिंक|गूगल ?पे|फ़?ोन ?पे)\\s+(?:(?:पेमेंट|भुगतान|से|का|की|में|कर|करना|करने|चलाना|वाला|तो|ही|मुझे|हमें|मेरे|बस|वगैर[हा]|सब)\\s+){0,5}(?:नहीं|नही|मत|ना)(?![\\p{L}\\p{M}])(?:\\s+चाहिए)?",
  `(?:ஆன்லைன\\S*|யுபிஐ|கார்டு|லிங்க்|ஜி ?பே|போன் ?பே|பேமெண்ட்|\\b${PAY_WORD})\\s+(?:(?:பேமெண்ட்|payment|pay|பே|எல்லாம்|லாம்|பண்ண|செய்ய|எனக்கு|எங்களுக்கு)\\s+){0,3}(?:வேண்டாம்|வேணாம்|முடியாது|இல்லை|இல்ல|தெரியாது|மாட்டேன்)`,
].join('|'), 'giu');
/** "I have no cash" is a reason to pay online. */
const NO_CASH = /\b(?:no|not enough|(?:do ?n[o']?t|dont) have(?: any)?|without) cash\b|\bcash (?:abhi |mere paas |bilkul )?(?:nahi+n?|nhi|illa\w*)(?= (?:hai|h)\b|\W|$)|(?:कैश|नकद) (?:नहीं|नही)|(?:கேஷ்|காசு) இல்ல\S*/giu;
/** "Leave it, come tomorrow": not the switch we offered. */
const LEAVE_IT = /^\W*(?:leave it|rehne do|rahne do|chh?odo|vendaa?m|venaa?m|रहने दो|छोड़ो|வேண்டாம்|வேணாம்|வேணாங்க)(?![\p{L}\p{M}])/iu;
/** "Cash hi dunga": how they will pay instead. */
const CASH = /\b(?:cash|cod)\b|नकद|नगद|कैश|ரொக்க|கேஷ்|பணமா(?![\p{L}\p{M}])/iu;

/** What follows explains the wish and does not change it: "first half, because after lunch I am going out". */
const REASON = /(?:\b(?:because|since i|as i|kyu?n?ki|kyoki|kyonki|bcoz|bcz|becoz|cuz|coz)\b|क्योंकि|क्यूंकि|क्यूँकि|ஏன்னா|ஏனென்றால்|ஏனா).*$/isu;
/** "Deliver today or else cancel it", "kal aa jao warna wapas kar do": the wish comes first, the threat after it. */
const OR_ELSE = /(?<=\S.*)(?:\b(?:or else|otherwise|or (?=cancel|return)|warna|nahi+n? to+h?|nhi to)\b|वरना|नहीं तो|இல்லன்னா|இல்லனா).*$/isu;
/** Rain and cricket: a day in such a sentence is no answer. */
const OTHER_NEWS = /\b(?:rain|weather|match|movie|cricket|score|ba+rish|mausam)\b|बारिश|मौसम|मैच|மழை|மேட்ச்/iu;
/** "Can't you come on Sunday?", "रात में नहीं आ सकते क्या?": asked like this, the "not" is no refusal. */
const CANT_YOU = /\b(?:can|could|would|wo)(?:n[o']?t| not) (?=(?:you|u|he|they|it)\b)|\b(?:nahi+n?|nhi) (?=(?:aa|kar|kr|de|bhej|ho) (?:sakt|skt|paoge|payega))|(?:नहीं|नही) (?=(?:आ|कर|दे|भेज) (?:सकत|पाओगे|पाएगा))/giu;

/** Asking to pay, as opposed to a shop called "Sharma Online Cafe". */
const PAYS = /\bpay|\bprepaid\b|\bonline\b|\bupi\b|gpay|phonepe|paytm|\blink\b|\bcard\b|payment|भुगतान|पेमेंट|लिंक|यूपीआई|செலுத்து|பேமெண்ட்|லிங்க்|யுபிஐ|पेटीएम|பேடிஎம்|ஜி ?பே|கட்ட/i;

const LANDMARK_CUE =
  /^\W*((it'?s|it is|its) )?((right|just) )?(near|nearby|landmark|लैंड ?मार्क|லேண்ட் ?மார்க்|அடையாளம்|opp\.?|opposite|behind|beside|next to|in front of)\b|\bke (paas|pass|sa+mne|pe*i?ch+h?e|bagal|nazdeek)\b|के (पास|सामने|पीछे|बगल|नज़दीक|नजदीक|करीब)|அருகில்|அருகே|எதிரில்|எதிரே|பின்னால்|பின்புறம்|பக்கத்தில்|பக்கத்துல/i;
/** No answer to the question we asked. Storing it as the landmark would send the courier to "I am not sure". */
const DONT_KNOW =
  /\b(don'?t|do not|dont) know\b|\blandmark\s+(hi\s+)?nahi+n?\b|लैंड ?मार्क\s+(ही\s+)?नहीं|லேண்ட் ?மார்க்\s*(எதுவும்\s*)?இல்|\b(not|no) (sure|idea|clue)\b|\b(pata|malum|maloom) nahi+n?\b|\bnahi+n? (pata|malum|maloom)\b|\bkoi (landmark )?nahi+n?\b|^\W*(none|nothing)( (here|nearby))?\W*$|\bno (such )?landmark\b|(पता|मालूम) नहीं|नहीं (पता|मालूम)|कोई (लैंडमार्क )?नहीं|தெரியாது|தெரியல|\bth?eriya(?:la|lai|dhu|thu|du)\b|எதுவும் இல்லை/i;
/** One pincode and a few words around it, and not an OTP or an order number. */
const A_PINCODE = /^(?!.*(?:\b(?:otp|order|awb|id|rs|rupees?|amount)\b|₹|ओटीपी|ऑर्डर|ஓடிபி|ஆர்டர்))\D{0,40}[1-9]\d{5}\D{0,40}$/iu;
/** "The address is right": nothing to fix, so the next thing to settle is the day. */
const ADDRESS_IS_FINE =
  /\b(address|pata)\b\W+(\w+\W+){0,2}?(correct|right|same|fine|ok|okay|sahi|theek|thik)\b|\b(correct|right|same|sahi) (address|pata)\b\W*$|पता\s+(\S+\s+)?(सही|ठीक)|(முகவரி|விலாசம்)\s+(\S+\s+)?சரி/i;
/** "Please fix my address": something is wrong with it, even though "correct" or "ठीक" is in the sentence. */
const FIX_ADDRESS = /(correct|fix|update|change|edit) (my |the |this )?(address|pata)|(address|pata|पता|[एऐअ]ड्रेस)\s+(\S+\s+)?(sahi|theek|thik|change|badal\w*|update|correct|ठीक|सही|बदल\S*|अपडेट|चेंज)\s*(kar|karna|karo|karwana|hai kya|कर|करना|करो|करवाना|ना)|(முகவரி|விலாசம்|அட்ரஸ்)\S*\s+(மாத்த|மாற்ற|திருத்த|சரி ?(பண்ண|செய்ய))/i;
/** "It's 12 Palm Avenue". */
const LEADS_TO_IT = /^\W*(?:it'?s|it is|its|this is|yeh|ye|यह|இது)\s+/iu;
/** "House number is wrong", "pincode galat hai": they name the part that is wrong and will send the right one next. */
const SAYS_WRONG = /\b(wrong|incorrect|galat|missing|not (correct|right)|sahi nahi)\b|गलत|ग़लत|தப்பு|தப்பா|தவறு/i;
/** "Change the landmark". Not for the house: "we changed house" is about moving. */
const CHANGE = /\b(change|correct the|badal\w*)\b|बदल|மாத்த|மாற்ற/i;
/** The new one takes the place of the old one: "sorry, near SBI ATM". */
const INSTEAD = /\b(?:sorry|actually|instead|rather|better|wrong|galat|change|badal\w*|balki)\b|सॉरी|माफ़|माफ|गलत|बदल|बल्कि|மன்னி|தப்பு|மாத்த|மாற்ற/i;
/** They start the address again. */
const WHOLE_ADDRESS = /\b(?:full|new|correct|complete|right|my|naya|sahi|pura|poora)\s+(?:address|addr|pata)\b|\b(?:address|addr|pata)\s+(?:(?:is|was|hai|to|toh)\s+)?(?:wrong|incorrect|old|changed|galat|badal\w*)|(?:पता|एड्रेस)\s+(?:\S+\s+)?(?:गलत|ग़लत|बदल)|(?:नया|पूरा|सही)\s+(?:पता|एड्रेस)|(?:முகவரி|விலாசம்|அட்ரஸ்)\S*\s+(?:தவறு|தப்பு|மாறி|மாத்த|மாற்ற)|(?:புது|புதிய|முழு|சரியான)\s+(?:முகவரி|விலாசம்|அட்ரஸ்)/i;
/** They sent a part and go on with it. */
const GOES_ON = /\b(?:did ?n[o']?t|not) finish|\b(?:also|too)\b|\badd (?:this|to)\b|\b(?:ye|yeh) bhi\b|(?:यह|ये) भी|சேருங்க|சேர்த்து|இதையும்/i;
const PARTS: [AddressPart, RegExp][] = [
  ['pincode', /\bpin\b|pin ?code|पिन|பின்/i],
  ['landmark', /land ?mark|लैंड ?मार्क|லேண்ட் ?மார்க்|அடையாளம்/i],
  ['line1', /\b(house|flat|makaa?n|ghar|door|plot|street|gali|building|floor)\b|मकान|घर|फ्लैट|फ़्लैट|गली|வீட்டு|வீடு|தெரு|கதவு/i],
];
/** "Yes that's the one" answers a question, but not "which landmark?". */
const OPENS_WITH_YES = /^\W*(?:yes|yeah|yep|yup|correct|haa?n?|han|ok|okay|ji|(?:sahi|theek|thik) hai|aama+|seri|हाँ|हां|जी|(?:सही|ठीक) है|ஆமா\S*|ஆம்|சரி\S*|கரெக்ட்\S*)(?![\p{L}\p{M}])/iu;
/** "Municipal Hospital likho", "it should be SBI ATM": the right value, said next to the wrong one. */
const WRITE_THIS = /^(?:(?:it'?s|it is|it should be|put|write|make it)\s+)|\s+(?:likho|likh do|likhiye|likh dijiye|kar do|hai|लिखो|लिखिए|लिख दो|लिख दीजिए|कर दो|है|எழுதுங்க|போடுங்க)\W*$/iu;
/** When money is the problem, the day it arrives is the day to come: "pension parso milegi". */
/** "Only after Sunday", "रविवार के बाद ही": it needs no "come" to be an answer. */
const ONLY_THEN = /\bonly (?:after|on|from)\b|\bany(?: other)? day (?:after|from)\b|\bke ba+d hi\b|के बाद ही|(?:அப்புறம்|பிறகு) ?தான்|\bap+[uoa]*ram d?h?a+n\b/iu;
const MONEY_COMES = /\b(?:salary|pension|cash|money|pais[ae]|kaa?su|panam|sambalam)\b|वेतन|सैलरी|तनख|पेंशन|पैस|காசு|பணம்|சம்பள|பென்ஷன்/i;
/** "Shaam me karo, subah pani bharna hai": a clause that asks for something, as opposed to one that explains. */
const ASKS = /\bkar(?:o|na|iye|ein|do| do| dijiye)\b|\brakh|करो|करिए|करना|कीजिए|कर द|रखो|रखिए|பண்ணுங்க|வைங்க|வெச்/i;
/** "Come", "bhej do", "வாங்க": an order to bring the parcel. Beside everyday talk it marks a request the rules could not read. */
const BRING = /\b(?:come|send|bring|deliver|redeliver|drop)\b|\bbhej|\baa ?ja(?:o|na|iye)\b|\b(?:aana|aao|lao)\b|\ble aa|आ जा|आना|आओ|भेज|ले आ|வாங்க|அனுப்பு|கொண்டு/i;

// One or two words that answer our own question ("shall we bring it, or send it back?"), and nothing beside them.
const alone = (words: string): RegExp => new RegExp(`^(?:(?:please|pls|plz|ok|okay|to|toh|ji|bas|just) )*(?:${words})(?: (?:please|pls|plz|ji|na|sir|bhai|bhaiya|yaar|anna|madam))*$`, 'iu');
/** "Vendam", "nahi chahiye" after "shall we switch it to online payment?": they do not want the switch. The order is not meant. */
const NOT_THAT = alone('(?:nahi+n?|nhi) (?:chahiye|karna|krna)|(?:no )?(?:i )?(?:do ?n[o\']?t|dont) want(?: it| that)?|(?:नहीं|नही) (?:चाहिए|करना)|வேண்டாம்|வேணாம்|vendam|venam');
const BRING_IT = alone("(?:bring|deliver)(?: it| this)?|come(?: again| back)?|(?:phir se |dobara |fir se )(?:aa ?jao|aana|aaiye|aao|bhej ?do)|दोबारा (?:आ जाओ|आइए|भेज दो|भेज दीजिए)|(?:மீண்டும் |திரும்ப )?(?:வாங்க|வாருங்கள்|வரலாம்)|(?:thirumba )?vaa?nga|le (?:aa?o|aaiye|aana|aa ?jao|aayein)|la(?:o| do|iye)|(?:kondu|kontu) (?:vaa?nga|vaa?ngo)|ले (?:आओ|आइए|आना|आइये|आ जाओ)|(?:கொண்டு|எடுத்துட்டு) (?:வாங்க|வாருங்கள்)");
const BY_CASH = alone("(?:(?:i have|got) )?(?:the )?(?:cash|money|pais[ae]|amount)(?: is| are)? (?:ready|available|arranged)(?: now| hai| h| hain)?|(?:cash|pais[ae]) (?:aa ga?y[ae]|ho ga?ya|hai|h)(?: ab| abhi)?|(?:कैश|पैसे) (?:तैयार |रेडी |आ गए |आ गया )?(?:है|हैं)?|(?:காசு|பணம்|கேஷ்) (?:ரெடி|தயார்|இருக்கு)|(?:by |in |with |i will pay |i'll pay |will pay )?(?:cash|cod)(?: (?:only|hi|on delivery))?(?: (?:du?nga|du?ngi|denge|dena hai|de du?nga|de denge|hi theek hai))?|(?:नकद|नगद|कैश)(?: ही)?(?: (?:दूँगा|दूंगा|दूँगी|दूंगी|देंगे|देना है))?|(?:ரொக்கம்|ரொக்கமா|கேஷ்|பணமா)(?: (?:தான்|தரேன்|தருகிறேன்|கொடுக்கிறேன்))*");
const SEND_BACK = alone("return|wapas|vapas|vapis|wapis|back|वापस|वापिस|रिटर्न|ரிட்டர்ன்|திருப்பி|வாபஸ்");

/** "142/7, Shipra Path, Mansarovar", "B-12 Rose Greens": it starts with a house number, whatever the words after it. */
const STARTS_LIKE_LINE1 = /^\W*(?:(?:no|number|நம்பர்|எண்|नंबर|नं)\.?\s*)?[a-z]?-?\d+[a-z]?(?:[/-]\w+)*[,\s]+(?=\p{L}{3})/iu;

const NEGATIVE = /\b(not|isn'?t|nahi+n?|nhi|no)\b|नहीं|இல்லை|இல்ல/i;
/** "Forget it, send me the payment link": the switch replaces what was open. Otherwise it comes on top. */
const FORGET_IT = /\b(?:forget|leave|drop|skip) (?:it|that|this|(?:the |about )*(?:booking|delivery|address|time))\b|\binstead\b(?! of)|\b(?:rehne|rahne) (?:do|dijiye)\b|\bchh?odo\b|रहने दो|छोड़ो|விடுங்க|விட்டுடுங்க/iu;
const LET_IT_BE = /\b(?:rehne|rahne) (?:do|dijiye|de)\b|रहने (?:दो|दीजिए|दे)(?![\p{L}\p{M}])|^\W*(?:venda+m?|வேண்டாம்|வேணாம்)(?=\s*[,.;])/giu;
/** The customer asks for a person. */
const PERSON =
  /\b(talk|speak|speaking|chat|connect|call|transfer) (to|with|me)\b.{0,24}\b(person|human|agent|someone|somebody|representative|executive|manager|senior|supervisor|customer care|real)\b|\b(?:get|give|need|want|connect) (?:me )?(?:to )?(?:an? )?(?:(?:real|actual|live) )?(?:person|human|agent)\b|\b(?:ask|tell) (?:your |ur |the )?(?:manager|senior|supervisor|executive|someone) to (?:call|contact|speak|talk)\b|\bany (?:human|real person|agent|executive)\b|\bnot? (?:want to |wanna )?(?:chat|talk) (?:with|to) (?:a |the )?(?:bot|machine|robot)\b|\b(?:insaan|aadmi|admi|bande|kisi) (?:se|ko) (?:baat|bat|connect|bula|(?:line|phone|call) p(?:e|ar))|\b(customer care|agent|manager|executive|senior|supervisor|insaan|kisi|(delivery|courier) (boy|wale|wala)) se (baat|bat|connect)|\b(customer care|helpline|support|toll ?free) (ka |ki )?(number|no|num)\b|^\W*(human|agent|customer care)\W*$|(कस्टमर केयर|एजेंट|मैनेजर|सीनियर|किसी|इंसान|आदमी|व्यक्ति) (?:से (?:ही )?(?:बात|कनेक्ट)|को (?:लाइन|फोन|फ़ोन|कॉल) पर)|(?:कस्टमर केयर|हेल्पलाइन)(?: का)? (?:नंबर|नम्बर)|(?:ஏஜென்ட்|மேனேஜர்|யாரிட|யார்கிட்ட|யாராவது|ஒருத்தர்|ஆள்|மனுஷ|கஸ்டமர் கேர்)\S*(?: \S+){0,2} (?:பேச|கனெக்ட்|இருக்காங்க)\S*|கஸ்டமர் கேர்(?: \S+)? (?:நம்பர்|எண்)|\b(?:aal|yaaravadhu|yaarkitta?yavadhu|oruthar)(?: \w+)? pes(?:anum|a)\b|\b(manager|agent|customer care)( ?kitt?a)? pes(anum|alama|a vendum)\b/i;

/** "Can you call me?", "phone kar lo": the agent cannot call, so a person takes over. "Call me before coming" is a note, not this. */
const CALL_ME = /\b(?:call|ring|phone) (?:me|us|back)\b|\b(?:pls|please|plz|kindly) call\b|\b(?:call|phone|fone) (?:kar(?:o|iye|ein| do| lo| dijiye| lijiye| lena| dena)|kr(?:o| do| lo)|kijiye|pannunga)\b|(?:कॉल|फ़ोन|फोन) (?:करो|करिए|कीजिए|कर लो|कर लीजिए)|(?:கால்|போன்|ஃபோன்) பண்ணுங்க|(?:मुझे|हमें) (?:एक )?(?:कॉल|फ़ोन|फोन)|எனக்கு (?:கால்|போன்|ஃபோன்)|\b(?:mujhe|hame) (?:call|phone)\b|\bcall kr(?:o|do| do|na|iye)?\b(?! aane)/iu;

/** "Stop" as a word, in any script. Whether it is an opt-out is for optout.ts; everyday talk it is not. */
const STOP_WORD = /\bstop\b|स्टॉप|ஸ்டாப்/i;

/** "Thursday is fixed right", "kal shaam ko na", "koi aayega ya nahi": a question without its mark. */
const TAG = /\b(?:right|correct|confirmed?|pakka|fixed?|na|ya nahi+n?|ya nhi)\W*$|(?<![\p{L}\p{M}])(?:ना|या नहीं|या नही|पक्का)[^\p{L}\p{M}]*$|(?:தானே|சரியா|இல்லையா)[^\p{L}\p{M}]*$/iu;
/** "Paisa katega ya nahi", "will he call me or not": the end of a question, and no "no". */
const OR_NOT = /\b(?:ya|or) (?:nahi+n?|nhi|nai|not)\b|या (?:नहीं|नही)|முடியாதா|இல்லையா/giu;
/** A question that has nothing to do with this parcel, asked without a question mark. */
const QUESTION_WORD = /^(tell me|what|who|when|where|why|how|which|is|are|can|do|does)\b|\b(kaun|kyun|kaise|kahan|kitna)\b|कौन|क्यों|कैसे|कहाँ|(?<![\u0B80-\u0BFF])யார்(?!ல)|என்ன|எப்படி|ஏன்/i;

/** "We have moved", "ghar badal liya hai", "वहाँ नहीं रहते", "வீடு மாறிட்டோம்": the address on the order is history. */
const MOVED = /\b(moved|shifted)\s+(out|away|to|from|house|home|homes|flat|flats|here|recently)\b|\b(changed|new)\s+(my |our )?(house|home|flat|place|room)\b|\b(don'?t|do not|no longer|not)\s+(live|stay|living|staying)\b|\b(ghar|makaa?n|room|flat|kamra)\s+(\S+\s+){0,2}(badal|change|shift)|\bshift (ho|kar) (ga?y|chuk|li)|\b(wahan|waha|udhar)\s+nahi+n?\s+reh|(घर|मकान|कमरा|रूम|फ्लैट)\s+(\S+\s+){0,2}(बदल|शिफ्ट|चेंज)|शिफ्ट हो|(वहाँ|वहां|उधर)\s+(\S+\s+)?नहीं\s+रह|(வீடு|ரூம்|வீட்டை)\s*(\S+\s+)?(மாறி|மாத்தி|மாற்றி)|குடி\s?(பெயர்|மாறி)|\bveed\w+\s+maa?[rt]h?i/iu;
/** "It is not 45", "number galat hai": they correct the house line in a way the parser cannot use. */
const CORRECTS_LINE1 = /\b(is not|isn't|instead|should|wrong|nahi+n?|galat)\b|(नहीं|गलत|இல்லை|தவறு)(?![\p{L}\p{M}])/iu;

/** "Send it to my office", but not "do not send it to my office". A no in another clause ("nobody is at home") does not count. */
export function goesElsewhere(text: string): boolean {
  const m = ELSEWHERE.exec(text);
  return Boolean(m) && !NOT_THERE.test((text.slice(0, m!.index).split(CLAUSE).pop() ?? '') + m![0] + text.slice(m!.index + m![0].length).split(CLAUSE)[0]);
}
const NOT_THERE = /\b(?:not|don'?t|dont|never|mat|na|nahi+n?|nhi|vendam|venam)\b|मत|नहीं|வேண்டாம்|வேணாம்|ாதீ/i;

/** "Tell the boy", "लड़के को बता देना": for the courier, and no place. */
const TELLS_HIM = /\b(?:tell|ask|inform) (?:the |your |ur |that )?(?:delivery )?(?:boy|guy|man|rider|driver|courier|him|person)\b|\b(?:ladk[ae]|boy|rider|driver|courier|delivery wal[ae]|usko|unko) ?(?:ko |se )?(?:bh?i |zaroor |jarur )?(?:bol|bata|keh)\w*(?: (?:do|dena|dijiye\w*))?|(?:लड़क|लड़क|राइडर|बॉय|ड्राइवर|कूरियर|उस|उन)\S* ?(?:को |से )?(?:भी |ज़रूर |जरूर )?(?:बता|बोल|कह)\S*(?: (?:दो|देना|दीजि\S*))?|(?:பையன்|பாய்|ரைடர்|டிரைவர்|ஆள்|அவர்)\S*(?: ?கிட்ட)? சொல்\S*|\b(?:paiyan|boy|rider)\w*(?: ?kitt?a)? sol\w*/iu;
/** The message without what is said beside the place: a word for the courier, a question about him. "226010 या 226016" is one pincode. */
function onlyPlaces(text: string): string {
  const parts = text.replace(/(?<!\d)(\d{6})\s+(?:या|ya|or|illa\w*|அல்லது|இல்ல\S*)\s+\d{6}(?!\d)/giu, '$1').split(/(?<=[.!?？।\n])\s+|(?<=,)\s+/);
  const aside = (p: string) => !/\d/.test(p) && (TELLS_HIM.test(p) ? !LANDMARK_CUE.test(p.replace(TELLS_HIM, ' ')) && !namesAPlace(p.replace(TELLS_HIM, ' '))
    : (/[?？]\s*$/.test(p) || notesIn(p).some((n) => n !== 'receiver' && n !== 'new_number')) && ['rider', 'status', 'note'].includes(topicOf(p.toLowerCase()) ?? ''));
  return parts.filter((p) => !aside(p)).join(' ');
}

/** The address parts in a message. A stray "my" or "no" next to a pincode is not a house. */
function addressIn(text: string): ParsedAddress {
  const a = parseAddress(onlyPlaces(text));
  if (a.line1 && !namesAPlace(a.line1) && !isHousePart(a.line1) && !(a.landmark && (a.pincode || a.pincodeCandidate))) delete a.line1;
  // A landmark this long, with a number in it, has the house in it. Ask for the house: never fall back to the one on the order.
  if (!a.line1 && a.landmark && /\d/.test(a.landmark) && a.landmark.split(/\s+/).length > 5) a.wrong = 'line1';
  if (!a.line1 && !a.landmark && !a.pincode && !a.pincodeCandidate && CORRECTS_LINE1.test(text) && namesAPlace(text)) a.wrong = 'line1';
  // "7 nahi 17 hai. H.No 45, gali no 17": the 17 of the correction stands in the line already.
  if (a.line1) a.line1 = a.line1.replace(/^(\d{1,4}),\s*(?=.*\b\1\b)/u, '');
  if (MOVED.test(text) || goesElsewhere(text)) a.moved = true;
  if (a.pincode && !a.line1 && !a.landmark && !a.moved && (REST_SAME.test(text) || ONLY_THE_PIN.test(text))) a.rest = true;
  return a;
}

/** "Will it come tomorrow or not?", "and come tomorrow", without the day. */
const COMES_OR_NOT = /\b(?:will|can) (?:it|you|he) (?:come|arrive|deliver)(?: or not)?\b|\b(?:mil|aa) ?(?:jaa?yeg[ai]|yeg[ai])(?: na| kya| ya nahi+n?)?\b|(?:मिल जाएगा|आएगा|आ जाएगा)(?: ना| क्या| या नहीं)?|வருமா(?: வராதா)?|\bvaruma(?: varatha)?\b|\b(?:come|deliver|bring|send)(?: it)?\b|\b(?:aa ?(?:jana|jao|jaiye)|bhej ?(?:dena|do|dijiye)|le aana)\b|(?:आ (?:जाना|जाओ|जाइए|जाइएगा)|भेज (?:देना|दो|दीजिए)|ले आना)|வாங்க|வந்துடுங்க|அனுப்புங்க|\bvaanga\b|[?？]/giu;
const agreesBefore = (text: string, echoed: Pending) => isYes(text, echoed) || Boolean(yesAnd(text, echoed, false)?.ok);
/** "Any way to get it before Thursday?": a wish for a day, and we ask which. */
const BEFORE_A_DAY = new RegExp('\\b(?:before|by) (?:the )?(?:mon|tues|wednes|thurs|fri|satur|sun)day\\b|\\b(?:mon|tues|wednes|thurs|fri|satur|sun)day (?:se|ke) pe?hle\\b|(?:सोम|मंगल|बुध|गुरु|शुक्र|शनि|रवि)वार (?:से|के) पहले|(?:திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி|ஞாயிறு)\\S* முன்', 'iu');

const A_NAME = /\b(?:(?:mera|meri|uska|unka|my|his|her) )?(?:naam|name)\b|(?<![\u0900-\u097F])नाम(?![\u0900-\u097F])|பெயர்|பேரு?(?![\u0B80-\u0BFF])/iu;
const SAME_TIME = /\bsame (?:time|timing|slot)\b|\b(?:usi|isi|same) (?:time|waqt|samay)\b|(?:उसी|इसी|वही) (?:समय|टाइम|वक़?्त)|(?:அதே|அந்த) (?:நேரம்|டைம்)|\badhe (?:neram|time)\b/iu;
const TAKES_BACK = /(?<=^|[.,;!?।\n]\s*)(?:(?:no|wait|sorry|sry|actually|ruko|arr?ey?|nahi+n?|nhi|illa|नहीं|नही|रुको|सॉरी|இல்ல|இல்லை)(?![\p{L}\p{M}])(?!\s+(?:to+h?|तो|cha+hi))[\s,.!]*)+/giu;
/** "Tomorrow please. No wait, Wednesday": only what comes after they took it back, if it names one as well. */
function lastWord<T>(text: string, read: (s: string) => T | undefined): string {
  const parts = text.split(TAKES_BACK).filter((x) => read(x) !== undefined);
  return parts.length > 1 ? parts.at(-1)! : text;
}

/** Reads a day or a slot. When a message names two, the one in a clause that asks for something counts, not the one that explains why. */
function requested<T>(text: string, read: (s: string) => T | undefined): T | undefined {
  const last = read(text);
  const clauses = text.split(CLAUSE).filter((x) => read(x) !== undefined);
  if (new Set(clauses.map((x) => JSON.stringify(read(x)))).size < 2) return last;
  const asking = clauses.filter((x) => (ASKS.test(x) || DELIVERY.test(x)) && !NEGATIVE.test(x) && !aboutMoney(x)).pop();
  return asking ? read(asking) : last;
}

type Wish = { intent: 'rto' | 'prepaid' | 'reschedule' | 'yes'; day?: Understanding['day']; slot?: Understanding['slot'] };

/**
 * One message, two wishes: "my father refused it, but I want it. Come tomorrow morning."
 * People end with what they want, so the last clause that asks for exactly one thing counts. It is read back before any write.
 */
function lastWish(text: string, now: Date): Wish | undefined {
  for (const clause of text.split(CLAUSE).reverse()) {
    const c = clause.toLowerCase();
    const day = extractDay(clause, now);
    const slot = extractSlot(clause);
    const refuses = REFUSAL.test(dropNegatedSlots(dropNegatedDays(c))) && !REFUSAL_NEGATED.test(c) && !doNotReturn(c) && !(MISTAKE.test(c) && !ORDERED.test(c));
    const wishes: Wish[] = [];
    if (refuses) wishes.push({ intent: 'rto' });
    if (PREPAID.test(c)) wishes.push({ intent: 'prepaid' });
    if (slot || (day && DELIVERY.test(c))) wishes.push({ intent: 'reschedule', day, slot });
    else if (WANTS_IT.test(c) && !refuses) wishes.push({ intent: 'yes' }); // "I do want it": which leads to "when?"
    if (wishes.length === 1) return wishes[0];
    if (wishes.length > 1) return undefined;
  }
  return undefined;
}

/**
 * "Flat 5, Rose Villa, 411045. And come tomorrow evening": the time named beside an address. Only a part that orders a
 * delivery, or that holds nothing but a day and a time, counts: a street may be called "Shaniwar Peth".
 */
function visitBeside(text: string, now: Date): Pick<Understanding, 'day' | 'slot'> {
  const suits = (x: string) => wordsOf(withoutDayAndSlot(x).replace(/\bmake it\b/i, ' ')).every((w) => /^(?:is|will|be|if|possible|pls|please|works?|suits?|me|for|us|fine|good|ok|okay|best|hai|h|theek|thik|sahi|chalega|rahega|है|ठीक|सही|चलेगा|रहेगा|சரி|ஓகே)$/iu.test(w)); // "Thursday works"
  const parts = text.split(new RegExp(`${CLAUSE.source}|\\b(?:and|aur|also)\\b|(?<![\\p{L}\\p{M}])(?:और|மற்றும்)(?![\\p{L}\\p{M}])`, 'iu'))
    .filter((x) => x && /\p{L}/u.test(x) && (BRING.test(x) || suits(x)));
  const said = parts.join('. ');
  const day = extractDay(said, now);
  const slot = extractSlot(said);
  return { ...(day ? { day } : {}), ...(slot ? { slot } : {}) };
}

/** Topics that need no answer when a request stands beside them: "hi, come tomorrow", "thanks, evening is fine". */
export const NO_ANSWER_BESIDE: Topic[] = ['greeting', 'thanks', 'later', 'nudge', 'explain', 'link', 'paid', 'wrong_person', 'received', 'no_cash', 'location'];
/** Beside an address only these: a street or a landmark may hold the words of any question ("Status Hotel"). */
const BESIDE_ADDRESS: Topic[] = ['missed', 'upset', 'not_attempted', 'who', 'safe', 'note', 'complaint'];

/** A link is no part of an address and says nothing we could read. Only that it is a pin on a map does. */
const A_LINK = /\b(?:https?:\/\/|www\.|(?:maps\.app\.)?goo\.gl\/)\S+/gi;
const A_PIN = /goo\.gl|maps\.|google\.\w+\/maps/i;
const PIN_WORDS = /\b(?:(?:my|mera|meri|ye|yeh|this is|here is|here'?s|current|live) )*(?:location|map|pin)(?: (?:hai|he|link|pe|par|here))*\b/gi;

/** "... and I will pay online", "aur online pay kar dunga": the second wish beside a yes. A condition or a limit in the rest still makes it no yes. */
const PAYS_TOO = new RegExp([
  `\\b(?:(?:and|aur|also|but|then|n)\\s+)*(?:(?:i|we)(?:'?ll| will| want to| would like to|'d like to| can)?\\s+|main? |me )?(?:also )?(?:pay(?:ing)?(?: for it| it| you| the amount)? (?:(?:by|via|with|using|through) )?${PAY_WORD}(?: payment)?|make (?:it|the payment) (?:prepaid|online)|(?:switch|change) (?:it )?to online(?: payment)?|(?:please )?(?:send|share)(?: me)? (?:the |a )?(?:payment |upi )?link)\\b`,
  `\\b(?:(?:and|aur|also)\\s+)*(?:main? |me )?(?:payment |paisa |paise )?${PAY_WORD}(?: (?:se|pe|me|mein|hi))?(?: (?:payment|pay|de|bhej|kar|kr|karunga|karungi|karenge|dunga|dungi|denge|do|dena|dijiye|deta|deti|hu|hoon|pan\\w+|kattid\\w+))+\\b`,
  '(?:(?:और|मैं)\\s+)*(?:पेमेंट |पैसे )?(?:ऑनलाइन|यूपीआई(?: से)?|लिंक)(?: (?:ही|पेमेंट|पे|भुगतान|दे|कर|भेज|करूँगा|करूंगा|करूँगी|करूंगी|दूँगा|दूंगा|दूँगी|दूंगी|दो|दीजिए))+',
  '(?:(?:அப்புறம்|மேலும்|நான்)\\s+)*(?:பணத்தை |பணம் )?(?:ஆன்லைன்\\S*|யுபிஐ\\S*)(?: (?:பே|பேமெண்ட்|பண\\S*|பண்\\S*|கட்\\S*|செலுத்\\S*))+',
].join('|'), 'giu');

export function ruleUnderstand(raw: string, c: RuleContext): RuleResult {
  const links = raw.match(A_LINK);
  if (links) {
    const pin = A_PIN.test(links.join(' '));
    const beside = readMessage(raw.replace(A_LINK, ' ').replace(pin ? PIN_WORDS : A_LINK, ' '), c);
    const pinOnly = pin && ['talk', 'unclear', 'off_topic'].includes(beside.u.intent);
    return pinOnly ? { ...beside, u: { intent: 'talk', topic: 'location', lang: beside.u.lang, source: 'rules' }, confident: true, noLlm: true } : beside;
  }
  return readMessage(raw, c);
}

function readMessage(raw: string, c: RuleContext): RuleResult {
  const whole = tidy(raw);
  const lang = detectLanguage(whole);
  const plainText = withoutGreeting(whole);
  // "Tell him it's behind the State Bank branch": what he should be told is the landmark.
  const text = c.reason === 'ADDRESS_ISSUE' ? plainText.replace(/^\W*(?:please )?tell (?:him|them|the (?:boy|rider|driver|courier|delivery boy)) (?:that )?(?=it)/i, '') : plainText;
  const s = text.toLowerCase().trim();
  const words = wordsOf(s);
  const isQuestion = /[?？]\s*$/.test(s) || QUESTION_WORD.test(s);
  const asks = isQuestion || /[?？]/.test(s) || TAG.test(s) ? (true as const) : undefined;
  /** The outcome we echoed and asked a yes for, if that is where the chat stands. */
  const echoed = isComplete(c.pending) ? c.pending : null;
  /** After a read-back: they said yes and something we could not read. */
  let yesHeard: true | undefined;
  /** Everyday talk beside a request. The request is served, and the question in front of it gets its answer too. */
  let beside: Topic | undefined;
  /** "No, cash. Come tomorrow": the time replaces the address or the payment switch we were agreeing. */
  let instead: true | undefined;
  const make = (intent: Intent, confident: boolean, extra: Partial<Understanding> = {}, noLlm = false): RuleResult => ({
    u: { intent, lang, source: 'rules', ...(intent === 'address' && prepaid && PAYS.test(s) ? { pay: true as const } : {}), ...(intent === 'prepaid' && (FORGET_IT.test(s) || (c.pending?.action === 'reattempt' && startsWithNo(text) && !NO_CASH.test(s))) ? { instead: true as const } : {}), ...(beside && isOutcome(intent) && (intent !== 'address' || BESIDE_ADDRESS.includes(beside)) ? { topic: beside } : {}), ...(intent === 'address' ? visitBeside(text, c.now) : {}), ...(intent === 'reschedule' && instead ? { instead } : {}), ...(yesHeard && intent === 'unclear' ? { yesHeard } : {}), ...(asks ? { asks } : {}), ...extra },
    confident,
    noLlm,
  });

  // 1. Opt-out beats everything, in every state.
  if (isOptOut(whole)) return make('opt_out', true);

  // "When do I get my refund?" asks about money, "give me a refund" wants a promise, "refund me and take it back" returns it.
  const takeBack = REFUND.test(s) && !isQuestion && !BARGAINS.test(s) && REFUSAL.test(strip(REFUND, s));
  const promise = PROMISE.test(strip(CHARGES, takeBack ? strip(REFUND, s) : s));
  // What the message is about, if it asks for nothing: "hi" alone, "who is this?", "is this a scam?" (a doubt, not an insult).
  // "English please" asks for nothing but the same question in another language.
  const topic = (s ? topicOf(s) : whole.trim() ? 'greeting' : undefined) ?? (languageAskedFor(whole) ? 'nudge' : undefined);
  /** What the message says besides the everyday phrase. A no, a STOP or a request in it still counts. */
  const rest = (topic ? withoutTalk(s, topic) : s).replace(OR_NOT, ' ');
  if (topic && !NO_ANSWER_BESIDE.includes(topic)) beside = topic;
  if (takeBack) beside = 'return_cost'; // it says that nothing has been paid yet
  // "Is this a scam?" is a doubt. "Bloody cheats, is this a scam?" is an insult with a doubt in it.
  // So is "pathetic service": the words are about the service, and the customer is still here.
  const insult = ABUSE.test(strip(NAMED, strip(BAD_SERVICE, topic === 'safe' ? rest : s)));
  // "Bakwas band karo, maine kab mana kiya? Mera saman kahan hai?": rude, and still our customer. Only an insult alone ends the chat.
  const abuse = insult && !doNotReturn(s) && !['keep', 'status', 'not_attempted', 'complaint', 'received', 'paid', 'wrong_person', 'amount', 'order'].includes(topic!);
  // "Who said I refused?", "do you take cards at the door?" and "any cancellation charge?" hold the words of a request and make none.
  const threat = s.replace(OR_ELSE, ' ');
  const wishes = strip(NO_REQUEST, extractDay(threat, c.now) || extractSlot(threat) ? threat : s);
  // "Can't I pay online?" asks for it. "I do not pay online" does not.
  const willing = wishes.split(/(?<=[.!?？।]\s)/).map((x) => (/[?？]\s*$/.test(x) ? x : x.replace(NOT_ONLINE, ' '))).join('');
  const prepaid = PREPAID.test(willing) && !(topic === 'link' && (c.state === 'RESOLVED' || echoed?.action === 'prepaid')) && topic !== 'paid';
  const notOnline = !prepaid && willing !== wishes && topic !== 'link';
  // "I will tell you by evening" names no time for the delivery.
  const said = plainTime(text.replace(TELL_LATER, ' ').replace(MEANS_WHAT, ' ')).split(/(?<=[.!?？।]\s)/).map((x) => (/[?？]\s*$|\bkya\b|क्या/.test(x) ? x.replace(CANT_YOU, '') : x)).join('');
  const wish = said.replace(REASON, ' ');
  const plan = extractDay(wish, c.now) || extractSlot(wish) ? wish : said;
  /** The plan without the day the money comes, if they pay online instead of waiting for it. */
  const days = prepaid ? plan.split(CLAUSE).filter((x) => !aboutMoney(x)).join('. ') : plan;
  // "I need it by Wednesday. I will be home tomorrow after 6": the part that names both a day and a time is the plan.
  // "Thursday night I am back. Send it Friday": there the day after it is the plan.
  const both = plan.split(CLAUSE).filter((x) => extractDay(x, c.now) && extractSlot(x) && !(IS_BACK.test(x) && JSON.stringify(extractDay(x, c.now)) !== JSON.stringify(extractDay(plan, c.now))));
  // "Any time" with no day named is an answer as well: we offer the first slot that is open.
  const whenever = topic !== 'not_attempted' && topic !== 'missed' && (c.pending?.action === 'reattempt' ? !c.pending.date && !c.pending.slot : !c.pending);
  // "Yes, I'll be home all day", "yes, come as soon as you can": what they said yes to stands.
  const settled = isComplete(c.pending) && startsWithYes(text);
  const earliest = !settled && (saysEarliest(plan) || (whenever && saysAnyTime(plan) && !hasNo(s))) && !extractDay(plan, c.now) && !extractSlot(plan);
  const dayIn = (x: string) => extractDay(x, c.now);
  const forDay = lastWord(days, dayIn), forSlot = lastWord(onTheDay(plan, c.now), extractSlot);
  const day = earliest ? { kind: 'offset' as const, days: 0 } : both.length === 1 && forDay === plan ? dayIn(both[0]) : requested(forDay, dayIn);
  // "What time is evening?" asks what the word means and names no slot. "Evening. What time will he come?" names one.
  // An hour is an answer too: "exact time 5 pm tomorrow".
  const saidSlot = both.length === 1 && forSlot === plan ? extractSlot(both[0]) : requested(forSlot.split(CLAUSE).filter((x) => !WINDOW.test(x) || /\d/.test(x)).join('. '), extractSlot);
  // "No. Wednesday, same time": the time they did not object to.
  const before = c.pending?.action === 'reattempt' ? c.pending : undefined;
  const slot = saidSlot ?? (day && SAME_TIME.test(s) ? before?.refused?.slot ?? before?.slot : undefined);
  // "I come home only after 9 pm": the reply has to say when our last slot ends.
  if (slot === 'evening' && namesALateHour(plan)) beside = 'window';
  // "I don't want it today" is about the day, not about the order. "How do I return it if it does not fit?" is about the
  // seller's rules, but "I don't want it. How do I return it?" still refuses.
  const refuse = REFUSAL.test(dropNegatedSlots(dropNegatedDays(strip(RETURN_RULES, withoutNotes(willing))))) && !REFUSAL_NEGATED.test(wishes) && !doNotReturn(wishes);
  // "Any time" answers the slot question only when a day is known.
  const anySlot = !slot && !settled && (earliest || (saysAnyTime(text) && (Boolean(day) || (c.pending?.action === 'reattempt' && Boolean(c.pending.date) && !c.pending.slot))));
  // While a re-attempt is being agreed, any day is an answer. Otherwise a day alone counts only in a very short
  // message: "kal" is an answer, "will it rain today?" is not. So is a day that stands alone: "tomorrow. how much is it?"
  const bareDay = plan.split(CLAUSE).some((x) => extractDay(x, c.now) !== undefined && wordsOf(withoutDayAndSlot(x)).length === 0);
  const dayIsAnswer = c.pending?.action === 'reattempt' || ONLY_THEN.test(s) || DELIVERY.test(s) || (c.reason === 'COD_NOT_READY' && MONEY_COMES.test(s)) || bareDay || words.length <= (/[?？]\s*$/.test(s) ? 2 : 3);
  // "Will it rain this evening?" names a time and asks for no delivery.
  const elsewhere = OTHER_NEWS.test(s) && !DELIVERY.test(s) && !BRING.test(s);
  const reschedule = !elsewhere && (Boolean(slot) || anySlot || (Boolean(day) && dayIsAnswer));
  if (startsWithNo(text) || (c.pending?.action === 'prepaid' && !prepaid && (notOnline || LEAVE_IT.test(s) || CASH.test(s.replace(NO_CASH, ' '))))) instead = true;
  const bare = s.replace(/[.!,।\s]+/g, ' ').trim();

  // "Mil gaya parcel, kal", "it came yesterday. Will I get one more for free?": a parcel that has come is not brought, sent back or
  // paid for again, whatever else the message says. A person looks.
  if (topic === 'received' && !abuse) return make('talk', true, { topic }, true);

  // 2. We echoed an outcome and asked "is that correct?". A clear yes is the only thing that leads to a write.
  if (echoed && !promise && !abuse) {
    const sameTime = echoed.action !== 'reattempt' ||
      ((!day || resolveDay(day, c.now) === echoed.date) && (!slot || slot === echoed.slot) && !anySlot);
    // "Tomorrow morning is fine" says the read-back once more. So does "tomorrow morning" alone, but not "tomorrow".
    const restated = echoed.action === 'reattempt' && Boolean(day && slot);
    const plain = echoed.action === 'reattempt' || echoed.action === 'address' ? withoutDayAndSlot(text).replace(/^[\s.,!]*(?=(?:is|will|was)\b)/i, 'it ') : text;
    // "Yes, after 6", "yes around 9 pm": an hour we have not answered yet. The reply says that we cannot fix one, and asks again.
    const hour = echoed.action === 'reattempt' && echoed.slot ? hoursInside(text, echoed.slot, c.now) : undefined;
    const newHour = echoed.action === 'reattempt' && ((hour && !sameHours(hour, echoed.hours)) || namesALateHour(text));
    if (sameTime && !newHour && !leavesItOpen(text) && (isYes(plain, echoed, restated) || agreesInOwnWords(plain, echoed) ||
      (prepaid === (echoed.action === 'prepaid') && refuse === (echoed.action === 'rto') && (echoed.action === 'reattempt' || !(day || slot)) && namesItAgain(plain, echoed, restated)))) return make('yes', true, echoed.action === 'address' ? { day, slot } : {});
    // "Yes. And when will he come?": agreed, and one thing more (yesAnd.ts). Another day, address or outcome in it is no yes.
    const and = sameTime && !newHour && (!prepaid || echoed.action === 'prepaid') && (!refuse || echoed.action === 'rto') && !(echoed.action === 'address' && fixOneNumber(echoed.line1 ?? '', text)) ? yesAnd(text, echoed, restated) : undefined;
    // "Ok, switch it. Will it come tomorrow?": agreed, and the day is taken up next: we ask for the time.
    if (!and?.ok && echoed.action === 'prepaid' && !slot && !refuse && text.search(COMES_OR_NOT) >= 0) {
      const rest = withoutDayAndSlot(text).replace(/\s+/g, ' ').replace(COMES_OR_NOT, ' ').replace(/(?:[\s,.]|\b(?:and|aur)\b|और)+$/iu, '');
      // "Ok, will it come tomorrow": a mild word beside a wish only says that they have read us.
      if (!hasNo(rest) && !isMild(rest) && agreesBefore(rest, echoed)) return make('yes', true, { day });
    }
    if (and?.ok) return make('yes', true, { topic: and.topic, ...(echoed.action === 'address' ? { day, slot } : {}) });
    // "Address yes, booking no", "sirf address, din baad mein bataunga": the time that stood beside the address goes.
    if (echoed.action === 'address' && echoed.also?.read && !day && !slot && s.search(NOT_THE_VISIT) >= 0) {
      return make(isYes(text.replace(NOT_THE_VISIT, ' '), echoed) ? 'yes' : 'unclear', true, { noVisit: true });
    }
    // "Yes, and I will pay online": what we read back is saved, and the switch is read back after it.
    if (prepaid && sameTime && !newHour && !refuse && !hasNo(s) && (echoed.action === 'reattempt' || echoed.action === 'address') && startsWithYes(text)) {
      const rest = text.replace(PAYS_TOO, ' ').replace(/\s+/g, ' ').trim();
      if (rest !== text && !PREPAID.test(rest) && !isMild(rest) && (isYes(withoutDayAndSlot(rest), echoed) || yesAnd(rest, echoed, restated)?.ok)) return make('yes', true, { pay: true, ...(echoed.action === 'address' ? { day, slot } : {}) });
    }
    if (and) yesHeard = true;
    // "No!!! Let me talk to a person": the no is for us, not for what we read back.
    if (PERSON.test(s)) return make('person', true);
    // "No no, who told you evening?", "no, I won't pay online": the no in front speaks against what we read back and the
    // words after it name nothing new. Reading the same thing back once more would invite an "ok" to it.
    const nothingNew = echoed.action === 'reattempt' ? sameTime && !prepaid && !refuse : echoed.action === 'prepaid' && !reschedule && !refuse;
    // "No no, address is same" is no answer to our "shall I book it?".
    // "No link, I will pay the boy by QR at the door": the switch is off, and what they ask about is the door. The time stays.
    if (echoed.action === 'prepaid' && !prepaid && !refuse && notOnline && topic === 'door_pay') {
      const also = echoed.also;
      return make('reschedule', true, { topic, instead: true, day: day ?? (also?.date ? { kind: 'date', iso: also.date } : undefined), slot: slot ?? also?.slot });
    }
    if (nothingNew && startsWithNo(text) && !dropsAddress(text, 'nothing')) return make('no', true);
    // "Online nahi karna", "cash hi dunga", after "shall we switch it to online payment?"
    if (echoed.action === 'prepaid' && !prepaid && !reschedule && !isQuestion && ((!refuse && (notOnline || CASH.test(s))) || NOT_THAT.test(bare))) return make('no', true);
    // After "shall we return it?" only a no that stands alone counts, because "nahi chahiye" agrees with the return.
    if (echoed.action === 'rto' && isNo(text.split(CLAUSE)[0] ?? '') && !reschedule && !prepaid && !refuse) return make('no', true); // "no, send it back" is read back again
    if (echoed.action === 'rto' && (doNotReturn(s) || REFUSAL_NEGATED.test(s)) && !reschedule && !prepaid) return make('no', true);
    // "Haan bhej do", after "wapas bhej dein?", may mean either. "Yes I want it" does not.
    const wantsIt = yesHeard ? WANTS_IT.test(s) && /\b(?:want|need|keep|chahiye|venum|vendum)\b|चाहिए|வேணும்|வேண்டும்/iu.test(s) : WANTS_IT.test(s) || BRING_IT.test(bare);
    if (echoed.action === 'rto' && wantsIt && !refuse && !reschedule && !prepaid) return make('no', true);
  }

  // 3. We asked for one address part and this is the answer to that question.
  const known = c.pending?.action === 'address' ? c.pending : undefined;
  const awaiting = known?.awaiting;
  const line = known?.line1;
  // "Makan no 27", then "gali no 4 subhash colony": pieces of one house line. After "we moved" a new line begins.
  // So does "full address: Plot 9, Lane 4, ...", and a line with a door, a landmark and a pincode in one message.
  const give = (a: ParsedAddress): RuleResult => {
    const several = a.line1 && (a.line1.includes(',') || a.line1.split(' ').length > 4);
    const all = a.line1 && a.landmark && (a.pincode || a.pincodeCandidate);
    const whole = a.moved || (WHOLE_ADDRESS.test(s) && (several || all)) || (several && all && (known?.landmark || hasDoor(a.line1!)));
    // "Kothrud" for "which landmark?", and then "near Vanaz metro": the first was the area.
    if (line && known?.lone && a.landmark && !a.line1 && !whole && !INSTEAD.test(s) && !hasNo(text)) return make('address', true, { address: { ...a, line1: joinLines(line, known.landmark!) } }, true);
    return make('address', true, { address: line && a.line1 && !whole ? { ...a, line1: joinLines(line, a.line1) } : a }, true);
  };
  const aboutAddress = c.reason === 'ADDRESS_ISSUE' || Boolean(known);
  // "Don't change the address", "address wahi hai": what we had collected goes, the day they named stays, and only the day is open.
  // "முகவரி மாத்த வேண்டாம்" has the word of a refusal in it, so that is looked for in what else they say.
  const given = Boolean(line || known?.landmark || known?.pincode);
  // After a read-back "the address is the same" may mean the one we read. Where the address was never the problem it means the order's.
  const readBack = echoed?.action === 'address' && (c.reason === 'ADDRESS_ISSUE' || startsWithYes(text));
  const leave = promise || abuse ? undefined : dropsAddress(text, readBack ? 'read back' : given ? 'a part' : 'nothing');
  // While we ask for an address, "रहने दो, पता वही ठीक है" lets go of the change and not of the parcel.
  const besides = (known ? leave?.rest.replace(LET_IT_BE, ' ') : leave?.rest) ?? '';
  const drops = leave && !(refuse && REFUSAL.test(besides.toLowerCase())) ? leave.what : undefined;
  if (drops === 'none' && c.reason === 'ADDRESS_ISSUE') return make('address', true, { address: {}, instead: true }, true);
  /** Back to what was open: the time they named now or before, or the question for it. */
  const orderStands = (): RuleResult => {
    const also = known?.also;
    return make('reschedule', true, { day: day ?? (also?.date ? { kind: 'date', iso: also.date } : undefined), slot: slot ?? also?.slot, ...(known ? { instead: true as const } : {}) }, true);
  };
  if (drops && prepaid) return make('prepaid', true, { day, slot }, true);
  if (drops) return orderStands();
  // "Its 203 not 302. near nift college", "4th floor missing": one piece changes, and the rest of the address stands.
  const fixed = known && !promise && !abuse && !refuse && !prepaid ? fixAddress(known, text) : undefined;
  if (fixed) return make('address', true, { address: fixed }, true);
  // "There is no landmark here", "kuch nahi hai paas me", and "rest all same" when asked for one: the address goes without.
  if (aboutAddress && !promise && !abuse && !refuse && !isQuestion && (NO_LANDMARK.test(text) || (awaiting === 'landmark' && !/\d/.test(s) && (saysNothing(words) || (REST_SAME.test(text) && !parseAddress(text).line1))))) {
    const { line1, landmark, pincode, pincodeCandidate, moved } = addressIn(text);
    return give({ line1: line1 && (/\d/.test(line1) || isHousePart(line1)) ? line1 : undefined, pincode, pincodeCandidate, moved, ...(landmark ? { landmark } : { noLandmark: true }) });
  }
  // "House number is wrong": ask for that part, and stop trusting the one on the order.
  const named = /\d/.test(s) ? undefined : PARTS.find(([, re]) => re.test(s))?.[0];
  const wrong = SAYS_WRONG.test(s) || (named !== 'line1' && CHANGE.test(s)) ? named : namedWrong(text);
  if (aboutAddress && wrong && !promise && !abuse && !refuse) {
    const right = text.split(CLAUSE).filter((x) => x.trim() && !SAYS_WRONG.test(x) && !CHANGE.test(x) && !hasNo(x)).join(', ').trim();
    const value = right.replace(WRITE_THIS, '').trim();
    const given = wrong !== 'pincode' && value && !isQuestion && !isNo(value) && !OPENS_WITH_YES.test(value) && (value !== right || namesAPlace(value) || (wrong === 'landmark' && !hasTalk(withoutDayAndSlot(value)) && withoutDayAndSlot(value) === value));
    return make('address', true, { address: given ? { wrong, [wrong]: wrong === 'landmark' ? landmarkFromReply(value) : value } : { wrong } }, true);
  }
  // "Flat 204 hai, 402 nahi", after we read the address back: one number to swap, the rest stands.
  if (echoed?.action === 'address' && !reschedule && !refuse) {
    const fixed = fixOneNumber(echoed.line1 ?? '', text);
    if (fixed) return make('address', true, { address: { line1: fixed } }, true);
  }
  if (awaiting && !abuse) {
    /** "Nr Hiranandani hospital. Can he call me at the gate?": the answer, whatever else they ask beside it. */
    const near = awaiting === 'landmark' && !refuse && !promise ? cuedLandmark(text) : '';
    // "Yes, that is right", said while we still wait for a part: ask for it again, do not store the sentence.
    if (isYes(text, c.pending)) return make('yes', true, {}, true);
    // "Don't know.. maybe say Phoenix Mall" is an answer.
    const guess = awaiting === 'landmark' && !refuse ? landmarkFromReply(onlyPlaces(text)) : '';
    if (DONT_KNOW.test(s) && !(namesALandmark(guess) && hasName(guess)) && !A_PINCODE.test(s) && !(awaiting === 'pincode' && parseAddress(text).pincode) && !/\d/.test(parseAddress(text).line1 ?? '')) {
      if (awaiting !== 'landmark' || words.length > 6) return make('unclear', true, {}, true);
      // "I do not know" a landmark: ask once more, then go on without one.
      return make('address', true, { address: known?.wrong?.includes('landmark') ? { noLandmark: true } : { wrong: 'landmark' } }, true);
    }
    // "Ek minute", "who is this?": answered, never stored as the missing part. An apology may open a real answer ("sorry, SBI ATM").
    // A wish for a discount or for a person is no small talk: step 4 has the answer.
    if (topic && !near && !['missed', 'upset', 'product'].includes(topic) && !promise && !PERSON.test(s) && !/\d/.test(s) && !LANDMARK_CUE.test(s) && !hasAddressWord(text)) return make('talk', true, { topic }, true);
    const parts = addressIn(text);
    const pin = parts.pincode ?? parts.pincodeCandidate;
    if (parts.moved && !pin && !parts.line1 && !parts.landmark && !refuse && !prepaid) return make('address', true, { address: { moved: true } }, true);
    // "Oops, one 8 extra. 411048": the house line is there already, and this is talk about the pincode.
    if (pin && awaiting === 'pincode' && c.pending?.action === 'address' && c.pending.line1 && !hasAddressWord(text)) return make('address', true, { address: { ...parts, line1: undefined, landmark: undefined } }, true);
    if (awaiting === 'pincode' && !pin && parts.line1 && !parts.landmark && namesALandmark(parts.line1)) return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
    // "Flat 302" first, and "Sai Residency, MG Road" while we ask for the landmark or the pincode: the rest of the house line.
    if (!pin && line && parts.line1 && !parts.landmark && !isQuestion && !refuse && (GOES_ON.test(s) || (awaiting === 'pincode' ? hasAddressWord(text) && !hasTalk(text) : !PARTS[1][1].test(s) && continuesLine(line, parts.line1)))) return give(parts);
    // A pincode is a pincode whatever we asked for: "sorry, 201301 hai" corrects it, it is not a landmark.
    if (pin && (awaiting !== 'pincode' || parts.line1 || parts.landmark)) {
      if (awaiting === 'landmark' && !parts.landmark && parts.line1 && !(line && continuesLine(line, parts.line1))) return give({ ...parts, line1: undefined, landmark: parts.line1 });
      return give(parts);
    }
    // "The house number is wrong", and then "18": the new number goes into the line they had given.
    if (awaiting === 'line1' && known?.oldLine && /\d/.test(s) && isBare(text)) return make('address', true, { address: { line1: joinLines(known.oldLine, text) } }, true);
    // "Landmark is Hotel Radiant" is a landmark, also when we asked for the house number.
    if (awaiting === 'line1' && parts.landmark && !isQuestion && !refuse && !reschedule) return make('address', true, { address: { ...parts, line1: parts.line1 ?? parseAddress(text).line1 } }, true);
    if (!(awaiting === 'landmark' && MEETING_POINT.test(s)) && hasAddressWord(text) && /\d/.test(text) && (parts.line1 || parts.landmark)) return give(parts);
    if (awaiting === 'pincode') {
      const cand = extractPincodeCandidate(text);
      if (cand) return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    } else {
      // Place names contain day, slot and payment words: "Shaniwar Wada", "Sharma Online Cafe".
      const cued = Boolean(near) || (awaiting === 'landmark' && LANDMARK_CUE.test(s) && !/[?？]\s*$/.test(s));
      // The "who" (யார்) in the name of a Pillaiyar temple asks nothing.
      const asks = promise || refuse || (isQuestion && !/பிள்ளையார்[^?？]*$/.test(s)) || (prepaid && PAYS.test(s)) || (reschedule && (DELIVERY.test(s) || Boolean(day && slot)));
      const part = near || awaiting === 'landmark' ? near || landmarkFromReply(onlyPlaces(text)) : parts.line1 ?? (hasTalk(text) && !/\d/.test(s) ? '' : text.trim().replace(/[.।\s]+$/, ''));
      if (part && (cued || (!asks && words.length > 0 && !isNo(text) && !(OPENS_WITH_YES.test(text) && !namesAPlace(text) && hasTalk(text.split(CLAUSE).pop()!))))) {
        const lone = awaiting === 'landmark' && !cued && !namesALandmark(part) && !hasTalk(text);
        return make('address', true, { address: { [awaiting]: part, ...(lone ? { lone } : {}) } }, true);
      }
    }
  }

  // 4. A request for a discount or refund is answered before any outcome is considered.
  if (promise) return make('promise', true);
  if (PERSON.test(s) && !abuse) return make('person', true, topicOf(s) === 'who' ? { topic: 'who' } : {});

  // 5. An address, or a part of one. A house line with a landmark or a pincode is one whatever the words in it.
  const parts = addressIn(text);
  const complete = Boolean(parts.line1 && /\d/.test(parts.line1) && (parts.landmark || parts.pincode || parts.pincodeCandidate || hasAddressWord(parts.line1)));
  const onlyPin = c.pending?.action === 'address' && /^\d{6}$/.test(text.replace(/[\s.-]/g, '')); // "302 001", in the middle of an address
  // Where the address was never the problem, "the bell of flat 12 is broken" and "29, 200 people in the hall" are talk. There they
  // have to speak about the address, or send one that a courier could find.
  const findable = parts.line1 && (parts.pincode || parts.pincodeCandidate || (parts.landmark && hasPlaceWord(parts.line1)) || canBeFound(parts.line1));
  const meansAddress = aboutAddress || parts.moved || findable || saysAddress(text);
  if (meansAddress && (complete || onlyPin || (looksLikeAddress(text) && !DONT_KNOW.test(s) && !(WAS_AWAY.test(s) && !/\d/.test(s))))) {
    // "I will be at the house after 5 tomorrow" is about the time, not about the house.
    const onlyLine1 = !parts.landmark && !parts.pincode && !parts.pincodeCandidate;
    // "Flat 203, Sai Krupa Apartment, 17th cross. And come tomorrow afternoon" is both: the time goes along.
    const wholeLine = parts.moved || Boolean(parts.line1?.includes(',') && hasDoor(parts.line1) && hasAddressWord(parts.line1));
    if (onlyLine1 && !wholeLine && day && slot) return make('reschedule', true, { day, slot }, true);
    // "60 Feet Road chauraha", after we read the address back: another landmark, not another house.
    if (echoed?.action === 'address' && onlyLine1 && parts.line1 && namesALandmark(parts.line1)) return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
    if (!onlyLine1 || parts.line1 || (parts.wrong && c.pending?.action === 'address')) return give(parts);
    // Only the word "address". Either it is fine, and what is left to settle is the day, or it is the thing to fix.
    if (!refuse && !prepaid && !abuse && !parts.moved) {
      // "My address is wrong": then the old line is not to be trusted, and the next message is the new one.
      if (SAYS_WRONG.test(s) && !hasNo(s) && !PARTS.some(([, re]) => re.test(s))) return make('address', true, { address: { moved: true } }, true);
      if (FIX_ADDRESS.test(s)) return make('address', true, { address: {} }, true);
      if (ADDRESS_IS_FINE.test(s) && !NEGATIVE.test(s) && !given) return orderStands();
      if (reschedule) return make('reschedule', true, { day, slot, anySlot }, true);
      if (!isQuestion) return make('address', true, { address: {} }, true);
    }
  }

  // 5b. On an address NDR, a bare pincode, landmark or house line is an answer to our opening question.
  if (aboutAddress && !refuse && !(prepaid && PAYS.test(s)) && !(reschedule && (DELIVERY.test(s) || Boolean(day && slot)))) {
    // "A-504" alone is a flat, "Tower D not C" a correction to the line, and "Lakshmi Nagar" after the read-back the rest of it.
    if (parts.line1 && !isQuestion && !hasNo(parts.line1.replace(/\bno\b\.?\s*(?=\d)/gi, '')) && (isHousePart(parts.line1) || (line && !hasTalk(text) && continuesLine(line, parts.line1)))) return give(parts);
    // "It's 12 Palm Avenue, Bandra West", "नंबर 5, लाल बाजार": a number and a name, and nothing else is said.
    if (parts.line1 && /\d/.test(parts.line1) && !isQuestion && !hasTalk(text.replace(LEADS_TO_IT, '')) && !hasNo(s.replace(/\bno\b\.?\s*(?=\d)/gi, '')) && !day && !slot && hasName(parts.line1)) return give(parts);
    if (parts.line1 && (day || slot) && namesABuilding(text)) return give(parts);
    const after = s.split(/\d{6}/)[1] ?? '';
    if (A_PINCODE.test(s) && hasNo(after) && !DONT_KNOW.test(after)) return make('address', true, { address: { wrong: 'pincode' } }, true); // "600042 nahi hai"
    // "600042, I think" is a pincode too: the read-back asks whether it is right.
    if (parts.pincode && parts.landmark && A_PINCODE.test(s)) return give({ landmark: parts.landmark, pincode: parts.pincode });
    if ((/^\D{0,20}\d{3,8}\D{0,10}$/.test(s) && !reschedule) || A_PINCODE.test(s)) {
      const cand = extractPincodeCandidate(text)!;
      return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    }
    if (STARTS_LIKE_LINE1.test(s) && !slot && !isQuestion) return give(parseAddress(text));
    // "No, near HDFC bank", "sorry, near SBI ATM": the word in front does not make it less of a landmark.
    if (LANDMARK_CUE.test(s.replace(/^\W*(?:no|sorry|oops)\s*[,.]+/, ''))) return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
  }

  // 5a. They moved: whatever went wrong before, the new address is what we need.
  if (parts.moved && !refuse && !prepaid && !abuse && (!(day && slot) || goesElsewhere(text))) return make('address', true, { address: { moved: true }, ...(goesElsewhere(text) ? { day, slot } : {}) }, true);

  const outcomes = [refuse, prepaid, reschedule].filter(Boolean).length;
  // "Not my order, you have the wrong number", "I have paid, cancel it": a person looks. Nobody cancels somebody else's order.
  if (refuse && outcomes === 1 && !abuse && (topic === 'paid' || topic === 'wrong_person')) return make('talk', true, { topic }, true);

  // 5c. A refusal together with something else: the last clear wish decides. Without one it stays unclear, and we ask.
  if (refuse && !abuse && (outcomes > 1 || WANTS_IT.test(s) || MISTAKE.test(s))) {
    const wish = lastWish(wishes, c.now);
    // "Not at home, I want it at the office" is no yes to what we read back. Only isYes decides that.
    if (echoed && (!wish || wish.intent === 'yes')) return make('unclear', true);
    if (wish) return make(wish.intent, wish.intent === 'rto', wish.intent === 'reschedule' ? { day: wish.day ?? day, slot: wish.slot ?? slot } : {});
    if (outcomes === 1 && MISTAKE.test(s) && !ORDERED.test(s)) return make('yes', false);
  }

  // "Can you call me instead?" The agent cannot call, so a person takes over. Beside an address or a time it is a note for the courier.
  // "Why did nobody ring me?" asks for no call: there the words belong to the complaint.
  if (CALL_ME.test(topic === 'not_attempted' || topic === 'rider' ? rest : s) && outcomes === 0 && !abuse && !echoed && !asksForACall(text)) return make('person', true, topicOf(s) === 'who' ? { topic: 'who' } : {});

  // 5d. Everyday talk, looked for last. A request wins: "kitna dena hai? kal shaam ko aa jao" books the evening.
  // A message with "stop" in it is never small talk: optout.ts decides, or it stays unclear.
  if (topic && outcomes === 0 && !abuse && !STOP_WORD.test(s)) {
    // After a read-back any no-word besides the phrase itself speaks against it: "no, I am busy tomorrow". Answering the
    // phrase would leave the read-back standing for the next "ok". On a refused order "no, who is this?" answers our question.
    const no = topic === 'relative' && !echoed ? false : echoed ? hasNo(rest) || dropNegatedDays(text) !== text : isNo(rest) || (c.reason === 'CUSTOMER_REFUSED' && startsWithNo(rest));
    // "Haan chahiye, sorry ghar pe nahi tha": the yes in front is the answer, the rest explains. On an order marked
    // refused, "jhooth hai, mujhe chahiye" answers our question too. Step 7 reads both as a yes.
    const yes = !echoed && WANTS_IT.test(rest) && words.length <= 8 && (startsWithYes(text) || (c.reason === 'CUSTOMER_REFUSED' && !isQuestion));
    // "Sorry was out, come tmw": a request the rules cannot read stands beside the phrase, so the model may look.
    // So may it after a read-back, when a yes stands in front: "yes correct, sorry for the trouble". The rules alone ask again.
    const sure = !BRING.test(rest) && !hasNo(rest) && !yesHeard && !(echoed && startsWithYes(text));
    // "Who said I refused?", "do not cancel it": they want the parcel. What is left to settle is the day.
    // "When did I refuse? Your boy never came": the second sentence is the one that needs an answer.
    if (topic === 'keep' && !echoed) return make('yes', true, { topic: topicOf(rest) === 'not_attempted' ? 'not_attempted' : topic });
    if (!no && !yes) return make('talk', sure, { topic }, sure);
  }

  // 6. Anger with no request in it: close politely. Anger with a request: serve the request.
  if (abuse && outcomes === 0) return make('abuse', true);

  // A yes with more than we could read is neither a no nor a request: we say so and ask once more.
  if (yesHeard && !outcomes) return make('unclear', false, { day });

  // 6b. They ruled a day out and named no other: take it as a no to our echo, or ask which day suits.
  // After the booking, "not tomorrow" takes it back: the desk must hear of it.
  if (outcomes === 0 && !day && dropNegatedDays(text) !== text) return c.pending || c.state === 'RESOLVED' ? make('no', true) : make('reschedule', true);

  // "Online nahi aata, cash dunga": not the way we offered. What is left to settle is the day.
  if (notOnline && outcomes === 0 && !echoed && !aboutAddress && !isQuestion) return make('reschedule', true);

  if (outcomes === 0 && !echoed && !hasNo(s) && !abuse && BEFORE_A_DAY.test(s)) return make('reschedule', true);

  // "Galti se mana kiya tha mere bete ne": so they do want it.
  if (outcomes === 0 && !echoed && !abuse && MISTAKE.test(s) && REFUSED_THEN.test(s)) return make('yes', true);

  // 7. A plain yes or no.
  if (outcomes === 0 && !echoed && isYes(text)) return make('yes', true);
  if (outcomes === 0 && isNo(text)) return make('no', true);
  // "I want it" with no day: a yes to "would you still like it?". It leads to the question, never to a write.
  // "I want it Thursday instead": with a day or a time it is a plan. After a booking a mere yes would pass unheard.
  if (outcomes === 0 && !echoed && !isQuestion && !abuse && WANTS_IT.test(s) && words.length <= 8) return day || slot ? make('reschedule', true, { day, slot }) : make('yes', true);

  // "Le aao", "cash", "wapas": the short answers to the short form of our question. Each still leads to a question or a read-back.
  if (outcomes === 0 && !echoed && !aboutAddress) {
    if (BRING_IT.test(bare) || (c.reason === 'COD_NOT_READY' && BY_CASH.test(bare))) return make('reschedule', true);
    if (c.reason === 'CUSTOMER_REFUSED' && SEND_BACK.test(bare)) return make('rto', true);
  }

  // 8. Exactly one outcome signal: take it.
  if (outcomes === 1) {
    if (reschedule) return make('reschedule', true, { day, slot, anySlot });
    if (prepaid) return make('prepaid', true);
    return make('rto', true);
  }

  // 9. Mixed signals. "I don't want it today, come tomorrow" needs a model or a question.
  if (outcomes > 1) {
    if (prepaid && reschedule && !refuse) return make('prepaid', false, { day, slot });
    return make(echoed && hasNo(s) ? 'no' : 'unclear', false, { day, slot });
  }

  // 10. Nothing matched. A leading yes or no is still a weak signal, but after an echo it is no yes: we ask again.
  if (startsWithNo(text)) return make('no', words.length <= 4, { day });
  // Something in the reply spoke against the read-back. Reading the same thing back again would invite a yes to it.
  // "Correct. Please do not make me type this again" is no "no" either: read it back once more.
  // "Mera naam Rahul nahi Rohit hai", "give it to my wife, not my mother": that is about a person, and the address stands.
  const person = echoed?.action === 'address' && (notesIn(s).includes('receiver') || A_NAME.test(s));
  if (echoed && hasNo(s) && !isQuestion && !person && !isYes(text.split(/[.!।]\s/)[0], echoed)) return make('no', false, { day });
  if (startsWithYes(text)) return echoed ? make('unclear', false, { day }) : make('yes', words.length <= 4, { day });
  // A question with no delivery content is off-topic: steer back instead of saying "I did not understand".
  return make(isQuestion ? 'off_topic' : 'unclear', false, { day });
}
