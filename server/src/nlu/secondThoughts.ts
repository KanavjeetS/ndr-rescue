// What people say when the first words sound like the opposite: "no no, I do want it", "she did not want it but I do",
// "not now, later". And the wishes that hold a word of another one: "I will send my map link" is no payment.
// Word lists only, in four languages, like ruleWords.ts. Which one counts, and when, is in rules.ts.

const R = String.raw;
/** Hindi and Tamil letters are no \w, so \b does not work beside them. These two do. */
const START = R`(?<![\p{L}\p{M}])`;
const END = R`(?![\p{L}\p{M}])`;
const any = (...parts: string[]) => new RegExp(parts.join('|'), 'iu');

/** "Nahi nahi, rakhna hai", "mummy bol rahi hai le lo", "வாங்கிக்கறேன்": they keep it, although a word of refusal stands in it. */
export const KEEPS_IT = any(
  R`^\W*(?:(?:nahi+n?|nhi|no|na)[\s,.!]+){2,}(?:(?:mujhe|mujhko|hume|main|i|to|toh|do|still) )*(?:rakhna (?:hai|h)\b|(?:want|need|keep|will take) (?:it|this)\b)`,
  R`\b(?:bol|keh|kah) (?:rah[iae]|di[ya]+) (?:hai |h |hain )?(?:ki )?(?:rakh|le) (?:lo|lete)\b`,
  R`^\W*(?:(?:ok|theek hai|thik hai|chalo|acha|accha) )?(?:hum |main |mai )?rakh (?:lo|lete|leta|leti|lenge|lunga|lungi)\b(?: (?:hai|hain|hu|hoon))?\W*$`,
  R`^[^\p{L}]*(?:(?:नहीं|नही|ना)[\s,.!]+){2,}(?:मुझे |मैं |तो )*रखना है`,
  R`(?:बोल|कह) (?:रह[ीाे]|दिया) (?:है |हैं )?(?:कि )?(?:रख|ले) (?:लो|लेते)${END}`,
  R`(?:வாங்கி|எடுத்து|வெச்சு|வச்சு)க்க(?:றே|ிறே|ுறே)[\p{L}\p{M}]*|\b(?:vaangi|edu?thu|vech?u)k+[iu]?re+n\b`,
);

/** "Bachche ne mana kar diya tha, mujhe chahiye", "my wife did not want it but I do": what somebody wants at the end counts. */
export const WANTED_AFTER_ALL = any(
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
export const OUR_ADDRESS = any(
  R`\b(?:warehouse|godown|hub|your|aapk[aei]|apne)(?: (?:office|warehouse|godown|hub|shop|store|branch|cent(?:er|re)))?(?: (?:ka|ke|ki))? (?:address|adress|pata|location)\b`,
  R`\b(?:address|pata) (?:of|do|de do|dedo|dijiye|batao|bata do) (?:the |your |apne |aapke )?(?:warehouse|office|godown|hub|branch)\b`,
  R`(?:आपके|आपका|अपने|अपना)(?: (?:ऑफिस|गोदाम|वेयरहाउस|हब|ब्रांच))? (?:का )?(?:पता|एड्रेस)|(?:வேர்ஹவுஸ்|குடோன்|உங்க ஆ[பஃ]\S*)\S* (?:அட்ரஸ்|முகவரி)`,
);

/** "Not sure, let me check with my wife", "पता नहीं, देखते हैं": no answer yet. What we read back stays open until they are back. */
export const NOT_YET = any(
  R`^\W*(?:(?:hmm+|ok|okay|wait|not sure|no idea|i(?:'?m| am) not sure|one (?:min\w*|sec\w*))[\s,.]+)*let me (?:check|ask|see|confirm|talk|think)\b|^\W*(?:not sure|no idea)(?: yet)?\W*$`,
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
