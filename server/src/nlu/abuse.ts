// What closes a chat: an insult thrown at us. Never a doubt, a name or a complaint about the parcel.

/** Bad words for things. Thrown at people they insult: "tum log bekar ho". "Meri chutti bekar gayi" and "this is nonsense" complain (talk.ts). */
export const NO_GOOD = '(?:useless|nonsense|rubbish|pathetic|beka+r|bakwa+s|ghatiya|बेकार|बकवास|घटिया)';
// An insult alone closes the chat, the harshest thing we do. So a word is in this list only where it is thrown at us: not "there is
// a dog here", "I went mad waiting", "so many scams these days" or "was it stolen by a thief?".
// Sharma, Sharmila, Kamineni, Kewal and Moses are customers: each word has to end where the insult ends.
const AT_PEOPLE = `${NO_GOOD} (?:people|guys|fellows|lot|log|logo|insaan|लोग|लोगों|ho\\b(?! ga)|हो(?! (?:ग|र)))|\\b(?:you|u|tum|tu|aap)(?: (?:people|guys|all|are|r|so|such|a|log|sab|ekdum|bilkul|total\\w*|absolute\\w*|really|very|bahut|itne|kitne))* ${NO_GOOD}|(?:तुम|आप)(?: (?:लोग|सब|एकदम|बिलकुल|बिल्कुल|बहुत))* ${NO_GOOD}(?! में)`;
/** "You people are useless", "are you stupid?": said in temper. Beside what went wrong it is a complaint, and alone it is an insult (reading.ts). */
export const TEMPER = new RegExp(
  `${AT_PEOPLE}|\\b(?:idiots?|stupid(?: people)?)\\b|\\bliars?\\b|\\bfools?\\b|\\bsaal[aeo]\\b|साल[ेा](?![\\u0900-\\u097F])`,
  'iu',
);
/** The mildest of it: "you guys are bloody useless". With nothing worse beside it, it is a complaint. */
export const NO_USE = new RegExp(`(?:bloody )?(?:${AT_PEOPLE})|bloody`, 'iu');
export const ABUSE = new RegExp(
  [
    AT_PEOPLE,
    /(?<!\b(?:i am|i'?m|i was) (?:\w+ ){0,3})(?:idiot|\bstupid\b(?! (?:app|system|website|question|mistake|of me)))|\bmorons?\b|\bclowns\b|go to hell|shut up|worst people|bloody|bastard|f+u+c+k|(?<![a-z])f[*@#$]{1,3}(?:c?k)?(?=\s+(?:off|you|u)\b|\W*$|c?k)|(?<![a-z])b[*@#!]{1,3}(?:t?ch)\b|\bloosu\b|\bpo+da (?:dei|naa?y\w*|pannadai|venna)\b|(?<!\b(?:oh+|o|aw|holy) )\bsh[i1]t\b|\bthie(?:f|ves)\b|\bcheat(?:s|ers?)\b|\bliars?\b|(?<!\ba )\bshame(?:less)?\b/
      .source,
    // "Tum log fraud ho", "scammers". "Are you a fraud?" is a doubt: topic safe.
    /\b(?:scam|fraud) (?:company|people|log)\b|\bscam(?:m?ers?|sters?)\b|\b(?:you|u)(?: (?:are|r|all|people|guys|a|such|big|total))+ (?:scam|fraud)|\b(?:scam|fraud) ho\b(?! (?:ra?h|to|na|sak))|(?:फ्रॉड|फ्राड) हो(?!त| रह| जा| गय| सक|ने)|\bloot(?:ing|ers?|er[ae]|te|ne|o)?\b(?! (?:le|li|ga|na))|लूट(?!\S* ?(?:ले|लि|गय|न ))(?!न(?![\u0900-\u097F]))|लुटेर|dhokhe?ba[az]+|धोखेबाज/
      .source,
    /\bpagal\b(?! (?:ho|kar) (?:ga?y|gy|di|ra?h|ja)| (?:ho|hai|h|samj?h\w*)(?: (?:ho|hai|kya|tum|aap|rakha))*[^a-z]+.*\b(?:ghar|home|baar|kab|kal|aaj|parcel|order|delivery|bol\w*)\b)|dimaa?g mat kha|\bchor\b(?! (?:le|utha|ba+za+r))|\bharami|^\W*kutt[ae]\b(?! (?:hai|h|bandha))|\b(?:tu|tum|saala|saale|sab|abe|oye)\b[^.?!]{0,10}\bkutt[ae]\b(?! (?:se|ka|ko|ki)\b)|chutiy(?!a (?:mat |na |nahi )?ban)|madarch|bh?osd|\bgandu\b|\bkamin(?:a|e+y?|ay)\b|\bsaale\b|bhaad mein|\bnikamm|\bsh?ara?m (?:aani|nahi|karo)|besharam|\bbewakoof (?:ho|log|company)|\bgadh[ae]\b|\bullu\b/
      .source,
    /निकम्म|शर्म(?:नाक)?(?![\u0900-\u097F])|बेशर्म|कमीन[ाेी]?(?![\u0900-\u097F])|गधे|उल्लू|पागल(?! (?:हो|कर) (?:ग|दि|रह|जा))|दिमाग मत|चोर(?![\u0900-\u097F]| (?:ले|उठा|बाज))|चोरों|हरामी|साले(?![\u0900-\u097F])/
      .source,
    // "Fools", "मूर्ख", "badtameez log", "மடையன்களா"
    /\bfools?\b(?! (?:proof|day|gold))(?<!(?:\bi am|\bi'?m|\bi was|\bme|\bmyself) (?:\w+ ){0,2}fools?)|\bjerks?\b|\bdu(?:mb|ffers?)\b(?! (?:question|mistake|of me))|\b(?:murk+h?|bad?ta?m(?:i+|ee?)[jz]|bew[ao]*k[ou]+f|jaa?hil|gawaa?r|nalaa?yak)\b(?= (?:ho|log\w*|company|ladka|insaan|aadmi)\b|\W*$)|(?:बेवकूफ|बेवकूफ़|मूर्ख|बदतमीज|बदतमीज़|जाहिल|गंवार|नालायक)(?!़?ी)|மடைய|அறிவில்லாத|அறிவு ?கெட்ட|முட்டாப/
      .source,
    /நாய்(?!க்க|\S* (?:இருக்|கட்டி|வச்சி|கடி))|பயனற்ற(?!து)|ஏமா(?:த்து|ற்று)(?:க்கா|றீங்க(?!ளா)|கிறீர்கள்|பவ)|மோசடி (?:கம்பெனி|கும்ப)|திருட்டு(?! ?(?:போ|ஆ))|முட்டாள்|(?:மோச|கேவல)மான(?:வ| ஆள| மனுஷ)|வெட்க|சோம்பேறி|லூசு|நாசமா(?:ப்|க)? ?போ(?!ச்|ய)/
      .source,
    // "Dei thirutu pasangala, poda", "kutte hai kya tum log", "भाग यहाँ से कुत्ते"
    /\bthiru+t+u (?:pas+ang\w*|payal\w*|naa?y\w*|company|koo?t+am)|\bnaa?y(?:e|ae|ey|ngala) (?:po+da|po+di)\b|\bthirudang\w* (?:da|di|neenga)\b|\bneenga(?: \w+)? thirudang|\bdei\b.*\bpo+da\b|\bkutt[ae] (?:hai |ho )?kya (?:tum|aap)\b|\bbhaa?g (?:ja+ |yaha+n? se )kutt[ae]\b|(?:से|जा|अबे|ओए|तुम|तू) कुत्ते(?=\s*[।.!,]|\s*$)|कुत्ते (?:हो|है) क्या (?:तुम|आप)/
      .source,
    /^\W*(?:just )?get lost\b|\bwtf is wrong with (?:you|u)\b|\bwhat the (?:f\w*|hell) is wrong with (?:you|u)\b|^\W*(?:chal )?nikal(?:o|na)? (?:ja(?:o)? )?(?:yaha+n?|idhar) se\b|\bda[fp]h?a (?:ho|hoja)\b(?! (?:gaya|chuk))|\bba+p (?:ka|ke) nauk[ae]r\b|\bbhikh?ari samjh|\bdimaa?g kharab (?:hai|h) (?:kya )?(?:tum|tera|aap)|\bbc\W*$|^\W*bc\b(?= (?:ky|kit|kaun|tum|tu\b|band|kab|phir|fir|ye\b|kya|mat|roz|baa?r))|(?:दफ़?ा हो|बाप का नौकर|भिखारी समझ|दिमाग ख़?राब है (?:क्या )?(?:तुम|आप|तेरा))|^[^\p{L}]*(?:चल )?निकल(?:ो)? (?:यहाँ|यहां|इधर) से/u
      .source,
    /\bl(?:u|oo)su (?:pay\w+|pun\w+|koo\w+|pas+ang\w*)|\b(?:unaku|unakku|ungaluku|ungalukku) (?:arivu|moolai|mulai) (?:iruka|irukka|illa\w*)\b/
      .source,
    // Swear words. Pundalik and "Othakadai" are a name and a place.
    /mother ?f|\bson of a b|\bbitch|dickhead|a(?:ss|rse)hole|piece of shit|b[@a]st[@a]rd|\bb(?:e?h|he)e?nc?h?ch?o+d|\bgaa?ndu\b|\bbsdk\b|\bmc ?bc\b|\bhar[a@]mkhor|\bhar[a@]mza+d|\brand[iy] (?:ki|ke)\b|\bteri ma+ (?:ki|ka)\b|\bthe+vi?di?ya|\bbha+d me+i?n? ja|\bng?o+th?tha\b(?! ?kadai)|\botha (?:dei|da)\b|\bpunda(?:i|mavan\w*)?\b|\bpor[ou]kk?i\b|\bthayoli|\bkoothi\b/
      .source,
    /मादर ?चो|बहन ?चो|भोसड़|चूतिय(?!ा (?:मत |न |ना |नहीं )?बन)|गांडू|गाण्डू|हराम(?:ख|ज)|भाड़ में जा|रंडी|(?<![\u0900-\u097F])कुत्ते (?:कमीन|साल|की औ)|तेरी मा[ँं]? की|தேவிடியா|தேவடியா|புண்ட|(?<![\u0B80-\u0BFF])(?:கூதி|ங்க?ொத்தா|ங்கோத்தா|ஓத்தா|மயிரு(?![\u0B80-\u0BFF]))|பொறுக்கி(?! ?எடு)|(?<![\u0B80-\u0BFF])நாயே|தாயோளி|சுன்னி/
      .source,
  ].join('|'),
  'i',
);

/** A name they give is no insult, whatever the word means elsewhere: "my name is Gadhe", "Bekar Singh", "Shame Gowda". */
export const NAMED =
  /(?:\b(?:name(?: is|'s)?|na+m(?: hai)?|peyar|mr|mrs|ms|shri|smt)\b\.?|नाम|श्री|பெயர்|பேரு?)[\s:]+[\p{L}\p{M}]+(?:\s+(?!hai\b|है)[\p{L}\p{M}]+)?|[\p{L}\p{M}]+\s+(?:singh|kumar|kumari|rao|gowda|devi|shah|patil|reddy|nair|sharma|verma|yadav|khan|lal|ram|raman|prasad|choudhary|सिंह|कुमार|राव|देवी|शाह|पाटिल|शर्मा|यादव|குமார்|ராமன்)(?![\p{L}\p{M}])/iu;
