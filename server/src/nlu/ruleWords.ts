// The word lists of rules.ts, in four languages: what asks for a return, for online payment, for a person, and what only sounds like it.
// No decisions here: which list counts, and when, is in rules.ts.
import type { AddressPart } from '../types.ts';

// A request for something nobody may promise: discount, refund, free delivery.
export const PROMISE =
  /(?<!\d)\d{2,5} (?:में|मे) (?:दोगे|दे दो|देंगे|करोगे|कर दो)|\b\d{2,5} (?:me|mein) (?:doge|de do|de doge|karoge|kar do|dete ho)\b|(?:\d+ ?)?(?:ரூபா\S*|₹|ரூ\.?) ?(?:\d+ )?(?:குறை|கொறை|கம்மி)\S*|\b\d+ ?(?:rs|ru+ba\w*|rupees?)? ?kora?i\w*|\bkura(?:i|ich|ic)\w* (?:kudu|kodu|tha|pann|sei)\w*|\bkam+i (?:pan+|sei|kudu|kodu)\w*|\bvilai[^.?!]{0,12}\bkura\w*|discount|refund|(?:ரூபா\S*|₹) (?:குறைச்ச|குறைத்த|கம்மி)|cash\s?back|coupon|voucher|free (delivery|shipping)|% ?off|percent off|\b(rs|rupees?|rupa?y\w*|₹) ?(\d+ )?(off|less|kam)\b|\d+ ?(rs|rupees?|rupa?y\w*|₹)? (off|less|kam ka?r\w*)\b|\boffers?\b|paise? wapas|paisa wapas|money back|compensat\w*|\bchh?(?:oo|u)t\b(?! (?:ga?y|gai|ja))|price kam|paise? kam|\bkam ka?r ?(do|o|ke|dijiye|dena|doge|sakte|skte)|\bsasta\b|\bmuft\b|\bfree (mein|me|of cost)\b|for free|\b(?:something|anything|koi cheez|kuchh?) free\b|\bfree (?:gift|kuchh?)\b|\bwaive|concession|(reduce|lower|less) (the )?(price|amount|cost)|charges? (to |toh |hi |bhi )?(ha?ta|kam|maa?f|mat lo|remove|cut)|(remove|waive|cut|skip|less|take off|drop) (the |my |ur |your )?(cod |delivery |extra )?(charges?|fees?)|\bkam ho (ja|sak|sk)|\bkuch kam\b|\d+ ?(?:rs|rupees?|rupa?y\w*|₹)? (?:bhi |to )?kam\b|\bkam (?:bhi )?(?:nahi+n?|nhi) (?:ho|kar)\w* ?(?:sak|sk)\w*|(चार्ज|पैसे|दाम)(ेज)? (तो |कुछ )?(हटा|माफ़?|कम)|मुफ़्त|मुफ्त|फ्री में|कम कर(ो|िए| दो| दीजिए| देंगे| सकते)|सस्ता|ऑफर|இலவச|விலை.{0,16}(?:குறை|கம்மி)|छूट(?! (?:ग|जा))|डिस्काउंट|रिफंड|पैसे वापस|தள்ளுபடி|டிஸ்க(?:வுண்ட்|ௌண்ட்)|கம்மி (பண்ண|செய்)|குறைச்சு|குறைக்க|ஆஃபர்|(?:பணம்|பணத்த|காச|ரூபா)\S* திரு(?:ம்ப|ப்பி)|ரீஃபண்ட்|கேஷ் ?பேக்|कैश ?बैक/i;

/** "Send me my refund and take it back": they think that they have paid. That returns the parcel. "Refund do phir lunga" bargains. */
export const REFUND =
  /\b(?:my |the |full )?(?:refund|money back|pais[ae] (?:wapas|vapas))\b(?: (?:my|the) money)?|रिफंड|पैस[ेा] वापस(?: (?:कर|दे|दो)\S*)?|ரீஃபண்ட்|(?:பணம்|பணத்த|காச)\S* திரு(?:ம்ப|ப்பி)|(?:பணம்|காசு) (?:எப்ப|எப்போ|எப்போது) (?:வரும்|கிடைக்கும்)|\b(?:panam|kaa?su) epp?[ou](?:dhu|thu)? (?:varum|kedaikum|kidaikum)|\bpais[ae] kab (?:milenge|milega|aayenge|ayenge|aayega)|पैसे कब (?:मिलेंगे|आएंगे|आएँगे|वापस)/iu;
export const BARGAINS =
  /\b(?:or|else|if|unless|until|then|first|before|warna|varna|phir|fir|agar|agr|yadi|tab|tabhi|pe?hle|pahle|(?:nahi+n?|nhi) to+h?)\b|अगर|यदि|वरना|फिर|पहले|तभी|नहीं तो|முதல்ல|அப்புறம்|இல்ல|(?:தந்தா|கிடைச்சா|குடுத்தா|கொடுத்தா|வந்தா)(?![\p{L}\p{M}])/iu;

/** "Return it, and what is the fee?": the question about money does not make the order itself a question. */
export const TAKE_IT_BACK =
  /^[^\p{L}\p{M}]*(?:(?:please|pls|ok|just|bhai|yaar|sir|to|toh|ji|haan|yes) )*(?:(?:return|cancel) (?:it|this|the order|my order)|(?:send|take) it back|(?:order |parcel |ise |isko )?(?:wapas|vapas|return|cancel) (?:(?:kar|kr) ?(?:do|dijiye|dena|lo)|(?:bhej|le) ?(?:do|dijiye|jao|dena)))[^\p{L}\p{M}]*$|^[^\p{L}\p{M}]*(?:ऑर्डर |इसे |इसको )?(?:वापस|रिटर्न|कैंसिल|कैंसल) (?:कर|भेज|ले) ?(?:दो|दीजिए|देना|जाओ|लो)[^\p{L}\p{M}]*$|^[^\p{L}\p{M}]*(?:ரிட்டர்ன்|கேன்சல்) பண்ணுங்க[^\p{L}\p{M}]*$|^[^\p{L}\p{M}]*திருப்பி (?:அனுப்பு|அனுப்பிடு|எடுத்துக்கோ|எடுத்துக்கு)(?:ங்க|ங்கள்)?[^\p{L}\p{M}]*$/iu;

export const REFUSAL =
  /\b(?:thirup+i|return) (?!\w*(?:a+dh?ee|atha|adha))(?:anup+|eduth)\w*|\b(?:delivery|order|parcel) (?:ko )?(?:stop|rok|band)(?: (?:kar|kr) ?(?:do|dijiye|dena)| do| dijiye| please)*[^\p{L}]*$|(?:डिलीवरी|ऑर्डर|पार्सल) (?:को )?(?:स्टॉप|रोक|बंद) (?:कर )?(?:दो|दीजिए|देना)|^\W*(?:(?:mujhe|ab|iski|humein|hume) )*(?:zar[ou]+rat|jar[ou]+rat) (?:nahi+n?|nhi)(?: (?:hai|h))?\W*$|^[^\p{L}]*(?:(?:मुझे|अब|इसकी|हमें) )*(?:ज़रूरत|जरूरत|ज़रुरत|जरुरत) (?:नहीं|नही)(?: है)?[^\p{L}\p{M}]*$|(?:^|[,.;!])[^\p{L}]*(?:(?:எனக்கு|இது|இப்போ|எங்களுக்கு|இனி|இனிமே|அதனால) )*தேவை ?(?:யில்ல|இல்ல|யில்லை|இல்லை)[^\p{L}\p{M}]*$|\bdelivery (?:ah |a )?niru[tdh]+[iu]\w*|\b(?:dukaa?n|shop|market|bahar) se (?:hi )?(?:le|kharid) (?:li|l)ya\b|(?:दुकान|मार्केट|बाज़?ार|बाहर) से (?:ही )?(?:ले|खरीद) लिय\S*|கடையில\S* (?:வாங்கி\S*)|never ordered|(?:मैंने|मैने|हमने) (?:तो |ये |यह )?(?:मंगाया|मँगाया|मंगवाया|मँगवाया) (?:ही )?(?:नहीं|नही)|\b(?:maine|mene|humne) (?:to |toh )?(?:ye |yeh )?mang[wv]?a+ya (?:hi )?(?:nahi+n?|nhi)\b|ஆர்டர\S* (?:நான் )?(?:பண்ணல|பண்ணவே ?இல்ல|போடல|போடவே ?இல்ல)|\b(?:never|did ?n[o']?t|did not|have ?n[o']?t|haven'?t|have not) (?:placed|place|made|make|given) (?:(?:this|any|an|the|such|that) )*order\b|\b(?:is ?n[o']?t|isn'?t|aint) (?:my|our) (?:order|parcel)\b|\b(?:maine|humne|mene) (?:(?:ye|yeh|aisa|koi|to|toh|kabhi) )*order (?:to |toh )?(?:kiya|diya) (?:hi )?(?:nahi+n?|nhi)\b|(?:ये|यह|ऐसा|कोई)? ?ऑर्डर (?:तो )?(?:मैंने|हमने) (?:तो |कभी )?(?:किया (?:ही )?)?(?:नहीं|नही)|(?:मैंने|हमने) (?:(?:ये|यह|ऐसा|कोई|तो|कभी) )*ऑर्डर (?:किया|दिया) (?:ही )?(?:नहीं|नही)|ரிட்டர்ன் (?:பண்ணி(?:டு|விடு|ரு)|செய்து ?விடு|பண்ணு(?=ங்க)|செய்யு(?=ங்க))|\b(?:take|carry) (?:it|this|that|the (?:parcel|order)) (?:back\b|away\b(?! from))|\b(?:no|what) (?:use|point)(?: (?:is|of))?(?: it| this)? now\b|\bwhat for now\b|\bwhat(?:'?s| is) the (?:use|point)(?: of (?:it|this))? now\b|(?<!\b(?:cash|pais[ae]|pese|payment)(?: \w+)? )\ble ja(?:o|iye)\b(?!(?: \w+){0,2} (?:nay[ai]|dus[r]?[ai]|badal))|\b(?:kis|kya) kaam k[aei]\b|(?<!(?:कैश|पैस[ेा])(?: \S+)? )ले जा(?:ओ|इए)(?![\p{L}\p{M}])(?!(?: \S+){0,2} (?:नय[ाी]|दूसर[ाी]|बदल))|किस काम (?:का|की|के)|(?:இனிமே|இனி|இப்ப)\S* எதுக்கு|(?<!(?:காசு|பணம்|கேஷ்)\S* )எடுத்துட்டு போ(?:ங்க|யிடு|ய்டு)\S*|\bedu?thu?ttu po(?:nga|idu)\w*|(nobody|no ?one|none of us) (\w+ ){0,4}order|kisi ne (order |kuch )?(bhi )?(order )?nahi|किसी ने (भी )?(ऑर्डर )?(नहीं|नही)|யாரும்.{0,12}ஆர்டர்|not ordered|\b(?:order|parcel) (?:mera|hamara|humara) (?:nahi+n?|nhi)\b|\b(?:i[dt]h?u|ad?thu|adhu) (?:en|ennoda|enga) (?:order|parcel) (?:illa|ille)\w*|(?:ऑर्डर|पार्सल) (?:मेरा|हमारा) नहीं|(?:मेरा|हमारा) (?:ऑर्डर|पार्सल) नहीं|(?:இது|அது) (?:என்|என்னோட|எங்க) (?:ஆர்டர்|பார்சல்) ?(?:இல்ல|கிடையாது)|did ?n[o']?t (order|place)|didnt order|not my order|not mine|no longer (need|want|require)|(don'?t|do not|dont) need|not needed|already le liya|already (bought|purchased)|bought (it )?(elsewhere|from)|mera order nahi|maine nahi+n? kiya|mera koi order (?:nahi|nhi)|(zaroorat|jarurat|zarurat) nahi|nahi+n? (mang[wv]?a+ya|kharida)|mang[wv]?a+ya (hi )?nahi|\b(nahi+n?|nhi|nai|ni) len[ai]|\b(nahi+n?|nhi) lu+ng[ai]|\b(?:won'?t|will not|not going to|not gonna) (?:take|accept|receive|buy)\b|\bnot required\b|\bno need\b|\bdo not send\b|\bdon'?t send\b|\brehne (?:do|dijiye|de)\b|\b(?:dus[r]?i|kisi aur|other) (?:site|jagah|shop|store) se le\b|mat bhej|wrong order|order nahi+n? kiya|order hi nahi|order nhi kiya|\bcancel|return (it|this|the|kar|back)|take it back|send it back|don'?t want|do not want|dont want|not interested|\b(nahi+n?|nhi|nai|ni) cha+h?i+ye|wapas (le|kar|bhej)|\bl[ao]+uta (do|di|de)|\blautao\b|mana kar|\brefuse|\breject|\bvenda+m?\b|\bvenam\b|order (?:ae |ay |e )?pann(?:ala|ale)|order pannave? ?illa|\b(?:return|cancel) (?:pann\w+|kar ?d\w+)|ऑर्डर नहीं|ऑर्डर ही नहीं|म[ंँ]ग(वा)?ाया (ही )?नहीं|म[ंँ]गवाया (ही )?नहीं|नहीं म[ंँ]ग(वा|ा)या|खरीदा (ही )?नहीं|(?:नहीं|नही) (?:लेना|लेनी|रखना|लूँगा|लूंगा|लूँगी|लूंगी|लेंगे)|रहने (?:दो|दीजिए|दे)(?![\p{L}\p{M}])|nahi+n? rakhna|ज़रूरत नहीं|जरूरत नहीं|मत भेज|தேவையில்லை|தேவை இல்லை|வாங்கவே? ?(இல்லை|இல்ல|வில்லை)|வாங்கவில்லை|வாங்கலை?(?![\p{L}\p{M}])|ஆர்டர்.{0,6}(பண்ண|செய்ய)(ல|வில்லை|வே இல்ல)|(?:नहीं|नही) चाहिए|वापस|लौटा|मना कर|रद्द|कैंसिल|कैंसल|(?:எடுத்துக்க|வாங்கிக்க|வாங்க) ?மாட்டேன்|வேண்டாம்|வேண்டாங்க|வேணாம்|வேணாங்க|(?<![\u0B80-\u0BFF])ரத்து|கேன்சல்|திருப்பி|ஆர்டர் செய்யவில்லை|\bve+na+m+\b|\bve+n(?:d+)?a+ng?a+\b|\bth?e+va+(?:i|y|iy)? ?ill?(?:a|ai|e)\w*|\b(?:va+ng(?:a|ikka)|edu(?:thu)?k+a) ?ma+t+(?:e+n|om)\b|\b(?:kondu|eduthu|eduthuttu) ?va+ra+dh?(?:e+|i)nga?\b|(?<![\p{L}\p{M}])(?:अब|इसे|इसको|पार्सल|ऑर्डर|सामान) मत (?:लाना|लाओ|लाइए|लेकर)(?![^।?!]*(?:आज|कल|परसों|सुबह|शाम|दोपहर))|\b(?:ab|isko|ise|parcel|order|sa+ma+n) (?:mat|mt) (?:lana|laana|lao|laiye)\b(?![^.?!]*\b(?:aaj|kal|parso|subah|shaa?m|dopahar)\b)|^[^\p{L}]*(?:(?:just|ok|okay|please|then|no) )*forget (?:it|about it)(?: (?:now|please|then|bro|yaar))*[^\p{L}]*$|\b(?:lene|rakhne|manga+ne) ka (?:ab )?(?:man+|mood|mn|ira+da)(?: hi| ab)? (?:nahi+n?|nhi)\b|\b(?:man+|mood|ira+da) (?:nahi+n?|nhi) (?:hai |h |ho ra?ha )?(?:ab )?(?:lene|rakhne) ka\b|(?:लेने|रखने) का (?:अब )?(?:मन|मूड|इरादा) (?:नहीं|नही)|(?:मन|मूड|इरादा) (?:नहीं|नही) (?:है )?(?:अब )?(?:लेने|रखने) का|\bordered (?:(?:it|this) )?(?:by mistake|accidentally|mistakenly)\b|\b(?:by mistake|accidentally|mistakenly) (?:i |we |my \w+ )?(?:ordered|placed)\b|\bgalti se (?:(?!cancel|mana|return)\w+ )?order (?:kar|kr|ho|de)\w*|गलती से (?:(?!कैंस|मना|रिटर्न)\S+ )?ऑर्डर (?:कर|हो|दे)/iu;

/** "Amazon pe sasta hai, cancel karo": why they do not want it any more. Nobody asks us for a lower price in that. */
export const SOLD_CHEAPER =
  /\b(?:amazon|flipkart|myntra|meesho|market|ba+za+r|duka?n|shop|dus[r]?[ie]|doosr[ie]|kahi+n?|bahar|local|online)\b[^.,;!?]{0,20}\bsast[aei]\b(?: (?:mil\w*|hai|h|tha|ga?y[ae]|raha|me|mein))*|(?:अमेज़?न|फ्लिपकार्ट|मीशो|बाज़?ार|मार्केट|दुकान|दूसर[ीे]|दुसर[ीे]|कहीं|बाहर|ऑनलाइन)[^।,;!?]{0,20}सस्त[ाेी](?: (?:मिल\S*|है|था|गया|रहा|में))*/giu;
/** "Mera appointment cancel ho gaya, to kal subah aa jao": something else was called off, and not the order. */
export const OTHER_THING_OFF =
  /\b(?:(?:kal|aaj|parso) (?:ka|ki|ke) )?(?:(?:my|the|mera|meri|today'?s|tomorrow'?s) )*(?:appointment|meeting|trip|programs?|programme|plan|flight|train|function|shaadi|shadi|class|exam|tour|holiday|leave|office)(?: (?:bhi|to|toh|is|was|has|got|been|gets?|now))* (?:cancel\w*|postpon\w*|called off)(?: (?:ho|hui?) ?(?:gaya|gya|gayi|gyi|gaye|chuka|chuki)?)?(?: (?:mera|meri|hai|h|tha|now))*|(?:(?:कल|आज) (?:का|की) )?(?:(?:मेरा|मेरी) )?(?:अपॉइंटमेंट|मीटिंग|ट्रिप|प्लान|फ्लाइट|ट्रेन|प्रोग्राम|शादी) (?:कैंसिल|कैंसल|रद्द) (?:हो|हुई|हुआ)(?: ?(?:गया|गई|गयी))?|(?:மீட்டிங்|அப்பாயின்ட்மென்ட்|ட்ரிப்|பிளான்|ஃபங்ஷன்) (?:கேன்சல்|ரத்து) ?(?:ஆ\S*|ஆகி\S*)?/giu;
/** Beside a read-back of an address and a time: only the address, please. */
export const NOT_THE_VISIT = new RegExp(
  [
    '\\b(?:only|just|sirf|bas) (?:the |my )?(?:address|pata)\\b(?: (?:hi|only|now|for now|abhi|save|update|kar\\w*|kr\\w*|do))*',
    "\\b(?:the )?(?:booking|delivery|day|date|time|timing|din|baaki|baki|rest|slot) (?:no|nahi+n?|nhi|mat|later|vendam|baad (?:me|mein|mai)|i(?:'?ll| will) (?:tell|decide|confirm))\\b(?: (?:you|u|later|now|abhi|bata\\w*|karunga|karungi|dekhenge|karo|karna))*",
    '(?:सिर्फ़?|बस) (?:पता|एड्रेस)(?: (?:ही|अभी|सेव|कर|दो))*|(?:बुकिंग|डिलीवरी|दिन|टाइम|बाकी)(?: का)? (?:नहीं|मत|बाद में)(?: \\S*(?:बता|कर|देख)\\S*)?',
    '(?:அட்ரஸ்|முகவரி) மட்டும்(?: (?:போதும்|மாத்து\\S*|சேவ்))?|(?:நாள்|டைம்|புக்கிங்|டெலிவரி) (?:வேண்டாம்|வேணாம்|அப்புறம்|பிறகு)(?: சொல்\\S*)?',
  ].join('|'),
  'giu',
);
export const REFUSAL_NEGATED =
  /\bgalti se cancel ho ga?ya\b|गलती से कैंस[िल]\S* हो गया|\b(don'?t|do not|dont|never)\s+(cancel|return|send it back|take it back)|(cancel|return|wapas) (mat|mt|na|nahi)\b|(रद्द|वापस|कैंसिल) (मत|न|ना)(?![\p{L}\p{M}])|((?<![\u0B80-\u0BFF])ரத்து செய்ய|திருப்பி (அனுப்ப|எடுக்க)|கேன்சல் (பண்ண|செய்ய)) ?(வேண்டாம்|ாதீ)/iu;

export const PREPAID =
  /\bswitch (?:it(?! (?:to|for) (?!online|upi|prepaid))|kar ?(?:do|dijiye|de))\b|\bupi\b|\bonline\b|pay now|payment link|\bqr\b|\bscanner\b|\bscanning\b|\bprepaid\b|pre-paid|gpay|google pay|phonepe|phone pe|paytm|net ?banking|\bbhim\b|(pay|payment) (it )?(with|by|via|using|through) (my |a |the )?(card|phone|bank|upi|wallet)|card payment|advance payment|pay in advance|by card|card se|debit card|credit card|link (?:bhej|anup|send|share|de|do|dijiye|dedo|chahiye|kud)|(?:send|share)(?: me)?(?: the| a)? link|(?:abhi|ippov?[ea]|ippo) pay|ऑनलाइन|यूपीआई|पेटीएम|पेटीऍम|फ़?ोन ?पे(?![\p{L}\p{M}])|गूगल ?पे|जी ?पे(?![\p{L}\p{M}])|नेट ?बैंकिंग|कार्ड से|(पेमेंट|भुगतान).{0,6}लिंक|लिंक (?:भेज|दे|दीजिए|चाहिए|शेयर)|பேமெண்ட்|லிங்க்|ஆன்லைன|யுபிஐ|ஜி ?பே|கூகுள் ?பே|போன் ?பே|பேடிஎம்|கார்டு/iu;

// Words that show the customer is talking about receiving the parcel.
export const DELIVERY =
  /can we|how about|make it|schedule|bhijwa|भिजवा|aaoge|deliver|redeliver|re-?attempt|\bcome\b|\bsend\b|\bbring\b|\bdrop\b|available|\bhome\b|be there|\bfree\b|\bready\b|\bworks\b|\bfine\b|\bplease\b|\bpls\b|\bok\b|bhej|aa ?jao|aa ?jaiye|\baao\b|\baana\b|\blao\b|de do|chahiye|theek|\bthik\b|ghar pe|ghar par|milunga|rahunga|मिलू[ँं]?ग|रहू[ँं]?ग|रहेंगे|aaiye|aana|aa ?jana|\baaye|aaiyega|\bdijiye|\blaiye|pahu[nc]+h?|\b(?:aa|a)u+ng[ai]\b|\bjau+ng[ai]\b|\baa jau+ng|\blau+t|\bruk ?(?:jao|jaiye|sakte|na)\b|\b(?:wait|hold)\b|\bback (?:on|by|in)\b|\bvar(?:uven|en|a mudiyum)\b|\biru(?:pp|kk)en\b|वापस आ|लौट|रुक|आऊँग|आऊंग|பிறகு|வருவேன்|வர்றேன்|இருப்பேன்|இருக்கேன்|வர முடியா|(same|usi|wahi|us) (time|samay|waqt|slot)|\bva(?:a?|ra)nga\b|kudunga|anupp?unga|venum|आ जाइए|आ जाओ|आइए|आना|आ ?जा|ले आ|दे दो|दे देना|दे जा|दे दीजिए|पहुँचा|पहुंचा|डिल[ीि]वर|उसी समय|भेज|चाहिए|ठीक|घर पर|வாருங்கள்|வாங்க|வரலாம்|தாங்க|கொடுங்க|அனுப்புங்க|வரவும்|அனுப்புங்கள்|வேண்டும்|வேணும்|கொண்டு|குடுங்க|தரவும்|வந்து|டெலிவரி|அதே நேர/i;

/** They want the parcel. After "shall we return it?" this is a no, however it starts: "yes I want it". */
export const WANTS_IT =
  /\b(i )?(do |still )?(want|need|keep|take) (it|this|(my|the) (order|parcel))\b(?! back)|\bi('ll| will) (keep|take|accept)\b|^[\s.,!]*(?:please |pls |ok |then |so )?(?:send|bring|deliver) (?:it|this|the parcel|my (?:order|parcel))(?: please| pls| then| again)?[\s.,!।]*$|^[\s.,!]*(?:ok |theek hai |thik h |ha |haan |to |toh )?(?:bhej|la|de) (?:do|dijiye|dena)(?: ji| pls| please| na| phir| fir)?[\s.,!।]*$|^[\s.,!]*(?:ठीक है |हाँ |हां )?(?:भेज|ला|दे) (?:दो|दीजिए|देना)[\s.,!।]*$|(?<!\b(?:nahi+n?|nhi|nai|ni|refund|paisa|paise|return|replacement|exchange|discount) )\bchahiye\b|\b(rakh|le) (lunga|lungi|lenge)\b|(?<!नहीं |नही |रिफंड |रिफ़ंड |पैसा |पैसे |रिटर्न )चाहिए|रख (लूँगा|लूंगा|लूँगी|लूंगी)|வேண்டும்|வேணும்|\bvenum\b/i;
/** "My son refused it by mistake": they are telling us what went wrong, not refusing now. "I ordered by mistake" is a refusal. */
export const MISTAKE = /\bby mistake\b|\bmistakenly\b|\baccident(al)?ly\b|\bgalti se\b|गलती से|ग़लती से|தெரியாம|தவறுதலா|தப்பா/i;
export const REFUSED_THEN = /\b(?:mana|refus\w*|reject\w*|cancel\w*)\b|मना|रिजेक्ट|कैंस[िल]\S*|மறுத்|வேண்டாம்னு|கேன்சல்/iu;
export const ORDERED = /\border|ऑर्डर|म[ंँ]गा|ஆர்டர்/i;
/** Where one thought ends and the next begins. */
export const CLAUSE = /[.,;!?।\n]+|\b(?:but|lekin|magar|instead|rather|or else|otherwise|warna)\b|वरना|लेकिन|मगर|ஆனால்|ஆனா(?![\p{L}\p{M}])/iu;

export const PAY_WORD = '(?:online|upi|g ?pay|google pay|phone ?pe|paytm|card|link|scanner|prepaid|net ?banking)';
/** "I do not use online payment", "gpay chalana nahi aata", "online லாம் தெரியாது": the way they do not want to pay, or cannot. */
export const NOT_ONLINE = new RegExp(
  [
    `\\b(?:don'?t|dont|do not|not|(?<!\\bno\\W+)no(?! no\\b| make it\\b)|never|can'?t|cannot|won'?t|without)\\s+(?:(?:use|have|want|do|pay|paying|like|trust|need|know|click(?:ing)?|open(?:ing)?|press(?:ing)?|tap(?:ping)?|on|your|this|that|such|payment|to|the|any|by|via|with|through|a|an|my|send|make|how|it)\\s+){0,4}${PAY_WORD}\\b(?:\\s+pay(?:ment|ing)?)?`,
    `\\b${PAY_WORD}\\s+bhi (?:nahi+n?|nhi) (?:kar|kr|de|du|ho)\\w*`,
    `\\b${PAY_WORD}\\s+(?:(?:pay|payment|transaction|transfer|se|wala|wali|kar|karna|krna|karne|mein|me|mode|ka|ki|hi|to|toh|app|is|will|use|chalana|chalani|mujhe|hume|mere|bas|wa?ge?rah?|sab|ellam|laa?m|enakku|bharosa|yakeen|vishwas|trust)\\s+){0,4}(?:nahi+n?|nhi|nai|mat|mt|not|na|venda+m|vena+m|illa|illai|mudiyathu|mudiyadhu|theriyathu|theriyadhu)\\b(?:\\s+chahiye)?`,
    '(?:ऑनलाइन|यूपीआई|पेटीएम|कार्ड|लिंक|गूगल ?पे|फ़?ोन ?पे)\\s+(?:(?:पेमेंट|भुगतान|से|का|की|में|कर|करना|करने|चलाना|वाला|तो|ही|मुझे|हमें|मेरे|बस|वगैर[हा]|सब)\\s+){0,5}(?:नहीं|नही|मत|ना)(?![\\p{L}\\p{M}])(?:\\s+चाहिए)?',
    `(?:ஆன்லைன\\S*|யுபிஐ|கார்டு|லிங்க்|ஜி ?பே|போன் ?பே|பேமெண்ட்|\\b${PAY_WORD})\\s+(?:(?:பேமெண்ட்|payment|pay|பே|எல்லாம்|லாம்|பண்ண|செய்ய|எனக்கு|எங்களுக்கு)\\s+){0,3}(?:வேண்டாம்|வேணாம்|முடியாது|இல்லை|இல்ல|தெரியாது|மாட்டேன்)`,
  ].join('|'),
  'giu',
);
/** "I have no cash" is a reason to pay online. */
export const NO_CASH =
  /\b(?:no|not enough|(?:do ?n[o']?t|dont) have(?: any)?|without) cash\b|\bcash (?:abhi |mere paas |bilkul )?(?:nahi+n?|nhi|illa\w*)(?= (?:hai|h)\b|\W|$)|(?:कैश|नकद) (?:नहीं|नही)|(?:கேஷ்|காசு) இல்ல\S*/giu;
/** "Leave it, come tomorrow": not the switch we offered. */
export const LEAVE_IT = /^\W*(?:leave it|rehne do|rahne do|chh?odo|vendaa?m|venaa?m|रहने दो|छोड़ो|வேண்டாம்|வேணாம்|வேணாங்க)(?![\p{L}\p{M}])/iu;
/** "Cash hi dunga": how they will pay instead. */
/** A bare "don't want" in front: "nahi chahiye, cash hi dunga". With the parcel named in it, it is a refusal. */
export const NOT_THE_SWITCH =
  /^\W*(?:(?:no+|nahi+n?|nhi|नहीं|இல்ல)[\s,.]+)?(?:(?:nahi+n?|nhi) (?:chahiye|rehne do)|rehne do|(?:i )?(?:do ?n[o']?t|don't) want(?: it| that| this)?|vendaa?m|venaa?m|(?:नहीं|नही) (?:चाहिए|रहने दो)|रहने दो|வேண்டாம்|வேணாம்)(?=\W*(?:$|[,.]|(?:i |we |i'?ll |will |main |मैं |நான் )*(?:give |pay |by |in |dun?ga )*(?:cash|cod|कैश|नकद|கேஷ[்ே]|காசு)))/iu;
export const BOTH = /\b(?:both|dono|rendum|rendume)\b(?: of (?:them|these))?|(?<![\p{L}\p{M}])(?:दोनों|ரெண்டும்|ரெண்டுமே|இரண்டும்)(?![\p{L}\p{M}])/giu;
export const CASH = /\b(?:cash|cod)\b|नकद|नगद|कैश|ரொக்க|கேஷ[்ே]|பணமா(?![\p{L}\p{M}])/iu;

/** What follows explains the wish and does not change it: "first half, because after lunch I am going out". */
export const REASON = /(?:\b(?:because|since i|as i|kyu?n?ki|kyoki|kyonki|bcoz|bcz|becoz|cuz|coz)\b|क्योंकि|क्यूंकि|क्यूँकि|ஏன்னா|ஏனென்றால்|ஏனா).*$/isu;
/** "Deliver today or else cancel it", "kal aa jao warna wapas kar do": the wish comes first, the threat after it. */
export const OR_ELSE = /(?<=\S.*)(?:\b(?:or else|otherwise|or (?=cancel|return)|warna|nahi+n? to+h?|nhi to)\b|वरना|नहीं तो|இல்லன்னா|இல்லனா).*$/isu;
/** Rain and cricket: a day in such a sentence is no answer. */
export const OTHER_NEWS = /\b(?:rain|weather|match|movie|cricket|score|ba+rish|mausam)\b|बारिश|मौसम|मैच|மழை|மேட்ச்/iu;
/** "Can't you come on Sunday?", "रात में नहीं आ सकते क्या?": asked like this, the "not" is no refusal. */
export const CANT_YOU =
  /\b(?:can|could|would|wo)(?:n[o']?t| not) (?=(?:you|u|he|they|it)\b)|\b(?:nahi+n?|nhi) (?=(?:aa|kar|kr|de|bhej|ho) (?:sakt|skt|paoge|payega))|(?:नहीं|नही) (?=(?:आ|कर|दे|भेज) (?:सकत|पाओगे|पाएगा))/giu;

/** Asking to pay, as opposed to a shop called "Sharma Online Cafe". */
export const PAYS =
  /\bpay|\bprepaid\b|\bonline\b|\bupi\b|gpay|phonepe|paytm|\blink\b|\bcard\b|payment|भुगतान|पेमेंट|लिंक|यूपीआई|(?:पैस[ाे]|रुपय[ाे]) ऑनलाइन|ऑनलाइन (?:ही )?(?:पैस|दूँ|दूं|दे|कर|भर|भेज)|செலுத்|(?:பணம்|காசு) ஆன்லைன்|பேமெண்ட்|லிங்க்|யுபிஐ|पेटीएम|பேடிஎம்|ஜி ?பே|கட்ட/i;

export const LANDMARK_CUE =
  /^\W*((it'?s|it is|its) )?((right|just) )?(near|nearby|landmark|लैंड ?मार्क|லேண்ட் ?மார்க்|அடையாளம்|opp\.?|opposite|behind|beside|next to|in front of)\b|\bke (paas|pass|sa+mne|pe*i?ch+h?e|bagal|nazdeek)\b|के (पास|सामने|पीछे|बगल|नज़दीक|नजदीक|करीब)|அருகில்|அருகே|எதிர(?:ில்?|ுல|ே)|எதிர்(?:ல|புறம்|த்தாப்)|பின்(?:னால்?|னாடி|புறம்)|(?<!வர\S* )முன்னாடி|பக்கத்தில்?|பக்கத்துல/i;
/** No answer to the question we asked. Storing it as the landmark would send the courier to "I am not sure". */
export const DONT_KNOW =
  /\b(don'?t|do not|dont) know\b|\blandmark\s+(hi\s+)?nahi+n?\b|लैंड ?मार्क\s+(ही\s+)?नहीं|லேண்ட் ?மார்க்\s*(எதுவும்\s*)?இல்|\b(not|no) (sure|idea|clue)\b|\b(pata|malum|maloom) nahi+n?\b|\bnahi+n? (pata|malum|maloom)\b|\bkoi (landmark )?nahi+n?\b|^\W*(none|nothing)( (here|nearby))?\W*$|\bno (such )?landmark\b|(?<![\u0900-\u097F])(पता|मालूम) (?:नहीं|नही)|(?:नहीं|नही) (पता|मालूम)|कोई (लैंडमार्क )?नहीं|தெரியாது|தெரியல|\bth?eriya(?:la|lai|dhu|thu|du)\b|எதுவும் இல்லை/i;
/** One pincode and a few words around it, and not an OTP or an order number. */
export const A_PINCODE = /^(?!.*(?:\b(?:otp|order|awb|id|rs|rupees?|amount)\b|₹|ओटीपी|ऑर्डर|ஓடிபி|ஆர்டர்))\D{0,40}[1-9]\d{5}\D{0,40}$/iu;
/** "The address is right": nothing to fix, so the next thing to settle is the day. */
export const ADDRESS_IS_FINE =
  /\b(address|pata)\b\W+(\w+\W+){0,2}?(correct|right|same|fine|ok|okay|sahi|theek|thik)\b|\b(correct|right|same|sahi) (address|pata)\b\W*$|पता\s+(\S+\s+)?(सही|ठीक)|(முகவரி|விலாசம்)\s+(\S+\s+)?சரி/i;
/** "Please fix my address": something is wrong with it, even though "correct" or "ठीक" is in the sentence. */
export const FIX_ADDRESS =
  /(correct|fix|update|change|edit) (my |the |this )?(address|pata)|(address|pata|पता|[एऐअ]ड्रेस)\s+(\S+\s+)?(sahi|theek|thik|change|badal\w*|update|correct|ठीक|सही|बदल\S*|अपडेट|चेंज)\s*(kar|karna|karo|karwana|hai kya|कर|करना|करो|करवाना|ना)|(முகவரி|விலாசம்|அட்ரஸ்)\S*\s+(மாத்த|மாற்ற|திருத்த|சரி ?(பண்ண|செய்ய))/i;
/** "It's 12 Palm Avenue". */
export const LEADS_TO_IT = /^\W*(?:it'?s|it is|its|this is|yeh|ye|यह|இது)\s+/iu;
/** "House number is wrong", "pincode galat hai": they name the part that is wrong and will send the right one next. */
export const SAYS_WRONG =
  /\b(wrong|incorrect|galat|different|alag|missing|not (correct|right)|sahi nahi)\b|गलत|ग़लत|अलग|வேற ?(?=$|[.!,]|இருக்)|தப்பு|தப்பா|தவறு/i;
/** "Change the landmark". Not for the house: "we changed house" is about moving. */
export const CHANGE = /\b(change|correct the|badal\w*)\b|बदल|மாத்த|மாற்ற/i;
/** The new one takes the place of the old one: "sorry, near SBI ATM". */
export const INSTEAD =
  /\b(?:sorry|actually|instead|rather|better|wrong|galat|change|badal\w*|balki)\b|सॉरी|माफ़|माफ|गलत|बदल|बल्कि|மன்னி|தப்பு|மாத்த|மாற்ற/i;
/** They start the address again. */
export const WHOLE_ADDRESS =
  /\b(?:full|new|correct|complete|right|my|naya|sahi|pura|poora)\s+(?:address|addr|pata)\b|\b(?:address|addr|pata)\s+(?:(?:is|was|hai|to|toh)\s+)?(?:wrong|incorrect|old|changed|galat|badal\w*)|(?:पता|एड्रेस)\s+(?:\S+\s+)?(?:गलत|ग़लत|बदल)|(?:नया|पूरा|सही)\s+(?:पता|एड्रेस)|(?:முகவரி|விலாசம்|அட்ரஸ்)\S*\s+(?:தவறு|தப்பு|மாறி|மாத்த|மாற்ற)|(?:புது|புதிய|முழு|சரியான)\s+(?:முகவரி|விலாசம்|அட்ரஸ்)/i;
/** They sent a part and go on with it. */
export const GOES_ON = /\b(?:did ?n[o']?t|not) finish|\b(?:also|too)\b|\badd (?:this|to)\b|\b(?:ye|yeh) bhi\b|(?:यह|ये) भी|சேருங்க|சேர்த்து|இதையும்/i;
export const PARTS: [AddressPart, RegExp][] = [
  ['pincode', /\bpin\b|pin ?code|पिन|பின்/i],
  ['landmark', /land ?mark|लैंड ?मार्क|லேண்ட் ?மார்க்|அடையாளம்/i],
  ['line1', /\b(house|flat|makaa?n|ghar|door|plot|street|gali|building|floor)\b|मकान|घर|फ्लैट|फ़्लैट|गली|வீட்டு|வீடு|தெரு|கதவு/i],
];
/** "Yes that's the one" answers a question, but not "which landmark?". */
export const OPENS_WITH_YES =
  /^\W*(?:yes|yeah|yep|yup|correct|haa?n?|han|ok|okay|ji|(?:sahi|theek|thik) hai|aama+|seri|हाँ|हां|जी|(?:सही|ठीक) है|ஆமா\S*|ஆம்|சரி\S*|கரெக்ட்\S*)(?![\p{L}\p{M}])/iu;
/** "Municipal Hospital likho", "it should be SBI ATM": the right value, said next to the wrong one. */
export const WRITE_THIS =
  /^(?:(?:it'?s|it is|it should be|put|write|make it)\s+)|\s+(?:likho|likh do|likhiye|likh dijiye|kar do|hai|लिखो|लिखिए|लिख दो|लिख दीजिए|कर दो|है|எழுதுங்க|போடுங்க)\W*$/iu;
/** When money is the problem, the day it arrives is the day to come: "pension parso milegi". */
/** "Only after Sunday", "रविवार के बाद ही": it needs no "come" to be an answer. */
export const ONLY_THEN =
  /\bonly (?:after|on|from)\b|\bany(?: other)? day (?:after|from)\b|\bke ba+d hi\b|\b(?:mattum|matum)\b|மட்டும்|के बाद ही|(?:அப்புறம்|பிறகு) ?தான்|\bap+[uoa]*ram d?h?a+n\b/iu;
export const MONEY_COMES = /पगार|\b(?:pagaa?r|salary|pension|cash|money|pais[ae]|kaa?su|panam|sambalam)\b|वेतन|सैलरी|तनख|पेंशन|पैस|காசு|பணம்|சம்பள|பென்ஷன்/i;
/** "Shaam me karo, subah pani bharna hai": a clause that asks for something, as opposed to one that explains. */
export const ASKS = /\bkar(?:o|na|iye|ein|do| do| dijiye)\b|\brakh|करो|करिए|करना|कीजिए|कर द|रखो|रखिए|பண்ணுங்க|வைங்க|வெச்/i;
/** "Come", "bhej do", "வாங்க": an order to bring the parcel. Beside everyday talk it marks a request the rules could not read. */
export const BRING =
  /\b(?:come|send|bring|deliver|redeliver|drop)\b|\bbhej|\baa ?ja(?:o|na|iye)\b|\b(?:aana|aao|lao)\b|\ble aa|\bva+(?:nga|ranga|ranum|runga)\b|\bvaran?um\b|\banupp?unga\b|आ जा|आना|आओ|भेज|ले आ|வாங்க|வரணும்|வரவும்|அனுப்பு|கொண்டு/i;

// One or two words that answer our own question ("shall we bring it, or send it back?"), and nothing beside them.
export const alone = (words: string): RegExp =>
  new RegExp(`^(?:(?:please|pls|plz|ok|okay|to|toh|ji|bas|just) )*(?:${words})(?: (?:please|pls|plz|ji|na|sir|bhai|bhaiya|yaar|anna|madam))*$`, 'iu');
/** "Vendam", "nahi chahiye" after "shall we switch it to online payment?": they do not want the switch. The order is not meant. */
export const NOT_THAT = alone(
  "(?:nahi+n?|nhi) (?:chahiye|karna|krna)|(?:no )?(?:i )?(?:do ?n[o']?t|dont) want(?: it| that)?|(?:नहीं|नही) (?:चाहिए|करना)|வேண்டாம்|வேணாம்|vendam|venam",
);
export const BRING_IT = alone(
  '(?:bring|deliver)(?: it| this| kar ?do| karo| karna)?(?: to me)?|delivery|(?:mujhe|mere paas|mere ghar|hume) (?:bhej|de) ?(?:do|dijiye|dena)|(?:मुझे|मेरे पास) (?:भेज|दे) (?:दो|दीजिए)|डिलीवर(?:ी)?(?: कर(?:ो| दो| दीजिए))?|டெலிவரி(?: (?:பண்ணு|செய்யு|பண்ண)\\S*)?|எனக்கு (?:அனுப்பு|கொடு|குடு)\\S*|to me|come(?: again| back)?|(?:phir se |dobara |fir se )(?:aa ?jao|aana|aaiye|aao|bhej ?do)|दोबारा (?:आ जाओ|आइए|भेज दो|भेज दीजिए)|(?:மீண்டும் |திரும்ப )?(?:வாங்க|வாருங்கள்|வரலாம்)|(?:thirumba )?vaa?nga|le (?:aa?o|aaiye|aana|aa ?jao|aayein)|la(?:o| do|iye)|(?:kondu|kontu) (?:vaa?nga|vaa?ngo)|ले (?:आओ|आइए|आना|आइये|आ जाओ)|(?:கொண்டு|எடுத்துட்டு) (?:வாங்க|வாருங்கள்)',
);
export const BY_CASH = alone(
  "(?:(?:i have|got) )?(?:the )?(?:cash|money|pais[ae]|amount)(?: is| are)? (?:ready|available|arranged)(?: now| hai| h| hain)?|(?:cash|pais[ae]) (?:aa ga?y[ae]|ho ga?ya|hai|h)(?: ab| abhi)?|(?:कैश|पैसे) (?:तैयार |रेडी |आ गए |आ गया )?(?:है|हैं)?|(?:காசு|பணம்|கேஷ்) (?:ரெடி|தயார்|இருக்கு)|(?:by |in |with |i will pay |i'll pay |will pay )?(?:cash|cod)(?: (?:only|hi|on delivery))?(?: (?:du?nga|du?ngi|denge|dena hai|de du?nga|de denge|hi theek hai))?|(?:नकद|नगद|कैश)(?: ही)?(?: (?:दूँगा|दूंगा|दूँगी|दूंगी|देंगे|देना है))?|(?:ரொக்கம்|ரொக்கமா|கேஷ்|பணமா)(?: (?:தான்|தரேன்|தருகிறேன்|கொடுக்கிறேன்))*",
);
export const SEND_BACK = alone(
  '(?:please )?return(?: it| kar ?do)?|wapas|vapas|vapis|wapis|back|वापस|वापिस|रिटर्न|ரிட்டர்ன்|திருப்பி(?: அனுப்பு\\S*)?|வாபஸ்',
);

/** "142/7, Shipra Path, Mansarovar", "B-12 Rose Greens": it starts with a house number, whatever the words after it. */
export const STARTS_LIKE_LINE1 = /^\W*(?:(?:no|number|நம்பர்|எண்|नंबर|नं)\.?\s*)?[a-z]?-?\d+[a-z]?(?:[/-]\w+)*[,\s]+(?=\p{L}{3})/iu;

export const NEGATIVE = /\b(not|isn'?t|nahi+n?|nhi|no)\b|नहीं|இல்லை|இல்ல/i;
/** "Forget it, send me the payment link": the switch replaces what was open. Otherwise it comes on top. */
export const FORGET_IT =
  /\b(?:forget|leave|drop|skip) (?:it|that|this|(?:the |about )*(?:booking|delivery|address|time))\b|\binstead\b(?! of)|\b(?:rehne|rahne) (?:do|dijiye)\b|\bchh?odo\b|रहने दो|छोड़ो|விடுங்க|விட்டுடுங்க/iu;
export const LET_IT_BE = /\b(?:rehne|rahne) (?:do|dijiye|de)\b|रहने (?:दो|दीजिए|दे)(?![\p{L}\p{M}])|^\W*(?:venda+m?|வேண்டாம்|வேணாம்)(?=\s*[,.;])/giu;
/** The customer asks for a person. */
export const PERSON =
  /बात कर(?:वाओ|वा दो|ाओ|ा दो|वाइए|नी है)(?: (?:किसी|मैनेजर|कस्टमर)\S*)?|\bbaa?t kar(?:wa|a)(?:o| do| dijiye|iye)\b|(?:मैनेजर|सीनियर|सुपरवाइज़?र) का (?:नंबर|नम्बर)|\b(?:manager|senior|supervisor) (?:ka |oda )?(?:number|num|no|nambar)\b|(?:மேனேஜர்|மேனேஜரோட|சீனியர்) (?:நம்பர்|எண்)|(?<!\b(?:him|them|boy|rider|driver|courier|to|and|then) )\bcall me\b[^.?!]{0,16}\b(?:explain|tell|guide|give|show)\b|\b(?:yaar|yar|yaaru|yaru) ?kitt?a\w*(?: \w+){0,2} pesa(?:num|lama|nu|nam)\w*|யார்கிட்ட\S*(?: \S+){0,2} பேச(?:ணும்|னும்|லாமா|வேண்டும்)|\b(?:customer care|agent|manager|yaa?rava+dh?u|yaa?rava+thu|yaa?raava+thu)\b[^.?!]{0,24}\bpes[au]\w*|^[^\p{L}]*(?:(?:please|pls|plz|ok|hi|hello|sir|no|i|need|want|get|give|me|an?|the|your|to|live|real|actual|connect|call|mujhe|koi|koee|kisi|bhai|yaar|not bot|मुझे|कोई|किसी|प्लीज|भाई|எனக்கு|ஒரு|ப்ளீஸ்)[\s,.!]+)*(?:human(?: being)?|agent|manager|supervisor|senior|executive|representative|operator|real person|person|insaan|customer (?:care|support|service)|support team|एजेंट|एजेन्ट|मैनेजर|सीनियर|कस्टमर केयर|इंसान|ஏஜென்ட்|ஏஜெண்ட்|மேனேஜர்|மேனேஜரை|கஸ்டமர் கேர்)(?:[\s,.!]+(?:please|pls|plz|help|me|now|asap|sir|chahiye|chaiye|chahie|ko|se|ki|bulao|bula|do|dijiye|connect|karo|kar|kara|baat|venum|vendum|kudunga|ya|yaar|bhai|na|ji|only|required|needed|चाहिए|को|से|बुलाओ|बुला|बात|दो|दीजिए|कराओ|करनी|है|करो|प्लीज|வேணும்|வேண்டும்|கூப்பிடு\S*|கொடு\S*|குடு\S*|ப்ளீஸ்))*[^\p{L}\p{M}]*$|(?:மேனேஜ|மனித|மனுஷ|நப|ஏஜென்|ஏஜெண்|அதிகாரி|ஆள|ஒருத்த|யார)\S*(?:ிடம்|யிடம்|கிட்ட|ிட்ட)(?: \S+)? (?:பேச|பேசு|இணை)\S*|\b(?:yaa?r(?:a+vadhu|avathu|aa?vadhu|kitta\w*)?|manu(?:sh|s)h?a\w*|aal|person|human) (?:\w+ )?(?:kitta|kitte|oda|ta) (?:pesa\w*|connect)\b|(?:யாராவது|மனுஷ\S*|ஆள்)(?: \S+)? ?(?:கிட்ட|ிட்ட) பேச\S*|\b(talk|speak|speaking|chat|connect|call|transfer) (to|with|me)\b.{0,24}\b(person|human|agent|someone|somebody|representative|executive|manager|senior|supervisor|customer care|real)\b|\b(?:get|give|need|want|connect) (?:me )?(?:to )?(?:an? )?(?:(?:real|actual|live) )?(?:person|human|agent)\b|\b(?:ask|tell) (?:your |ur |the )?(?:manager|senior|supervisor|executive|someone) to (?:call|contact|speak|talk)\b|\bany (?:human|real person|agent|executive)\b|\bnot? (?:want to |wanna )?(?:chat|talk) (?:with|to) (?:a |the )?(?:bot|machine|robot)\b|\b(?:insaan|aadmi|admi|bande|kisi) (?:se|ko) (?:baat|bat|connect|bula|(?:line|phone|call) p(?:e|ar))|\b(customer care|agent|manager|executive|senior|supervisor|insaan|kisi|(delivery|courier) (boy|wale|wala)) se (baat|bat|connect)|\b(customer care|helpline|support|toll ?free) (ka |ki )?(number|no|num)\b|^\W*(human|agent|customer care)\W*$|(कस्टमर केयर|एजेंट|मैनेजर|सीनियर|किसी|इंसान|आदमी|व्यक्ति) (?:से (?:ही )?(?:बात|कनेक्ट)|को (?:लाइन|फोन|फ़ोन|कॉल) पर)|(?:कस्टमर केयर|हेल्पलाइन)(?: का)? (?:नंबर|नम्बर)|(?:ஏஜென்ட்|மேனேஜர்|யாரிட|யார்கிட்ட|யாராவது|ஒருத்தர்|ஆள்|மனுஷ|கஸ்டமர் கேர்)\S*(?: \S+){0,2} (?:பேச|கனெக்ட்|இருக்காங்க)\S*|கஸ்டமர் கேர்(?: \S+)? (?:நம்பர்|எண்)|\b(?:aal|yaaravadhu|yaarkitta?yavadhu|oruthar)(?: \w+)? pes(?:anum|a)\b|\b(manager|agent|customer care)( ?kitt?a)? pes(anum|alama|a vendum)\b/iu;

/** "Delete my data", "will you share my number with others?", "customer care ka number do": not ours to answer, and no small talk. */
export const FOR_A_PERSON =
  // "My number is wrong, write to 98...": the agent has no way to change where it writes.
  /\b(?:my|mera|meri) (?:phone |mobile |contact )?(?:number|no|num) (?:is |has )?(?:wrong|changed|galat|badal|change ho)\b|\b(?:change|update|badal\w*) (?:my |mera |the )?(?:phone |mobile |contact )(?:number|no)\b|मेरा (?:फ़ोन |फोन |मोबाइल )?नंबर (?:गलत|ग़लत|बदल|चेंज)|(?:என்|என்னோட) (?:போன் |மொபைல் )?நம்பர் (?:தப்பு|மாறி|மாத்த)|\b(?:delete|erase|remove|wipe) (?:all )?(?:my|mera|meri) (?:\w+ )?(?:data|details?|information|info|account|address)\b|\b(?:share|sell|sold|selling|sharing|give|giving|leak\w*)\b[^.?!]{0,12}\bmy (?:\w+ )?(?:number|data|details?|address|information|info)\b(?=[^.?!]*\b(?:others?|any(?:one|body)|some(?:one|body)|third|compan\w+|people|strangers?)\b)|\bprivacy (?:policy|officer)\b|\bmera (?:data|number|address) (?:(?:kisi|kisi aur|dus[r]?o|doosro|company) (?:ko )?)*(?:share|bech|delete|leak)\w*|मेरा (?:डेटा|डाटा|नंबर|पता) (?:(?:किसी|और|को|दूसरों) )*(?:शेयर|बेच|डिलीट|लीक|दोगे|देंगे)|\b(?:customer (?:care|support|service)|helpline|toll ?free|support)\b[^.?!]{0,12}\b(?:number|no|num|contact|nambar)\b|\b(?:number|contact)\b[^.?!]{0,10}\b(?:of|for) (?:the |your )?(?:customer (?:care|support|service)|support|helpline)\b|(?:कस्टमर केयर|हेल्पलाइन)(?: का)? (?:नंबर|नम्बर)|(?:கஸ்டமர் கேர்|ஹெல்ப்லைன்) (?:நம்பர்|எண்)|\bname and (?:the )?(?:phone |mobile |contact )?(?:number|address) (?:on|of|in) (?:this|the|my) (?:order|parcel)\b|\b(?:mark|make|do) it (?:as )?(?:an? )?rto\b[^.?!]*\bpay me\b/iu;

/** "Can you call me?", "phone kar lo": the agent cannot call, so a person takes over. "Call me before coming" is a note, not this. */
export const CALL_ME =
  /\b(?:call|ring|phone) (?:me|us|back)\b|\b(?:pls|please|plz|kindly) call\b|\b(?:call|phone|fone) (?:kar(?:o|iye|ein| do| lo| dijiye| lijiye| lena| dena)|kr(?:o| do| lo)|kijiye|pannunga)\b|(?:कॉल|फ़ोन|फोन) (?:करो|करिए|कीजिए|कर लो|कर लीजिए)|(?:கால்|போன்|ஃபோன்) பண்ணுங்க|(?:मुझे|हमें) (?:एक )?(?:कॉल|फ़ोन|फोन)|எனக்கு (?:கால்|போன்|ஃபோன்)|\b(?:mujhe|hame) (?:call|phone)\b|\bcall kr(?:o|do| do|na|iye)?\b(?! aane)/iu;

/** "Stop" as a word, in any script. Whether it is an opt-out is for optout.ts; everyday talk it is not. */
export const STOP_WORD = /\bstop\b|स्टॉप|ஸ்டாப்/i;

/** "Thursday is fixed right", "kal shaam ko na", "koi aayega ya nahi": a question without its mark. */
export const TAG =
  /\b(?:right|correct|confirmed?|pakka|fixed?|na|ya nahi+n?|ya nhi)\W*$|(?<![\p{L}\p{M}])(?:ना|या नहीं|या नही|पक्का)[^\p{L}\p{M}]*$|(?:தானே|சரியா|இல்லையா)[^\p{L}\p{M}]*$/iu;
/** "Paisa katega ya nahi", "will he call me or not": the end of a question, and no "no". */
export const OR_NOT = /\b(?:ya|or) (?:nahi+n?|nhi|nai|not)\b|या (?:नहीं|नही)|முடியாதா|இல்லையா/giu;
/** A question that has nothing to do with this parcel, asked without a question mark. */
export const QUESTION_WORD =
  /^(tell me|what|who|when|where|why|how|which|is|are|can|do|does)\b|\b(kaun|kyun|kaise|kahan|kitna)\b|कौन|क्यों|कैसे|कहाँ|(?<![\u0B80-\u0BFF])யார்(?!ல)|என்ன|எப்படி|ஏன்/i;

/** "We have moved", "ghar badal liya hai", "वहाँ नहीं रहते", "வீடு மாறிட்டோம்": the address on the order is history. */
export const MOVED =
  /\b(moved|shifted)\s+(out|away|to|from|house|home|homes|flat|flats|here|recently)\b|\b(changed|new)\s+(my |our )?(house|home|flat|place|room)\b|\b(don'?t|do not|no longer|not)\s+(live|stay|living|staying)\b|\b(ghar|makaa?n|room|flat|kamra)\s+(\S+\s+){0,2}(badal|change|shift)|\bshift (ho|kar) (ga?y|chuk|li)|\b(wahan|waha|udhar)\s+nahi+n?\s+reh|(घर|मकान|कमरा|रूम|फ्लैट)\s+(\S+\s+){0,2}(बदल|शिफ्ट|चेंज)|शिफ्ट हो|(वहाँ|वहां|उधर)\s+(\S+\s+)?नहीं\s+रह|(வீடு|ரூம்|வீட்டை)\s*(\S+\s+)?(மாறி|மாத்தி|மாற்றி)|குடி\s?(பெயர்|மாறி)|\bveed\w+\s+maa?[rt]h?i/iu;
/** "It is not 45", "number galat hai": they correct the house line in a way the parser cannot use. */
export const CORRECTS_LINE1 = /\b(is not|isn't|instead|should|wrong|nahi+n?|galat)\b|(नहीं|गलत|இல்லை|தவறு)(?![\p{L}\p{M}])/iu;
