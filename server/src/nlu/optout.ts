// Opt-out: fixed word lists, on purpose. Legal: "STOP" means never message again, so it must not depend on a model.
// There are two ways to get it wrong: missing a STOP, and silencing a customer who only wrote "stop delaying my order"
// or "haan contact nahi ho paya, kal aa jao". So there are two strengths, looked for clause by clause:
//   1. STOP itself: a clause that says nothing but "stop", with fillers around it ("I said STOP", "stop krdo ab ye msgs"), or
//      "unsubscribe". Always an opt-out, whatever else the message says.
//   2. A sentence that ends our messages: "don't text me", "message mat karo", "band karo ye sab", "மெசேஜ் வேண்டாம்".
//      An opt-out, unless the same message clearly asks for the delivery or for a call. Then they still want to hear from us.
import { ILL } from './talkMore.ts';
import { tidy, withoutCourtesy, wordsOf } from './tidy.ts';

const list = (s: string) => new Set(s.split(/\s+/));

const STOP_WORDS = list('stop unsubscribe optout stopit niruthu niruthunga स्टॉप स्टाप स्टोप நிறுத்து நிறுத்துங்க நிறுத்துங்கள் ஸ்டாப் ஸ்டோப்');
/** "stop" with one letter wrong, missing, extra or swapped: "stpo", "stp", "stpp". Real words of that shape stay what they are. */
const NEARLY_STOP = /^(?:.top|s.op|st.p|sto.|.stop|s.top|st.op|sto.p|stop.|top|sop|stp|sto|tsop|sotp|stpo|stahp|stoop)$/;
const REAL_WORDS = list('top sop atop shop slop step stow stor stops stomp strop');
/** Words that may stand next to "stop" without giving it another object. */
const FILLERS = list(
  'please pls plz plss kindly just now it this all that enough i said say told you u already ok okay right away immediately completely sir madam bro no yes and forever here everything ' +
    'actually really seriously hi hii hello hey so then guys team dear thanks thank thx bye can could would like want need make for god gods sake ' +
    'kar karo kro kardo krdo kijiye karna krna karein kr do dijiye na yaar yar yr yrr bhai bhaiya ab abhi yeh ye sab isko maine kaha bola haan nahi bas rehne aap tum log ' +
    'कर करो करें कीजिए दो दीजिए ना यार भाई अब अभी यह ये सब इसे मैंने कहा बोला बस तुरंत कृपया प्लीज रहने जी आप लोग ' +
    'பண்ணு பண்ணுங்க பண்ணுங்கள் செய்யுங்க செய்யுங்கள் இதை இத இப்போ உடனே எல்லாம் போதும் ப்ளீஸ் தயவுசெய்து இனி இனிமேல் அண்ணா சார் pannu panna pannunga pannidunga inime inimel podhum anna ' +
    // "Third time I am saying STOP", "kitni baar bolu stop karo": they said it before, and it is still a STOP.
    'how many times time second third fourth 2nd 3rd 4th am saying telling have to again ' +
    // "Stop karo yaar, bahut ho gaya"
    'nonsense rubbish harassment ' +
    'these those bahut bohot bahot ho gaya gya hogaya बहुत हो गया ' +
    // "Stop pannunga da", "dei stop"
    'da daa di pa dei ma டா டி பா டேய் பண்ணுங்கடா பண்ணுடா பண்ணுங்கப்பா ' +
    'kitni kitne baar dafa bolu bolun bolna kahu kahun phir fir कितनी कितने बार बोलूँ बोलूं कहूँ कहूं फिर எத்தனை தடவ தடவை முறை சொல்றது சொல்லணும்',
);
/** What there is to stop. "Stop these messages" says no more than "stop". */
const THE_MESSAGES = /^(?:m[ae]ss?[ae]?ges?|ms+gs?|sms(?:es)?|मैसेज|मेसेज|संदेश|மெசேஜ்|மெசேஜை|மெசேஜஸ்)$/iu;
/** "stop" as a place, not as an instruction. */
const BUS_STOP =
  /\b(bus|metro|auto|tram|taxi|cab|truck) ?stop\b|\b(near|opp|opposite|behind|beside|at (?!(?:home|work|office|once|least)\b)|next to) ?(the )?(\w+ ){0,2}stop\b|\bnon[- ]?stop\b|नॉन ?स्टॉप|\bstop (ke|k) (paas|pass|saamne|samne|peeche|piche|bagal)|(बस|मेट्रो|ऑटो) ?स्टॉप|(பஸ்|பேருந்து|மெட்ரோ) ?(ஸ்டாப்|நிறுத்தம்?|நிறுத்தத்)/gi;
/** "Not interested STOP": the capitals at the end of a message in small letters are our keyword. "Don't STOP" and "the last STOP" are not. */
const KEYWORD_AT_THE_END = /\p{Ll}.*(?<!(?:n't|\b(?:not|never|to|the|a|that|last|next|first|cant|dont|wont|didnt|non))[\s-]+)\bSTOP[^\p{L}\p{M}]*$/su;

/** "STOP mujhe nahi chahiye", "Stop I never ordered this": our keyword opens the message, and a sentence of its own follows.
 *  "STOP the return", "stop at the gate" and "STOP DELAYING" name what to stop. */
const KEYWORD_IN_FRONT =
  /^[^\p{L}\p{N}]*(?:STOP(?![\p{L}\p{M}])|stop\s+(?:[iI]|[iI]'?m|not interested|mujhe|muje|mujhko|maine|main|nahi+n?|nhi|नहीं|मुझे|मैं|मैंने|வேண்டாம்|எனக்கு|நான்)(?![\p{L}\p{M}]))/u;

const NAMES_WHAT = /^[^\p{L}\p{N}]*stop\s+(?:at|by|near|the|this|that|my|your|our|return\w*|being|\w+ing)(?![\p{L}\p{M}])/iu;

const MSG = '(?:m[ae]ss?[ae]?g\\w*|ms+g\\w*|sms(?:es)?|texts?|texting|whats?ap+s?(?! (?:link|pay\\w*|number|no)\\b)|notifications?)';
const MSG_OR_CONTACT = `(?:${MSG}|contact\\w*|spam|ping)`;
const DONT = "(?:don'?t|do not|never)";
const MAT = '(?:mat+|mt)';
const NAHI = '(?:na|nahi+n?|nhi|nai)';
const BAND = '(?:ba?nd+h?|roko|rok)';
const HI_MSG = `(?:${MSG}|मैसेज़?|मेसेज़?|मैसज|मेसज|संदेश|एसएमएस|व्हाट्सएप|संपर्क|कॉन्टैक्ट)(?:ों|ेज)?`; // "मुझे message मत भेजो" mixes the scripts
const TA_MSG = `(?:${MSG}|மெசேஜ்|மேசேஜ்|மெஸேஜ்|மெசேஜ|குறுஞ்செய்தி|செய்தி|எஸ்எம்எஸ்|தொடர்பு)(?:கள்|கள|ஸ்)?(?:ும்|ே)?`;
const TA_NOT = '(?:வேண்டாம்|வேணாம்|அனுப்பாத|பண்ணாத|செய்யாத|கொள்ளாத|போடாத|நிறுத்)\\S*(?: வேண்டும்| வேணும்)?';

/**
 * Our messages are the thing to end. The "no" has to sit next to the message word, or "message dekha, nahi chahiye" would count.
 * After "nahi" only an instruction counts: "contact nahi ho paya", "message nahi kar paya" tell us what went wrong.
 */
const END_MESSAGES: RegExp[] = [
  // "Stop messaging me", "quit bothering me", "stop sending me these"
  `(?<!(?:n't|\\b(?:not|dont|never)) )\\b(?:stop|quit) (?!at |by |near |the (?:return|rto|cancel|delivery|order|courier))(?:\\w+ ){0,3}${MSG}\\b|\\b(?:stop|quit) (?:\\w+ )?(?:contacting|bothering|bugging|troubling|disturbing|spamming|pestering|harassing|calling|phoning|pinging|reminding)\\b|\\bstop (?:all |the |your |these )*(?:calls?|reminders?)\\b`,
  // "Please stop sending", "stop sending me these". Not "stop sending the parcel back"
  '\\b(?:stop|quit) sending(?: (?:me|us|please|pls|plz|now|yaar|bro|sir|all|anything|things|stuff|already|immediately))*$',
  '\\b(?:stop|quit) sending (?:me |us )?(?:this|these|such|any|all|more)\\b(?! (?:\\w+ )?(?:back|parcel|order|package)\\b)',
  // "Don't text me", "never write to me again"
  `\\b${DONT} (?:ever )?(?:(?:call|sms|email) (?:or|and|/) )?(?:message|msg|text|contact|whatsapp|disturb|bother|spam|write)(?: or call)?(?: (?:to )?(?:me|us|again|any ?more|further|here|this number|on this|my (?:number|phone))\\b(?! (?:at|before|after|during|till|until|between) )| ?$)`,
  // "Don't call me again", "don't send me anything any more", "I would rather not hear about this again"
  `\\b${DONT} (?:ever )?(?:call|phone|ring|remind|ping) (?:me|us|here|this number)(?: \\w+)? (?:again(?! and again)|ever|any ?more)\\b|\\b${DONT} send (?:me|us) any ?(?:thing|more|of (?:this|these))(?: \\w+)? ?(?:again|ever|any ?more)\\b|\\bnot (?:want to |wish to )?hear (?:about|of|from)\\b[^.]{0,16}\\b(?:again|any ?more)\\b`,
  // "You don't have my permission to contact me", "I withdraw my consent"
  "\\b(?:withdraw|revoke|cancel|take back)\\b[^.]{0,10}\\b(?:consent|permission)\\b|\\b(?:no|not|never|do ?n'?o?t|did ?n'?o?t)\\b[^.]{0,14}\\b(?:my (?:consent|permission)|(?:consent|permission) to (?:contact|message|text|call|write))\\b",
  // "I will complain to TRAI if you message again"
  `\\bif (?:you|u) (?:ever )?(?:message|msg|text|contact|call|sms|disturb|bother|spam)\\w*\\b(?: (?:me|us|this number))?(?: (?:again|once more|any ?more|one more time))\\b(?=.*\\b(?:trai|police|report\\w*|block\\w*|complain\\w*|court|legal|case)\\b)|\\b(?:trai|police|report|block|complain|court|legal|case)\\b.*\\bif (?:you|u) (?:ever )?(?:message|msg|text|contact|call|sms|disturb|bother|spam)\\w*\\b(?: (?:me|us|this number))?(?: (?:again|once more|any ?more|one more time))\\b`,
  // "दोबारा मैसेज किया तो पुलिस में कंप्लेंट करूंगा"
  `\\b(?:dobara|dubara|phir se|fir se|ab) (?:call|phone|${MSG}) (?:kiya|kia|kra|aaya|aya) (?:to|toh)\\b(?=.*\\b(?:police|trai|report|block|complain\\w*|case|court)\\b)|(?:दोबारा|दुबारा|फिर से|अब) (?:कॉल|फोन|फ़ोन|${HI_MSG}) (?:किया|आया) तो(?=.*(?:पुलिस|ट्राई|रिपोर्ट|ब्लॉक|कंप्लेंट|शिकायत|केस|कोर्ट))`,
  // "I am done with these messages", "kindly refrain from contacting me"
  `\\b(?:done|fed up|sick|tired|enough) (?:with|of) (?:\\w+ ){0,3}${MSG}\\b|\\b(?:refrain|abstain|desist) from (?:\\w+ ){0,2}(?:contact|messag|text|call|writ|send|disturb)\\w*`,
  // "I don't want to receive any more updates", "not interested in these notifications, turn them off"
  `(?:\\b${DONT} (?:want|need|wish)|\\bnot interested in) (?:\\w+ ){0,5}(?:updates|notifications?|alerts|reminders)\\b|\\bnot interested in (?:\\w+ ){0,3}${MSG}\\b|\\bturn (?:off (?:the |these |your )?(?:${MSG}|updates|alerts)|(?:them|these|those) off)\\b`,
  '\\bsandesh? (?:mat+|mt|na|nahi+n?|nhi) (?:bhej|kar|kr)\\w*',
  // "बस करो यार बहुत हो गए मैसेज", "bahut ho gaye ye message"
  `(?:बहुत|बोहोत|bahut|bohot|bahot) (?:ज़्यादा |zyada )?(?:हो (?:गए|गये|गया|चुके)|ho (?:gaye|gae|gaya|gye|chuke)) (?:(?:ये|यह|आपके|ye|yeh|aapke) )?${HI_MSG}|${HI_MSG} (?:बहुत|bahut|bohot) (?:हो (?:गए|गये|गया)|ho (?:gaye|gaya|gye))`,
  '(?:सूचना|अपडेट|नोटिफिकेशन|अलर्ट) (?:भी )?(?:नहीं|नही|मत) (?:चाहिए|भेज)',
  // "Do not send any more reminders", "no need of further communication", "don't send me anything again", "dont send this again"
  `\\b(?:${DONT}|stop) (?:keep )?send(?:ing)? (?:(?:me|us|any|more|further|such|these|those|this|the|your|so|many|kind|type|of|daily) ){0,5}(?:reminders?|updates?|alerts?|communications?|follow ?ups?|notices?)\\b`,
  `\\b${DONT} send (?:(?:me|us|this|these|anything|any|more|like|of) ){1,5}(?:again|ever|any ?more)(?: (?:please|pls|plz|now|ok))*$|\\b${DONT} send (?:me |us )?(?:any )?more of (?:this|these|those)\\b`,
  `\\b(?:no need|not? (?:want|require)\\w*|no) (?:of |for |any |more |further |such |these |your |to have )*(?:communications?|reminders?|follow ?ups?|updates)\\b(?! (?:about|on|of))`,
  `\\b(?:cancel|end|deactivate) (?:my |the |this )?(?:subscription|${MSG}|alerts|reminders)\\b`,
  // "Reminder mat bhejo", "mujhe kuch mat bhejo ab", "ab bas, koi msg nahi", "list se naam hatao"
  `\\b(?:reminders?|updates?|alerts?) (?:mat+|mt|na|nahi+n?|nhi) (?:bhej|kar|kr|chahiye|de)\\w*|\\bmujhe (?:ab )?(?:kuch|kuchh)(?: bhi)? (?:mat+|mt|na) (?:bhej|likh)\\w*|\\b(?:koi|aur) ${MSG} ${NAHI}(?: (?:ab|please|pls|plz|yaar))?$`,
  `\\blist (?:se|me se|mein se) (?:(?:mera|meri|mere|mujhe|hamara|ab) )*(?:naam|name|number|no)?\\s*(?:hata|nika+l|delete|remove)\\w*|\\b(?:naam|name|number) (?:(?:apni|aapki|is|us|ye|ab) )*list (?:se|me se|mein se) (?:hata|nika+l|delete|remove)\\w*`,
  // "Msg aana band karo", "roz roz msg kyu bhejte ho band karo", "call aur msg dono band karo", "message aana band hona chahiye"
  `\\b(?:${MSG}|reminders?)\\b(?: (?!(?:delivery|order|parcel|saman|samaan|return|cancel|shop|dukaa?n|gate|office|lift|phone|bell|ghanti)\\b)\\S+){0,8} ${BAND} ?(?:kar\\w*|kr\\w*|kijiye|ho(?:n[ae] chahiye|na|ne|ni| jan[ai]\\w*(?: chahiye)?))(?![\\p{L}\\p{M}])(?! (?:di|gay|hai|tha))`,
  // "Message ki zarurat nahi hai", "मैसेज नहीं आना चाहिए", "மெசேஜ் தேவையில்லை". Not "message nahi aaya"
  `\\b${MSG}(?: \\w+){0,2} (?:zar[ou]*rat|jar[ou]*rat) (?:nahi+n?|nhi)\\b|\\b${MSG} (?:nahi+n?|nhi|na) aa?n[aei] ch\\w*`,
  `${HI_MSG}(?: \\S+){0,2} (?:ज़रूरत|जरूरत) (?:नहीं|नही)|${HI_MSG} (?:नहीं|नही|न|ना) आन[ाेी] चाहि|${TA_MSG}\\S*(?: \\S+)? (?:தேவையில்ல|தேவை இல்ல|அவசியமில்ல|அவசியம் இல்ல|வரக் ?கூடாது|வேண்டா)`,
  `\\bno ${MSG} (?:should|must|to) (?:come|be sent)\\b|^\\W*(?:(?:please|pls|mujhe|mera number|mere number (?:pe|par)|put me (?:on|in)|activate) )*dnd(?: (?:list|laga|lagao|laga do|kar do|kardo|karo|on|activate|please|pls|me|mein|daal do))*\\W*$|\\b${DONT} consent\\b(?=.*\\b${MSG})|\\b(?:without|withdraw(?:ing)?|revoke) my consent\\b`,
  // "Na call karo na message karo", "whatsapp pe kuch mat bhejiye"
  `\\bna (?:call|phone|fone)\\b(?: \\w+){0,2} na ${MSG}\\b(?! (?:aa|a[iy]|mil|kiy|hu[ai]))|\\b${MSG} (?:pe|par|mein|me) (?:kuch|kuchh|koi \\w+)(?: bhi)? ${MAT} (?:bhej|kar|kr)\\w*`,
  `(?:न|ना) (?:फ़ोन|फोन|कॉल)(?: \\S+){0,2} (?:न|ना) ${HI_MSG}(?! (?:आ|मिल|किय|हुआ))`,
  // "Message karke pareshan mat karo", "in messages se tang aa gaya hoon, rok dijiye"
  `\\b${MSG} (?:kar ?ke|kr ?ke|karkar ke|bhej ?ke|bhejkar) (?:pareshaa?n|tang) (?:${MAT}|na)\\b|\\b${MSG} se (?:tang|pareshaa?n) (?:aa|a|ho)\\b`,
  `${HI_MSG} (?:करके|कर के|भेजकर|भेज कर) (?:परेशान|तंग) (?:मत|न|ना)|${HI_MSG} से (?:तंग|परेशान) (?:आ|हो)(?![\\p{L}\\p{M}])|${HI_MSG} आना (?:\\S+ )?बंद (?:कर|कीजि|होंग|होन[ाे](?: चाहि\\S*)?|होन)`,
  `\\b${MSG} panni (?:thol+|thond?h?)\\w* (?:pann|thar|kudu)\\w*dh?\\w*ng|\\b${MSG} (?:ellaa?m|laa?m) (?:venda+m|vena+m)\\b|${TA_MSG} (?:பண்ணி|அனுப்பி|போட்டு) (?:தொந்தர|தொல்ல)\\S* (?:பண்ணாத|செய்யாத|தராத|கொடுக்காத|குடுக்காத)`,
  // "One more message and I complain"
  `\\bek (?:bhi|aur) ${MSG} (?:aaya|aya|kiya|bheja) (?:to|toh)\\b|एक (?:भी|और) ${HI_MSG} (?:आया|किया|भेजा) तो|\\binnoru ${MSG} vandha|இன்னொரு ${TA_MSG} வந்தா`,
  // "Mera number apni list se hata do", "en number ah unga list la irundhu eduthudunga"
  '\\b(?:my|mera|mere|meri|en|ennoda|enoda) (?:(?:phone|mobile|whats ?app|contact) )?(?:number|num|no|nambar)\\b(?: \\w+){0,6} (?:hata\\w*|ha?tw\\w*|nika+l ?(?:do|dijiye|dein)|delete|remove|eduth\\w*|edunga|neek+\\w*)\\b',
  '(?:मेरा|मेरे|हमारा) (?:(?:मोबाइल|फ़ोन|फोन) )?(?:नंबर|नम्बर)(?: \\S+){0,6} (?:हटा|निकाल|डिलीट|मिटा)|(?:என்|எங்க|என்னோட|என்னுடைய) (?:(?:போன்|மொபைல்) )?(?:நம்பர|எண்)\\S*(?: \\S+){0,6} (?:நீக்|எடுத்து|எடுங்க|டெலிட்|அழி)',
  // "Message mat kiya karo", "ab aur message nhi", "message karna chhod do"
  `\\b${MSG_OR_CONTACT} ${MAT} (?:kiya|kia|bheja|kara)\\b|\\b(?:ab|aur) (?:aur |koi )?${MSG} ${NAHI}$|\\b${MSG_OR_CONTACT} (?:karn[ae]|krn[ae]|bhejn[ae]) (?:chh?od|chh?or|rok|bas)\\w*`,
  `${HI_MSG} (?:भेजन|करन)[ाे] (?:छोड़|छोड़|छोड|रोक|बंद)`,
  // "message panradha niruthunga", "indha number ku message vara koodadhu", "தொடர்பு கொள்வதை நிறுத்துங்கள்", "மெசேஜ் எல்லாம் வேண்டாம்"
  `\\b${MSG_OR_CONTACT} (?:\\w+ ){0,2}(?:niru+th?t?u\\w*|nippa+t+u\\w*)|\\b${MSG_OR_CONTACT} (?:\\w+ )?(?:vara|anup+a|panna|seyya) ?koo?da\\w*`,
  `${TA_MSG}\\S*(?: \\S+){0,2} நிறுத்|${TA_MSG} (?:எல்லாம்|லாம்|எதுவும்|இனி\\S*) (?:வேண்டாம்|வேணாம்)|${TA_MSG}\\S*(?: \\S+)? (?:வர|அனுப்ப|பண்ண|செய்ய)க்? ?கூடாது`,
  // "I don't want your messages", "I don't want to hear from you"
  `\\b${DONT} (?:want|need|like|send|wish) (?:(?:me|to|get|receive|any|more|your|these|such|further|the) ){0,4}${MSG}\\b|\\b${DONT} want to hear (?:\\w+ )?from (?:you|u)\\b`,
  "\\b(?:want|wish) to be (?:contacted|messaged|texted)\\b(?<=\\b(?:not|n't|dont|never) .{0,30})|\\blose my number\\b|\\bcease (?:all )?(?:communication|contact|messag\\w+)|\\benough (?:with|of) (?:these|your|the|this)\\b" +
    ` ${MSG}`,
  // "No need to message me", "bas karo messages"
  `\\bno need (?:to|of|for) (?:(?:send(?:ing)?|any|more|these|your|the|me|keep) )*${MSG}\\b|\\bbas (?:karo|kro|kar do|kijiye) (?:(?:ye|yeh|ab|apne|itne|bhai|yaar) )*${MSG}\\b|(?:बस करो|बस कीजिए) (?:(?:ये|यह|अब|इतने) )*${HI_MSG}(?: भेजना| करना)?`,
  // "No more messages"
  `\\bno (?:more|further) (?:${MSG}|contact|communication|reminders?|calls?|pings?)\\b|^no ${MSG}(?: please| pls)?$|^no calls?(?: and| or)? no ${MSG}`,
  // "Remove my number", "leave me alone", "block me"
  `\\b(?:remove|delete) (?:me from|my (?:number|no|contact)|this number)\\b|^\\W*(?:please )?remove me(?: please)?$|\\bblock (?:kar|kr)\\w* .{0,20}${MSG}|\\btake (?:me|my (?:number|no|name)) off\\b|(?<!\\b(?:[a-z]{1,2}|\\d+|\\S*\\d) )(?<!^\\W*(?:usi|isi|hamare|mere|same) )\\bblock me\\b(?! (?:ghar|hai|h|hu|hoon|flat|makaa?n|rehta|rehte|rehti|aa|room|gate|\\d))|^\\W*(?:please |pls )?(?:(?:mujhe|muje|mera number|mere ko|isko) )?block (?:kar|kr) ?(?:do|dijiye|dena)(?: (?:mujhe|muje|mera number|please|pls|yaar|bhai))*\\W*$|\\bmute (?:this|these|me|the chat|it)\\b|\\bleave me alone\\b|\\bdo not disturb\\b(?! (?:the|my|him|her|them|baby)\\b)|\\bdisturb (?:${MAT}|na) (?:kar\\w*|kr\\w*|kijiye)\\b|डिस्टर्ब (?:मत|न|ना) कर|\\b(?:tang|pareshaa?n) karna (?:ba?nd+h?) (?:kar|kr)\\w*|\\bnumber (?:hata|delete|remove)|\\b(?:mujhe|number) block kar`,
  // "Message mat karo", "msg krna bnd kro"
  `\\b${MSG_OR_CONTACT}(?: karna| krna| bhejna)?(?: bhi)? (?:${MAT} ?(?:kar\\w*|kr\\w*|bhej\\w*|kijiye|do|dijiye|$)|${BAND} ?(?:kar\\w*|kr\\w*|ho(?:n[ae](?: chahiye)?| ja[ny]\\w*)\\b|do\\b|dijiye|kijiye|kijie))|\\b(?:call|phone|fone) (?:mat+|mt|na) (?:kar|kr)\\w*(?: \\w+)? (?:dobara|dubara|phir|fir|kabhi|aage)\\b|\\b(?:dobara|dubara|phir se|fir se|aage se|kabhi) (?:call|phone|fone) (?:mat+|mt|na) (?:kar|kr)\\w*|\\bpee?cha chh?od\\w*`,
  // "Message nahi chahiye", "contact na karein"
  `\\b${MSG_OR_CONTACT}(?: karna| krna| bhejna)? ${NAHI} (?:kar(?:o|na|e|en|ein|iye\\w*|oge)|kr(?:o|na)|bhej(?:o|na|e|en|ein|iye\\w*|oge)|kijiye|dijiye|(?:aan[ae] )?chahiye)\\b(?! (?:tha|thi|pa|sak|chaht|aat))|\\b${MSG_OR_CONTACT} na ho$`,
  // "Message band", and "message nahi" when it is all they say
  `\\b(?:m[ae]ss?[ae]?g\\w*|ms+gs?|sms) ${BAND}$|^(?:(?:mujhe|please|pls|bas|yaar|aur|ab)(?: koi)? )*(?:m[ae]ss?[ae]?g\\w*|ms+gs?|sms) ${NAHI}(?: please| pls)?$`,
  // "Ab aur message nahi"
  '^(?:(?:अब|और|कोई|प्लीज|बस) )+(?:मैसेज|मेसेज|संदेश) (?:नहीं|नही)$|पीछा छोड',
  // "Mat bhejo ye message". Not "call mat karna, message karna", which asks for a message
  `\\b(?:${MAT}|na) (?:kar\\w*|kr\\w*|bhej\\w*)(?: do)? (?:(?:ye|yeh|mujhe|aur|itne|koi) )?${MSG_OR_CONTACT}\\b(?! (?:kar|kr|bhej|pe\\b|par\\b|me\\b|mein\\b|de))`,
  // "Band karo ye message"
  `^(?:please |bas |ab )?(?:roko|rok do) (?:ye |yeh |apne |sab )*${MSG}$|\\b${BAND} (?:kar\\w*|kr\\w*)(?: do)? (?:(?:ye|yeh|mujhe|aur|itne|apne|sab|saare?|sare|yaar|bhai|ab|please|pls) ){0,4}${MSG_OR_CONTACT}\\b(?! (?:karo|kro|kar do|pe|par)\\b)(?: bhejna| karna| krna| aa?na)?|\\bbhejna ${BAND}\\b`,
  // Tamil in Latin letters: "message anuppadheenga"
  // and "inime enakku edhuvum anuppadhinga", "enna nimmadhiya vidunga"
  `\\b${MSG} (?:inime\\w* |ini |um |ah |ellam )?(?:(?:anup+a |panna )?(?:vendam?|venam)\\b|(?:pan+a|anup+a)[dt]h?(?:ee|[aie])\\w*|(?:pan+[ai]?|anup+[ai]?|vara) ?ko+[dt]a+[dt]h?u|nippa+t+u\\w*|niruth?u\\w*)|\\b(?:inime\\w*|ini)(?: (?!parcel|order)\\w+){0,2} (?:edhuvum|ethuvum|onnum)(?: \\w+)? anup+a[dt]h?(?:ee|[aie])\\w*|\\bnimm?ad?t?h?iya\\w*(?: irukka)? vid\\w*`,
  // "मैसेज मत करो", "मैसेज न भेजें"
  `${HI_MSG}(?: भेजना| करना)?(?: भी)? (?:मत(?: (?:भेज|कर|दे)\\S*)?|बंद(?! (?:है|था|थी|हो गय))|नहीं चाहिए|चाहिए नहीं|(?:न|ना|नहीं) (?:भेज|कर)(?:ो|ें|ना|िए|िये|िएगा|ोगे)?(?![\\p{L}\\p{M}]| (?:पा|सक|रह)))`,
  // "डोंट मैसेज मी", "रुकते क्यों नहीं मैसेज करना"
  `(?:डोंट|डोन्ट|डू नॉट|नो) ${HI_MSG}|(?:रुकते|बंद करते|रोकते) क्य\\S* (?:नहीं|नही) (?:ये |यह )?${HI_MSG}`,
  // "मत भेजो मैसेज", "बंद करो ये मैसेज", "मेरा नंबर हटा दो"
  `(?:मत|न|ना) (?:भेज|कर)\\S*(?: दो)? (?:ये |यह |मुझे )?${HI_MSG}(?! (?:कर|भेज|पर|में))|बंद कर\\S*(?: दो)? (?:(?:ये|यह|मुझे|सब|सारे|यार|भाई|अब|इतने|अपने|प्लीज) ){0,4}${HI_MSG}(?: भेजना| करना)?|भेजना बंद|(?:मेरा )?नंबर (?:हटा|डिलीट|ब्लॉक)`,
  // "மெசேஜ் அனுப்பாதீங்க", "இனி அனுப்ப வேண்டாம்"
  `${TA_MSG}(?: எதுவும்)?(?: அனுப்ப| பண்ண| கொள்ள| செய்ய| அனுப்புவதை| அனுப்புறத)? ?${TA_NOT}|இனி(?:மேல்|மே)? (?:(?:எதுவும்|எனக்கு|எங்களுக்கு) )*அனுப்ப(?:ாதீ\\S*| ?வேண்டாம்)|நம்பரை? (?:நீக்கு|எடுத்து|டெலீட்)|நிறுத்து\\S* (?:(?:இந்த|இதை|உங்க|எல்லா|சார்|அண்ணா|ப்ளீஸ்) ){0,3}${TA_MSG}|\\bniru+th?t?u\\w* (?:(?:indha|intha|unga|ellaa?|anna|please) ){0,3}${MSG}\\b|${TA_MSG}\\S*(?: \\S+)? நிப்பாட்டு|நிம்மதியா\\S*(?: இருக்க)? விடு`,
  // "Nahi chahiye ye msg", "mere number pe kuch mat bhejna", "मेरे नंबर पर कुछ मत भेजना"
  `\\b(?:nahi+n?|nhi) (?:chahiye|chaiye|chahie) (?:(?:ye|yeh|aise|itne|koi|aur|aapke|ab) ){0,3}${MSG}\\b|(?:नहीं|नही) चाहिए (?:(?:ये|यह|ऐसे|इतने|कोई|और|आपके|अब) ){0,3}${HI_MSG}`,
  '\\bnumber (?:pe|par|me|mein) (?:ab |aage se )?(?:kuch|kuchh|koi \\w+)(?: bhi)? (?:mat+|mt|na) (?:bhej|kar|kr)\\w*|नंबर (?:पर|पे|में) (?:अब |आगे से )?(?:कुछ|कोई \\S+)(?: भी)? (?:मत|न|ना) (?:भेज|कर)\\S*',
  // "ये मैसेज आने बंद होने चाहिए", "भाई रोक दो ये मैसेज", "बस करो अब मैसेज भेजना"
  `${HI_MSG}(?: \\S+){0,3} (?:बंद (?:(?:होन[ाेी]|हो जान[ाेी])(?: चाहि[एये]\\S*)?|होंग|कर|कीजि)|रोक(?:ो|िए| दो| दीजिए| दे))|(?:रोको|रोकिए|रोक (?:दो|दीजिए|दे)|बस (?:करो|कीजिए|कर दो)) (?:\\S+ ){0,3}${HI_MSG}(?: भेजना| करना)?`,
  // "Message pannuradha stop pannu", "podhum message anuppinadhu", "sumna message anupaadha"
  `\\b${MSG}(?: \\w+){0,3} stop pann?\\w*|\\bstop pann?\\w* (?:\\w+ ){0,3}${MSG}\\b|\\b(?:podhum|pothum|podum|podhu|podhumda) (?:(?:unga|indha|intha|inda|ini|ellam) ){0,2}${MSG}\\b|\\b${MSG}(?: (?:anup+\\w*|pann\\w*|ellam|ini))* (?:podhum|pothum|podum)\\b|\\b${MSG} (?:pan+a+|anup+a+|poda+)[dt]h?(?:ee|[aie])\\w*|^(?:enough|podhum) (?:of )?(?:(?:the|your|these|this) )?${MSG}\\b`,
  // "Ennaku msg varave koodadhu", "tholla panathinga da msg anupi", "block pannidunga enna"
  `\\b${MSG} (?:\\w+ )?varav?[ae] ?koo?da\\w*|\\bthol+a\\w* pan+a+[dt]h?(?:ee|[aie])\\w*(?: \\w+)? ${MSG} (?:an?up+i|pan+i|pot+u)\\b|^(?:\\w+ )?(?:en+a[iy]? )?block pan+[iu]?\\w*(?: en+a[iy]?)?$`,
  // "Stop panunga", "isse band karo"
  '^(?:(?:ithai|idhai|idha|please|pls|indha) )*stop pann?u\\w*(?: (?:please|pls|da|di|pa|ma|anna|sir))*$|^(?:(?:ab|please|pls|bas) )*(?:isse|isko|ise|inko|yeh?|ye sab) ba?nd+h? (?:kar|kr)\\w*(?: (?:do|dijiye|please|pls|ab|yaar))*$|^(?:(?:अब|प्लीज|बस) )*(?:इसे|इसको|ये सब) बंद कर\\S*(?: (?:दो|दीजिए|अब|यार))*$',
  // "Inime ennai contact panna vendam", "ennai contact pannadheenga", "unga message enaku vendam", "मुझे तंग करना बंद करो"
  `\\bcontact (?:(?:pann?a|seyya) ?(?:v[ea]nd?a+[mn]\\w*|koo?dathu)|(?:pan+a+|seyya+)dh?(?:ee|[aie])\\w*)|\\b(?:unga|ungaloda|indha|intha) ${MSG}(?: (?:enak+u|enga(?:l)?uk+u|inime\\w*|ini))+ v[ea]nd?a+[mn]\\w*|(?:परेशान|तंग) करना (?:बंद|छोड़)`,
  // "இதெல்லாம் அனுப்புறத நிறுத்துங்க", "இந்த மெசேஜ் எல்லாம் இனி வரக்கூடாது"
  `(?<!(?:பார்சல்|ஆர்டர்|டெலிவரி|பொருள்)\\S* (?:\\S+ )?)அனுப்பு[றவ]\\S* (?:நிறுத்|ஸ்டாப்|நிப்பாட்ட)|${TA_MSG}\\S*(?: \\S+){0,3} (?:வர|அனுப்ப|பண்ண|செய்ய)க்? ?கூடாது|${TA_MSG}\\S*(?: \\S+){0,3} (?:ஸ்டாப்|நிறுத்|போதும்)|போதும் (?:\\S+ ){0,2}${TA_MSG}`,
].map((s) => new RegExp(s, 'iu'));

/** "Band karo", also as "ye sab band kar do yaar": stop all this. Every word has to be a filler. */
const CLOSING = /(?:^| )(?:ba?nd+h?|बंद) (?:kar|kr|kijiye|कर|कीजिए)/;
/** "Bas karo ab", "बस करो": enough. "Haan bas kar do" agrees to something. */
const ENOUGH = /^(?!(?:haan?|ha|han|yes|ok|okay|theek|thik|हाँ|हां|ठीक)(?: |$))(?:\S+ )*(?:bas (?:karo|kro|kijiye)|बस (?:करो|कीजिए))(?: |$)/;
/** The other keywords that people know from text messages, when they are all that is said. CANCEL is left out: here it is about the order. */
const OTHER_KEYWORDS = /^[^\p{L}]*(?:please )?(?:end|quit|stop ?all)[^\p{L}]*$|^\W*(?:🛑|⛔|🚫)[^\p{L}\p{N}]*$|\bcease and desist\b/iu;
/**
 * "Not interested please stop", "wrong number stop", "नहीं चाहिए स्टॉप": our keyword ends the message, with the reason in front of it
 * and no comma between. After these words "stop" is a verb of somebody else or a place: "he did not even stop", "at the last stop".
 */
const REASON_THEN_STOP =
  /^(?=(?:\S+ ){1,11}\S+$)(?:.*\b(?:please|pls|plz|kindly|just|so|now|and)|(?:(?!(?:he|she|they|it|driver|rider|courier|boy|bhaiya|wala|bus|road|street|near|at|opp|behind|where|when|why|what|does|did|will|would|can|could|should|landmark|flat|house|villa|nagar|colony|feet|gate|\d+\S*)\b)\S+ )*?\S*?(?<!n't|\b(?:not|dont|cant|wont|didnt|never|non|to|the|a|an|this|that|my|your|last|next|first|every|one|will|would|can|could|should|does|did|even|he|not|and|or|delivery|order|parcel|return|booking)|(?:டெலிவரி|ஆர்டர்|பார்சல்|டெலிவரிய|ஆர்டர|பார்சல|डिलीवरी|ऑर्डर|पार्सल)(?:ஐ|யை|ை)?))\s+(?:stop|स्टॉप|स्टाप|நிறுத்து|நிறுத்துங்க|ஸ்டாப்)(?: (?:now|it|this|please|pls|plz|all|ok|yaar|bro|sir|karo|kar do|करो|कर दो))*$/iu;
/** "Itne msg kyu? band karo", "why are you spamming me every day. stop this nonsense": what bothers them, and the wish in the next clause. */
/** "आपके मैसेज से परेशान हूँ, मत भेजिए": the messages are the trouble, so they are what must not come. Not with a parcel in it. */
const TIRED_OF_THEM = new RegExp(
  `^(?!.*(?:parcel|order|delivery|पार्सल|ऑर्डर|डिलीवरी|பார்சல்|ஆர்டர்|டெலிவரி)).*(?:${HI_MSG}|${TA_MSG})\\S*(?:\\s\\S+){0,3}\\s(?:चिढ़|चिढ|परेशान|तंग|दिक्कत|irritat|annoy|disturb|pareshaa?n|tang|chidh?|thol+|thon?dh|தொல்ல|தொந்தர|எரிச்ச|கடுப்)\\S*[^?]{0,30}[\\s,.।!]` +
    `(?:(?:mat|mt|मत|न|ना) (?:bhej|भेज)\\S*|${DONT} send|anup+a+dh?\\S*|அனுப்பாத\\S*)|${TA_MSG}\\S* (?:அனுப்பு|பண்ணு)\\S*னா .*(?:புகார்|கம்ப்ளை|போலீஸ்|பிளாக்)|` +
    `^[^\\p{L}\\p{M}]*(?:(?:ye|yeh|ये|यह|sab|सब|aisa|aise|ऐसा|ऐसे|kuch|कुछ|mujhe|मुझे|please|pls|प्लीज|aap|आप|roz|रोज़?|baa?r|बार)\\s+)*(?:mat|mt|मत) (?:bheja|भेजा) (?:kar|kr|कर)\\S*(?:\\s(?:mujhe|मुझे|please|pls|ab|अब))*[^\\p{L}\\p{M}]*$`,
  'iu',
);
const MESSAGES_THEN_BAND = new RegExp(
  // "मैसेज आ रहे हैं बार बार, बंद कर दो इसको"
  `${HI_MSG}[^।]*[.,;:!?।]\\s*(?:(?:इसको|इसे|ये|यह|सब|अब|बस|प्लीज) )*बंद (?:कर\\S*|कीजिए)(?: (?:दो|दीजिए|इसको|इसे|ये|यह|सब|अब|यार|भाई|प्लीज))*[^\\p{L}\\p{M}]*$|` +
    `\\b(?:${MSG}|spam\\w*|reminders?)\\b.*[.,;:!?।]\\s*(?:(?:ab|bas|please|pls|plz|yaar|bhai|just|now|so|and) )*(?:${BAND} ?(?:kar|kr|kijiye)\\w*|(?:stop|end) (?:this|it|all this|that)\\b(?: (?:nonsense|rubbish|now|please|immediately|harassment|drama))*\\W*$|${DONT} send (?:(?:me|us|it|this|any|anything|more|these) )*(?:again|(?:any ?)?more|further)\\b(?! (?:parcel|order|delivery))\\W*$|(?:no more|not again|enough)\\W*$)`,
  'iu',
);
/** "Pareshan mat karo", "தொந்தரவு பண்ணாதீங்க", when the message says nothing else. Next to an insult it is anger, and rules.ts closes the chat. */
const LEAVE_ME = new RegExp(
  '^(?:(?:bas|basta|enough|podhum|pothum|बस|போதும்|please|pls|mujhe|hame|humein|ab|aur|ba+r|yaar|bhai|inime\\w*|ennai?|कृपया|प्लीज|मुझे|हमें|अब|बार|என்னை?|எங்களை|இனி|இனிமேல்|இனிமே|சும்மா|தயவுசெய்து|ப்ளீஸ்) )*' +
    '(?:(?:pareshaa?n|tang) (?:mat+|mt|na) (?:kar\\w*|kr\\w*|kijiye)|(?:परेशान|तंग) (?:मत|न|ना) (?:कर\\S*|कीजिए)|(?:thond?h?t?h?aravu|disturb|thol+ai) (?:pan+a|seyya|kudukka|tara)[dt]h?(?:ee|[aie])\\w*|தொந்தரவு (?:(?:பண்ண|செய்ய|தர|கொடுக்க)ாத\\S*|(?:(?:பண்ண|செய்ய|தர) )?(?:வேண்டாம்|வேணாம்))|தொல்லை (?:பண்ண|செய்ய)ாத\\S*)' +
    // "Pareshan mat karo msg karke"
    `(?: (?:${MSG}|${HI_MSG}|${TA_MSG}) (?:kar ?ke|kr ?ke|bhej ?ke|bhejkar|panni|anup+i|करके|कर के|भेजकर|भेज कर|भेज के|அனுப்பி|பண்ணி|போட்டு))?` +
    '(?: (?:mujhe|hame|yaar|yr|bhai|ji|please|pls|ab|मुझे|हमें|यार|भाई|अब|ப்ளீஸ்|சார்))*$',
  'u',
);

// ---- "Don't text me, just bring it tomorrow": the messages bother them, and they still want the parcel ----

const NOT_ASKED =
  /\baa?na+l?\b(?= (?:inime\w*|ini)\b)|(?<=\baama )aa?na+l?\b|\b(?:do ?n[o']?t|don'?t|did ?n[o']?t|didnt|never|not|no ?(?:one|body)|won'?t|can'?t|cannot)(?: (?:even|ever|want|need|have|you|to|him|anyone|please|it|the|my|parcel|order|delivery|guy|boy)){0,5} (?:deliver|come|bring|send|call)\b|\b(?:mat+|mt|na|nahi+n?|nhi) (?:bhej|aa|la|de|chahiye)\w*|\bchahiye(?: hi| bhi)? (?:nahi+n?|nhi)|(?:मत|न|ना|नहीं|नही) (?:भेज|आ|ला|दे|चाहिए)\S*|चाहिए (?:ही )?(?:नहीं|नही)/giu;
const ASKS_FOR_DELIVERY = new RegExp(
  [
    '\\b(?:re)?deliver\\b|(?<!how )\\bcome\\b(?! on\\b)|\\bbring\\b|\\bleave (?:it |the \\w+ )?(?:at|with|outside|near)\\b|\\bsend (?:it|this|him|again|someone|(?:my|the) (?:parcel|order|package))\\b|\\bi (?:still |do )?want (?:it|(?:my|the) (?:parcel|order|package))\\b',
    '\\b(?:bhej|la|le aa?|pahu[nc]+ha) ?(?:do|dena|dijiye\\w*)\\b|\\bbhejo\\b|(?<!(?:message|msg|sms)s? )\\bbhej(?:na|iye\\w*)\\b|\\bbhijwa|\\baa? ?ja(?:o|na|iye\\w*)\\b|\\b(?:le )?aa(?:o|na|iye\\w*)\\b|\\bl(?:ao|ana|aiye)\\b|\\b(?:de|dekar) ja(?:o|na|iye\\w*)\\b|\\bchahiye\\b',
    'भेज (?:द|कर)|भेजो|(?<!(?:मैसेज|मेसेज|संदेश) )भेज(?:ना|िए)|(?:आ|ले आ|दे) ?जा|ले आ|(?<![\\p{L}\\p{M}])(?:ला(?![\\p{L}\\p{M}])|(?:आ|ला)(?:ना|ओ|इए))|चाहिए|डिल[ीि]वर कर',
    'வாங்க(?![\\p{L}\\p{M}])|வாருங்கள்|வரவும்|கொண்டு ?வா|அனுப்பு(?:ங்க|ங்கள்)|அனுப்பவும்|(?:கொடு|குடு)ங்க|வேணும்|வேண்டும்|டெலிவரி (?:பண்ணு|செய்யு)',
  ].join('|'),
  'iu',
);
/** A day with a time of day, or a time that suits, in a clause of its own: "message mat karo, kal shaam ko", "evening is ok". */
const NAMES_A_TIME =
  /\b(?:morning|afternoon|evening|tomorrow)\b(?: \w+)? (?:ok|okay|fine|good|better|works)\b|\bi(?:'?ll| will| am|'?m) (?:be )?(?:at )?(?:home|there|available|free) (?:only )?(?:today|tomorrow|on \w+day|\w+day)\b|\b(?:kal|parso|aaj) (?:main |mai )?(?:ghar (?:pe|par) )?(?:rahung[ai]|rahenge|milung[ai])\b|\b(?:kal|parso|aaj|tomorrow|today|tonight)\b.{0,12}\b(?:subah|shaa?m|dopahar|morning|afternoon|evening|baje|[ap]m)\b|(?:कल|परसों|आज) (?:सुबह|शाम|दोपहर)|(?:நாளை\S*|இன்று|இன்னைக்கு) (?:காலை|மாலை|மதிய|சாய)/i;
/** "Don't text, call me instead", "use my other number": they turn down this way to reach them, not us. */
const REACH_ME_THERE =
  /(?<!\b(?:or|nor|and|not|dont|never|n't) )\b(?:call me\b|call (?:me )?on (?:my |the )?(?!this|that)\w|call \+?\d{6})|\b(?:mobile|dusre|doosre|personal) (?:number |no )?(?:pe|par|la) (?:hi )?(?:call |phone )?(?:kar|kr|pann)\w*|\b(?:will|i'll|i will) (?:reply|respond|message|text|msg|call)(?: (?:you|u))? (?:later|soon|back|after|once|when|in)\b|\b(?:call|phone|fone) pann?u(?:nga|ngo)?\b|\b(?:call|phone) (?:kar(?:o|iye| lo| do)|kr(?:o| lo)|kijiye)\b|\b(?:use|on|try) (?:my|the) (?:other|new|second)\b|\b(?:dusr[aei]|doosr[aei]|naye|nay[ai]) (?:number|no)\b|(?:कॉल|फ़ोन|फोन) (?:करो|कीजिए|कर लो)|दूसरे नंबर|(?:கால்|போன்|ஃபோன்) பண்ணுங்க/iu;

/** "Stop calling my old number, use this one": they tell us where to reach them. */
const USE_THIS_ONE = /\bold (?:number|no|phone)\b.*\b(?:use|call|message|msg|this is) (?:on |me on )?(?:this|my new|the new|new)\b/iu;

/** "Stop calling me, message is fine", "whatsapp theek hai": the calls bother them, and not our messages. */
const MESSAGE_ME = new RegExp(
  `\\b(?:just |only |please )?(?:message|msg|text|whatsapp) (?:me|us|only|kar(?:o|iye| do| dena)|kr(?:o| do))\\b|\\b${MSG} (?:is |are |to |toh |hi |will be )*(?:fine|ok|okay|good|enough|better|theek|thik|sahi|chalega)\\b(?! (?:nahi|nhi|not))|(?:मैसेज|मेसेज|व्हाट्सएप) (?:ही |तो )?(?:ठीक|सही|चलेगा|कर (?:दो|देना|दीजिए)|करो|कीजिए)|(?:மெசேஜ்|வாட்ஸ்அப்) (?:போதும்|ஓகே|சரி|பண்ணுங்க|அனுப்புங்க)`,
  'iu',
);
/** The same without a comma: "stop calling me message is fine". Read as one piece, the "stop" would reach the message. */
const ENDS_CALLS =
  /\b(?:stop|quit) (?:the |these |your )?(?:calling|phoning|calls?)\b|\b(?:call|phone|fone)s? (?:karna |krna )?(?:ba?nd+h?|mat+|mt|na) (?:kar|kr)\w*|(?:कॉल|फ़?ोन) (?:करना )?(?:बंद|मत|न|ना) कर/iu;
const MESSAGES_ARE_FINE = new RegExp(
  `(?<!\\b(?:or|and|stop|no|ya|aur) )\\b${MSG} (?:is |are |to |toh |hi |will be )*(?:fine|ok|okay|good|better|theek|thik|sahi|chalega)\\b(?! (?:nahi|nhi|not))|(?:मैसेज|मेसेज|व्हाट्सएप) (?:ही |तो )?(?:ठीक|सही|चलेगा)(?! नह)`,
  'iu',
);
/** "Phone pannadhinga, message pannunga podhum", "ஒரு மெசேஜ் போதும்", "மெசேஜ் போதும், போன் வேண்டாம்": a message is enough, so that is what they want. */
const A_MESSAGE_WILL_DO = new RegExp(
  `${TA_MSG}\\S* (?:pann?u+ng\\w*|anup+u+ng\\w*|pann?a+|anup+in+a+|பண்ணு?ங்க\\S*|பண்ணுங்க\\S*|அனுப்புங்க\\S*|பண்ணா|அனுப்பினா|போட்டா) (?:podhum|pothum|podum|போதும்)|` +
    `(?:\\boru|ஒரு) ${TA_MSG}\\S*(?: \\S+)? (?:podhum|pothum|podum|போதும்)|` +
    `^(?=.*(?:${TA_MSG})\\S* (?:podhum|pothum|podum|போதும்))(?=.*(?:\\b(?:phone|call|fone)|போன்|ஃபோன்|கால்) (?:pann?a ?|பண்ண ?)?(?:v[ea]nd?a+[mn]|வேண்டாம்|வேணாம்|pann?a+dh?[ie]|பண்ணாத))`,
  'iu',
);
/** "Don't send it back", "cancel mat karo": they want the parcel. */
const KEEP_IT =
  /\b(?:wapas|wapis|return|cancel) (?:mat|mt)\b|\b(?:don'?t|do not) (?:return|cancel|send (?:it|the \w+|my \w+) back)\b|(?:वापस|कैंसल|कैंसिल|रद्द) मत|ரிட்டர்ன் (?:வேண்டாம்|பண்ணாத)/iu;

const reachesUs = (text: string): boolean => USE_THIS_ONE.test(text) || REACH_ME_THERE.test(text.replace(NOT_ASKED, ' ')) || KEEP_IT.test(text);
/** What they end is messages by name, and not "all this" or being disturbed. "No need to message me" is politeness, "cancel the message" is about their own. */
const turnsDownMessages = (clauses: string[]): boolean =>
  clauses.some(
    (c) =>
      !/\b(?:no need|cancel|itne)\b|इतने/iu.test(c) &&
      END_MESSAGES.some((re) => new RegExp(`${MSG}|${HI_MSG}|${TA_MSG}`, 'iu').test(re.exec(c)?.[0] ?? '')),
  );

/** The message asks for the parcel or for another way to be reached. Then it is no opt-out, unless it says STOP itself. */
export function stillWantsUs(text: string): boolean {
  const s = text.replace(NOT_ASKED, ' ');
  return ASKS_FOR_DELIVERY.test(s) || REACH_ME_THERE.test(s) || KEEP_IT.test(text);
}

/** "Night la msg pannadheenga, naalaiku kaalai vaanga", "raat ko message mat karo, kal subah aana": not at that hour. Alone it is a STOP,
 *  because we cannot keep to hours. Beside a wish for the parcel only the desk hears of it. */
const NOT_AT_THAT_HOUR = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:night|raat|midnight|ratri|rathiri|iravu|रात|நைட்|இரவு|ராத்திரி)(?: ?(?:la|ko|me|mein|time|को|में|ல|ல்|நேரத்துல))+ (?:${MSG}|${HI_MSG}|${TA_MSG})\\S*(?: \\S+){0,2}`,
  'giu',
);

/** One spelling for the words that matter: "S T O P", "stpo", "opt me out", "unsuscribe", "बन्द". */
function oneSpelling(text: string): string {
  return tidy(text)
    .replace(/(?<![\p{L}\p{N}])s[\s._*-]+t[\s._*-]+o[\s._*-]+p(?![\p{L}\p{N}])|\bst0p\b/giu, 'STOP')
    .replace(/\bopt[ -]?(?:(?:me|us) )?out\b(?! of (?:the |this |my )?(?:cod|cash|order|delivery)\b)|ऑप्ट ?आउट/gi, 'optout')
    .replace(/\bun ?s\w{3,8}be?\b/gi, 'unsubscribe')
    .replace(/अन ?सब्स\S*|அன் ?சப்ஸ்\S*/g, 'unsubscribe')
    .replace(/बन्द/g, 'बंद')
    .replace(/सन्देश/g, 'संदेश')
    .replace(/सम्पर्क/g, 'संपर्क')
    .replace(/[a-z]+/gi, (w) => {
      const once = w.toLowerCase().replace(/(.)\1+/g, '$1'); // "STOPPP", "stooop"
      return once === 'stop' || (NEARLY_STOP.test(once) && !REAL_WORDS.has(once) && !REAL_WORDS.has(w.toLowerCase()))
        ? w === w.toUpperCase()
          ? 'STOP'
          : 'stop'
        : w;
    });
}

/** A death or an illness at home: "please don't disturb us now" is no STOP. It is one when they name our messages. */
const inGrief = (s: string): boolean => ILL.test(s.toLowerCase()) && !new RegExp(`\\b${MSG}\\b|${HI_MSG}|${TA_MSG}`, 'iu').test(s);
/** "Yes, and no messages at night": the yes is for the parcel. */
const YES_IN_FRONT = /^[^\p{L}]*(?:yes|yeah|ok|okay|haa?n|ha|theek hai|thik hai|sari|seri|aama+|हाँ|हां|ठीक है|சரி|ஆமா|ஆமாம்|ஓகே)(?![\p{L}\p{M}])/iu;

export const isOptOut = (text: string): boolean => read(text).optOut;
/** "Bring it tomorrow and don't message me": they want the parcel, so it is no opt-out, but the desk should know about the rest. */
export const wantsFewerMessages = (text: string): boolean => {
  const r = read(text);
  return r.ends && !r.optOut;
};

/** The message without the words that end our messages: what else do they say? */
export const withoutStop = (text: string): string => END_MESSAGES.reduce((x, re) => x.replace(re, ' '), text);

function read(text: string): { optOut: boolean; ends: boolean } {
  const s = withoutCourtesy(oneSpelling(text).replace(BUS_STOP, ' '));
  if (
    /\b(?:unsubscribe|optout)\b/i.test(s) ||
    OTHER_KEYWORDS.test(s) ||
    KEYWORD_AT_THE_END.test(s) ||
    (KEYWORD_IN_FRONT.test(s) && !NAMES_WHAT.test(s))
  )
    return { optOut: true, ends: true };
  if (A_MESSAGE_WILL_DO.test(s) || (ENDS_CALLS.test(s) && MESSAGES_ARE_FINE.test(s))) return { optOut: false, ends: false };
  const clauses = s
    .split(/[.,;:!?।()"\n]+/)
    .map((c) => withoutCourtesy(c.replace(/\s+/g, ' ').trim()))
    .filter(Boolean);
  const onlyFillers = (words: string[], but: (w: string) => boolean) => words.every((w) => but(w) || FILLERS.has(w));
  const isStop = (w: string) => STOP_WORDS.has(w);
  if (clauses.some((c) => wordsOf(c).some(isStop) && onlyFillers(wordsOf(c), (w) => isStop(w) || THE_MESSAGES.test(w))))
    return { optOut: true, ends: true };

  // "Who gave you my number, remove it": the number and the wish stand in two clauses.
  let ends =
    LEAVE_ME.test(wordsOf(s).join(' ')) ||
    MESSAGES_THEN_BAND.test(s) ||
    TIRED_OF_THEM.test(s) ||
    /\bmy (?:number|contact)\b[^.]{0,20}\b(?:remove|delete) it\b/i.test(s);
  // What the message says besides the opt-out phrase, or "stop sending me messages" would itself ask us to send something.
  const rest = clauses.map((c) => {
    const words = wordsOf(c);
    if (
      words.join(' ') === 'रोको' ||
      ((CLOSING.test(words.join(' ')) || ENOUGH.test(words.join(' '))) && onlyFillers(words, (w) => /^(?:ba?nd+h?|बंद)$/.test(w)))
    ) {
      ends = true;
      return '';
    }
    const left = END_MESSAGES.reduce((x, re) => x.replace(re, ' '), c);
    if (left === c && REASON_THEN_STOP.test(c)) {
      ends = true;
      return c.replace(/\bstop\b.*$/i, '');
    }
    if (left === c) return NAMES_A_TIME.test(c) ? c + ' deliver' : c;
    ends = true;
    return left;
  });
  const otherwise = clauses.map((c) => c.replace(NOT_AT_THAT_HOUR, ' ')).join('. ');
  const onlyAtNight =
    NOT_AT_THAT_HOUR.test(s) &&
    !END_MESSAGES.some((re) => re.test(otherwise)) &&
    (YES_IN_FRONT.test(text) || ASKS_FOR_DELIVERY.test(otherwise) || NAMES_A_TIME.test(otherwise) || /\bvaa?(?:nga|rung|ralam)/i.test(otherwise));
  NOT_AT_THAT_HOUR.lastIndex = 0;
  const besides = rest.join('. ');
  // "Message mat karo, kal shaam ko parcel le aao": they turn down every message, so we stop, and the desk hears of the wish. Not when the
  // words are a yes to our question, and not when another way to reach them stands beside it ("call me instead").
  const wantsUs = turnsDownMessages(clauses) && !YES_IN_FRONT.test(text) ? reachesUs(besides) : stillWantsUs(besides);
  return { optOut: ends && !USE_THIS_ONE.test(text) && !onlyAtNight && !inGrief(s) && !wantsUs && !MESSAGE_ME.test(besides), ends };
}
