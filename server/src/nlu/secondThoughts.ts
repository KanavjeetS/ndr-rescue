// What people say when the first words sound like the opposite: "no no, I do want it", "she did not want it but I do",
// "not now, later". And the wishes that hold a word of another one: "I will send my map link" is no payment.
// Word lists only, in four languages, like ruleWords.ts. Which one counts, and when, is in rules.ts.
import { wordsOf } from './tidy.ts';

const R = String.raw;
/** Hindi and Tamil letters are no \w, so \b does not work beside them. These two do. */
const START = R`(?<![\p{L}\p{M}])`;
const END = R`(?![\p{L}\p{M}])`;
const any = (...parts: string[]) => new RegExp(parts.join('|'), 'iu');

/** "Nahi nahi, rakhna hai", "mummy bol rahi hai le lo", "வாங்கிக்கறேன்": they keep it, although a word of refusal stands in it. */
export const KEEPS_IT = any(
  // "Naan vendam nu sollala", "வேண்டாம்னு சொல்லவே இல்ல", "मैं वापस भेजने को नहीं बोला था": they never refused it.
  R`\b(?:v[ea]+nda+m|v[ea]na+m|cancel|return|refuse|reject)(?: ?(?:nu|nnu|panna|pannanum|pannanumnu|pannunga|seyya))* (?:(?:naan|nan) )?(?:sollala|sollalai|solala|sollave(?: illa)?|sonnadhe illa|kekala|kekave illa|pannala|pannalai|pannave(?: illa)?)\b`,
  R`(?:வேண்டாம்|வேணாம்|கேன்சல்|ரிட்டர்ன்|ரிஜெக்ட்|திருப்பி அனுப்ப)(?:னு|ன்னு)?(?: (?:பண்ண|பண்ணணும்னு|பண்ணுங்கன்னு|செய்ய))? (?:(?:நான்) )?(?:சொல்லல|சொல்லலை|சொல்லவே|சொல்லவில்லை|கேக்கல|கேட்கல|பண்ணல|பண்ணலை|பண்ணவே|பண்ணவில்லை|செய்யல)${END}`,
  // "வேண்டாம் வேண்டாம், எனக்கு வேணும்", "venam cancel pannadhinga": the first word is for the return, not for the parcel.
  R`^\W*(?:(?:இருங்க|ஐயோ|அய்யோ|இல்ல|இல்லை|சாரி|நோ)[\s,.!]+)*(?:(?:வேண்டாம்|வேணாம்)[\s,.!]+)+(?:எனக்கு |எங்களுக்கு |அது |பார்சல் |ஆர்டர் )*(?:(?:வேணும்|வேண்டும்)${END}|(?:ஆர்டர\S* )?(?:கேன்சல்|ரிட்டர்ன்|ரத்து|திருப்பி) ?(?:பண்ண|செய்ய|அனுப்ப)(?:ாத|வேண்டா))`,
  R`^\W*(?:(?:irunga|aiyo|ayyo|illa|sorry|no|wait)[\s,.!]+)*(?:v[ea]+n(?:d)?a+m[\s,.!]+)+(?:(?:enakk?u|parcel|order|adhu) )*(?:venum\b|(?:cancel|return) ?(?:pann|seyy)a+[dt]h?\w*ng)`,
  R`(?:वापस|वापिस|कैंसिल|कैंसल|रिटर्न|रद्द|मना)(?: (?:भेजने|करने|करवाने|का|को|के लिए|की|तो))* (?:नहीं|नही) (?:बोला|बोली|कहा|कही|किया|की थी)`,
  R`\b(?:enakk?u|venum)\b[^.?!]*\bvenum\b[^.?!]*\b(?:yen|en|edhukku) (?:cancel|return)\b|\b(?:yen|edhukku) (?:cancel|return)\b[^.?!]*\bvenum\b`,
  R`^\W*(?:(?:nahi+n?|nhi|no|na)[\s,.!]+){2,}(?:(?:mujhe|mujhko|hume|main|i|to|toh|do|still) )*(?:rakhna (?:hai|h)\b|(?:want|need|keep|will take) (?:it|this)\b)`,
  R`\b(?:bol|keh|kah) (?:rah[iae]|di[ya]+) (?:hai |h |hain )?(?:ki )?(?:rakh|le) (?:lo|lete)\b`,
  R`^\W*(?:(?:ok|theek hai|thik hai|chalo|acha|accha) )?(?:hum |main |mai )?rakh (?:lo|lete|leta|leti|lenge|lunga|lungi)\b(?: (?:hai|hain|hu|hoon))?\W*$`,
  R`^[^\p{L}]*(?:(?:नहीं|नही|ना)[\s,.!]+){2,}(?:मुझे |मैं |तो )*रखना है`,
  R`(?:बोल|कह) (?:रह[ीाे]|दिया) (?:है |हैं )?(?:कि )?(?:रख|ले) (?:लो|लेते)${END}`,
  R`(?:வாங்கி|எடுத்து|வெச்சு|வச்சு)க்க(?:றே|ிறே|ுறே)[\p{L}\p{M}]*|\b(?:vaangi|edu?thu|vech?u)k+[iu]?re+n\b`,
);

/** "Bachche ne mana kar diya tha, mujhe chahiye", "my wife did not want it but I do": what somebody wants at the end counts. */
export const WANTED_AFTER_ALL = any(
  // "Pehle nahi chahiye tha, ab chahiye", "earlier I did not want it, now I do"
  R`\b(?:pe?hle|pahle|earlier|before|that time|tab)\b[^.?!]{0,40}\b(?:nahi+n?|nhi|mana|n[o']?t|refused)\b[^.?!]{0,30}\b(?:ab|now)\b[^.?!]{0,16}\b(?:chahiye|lena hai|le lunga|le lungi|want|need|do)\b(?! (?:(?:bhi|hi|to|toh) )*(?:nahi+n?|nhi|not))`,
  R`पहले[^।?!]{0,40}(?:नहीं|नही|मना)[^।?!]{0,30}${START}अब${END}[^।?!]{0,16}(?:चाहिए|लेना है|ले लूंगा|ले लूँगा)(?! ?(?:(?:भी|ही|तो) )*(?:नहीं|नही))`,
  R`\b(?:nahi+n?|nhi|mana)\b(?:(?!\b(?:nahi+n?|nhi)\b).)*\b(?:ko|mujhe|mujhko|hume) (?:(?:to|toh|saman|samaan|parcel|order|ye|yeh|wo|woh) )*(?:chahiye|lena hai)\b(?! (?:(?:bhi|hi|to|toh) )*(?:nahi+n?|nhi))`,
  R`(?:नहीं|नही|मना)${END}(?:(?!नहीं|नही).)*${START}(?:को|मुझे|हमें) (?:(?:तो|सामान|पार्सल|ऑर्डर|वो|यह|ये) )*(?:चाहिए|लेना है)(?! ?(?:(?:भी|ही|तो) )*(?:नहीं|नही))`,
  R`(?:வேண்டாம்|வேணாம்)[^.?!]*ஆனா(?:ல்)?[^.?!]*(?:எனக்கு|எங்களுக்கு) (?:வேணும்|வேண்டும்)`,
  R`\b(?:she|he|they|wife|husband|mother|father|son|daughter|mom|dad)\b[^.?!]{0,16}\b(?:did ?n[o']?t|didnt|does ?n[o']?t|doesnt) want\b[^.?!]{0,16}\bbut i (?:do|want|need)\b(?! not)`,
);

/** "Not now, I will take it later", "வேணாம்னு சொல்லல, அப்புறம்னு சொன்னேன்": later, and no refusal. */
export const NOT_NOW = any(
  R`\bnot (?:now|right now|today|this week)[\s,.]+(?:but |i(?:'?ll| will) |take |get |receive |it )*later\b`,
  R`\babhi (?:nahi+n?|nhi|mat)(?: (?:chahiye|lena|bhej\w*))?[\s,.]+(?:par |lekin )?baa?d (?:me|mein|mai)\b`,
  R`(?:अभी|आज) (?:नहीं|नही|मत)(?: (?:चाहिए|भेज\S*|लेना))?[\s,]+(?:लेकिन |पर )?बाद में`,
  R`இப்[பபோ]\S* (?:வேண்டாம்|வேணாம்)[\s,.]*(?:அப்புறம்|அப்பறம்|பிறகு)|இந்த வாரம் (?:வேண்டாம்|வேணாம்)`,
  R`(?:வேண்டாம்|வேணாம்) ?(?:னு|ன்னு) (?:நான் )?சொல்ல(?:ல|லை|வில்லை)?${END}[^.?!]*(?:அப்புறம்|பிறகு)|\bippo\w* v[ea]+na+m[\s,.]*ap+[ur]*[ou]m\b`,
);

/** "Yes return", "I want to return", "रिटर्न कर दो", "திருப்பிடுங்க": it goes back, in so many words. */
export const RETURNS_IT = any(
  R`^\W*(?:(?:yes|yeah|ok|okay|no|please|pls|just|then|so|haa?n?|ji|theek hai|thik hai|and|to|toh)[\s,.]+)*(?:i (?:want|would like|wish|need|have) to |i'?d like to |want to |you can |let'?s )?(?:return|wap[ai]s|vap[ai]s)(?:[\s,.]+(?:please|pls|thank you|thanks|order|parcel|karna hai|and (?:refund|(?:i(?:'?ll| will) )?(?:re-?order|order)(?: it| this| one)?(?: again)?)))*\W*$`,
  R`\bi (?:want|would like|wish) to return\b(?! (?:policy|call))|(?<!n'?t |not |never )\bstop (?:the |my |this )?delivery\b|\bdelivery (?:rok|band kar)\w*`,
  R`(?:रिटर्न|वापसी) (?:कर (?:दो|दीजिए|दें|लो)|करना है|करनी है|करवाना है|ले (?:जाओ|लो))${END}|डिल[िी]वरी (?:रोक|बंद कर)\S*`,
  R`(?<!(?:if|will|can|do) (?:you|u) (?:\w+ )?)\b(?:please|pls|plz|kindly|just|so) (?:come and )?take (?:it |this |the (?:parcel|order|product) )?back\b(?! (?:to|at) (?:my|me))|^\W*take (?:it|this) back\b[^?]*$`,
  R`(?:திரும்ப|திருப்பி) (?:எடுத்து|எடுங்க|வாங்கி)\S*(?!\S* வா)|\b(?:th?irumba|th?iruppi) (?:eduth\w*|edunga|vaangik\w*)`,
  R`வேண்டாமாம்|வேணாமாம்|\bvenda+ma+m\b|\bvena+ma+m\b`,
  R`திருப்பி(?:டுங்க|ருங்க|விடுங்க)\S*|டெலிவரி\S* நிறுத்\S*`,
);

/** "I will send my map link": a place, and no payment link. */
export const MAP_LINK = any(
  R`\b(?:maps?|location)\b[^.?!]{0,16}\b(?:link|share|send|bhej\w*|anup+\w*)\b|\b(?:link|share|send|bhej\w*)\b[^.?!]{0,16}\b(?:maps?|location)\b|\b(?:maps?|location) (?:le lo|le lijiye|dekh lo|dekh lijiye|se aa ?jao)\b`,
  R`(?:मैप|मेप|लोकेशन)\S*[^।?!]{0,16}(?:लिंक|शेयर|भेज|ले लो|ले लीजिए|देख लो|देख लीजिए)|(?:மேப்|லொகேஷன்|லோகேஷன்)\S*[^.?!]{0,16}(?:லிங்க்|அனுப்|ஷேர்)`,
);

/** "Yes, but the address is changed", "makan number galat hai", "பின்கோடு தப்பு": what is on the order is not right any more. */
export const ADDRESS_NEWS = any(
  R`\b(?:address|adress|pata|(?:house|flat|door|plot|street|building|makaa?n|ghar)(?: ka)? (?:no|num|number|nambar)|pin ?code|landmark)\b(?: ?(?:is|has|was|been|got|are|to|toh|ka|ab|abhi|also|written|likha|mera|my))* (?:changed|wrong|different|incorrect|galat|badal\w*|change ho\w*|old|purana)\b`,
  R`(?:पता|एड्रेस|अड्रेस|(?:मकान|घर|फ्लैट|फ़्लैट|गली) (?:का )?(?:नंबर|नम्बर|नं)|पिन ?कोड|लैंडमार्क)(?: (?:तो|अब|भी|मेरा|थोड़ा))* (?:गलत|ग़लत|बदल\S*|चेंज|पुराना|अलग)`,
  R`(?:அட்ரஸ்|முகவரி|விலாசம்|(?:வீட்டு|கதவு|பிளாட்) (?:நம்பர்|எண்)|பின் ?கோடு|லேண்ட் ?மார்க்)\S*(?: (?:இப்ப|இப்போ|கொஞ்சம்))* (?:தப்பு|தப்பா|தவறு|மாறி|மாத்த|மாற்ற|வேற|பழைய)`,
);

/** "Send me the address of your warehouse": our place, and not theirs. */
/** "कौन सा पता लिखा है आपके पास?", "mera address kya hai tumhare paas": the answer is that we ask for the right one. */
export const THE_ORDERS_ADDRESS = any(
  // "Use the address in the order", "deliver at the old address only": they need to see which one that is. "Same address" says that it is right.
  R`\b(?:address|pata) (?:in|on|given in|written on|of) (?:the |my )?(?:order|parcel|app)\b|\b(?:old|earlier|previous|existing|purane?) (?:address|addr|pat[ae]) (?:only|itself|hi|pe|par)\b|\bjo (?:address|pata)\b[^.?!]{0,16}\b(?:diya|likha|dala)\b`,
  R`जो (?:पता|एड्रेस)[^।?!]{0,16}(?:दिया|लिखा|डाला)|पुराने (?:पते|एड्रेस) (?:पर|पे)|(?:ஆர்டர்ல|பழைய) (?:உள்ள |இருக்கிற |இருக்க )?(?:முகவரி|அட்ரஸ்)\S*`,
);
export const WHICH_ADDRESS = any(
  R`\b(?:which|what) (?:address|adress|addr)\b[^.!]{0,24}\b(?:you|u|have|there|written|order|system|saved)\b|\b(?:kaun ?s[ai]|konsa|kya|kaunsa) (?:address|pata|addr)\b|\b(?:address|pata) (?:kya|kaun ?sa|konsa|kaunsa) (?:hai|h|likha|diya)\b|\be(?:ndha|nna) (?:address|adress|mugavari)\b`,
  R`(?:कौन ?सा|क्या|என்ன|எந்த) (?:पिन ?कोड|பின் ?கோடு?)\S* (?:लिखा|दिया|है|போட்|இருக்)\S*|\b(?:which|what|kaun ?sa|konsa|kya|enna) pin ?code\b[^.!]{0,24}\b(?:you|u|have|written|order|system|saved|likha|diya|hai|irukku)\b|कौन ?स[ाी] (?:पता|एड्रेस)|(?:पता|एड्रेस) (?:क्या|कौन ?सा) (?:है|लिखा|दिया)|(?:எந்த|என்ன) (?:முகவரி|அட்ரஸ்)|(?:முகவரி|அட்ரஸ்) என்ன`,
);
export const OUR_ADDRESS = any(
  R`\b(?:warehouse|godown|hub|your|aapk[aei]|apne)(?: (?:office|warehouse|godown|hub|shop|store|branch|cent(?:er|re)))?(?: (?:ka|ke|ki))? (?:address|adress|pata|location)\b`,
  R`\b(?:address|pata) (?:of|do|de do|dedo|dijiye|batao|bata do) (?:the |your |apne |aapke )?(?:warehouse|office|godown|hub|branch)\b`,
  R`(?:आपके|आपका|अपने|अपना)(?: (?:ऑफिस|गोदाम|वेयरहाउस|हब|ब्रांच))? (?:का )?(?:पता|एड्रेस)|(?:வேர்ஹவுஸ்|குடோன்|உங்க ஆ[பஃ]\S*)\S* (?:அட்ரஸ்|முகவரி)`,
);

/** "Not sure, let me check with my wife", "पता नहीं, देखते हैं": no answer yet. What we read back stays open until they are back. */
export const NOT_YET = any(
  R`^\W*(?:(?:hmm+|ok|okay|wait|not sure|no idea|i(?:'?m| am) not sure|one (?:min\w*|sec\w*))[\s,.]+)*let me (?:check|ask|see|confirm|talk|think)\b|^\W*(?:not sure|no idea)(?: yet)?\W*$`,
  R`^\W*(?:(?:ok|okay|yes|haan|theek hai|fine)[\s,.]+)*(?:i(?:'?ll| will)|will) (?:confirm|decide|check|let (?:you|u) know|tell (?:you|u)) (?:it |you |u )?(?:later|soon|tomorrow|after (?:some|a) ?time|in (?:some|a) (?:time|while))\W*$|^\W*(?:(?:ok|haan|theek hai)[\s,.]+)*(?:baad (?:me|mein|mai) (?:confirm|bata)\w*|(?:confirm|bata) (?:baad (?:me|mein|mai))) ?(?:kar\w*|dunga|dungi)?(?: (?:hu|hoon|dunga|dungi))?\W*$`,
  R`^\W*(?:pata|malum) (?:nahi+n?|nhi)[\s,.]*(?:abhi |phir )?(?:dekh(?:te|ta|ti|enge|unga|ungi)|puchh?\w*)(?: (?:hai|hain|hu|hoon))?\W*$`,
  R`^[^\p{L}]*पता (?:नहीं|नही)[\s,.]*(?:अभी |फिर )?(?:देख|पूछ)\S*(?: (?:है|हैं|हूँ|हूं))?[^\p{L}]*$|^[^\p{L}]*(?:தெரியல|தெரியலை)[\s,.]*(?:பாக்கலாம்|பார்க்கலாம்)[^\p{L}]*$`,
);
/** "Yes maybe", "haan shayad", "yes if I am free": agreed, and not sure. */
export const IN_DOUBT = any(
  R`\b(?:maybe|perhaps|i think|i guess|probably|not sure|if (?:i|my|we|he|she|someone|somebody)|shayad|pakka nahi+n?|agar)\b|शायद|पक्का नह|अगर|ஒருவேளை|இருந்தா`,
);

/** After a read-back of the online payment and a time together: "not both, only online", "only the delivery, I will pay cash". */
export const ONLY_THE_SWITCH = any(
  R`\b(?:only|just|sirf|bas) (?:the )?(?:online|payment|upi)\b|\bonline (?:only|hi|mattum)\b|(?:सिर्फ़?|बस|केवल) (?:ऑनलाइन|पेमेंट)|ஆன்லைன்\S* மட்டும்`,
);
export const ONLY_THE_VISIT = any(
  R`\b(?:only|just|sirf|bas) (?:the )?(?:delivery|booking)\b|\bdelivery (?:only|hi)\b|(?:सिर्फ़?|बस|केवल) डिल[िी]वरी|டெலிவரி மட்டும்`,
);

/** "Is it cash or online?", "was this order prepaid?": how the order stands, and no wish to switch it. */
export const CASH_OR_ONLINE = any(
  R`\bi (?:thought|think|thot|assumed)(?: that)? (?:it|this|that|the order|my order) (?:is|was|were) (?:already )?(?:an? )?(?:already )?(?:prepaid|paid|online)(?: order)?\b`,
  R`\b(?:(?:is|was|will) (?:it|this|that|the (?:order|payment))(?: be)? |(?:it'?s|its) )?(?:(?:in|by|a) )?(?:cash|cod|cash on delivery) (?:(?:dena|rakhna|pay karna|payment)(?: (?:hai|h|hoga))? |hai |h )?(?:or|ya|or is it) (?:by |phir |fir )?(?:online|prepaid|upi|card)\b(?: (?:dena|payment|pay|karna|hai|h|hoga|order))*(?=\s*(?:[?？]|$))`,
  R`\b(?:(?:is|was) (?:it|this|that|the order) )?(?:online|prepaid|upi) (?:hai |h |payment )?(?:or|ya) (?:phir |fir |in |by )?(?:cash|cod)\b(?: (?:dena|payment|pay|karna|hai|h|hoga|on delivery))*(?=\s*(?:[?？]|$))`,
  R`\b(?:is|was) (?:it|this|that|(?:this|the|my) (?:order|parcel)) (?:already )?(?:a )?(?:prepaid|online|cod|cash on delivery)\b(?: order| payment)?(?=\s*(?:[?？]|$))`,
  R`\b(?:ye|yeh|order|parcel|mera order) (?:to |toh )?(?:prepaid|online|cod) (?:hai|h|tha) (?:kya|na)\b|\b(?:prepaid|cod) (?:hai|h|tha) kya\b`,
  R`(?:कैश|नकद|सीओडी) (?:देना |में )?(?:है |होगा )?या (?:फिर )?(?:ऑनलाइन|यूपीआई|प्रीपेड)(?: (?:देना|पेमेंट|करना|है|होगा))*(?=\s*(?:[?？।]|$))|(?:ऑर्डर|पार्सल|ये|यह) (?:तो )?(?:प्रीपेड|ऑनलाइन|सीओडी) (?:है|था) (?:क्या|ना)`,
  R`(?:கேஷ்|காசு|பணம்)\S*(?: கொடுக்கணுமா| குடுக்கணுமா)?,? (?:இல்ல|அல்லது)\S* ஆன்லைன்\S*(?=\s*(?:[?？]|$))|(?:கேஷா|காசா|சிஓடியா),? ஆன்லைனா|ப்ரீபெய்டா`,
);

/** "My son ordered it", "bhai ne kiya tha", after "I did not order this": now they know whose it is. */
export const SOMEBODY_ORDERED = any(
  R`\b(?:my |our )?(?:son|daughter|wife|husband|brother|sister|mother|father|mom|mum|dad|friend|roommate|kid|child|cousin|uncle|aunt|he|she|they)\b (?:has |had |only |itself |actually )?(?:ordered|bought|placed|got) (?:it|this|that|the order)?\b`,
  R`\b(?:bhai|bhaiya|behen|bahan|didi|bete|beti|beta|wife|husband|biwi|pati|mummy|papa|maa|dost|friend|chacha|usne|unhone|isne)\b (?:ne )?(?:hi |to |toh )?(?:order )?(?:kiya|kia|kra|kara|manga\w*|mangwa\w*|diya)\b`,
  R`(?:भाई|बहन|बेटे|बेटी|पति|पत्नी|मम्मी|पापा|दोस्त|उसने|उन्होंने|बीवी)(?: ने)? (?:ही |तो )?(?:ऑर्डर )?(?:किया|मंगा|मँगा|मंगवा|मँगवा|दिया)\S*`,
  R`(?:தம்பி|அண்ணன்|அக்கா|தங்கச்சி|பையன்|பொண்ணு|மகன்|மகள்|அப்பா|அம்மா|மனைவி|வீட்டுக்காரர்|ஃப்ரெண்ட்|நண்பர்)\S* (?:தான் )?(?:ஆர்டர்) (?:பண்ணி|செய்|போட்)\S*`,
  R`\b(?:thambi|anna|akka|thangachi|paiyan|ponnu|appa|amma) (?:thaan |than |dhan )?order (?:pann|pottu|potta)\w*`,
);

/** "Somebody placed this order in my name", "some fake order": theirs it is not, so it goes back. */
const FAKE = R`\b(?:was ?n[o']?t|is ?n[o']?t|not) me who (?:order|place|book)\w*|\bsome(?:one|body)(?: else)? (?:has |have )?(?:placed|ordered|booked|made|used)\b[^.?!]{0,40}\bmy (?:number|name|phone|mobile|address|account)\b|\bkisi (?:aur )?ne (?:mer[aei]|hamar[aei]) (?:naam|number|phone|address)\b[^.?!]{0,24}\b(?:order|manga)\w*|\b(?:some|a) (?:fake|false|bogus) order\b(?! *[?？])|\b(?:fake|farzi|jh?oo?tha) order (?:kiya|kia|diya|kar)\b|किसी (?:और )?ने (?:मेरे|हमारे) (?:नाम|नंबर|फोन|फ़ोन|पते)[^।?!]{0,24}(?:ऑर्डर|मंगा|मँगा)\S*|(?:फर्जी|फ़र्ज़ी|झूठा|नकली) ऑर्डर (?:किया|दिया|है)|யாரோ (?:என்|எங்க) (?:பேர்|பெயர்|நம்பர்)\S*[^.?!]{0,24}ஆர்டர்\S*`;
export const FAKE_ORDER = new RegExp(FAKE, 'iu');
/** "I never ordered this": the reason that the brand reads beside the return. */
export const NOT_ORDERED = any(
  R`(?:मंगाया|मँगाया|मंगवाया|मँगवाया|ऑर्डर किया) (?:ही |भी |तो )?(?:नहीं|नही)|\b(?:manga\w*|mangwa\w*|order kiya) (?:hi |hee |to |toh )?(?:nahi+n?|nhi)\b`,
  R`\b(?:never|did ?n[o']?t|didnt|did not|have ?n[o']?t|havent|not) (?:even )?(?:order(?:ed)?|place(?:d)? (?:any|an|this|the) order)\b(?! (?:the |a )?(?:wrong|this size|this colou?r))`,
  R`\b(?:nahi+n?|nhi) (?:kiya|kia|kra) (?:maine |mene |ye |yeh |koi )*order\b|\border (?:hi |to |toh |hee )?(?:nahi+n?|nhi) (?:hi )?(?:kiya|kia|kra|diya|dia|ki)\b|\b(?:nahi+n?|nhi) (?:manga\w*|mangwa\w*|order (?:kiya|kia|kra))\b|\bkoi order (?:nahi+n?|nhi)\b`,
  R`\b(?:order|parcel) (?:mera|hamara|humara) (?:nahi+n?|nhi)\b|\b(?:i[dt]h?u|adhu) (?:en|ennoda|enga) (?:order|parcel) (?:illa|ille)\w*|(?:ऑर्डर|पार्सल) (?:मेरा|हमारा) (?:नहीं|नही)|(?:मेरा|हमारा) (?:ऑर्डर|पार्सल) (?:नहीं|नही)|(?:இது|அது) (?:என்|என்னோட|எங்க) (?:ஆர்டர்|பார்சல்) ?(?:இல்ல|கிடையாது)`,
  FAKE,
  R`ऑर्डर (?:ही |तो )?(?:नहीं|नही) (?:किया|दिया|की)|(?:नहीं|नही) (?:मंगा|मँगा|मंगवा|मँगवा|ऑर्डर)|कोई ऑर्डर (?:नहीं|नही)`,
  R`ஆர்ட(?:ர்|ர)\S*(?: எதுவும்| ஏதும்)? (?:பண்ணவே|பண்ணல|பண்ணலை|செய்யல|செய்யலை|செய்யவில்லை|செய்யவே|போடல|போடவே|பண்ணவில்லை)\S*|\border (?:ae |ay |e )?(?:pannala|pannale|pannave|pannavillai|podala)\w*`,
);

/** After "I never ordered this" and "shall we send it back?": the same once more, or "I don't want it". Nothing else may stand in it. */
const SAYS_IT_AGAIN = any(
  NOT_ORDERED.source,
  R`\b(?:i |we )?(?:do ?n[o']?t|dont|did ?n[o']?t|do not|did not|never) (?:want|need|ask(?:ed)? for)(?: (?:it|this|that|the (?:parcel|order)))?\b|\b(?:nahi+n?|nhi) (?:ch(?:ah|a)i?ye|mang\w*|lena|lunga|lungi|kiya)\b|\bnot mine\b|\bmera (?:nahi+n?|nhi)(?: hai)?\b`,
  R`\b(?:take|send) it back\b|\b(?:cancel|return) it\b|\b(?:wapas|vapas|return|cancel) (?:le ?(?:jao|jaiye|lo)|kar ?(?:do|dijiye)|kr ?do|bhej ?(?:do|dijiye)|pan+unga|pan+idunga)\b|(?:वापस|रिटर्न|कैंसिल|कैंसल) (?:ले ?(?:जाओ|जाइए|लो)|कर ?(?:दो|दीजिए)|भेज ?(?:दो|दीजिए))|(?:ரிட்டர்ன்|கேன்சல்) பண்ணுங்க(?:ள்)?|திருப்பி (?:அனுப்புங்க|அனுப்பிடுங்க)(?:ள்)?`,
  R`(?:नहीं|नही) (?:चाहिए|चाहिये|लेना|लूंगा|लूँगा|लूंगी|लूँगी|मंगाया|मँगाया|मंगवाया|मँगवाया|किया)|मेरा (?:नहीं|नही)(?: है)?`,
  R`வேண்டாம்|வேணாம்|\bv[ea]n+d?a+m\b|\b(?:pannala|pannale|pannave ?illa\w*|podala)\b|(?:பண்ணல|பண்ணவே ?இல்ல|போடல)[\p{L}\p{M}]*`,
);
const AGAIN_WORDS = new Set(
  'kitni baar kitne bolu bolun batau kahu how many times do i say have to tell कितनी बार बोलूं बोलूँ कहूं कहूँ बताऊं எத்தனை தடவை முறை சொல்றது சொல்லணும் சொல்லுவேன் ethana thadava solradhu sollanum nu sonnene dhaan than kiya kia किया i we me my mera ne maine mene humne mujhe to toh na ji bola bol kaha keh diya hu hoon hai h koi ye yeh this it the any already told said you u naan nan sonnen sonna sonnenla la thaan dhan enaku enakku indha idhu are arre arey yaar bhai sir please pls again again no nahi order parcel और मैं मैंने मैने हमने मुझे तो ना न जी बोला कहा था है हूं हूँ कोई ये यह इसे अरे भाई सर यार ऑर्डर पार्सल நான் நாங்க எனக்கு இது இந்த சொன்னேன் சொன்னேனே சொன்னேன்ல தான் ல சார் அண்ணா ஆர்டர் பார்சல் எந்த எதுவும்'.split(
    ' ',
  ),
);
export const insistsOnReturn = (text: string): boolean => {
  const rest = text.replace(new RegExp(`(?:${SAYS_IT_AGAIN.source})[\\p{L}\\p{M}]*`, 'giu'), ' ');
  return rest !== text && !/[?？\d]/.test(text) && wordsOf(rest).every((w) => AGAIN_WORDS.has(w));
};

/** "Bhej do", "send it", with no word for where: after "shall we send it back?" it may be either. */
export const ONE_OF_TWO =
  /(?:एक|1) (?:तो )?(?:चाहिए|चाहिये)[ ,]*(?:और |पर |लेकिन )?(?:एक|दूसरा|1) (?:नहीं|नही)|\b(?:ek|1) (?:to |toh )?(?:chahiye|chaiye|lena hai)[ ,]*(?:aur |par |but )?(?:ek|dusra|doosra|1) (?:nahi+n?|nhi)\b|\b(?:want|need|keep|take) (?:only |just )?one(?: of (?:them|the two))?(?:,? (?:and |but )?not the other)?[^\p{L}]*$|(?:ஒன்னு|ஒண்ணு|ஒன்று) (?:மட்டும்|மட்டுமே) (?:வேணும்|போதும்|வேண்டும்)|\b(?:onnu|onu) mattum (?:venum|podhum|podum|vendum)\b/iu;
export const SENDS =
  /\b(?:send|ship) (?:it|this|the (?:parcel|order))\b(?! ?(?:it )?back)|\b(?:bhej|bhijwa) ?(?:do|dijiye|dena|de|diya jaye)\b|(?:भेज|भिजवा) (?:दो|दीजिए|देना|दें)|அனுப்பு\S*|அனுப்பி(?:டு|ரு|வை)\S*|\banuppu\w*/iu;
/** The words that say it goes back to the seller. */
export const GOES_BACK =
  /\b(?:back|return|wapas|vapas|wapis|vapis|vaapas|seller|company)\b|वापस|वापिस|रिटर्न|திருப்பி|திரும்ப|ரிட்டர்ன்|வாபஸ்|\b(?:thiruppi|thirumba)\b/iu;

/** "If it is damaged I don't want it, otherwise fine": a condition about the product, and no refusal. */
export const NOT_IF_BROKEN =
  /\b(?:if|agar|incase|in case)\b[^.?!]{0,30}\b(?:damaged?|broken|torn|defective|opened|wrong|kharab|toot\w*|tut\w*|phat\w*|fat\w*)\b[^.?!]{0,30}\b(?:(?:do ?n[o']?t|dont|not|wo ?n[o']?t|will not) (?:want|take|need|accept|keep)|(?:nahi+n?|nhi) (?:chahiye|lunga|lungi|lenge)|return|refuse|wapas)\b(?: (?:it|this|that))?|अगर[^।?!]{0,30}(?:खराब|ख़राब|टूट|फट|डैमेज)[^।?!]{0,30}(?:नहीं|नही) (?:चाहिए|लूंगा|लूँगा|लूंगी|लूँगी|लेंगे)|(?:டேமேஜ்|உடைஞ்|கிழிஞ்)\S*[^.?!]{0,20}(?:வேண்டாம்|வேணாம்)/giu;

/** "I will beat him if he comes": the courier must not walk into that. A person looks first. */
export const THREATENS =
  /\b(?:i(?:'?ll| will| am going to)|we(?:'?ll| will)) (?:beat|hit|slap|kill|thrash|break|smash|shoot|stab)\b|\b(?:maar|maro|peet|pit|thok|tod|haath pair tod|taang tod) (?:dunga|dungi|denge|dalunga|daalunga|dalenge|daalenge)\b|(?:मार|पीट|ठोक|तोड़|तोड) (?:दूंगा|दूँगा|दूंगी|दूँगी|देंगे|डालूंगा|डालूँगा|डालेंगे)|(?:அடிச்சு|அடிச்சிடு|உதைப்ப|வெட்டி|அடிப்பே)\S*|\b(?:adichu|adippen|odhaippen)\w*/iu;

/** "Online there is fraud", "gpay edhuvum illa", "cash only": they pay in cash, although the word "online" stands in the message. */
const ONLINE = R`(?:\b(?:online|upi|gpay|g pay|google pay|phone ?pe|paytm)\b|ऑनलाइन|यूपीआई|पेटीएम|गूगल ?पे|फ़?ोन ?पे|ஆன்லைன\S*|யுபிஐ|ஜி ?பே|போன் ?பே)`;
const FEARED = R`(?:\b(?:fraud|scam|thagi|dhokha|dhoka|risk|risky|bayam|bayama|dar|darr|cheat|cheating|hack\w*|emaa?th\w*)\b|फ्रॉड|फ्राड|ठगी|धोखा|रिस्क|(?<!अं)डर|பயம்|பயமா|மோசடி|ஏமாத்\S*|ஏமாற்\S*)`;
export const NOT_THAT_WAY = any(
  R`${ONLINE}[^.?!।]{0,30}${FEARED}(?! (?:to |toh |तो )?(?:nahi|nhi|nahin|illa|नहीं|नही|இல்ல))`,
  R`${ONLINE}(?: \S+){0,2} (?:edhuvum|ethuvum|onnum|ellam|laam|எதுவும்|ஒண்ணும்|எல்லாம்) (?:illa|illai|kidayathu|kidaiyadhu|இல்ல|இல்லை|கிடையாது)`,
  R`\b(?:only|sirf|bas) cash\b|\bcash (?:only|than|thaan|dhan|dhaan|mattum)\b|\bcash (?:hi )?(?:dunga|dungi|denge|doonga|doongi|tharen|tharuven|kudukren|kudukkuren|kudupen)\b|\bcash hi\b(?! (?:to |toh )?(?:nahi|nahin|nhi|khatam|kam))`,
  R`(?:नकद|नगद|कैश) (?:ही )?(?:दूंगा|दूँगा|दूंगी|दूँगी|देंगे)|(?:नकद|नगद|कैश) ही(?! (?:नहीं|नही|खत्म))`,
  R`(?:கேஷ்?|காசு|பணமா|ரொக்கமா)\S* (?:தான்|மட்டும்|தரேன்|தருவேன்|குடுக்கறேன்|கொடுக்கிறேன்|குடுப்பேன்)`,
);

/** "The delivery boy is a thief, he asked for 50 more": about the courier, and told to us. Only an insult to us closes a chat. */
const COURIER = R`(?:\b(?:delivery|courier) ?(?:boy|guy|man|wala|wale|person|fellow|partner)\b|\brider\b|\bdriver\b|(?:डिलीवरी|डिलिवरी|कूरियर) ?(?:वाल\S*|बॉय|ब्वॉय|मैन)|राइडर|டெலிவரி ?(?:பாய்|பையன்|ஆள்|மேன்)\S*)`;
const CALLED = R`(?:\b(?:chor|thief|fraud|cheat|cheater|liar|jhoota|jhutha|thirudan|badtameez|bad?tameej|idiot|stupid|pagal|bewakoof)\b|चोर|फ्रॉड|झूठा|बदतमीज़?|बेवकूफ़?|पागल|திருடன்|திருட்டு\S*|பொய்\S*)`;
export const HE_TOOK_MORE = any(
  R`${COURIER}[^.?!।]{0,40}(?:(?:\d+ ?(?:rs|rupees?|rupa?ye|rupay|₹|bucks|रुप\S*|ரூபா\S*|extra|more|zyada|jyada)|(?:rs\.?|₹) ?\d+)|\b(?:extra|zyada|jyada|more|jaasthi|jasthi|tip)\b|ज़्यादा|ज्यादा|एक्स्ट्रा|அதிகமா|எக்ஸ்ட்ரா)[^.?!।]{0,24}(?:\b(?:maang\w*|mang\w*|asked|asking|demand\w*|wanted|kettan|kettaan|kettar|kekk?ura\w*|liya|le ra?ha)\b|माँग|मांग|கேட்ட\S*|கேக்க\S*)`,
  R`${COURIER}[^.?!।]{0,24}\b(?:asked|asking|demand\w*|wanted)\b[^.?!]{0,20}(?:(?:\d+ ?(?:rs|rupees?|rupa?ye|rupay|₹|bucks|रुप\S*|ரூபா\S*|extra|more|zyada|jyada)|(?:rs\.?|₹) ?\d+)|\b(?:extra|more|tip)\b)`,
);
export const ABOUT_THE_COURIER = any(
  R`(?:${COURIER}|\b(?:he|they|that guy)\b) (?:just |simply )?(?:threw|dumped|tossed|kicked|flung) (?:the |my |our )?(?:parcel|order|package|packet|box|it)\b[^.?!]{0,40}`,
  R`${COURIER}[^.?!।]{0,60}${CALLED}(?: (?:hai|h|he|tha|is|avan|வரு|அவன்|है|था|हैं|है वो|वो|wo|woh))*`,
  R`${CALLED} (?:hai|h|है|tha|था) (?:wo|woh|vo|वो|वह)\b.{0,30}`,
);

/** "Is delivery free tomorrow?", "no delivery charge, right?", "कल डिलीवरी फ्री है ना?": asks for a promise about money. Not "I am free tomorrow". */
export const ASKS_FREE = any(
  R`\b(?:delivery|shipping|re-?delivery|attempt|it|this|that|order|parcel)(?: (?:is|be|will be|hi|to|toh|bhi|also|bilkul|totally|completely|absolutely|kal|tomorrow))* free\b(?! (?:to|at|from|till|after|before|slot|time)\b)`,
  R`\bit'?s (?:totally |completely |all )?free\b|\bfree (?:home |re-?)?(?:delivery|shipping|re-?attempt)\b|\bfree (?:la|ah|aa|dhaan|thaan)\b(?! (?:dh?aa?n |tha+n )?(?:iru|irup))`,
  R`\bno (?:extra |delivery |shipping |additional |other |hidden |cod )+(?:charges?|fees?|cost)\b`,
  R`(?:डिलीवरी|डिलिवरी|शिपिंग|ऑर्डर|पार्सल|सामान)(?: (?:तो|भी|कल|आज|बिल्कुल|एकदम|है))* (?:फ्री|फ़्री|मुफ्त|मुफ़्त)|(?:फ्री|फ़्री|मुफ्त|मुफ़्त) (?:डिलीवरी|डिलिवरी|में|मिल)`,
  R`இலவச|டெலிவரி\S*(?: (?:நாளைக்கு|நாளை))? (?:ஃப்ரீ|பிரீ|ப்ரீ|ஃப்ரி)`,
);

/** "Murugan kovil pakkam", "முருகன் கோவில் பக்கம்": a name, the Tamil word for "near", and nothing more. That is a landmark. */
export const NEAR_IN_TAMIL = any(
  R`^(?!.*\b(?:yaar\w*|theriya\w*|enna|amma|appa|anna|akka|avan|avar\w*)\b)\W*(?:(?:naan|enga|en|veedu|address) )?(?!(?:enga|en|unga|enna|avan|yaar|manusha\w*|aal|person|agent|manager)\b)[a-z][\w.' ]{2,40} (?:pakkam|pakkathula|pakkathil|kitta|kitte|arugil|ethiril|ethirla|edhiril|pinnadi)(?: (?:than|thaan|dhan|irukku|iruku|irukken))?\W*$`,
  R`^[^\p{L}]*[\p{L}\p{M}][\p{L}\p{M}. ]{2,40} (?:பக்கம்|பக்கத்தில்|பக்கத்துல|கிட்ட|அருகில்|அருகே|எதிரில்|எதிர்ல)(?: (?:தான்|இருக்கு|இருக்கேன்))?[^\p{L}\p{M}]*$`,
);
