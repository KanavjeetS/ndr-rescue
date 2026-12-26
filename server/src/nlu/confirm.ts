// What counts as a yes. This is the gate in front of every TMS write, so it is strict on purpose:
// a yes is a message in which EVERY word is a yes-word, a politeness, or a restatement of the outcome we just echoed.
// After an address is read back, a note for the courier is fine too ("yes, please come this time"): it changes no part of the address.
// "Yes, tomorrow evening" passes. "Ok wait", "yes but not now" and "is that right?" do not, and the agent asks again.
// A yes may also open a message that goes on: "yes, and ring the bell". `afterYes` splits it, yesAnd.ts judges the rest.
// Asking once more costs one message. A wrong yes sends a courier to a locked door or returns a wanted parcel.
import type { Pending } from '../types.ts';
import { withoutDayAndSlot } from './dates.ts';
import { withoutCourtesy, wordsOf } from './tidy.ts';

const list = (s: string) => new Set(s.split(/\s+/));
/** One of these phrases is the whole message, with a please or a sir around it. KAR stands for "kar do" and its spellings. */
const whole = (...p: string[]) =>
  new RegExp(
    '^[^\\p{L}\\p{M}\\p{N}]*(?:(?:please|pls|plz|ji|okay|ok|yes|haan|ha|theek hai|thik hai|chalo|to|toh|then|seri|sari|प्लीज़?|तो|हाँ|हां|जी|ठीक है|ஓகே|சரி|ஆமா)[ ,]+)*(?:' +
      p.join('|').replaceAll('KAR', '(?:(?:kar|kr) ?(?:do|dijiye|dena|dein|de|lo|lijiye)|karo|kro|kardo|krdo|kijiye|karwa do)') +
      ')(?: (?:please|pls|plz|ji|sir|madam|bhai|bhaiya|yaar|na|then|now|only|phir|जी|प्लीज़?|भैया|भाई|सर|फिर|यार|ப்ளீஸ்|சார்|அண்ணா|பா|மா))*[^\\p{L}\\p{N}?？]*$',
    'iu',
  );

const YES = list(
  'surely certainly obviously obvsly ofc yes yess yesss okie okiedokie dokie yeah yea yep yup yah ya y yass k kk okies okiee correct right confirm confirmed sure ok okay oky okk ohk okey okie alright fine perfect done good great cool nice super absolutely definitely exactly perfectly final works agreed agree proceed ' +
    'haan haa ha han hau hn haanji hanji hnji ji jee sahi theek theekh shi thik thk tik tikh thike theeke accha acha achha bilkul pakka ekdum ekdam zaroor zarur jaroor jarur manzoor chalega chalegi badhiya badiya barabar barobar ' +
    'kandippa kandipa aamaam aam aama aamaa aamam aamanga amanga aagatum aagattum agattum aamaanga aamapa aamaappa ama seri sari sariya serinka seringa saringa ' +
    'हाँ हां हा हाँजी हांजी जी सही ठीक बिल्कुल बिलकुल अच्छा पक्का ओके ओक डन कन्फर्म कंफर्म ज़रूर जरूर फाइनल फ़ाइनल एकदम चलेगा चलेगी बढ़िया मंज़ूर मंजूर बराबर हओ ' +
    'ஆம் ஆமாம் ஆமா ஆம ஆமாப்பா ஆமாம்பா ஆமாங்க ஆமாம்ங்க ஆமாங்கோ சரி சரிங்க சரிதான் சரிதாங்க சரியா சரியானது சரியாக ஓகே ஓகேங்க ஓக்கே ஓக்கேங்க அருமை சூப்பர் நல்லது கண்டிப்பா கண்டிப்பாக நிச்சயமா நிச்சயம் உறுதி உறுதியா கரெக்ட் கரெக்டா கரெக்டு கரெக்ட்ங்க கரெக்டுங்க சரியே சரியான டன் கன்ஃபார்ம் கன்பார்ம் ஓகேப்பா ஓகேடா சரிப்பா சரிடா சரிம்மா யெஸ் எஸ் யஸ் ஒகே ரைட் ரைட்டு ஆகட்டும்',
);
const POLITE = list(
  'please pls plz plzz plss plzzz finally thanks thank thx ty யோவ் டா யா yaar yar yr man dude mate da set omg ugh uff pakki you i so much very that thats is are s it its this looks sounds all for me my with go ahead do soon then to the again also ' +
    'sir madam mam maam bro boss dear uncle aunty sirji janab seth sethji miyan saab anna ' +
    'hmm hm g only itself pa nga aapka aapki bahut bohot okay please ' +
    'hai h hain kar kr karo kro kardo krdo karde karein karna krna kijiye dijiye dunga dungi do rahega rahegi yeh ye yahi yehi wahi hi same dhanyavaad dhanyavad shukriya jaldi se phir ' +
    'bhai bhaiya bhaiyya beta didi chalo चलो हम्म ம்ம் ஹ்ம் ' +
    'यार उफ़ उफ आपका आपकी बहुत पक्का पक्की है हैं हो कर करो करें करिए कीजिए दीजिए दीजिये दो दें दूँगा दूंगा दूँगी दूंगी रहेगा रहेगी यह ये यही वही ही धन्यवाद शुक्रिया प्लीज़ प्लीज जल्दी से फिर ' +
    'भाई भैया बेटा बेटी दीदी सर मैडम साहब जनाब सेठ सा मियाँ मियां ' +
    'bot thala m po hukum double ம் டபுள் தல தாராளமா அப்படியே हुकुम हुकम ' +
    'dhan dhaan thaan adhe adhu idhu irukku romba nandri இதுதான் இதான் ' +
    'asap immediately urgently fast quick quickly baba be abe are arre arrey arey oh boss didi बाबा अरे ओ யா ' +
    'நன்றி அது இது அதே தான் தாங்க ப்ளீஸ் அப்படியே செய்யுங்கள் செய்யுங்க பண்ணுங்கள் பண்ணுங்க பண்ணிடுங்க செய்திடுங்க இருக்கு இருக்குங்க இருக்கிறது உள்ளது ரொம்ப மிக்க சீக்கிரம் பா மா டா ' +
    'அண்ணா சார் மேடம் தம்பி அக்கா ஐயா',
);
/** "Come soon", "kal bhej dena", "my mother will collect it": what customers add for the courier. Whole phrases only, because loose words
 *  such as "send", "father" and "address" also make "send it to my father's address". */
const NOTE = [
  '(?:come|(?:send|deliver|bring)(?: it)?(?: here| there)?(?: (?:to )?this address)?)(?: (?:soon|fast|quickly|early|asap|earliest|again|this time|(?:after|before|by|around) \\d{1,2}(?: ?(?:am|pm))?))*|hurry(?: up)?|this time',
  '(?:tell|inform) (?:him|them|the (?:courier|driver|rider|delivery (?:boy|guy|man|person)))(?: also| too)?',
  "(?:my |the )?(?:mother|father|mom|dad|wife|husband|brother|sister|son|daughter|parents|family) (?:will|can) (?:collect|receive|take|be there|be home)(?: it)?|i(?: will|'ll) be (?:there|home)",
  'ask for (?!address|pin|the|details)\\p{L}+(?: (?:at|in|near))?(?: the)? (?:main |security )?(?:gate|reception|security|desk|lobby)',
  '(?:any ?(?:time )?)?(?:after|before|by|around|till) \\d{1,2}(?: ?(?:am|pm))?(?: works| is fine)?|\\d{1,2} ?baje(?: ke baad| tak)?',
  '(?:(?:isi|yahi|yehi) (?:address|pate|pata) (?:pe|par) )?(?:(?:bhej|pahu[cn]+ha|la|de) ?(?:do|dena|dijiye|dijiyega|dein)|bhejo|bhejna|bhejiye|bhejiyega|aa ?(?:jao|jana|jaiye)|aana|aao|aaiye|aaiyega|le aa(?:o|na|iye))',
  '(?:mummy|papa|biwi|pati|bhai|behen|didi|ghar wale) le (?:lega|legi|lenge|lengi)',
  '(?:इसी (?:पते|एड्रेस) (?:पर|पे) )?(?:(?:भेज|पहुँचा|पहुंचा|ला|दे) (?:दो|देना|दीजिए|दीजिये|दीजिएगा|दें)|भेजो|भेजना|भेजिए|भेजिये|भेजिएगा|भेजें|आना|आओ|आइए|आइएगा|आ (?:जाओ|जाना|जाइए)|ले आ(?:ओ|ना|इए))',
  '(?:मम्मी|पापा|पत्नी|पति|भाई|दीदी|घर वाले) ले (?:लेगा|लेगी|लेंगे|लेंगी)',
  '(?:இந்த (?:முகவரிக்கு|அட்ரஸுக்கு) )?(?:இந்த (?:தடவை|முறை)\\S* )?(?:கொண்டு )?(?:அனுப்பு(?:ங்க|ங்கள்)|அனுப்பவும்|அனுப்பிடுங்க|வாங்க|வாருங்கள்|வந்துடுங்க|வந்திடுங்க|கொடு(?:ங்க|ங்கள்)|கொடுத்துடுங்க)',
  '(?:அம்மா|அப்பா|மனைவி|கணவர்) வாங்கி(?:ப்பாங்க|க்குவாங்க|ப்பார்|க்கொள்வார்\\S*)',
  '(?:kondu )?(?:anupp?unga|anuppidunga|vaanga|vand?t?hudunga|kudunga)',
];
/** The phrase must open or follow a yes ("i send it" and "address bhejo" are something else) and run to the end of its clause. */
const COURIER_NOTE = new RegExp(
  '(?<![\\p{L}\\p{M}\\p{N}])(?<!(?<![\\p{L}\\p{M}])(?:i|we|address|pata|pin ?code|landmark|details?|पता|एड्रेस|पिनकोड|முகவரி|அட்ரஸ்|பின்கோடு)\\s+)' +
    '(?:(?:and|aur|please|pls|kindly|actually|really|now|ab|abhi|jaldi(?: se)?|seekiram|sikkiram|சீக்கிரம்|और|अब|अभी|जल्दी(?: से)?|இப்ப) )*(?:' +
    NOTE.join('|') +
    ')' +
    '(?=\\s*(?:[,.!;।]|$|(?:and|aur|please|pls|thanks|thank|jaldi|na|ji|sir|bhai|bhaiya|और|जल्दी|जी|भैया|சார்|அண்ணா)(?![\\p{L}\\p{M}])))',
  'giu',
);
/** After an address is read back these ask for a change, or say that something is still to come: "address sahi karo", "correct it", "my address is", "kar dunga". */
const NOT_THIS_ADDRESS = new RegExp(
  [
    '\\b(?:sahi|theek|thik|correct|right|seri|sari) (?:kar(?! ?di?ya)|kr|pann)|(?:सही|ठीक) कर(?! ?दिया)|(?:சரி|கரெக்ட்) (?:பண்ண|பண்ணு|செய்)',
    '\\b(?:please correct|correct (?:it|this|that)(?! is)|note my|i do (?:it|this)|(?:update|do) (?:(?:the|my|correct) )*(?:pin ?code|landmark))\\b',
    '(?:\\b(?:correct|right|sahi)|सही|சரியான) NOUN (?:please|pls|plz|update|save|note|likh|kar|do|di|अपडेट|सेव|नोट|लिख|कर|दो|दी|பண்ண|செய்)',
    '^(?:(?:perfect|yes|ok|okay|haan|हाँ|हां|ஆமா|சரி)[ ,.]+)+(?:(?:now|the) )*NOUN[ .!]*$|\\bdo it again\\b|NOUN is\\W*$|\\bdu+ng[ai]\\b|दू[ँं]ग[ाी]|\\bphir se (?:likh|note)|फिर से (?:लिख|नोट)',
  ]
    .join('|')
    .replaceAll('NOUN', '(?:address|addr|pata|pin ?code|landmark|details?|पता|एड्रेस|अड्रेस|पिनकोड|लैंडमार्क|முகவரி|அட்ரஸ்|பின்கோடு)'),
  'iu',
);
const NO = list(
  'no nope nah naa not nahi nahin nahii nhi galat wrong incorrect illa illai illainga illanga illinga illenga नहीं नही गलत ग़लत இல்லை இல்ல இல்லைங்க இல்லங்க இல்லீங்க தவறு தப்பு',
);

/** "No problem" and its cousins contain a no-word and mean yes. */
const NO_PROBLEM =
  /\bnp\b|\bsure thing\b|\bno (problem|prob|issues?|worries)\b|\bkoi (baat|dikkat|problem|issue) nahi+n?\b|कोई (बात|दिक्कत|परेशानी) नहीं|பரவாயில்ல(?:ை)?(?:ங்க)?(?![\u0B80-\u0BFF])|பிரச்ச(?:ன|னை|ினை) ?இல்ல(?:ை)?(?:ங்க)?/gi;

/** "I told you I don't want it", "வேணாம்னு சொன்னேன்ல", "venam na venam dhan": the refusal said again, to "shall we send it back?". The whole message. */
const SAID_SO =
  /^(?:(?:arre|are|bhai|yaar|yes|haan|ok|हाँ|हां|அட)[\s,]+)*(?:(?:बोला|कहा) (?:ना|न|तो|था)[\s,]+(?:मुझे )?(?:नहीं|नही) चाहिए|(?:कह|बोल|बता) (?:तो )?दिया(?: (?:ना|न|तो|था|है))*[\s,]+(?:(?:मुझे|कि) )*(?:नहीं|नही) (?:लेना|चाहिए)|\b(?:keh|bol|bata) (?:to |toh )?diya(?: (?:na|to|toh|tha|hai))*[\s,]+(?:(?:mujhe|ki) )*(?:nahi+n?|nhi) (?:lena|chahiye)|(?:சொல்லிட்டே|சொன்னே)[\p{L}\p{M}]*[\s,]+(?:வேண்டாம்|வேணாம்)(?:னு|ன்னு)?|soll?it+e+n\w*[\s,]+v[ea]n[dt]?a+m(?: ?n?u)?|i (?:already |just )?(?:said|told you)(?: that)? i (?:do ?n[o'’]?t|dont) want (?:it|this)|(?:bola|bol diya|kaha|keh diya)(?: na| to| toh| tha)*[\s,]+(?:mujhe )?nahi+n? chahiye|(?:mujhe )?nahi+n? chahiye (?:bola|bol diya|kaha|keh diya)(?: na| to| toh| tha| hai)*|(?:मुझे )?(?:नहीं|नही) चाहिए (?:बोला|बोल दिया|कहा|कह दिया)(?: ना| न| तो| था)*|(?:வேண்டாம்|வேணாம்) ?(?:னு|ன்னு) (?:தான் )?(?:சொன்னே|சொல்லிட்டே|சொல்றே)[\p{L}\p{M}]*|v[ea]n[dt]?a+m ?n?u (?:dhan |than |thaan )?so(?:nn?e+n|llite+n)(?: ?la)?|v[ea]n[dt]?a+m na v[ea]n[dt]?a+m(?: (?:dhan|than|thaan))?)[\s.!]*$/iu;

/** "Let me ask my wife." "She said yes", "she is ok with it". Never to a return: she may have said yes to the parcel. */
const THEY_AGREE =
  /\b(?:she|he|they|wife|husband|mummy|papa|mom|dad|mother|father)(?:'?s| is| are| has)?(?: also)? (?:(?:said|says|agreed)(?: (?:yes|ok|okay|fine))|(?:ok|okay|fine))(?: with (?:it|that|this))?\b/gi;

/** "Thanks for your help", "that will do", "yes you can": courtesy that needs words we would not accept on their own. */
const COURTESY =
  /\bek ?dum\b|(?<![\p{L}\p{M}])एकदम(?![\p{L}\p{M}])|\b(?:kindly )?do (?:the )?needful\b|\bfor (the|your) (help|support)\b|\bthat('?ll| will| would) (do|be (fine|great|good|perfect|ok|okay))\b|\byou can\b|\b(?:that'?s|that is|yes) (?:(?:the |that )?(?:right |correct )?one)\b|\b(?:yahi|yehi|wahi|sahi)(?: address| pata)? wal[aei]\b|(?:यही|वही|सही)(?: पता)? वाल[ाेी]|\b(?:please |pls )?(?:do ?n[o']?t|dont) (?:make me|ask me to|ask) (?:type|write|repeat|send)?(?: all)?(?: (?:this|it|that))?(?: again| anymore)+\b|\bsahi baat\b|\b(?:sahi|theek|thik) likh[ai]( hai)?( aa?pne)?\b|\b(?:naya|new) (?:wala|one)\b(?= (?:is|hai|sahi|theek|thik|correct|right)\b)|\bgod bless( you)?\b|\b(?:i|we) (?:have |already |just |did )*(?:said|told|say)(?: (?:you|u|it|so|na|already|before|that))*\b|\bfrom my side\b|\bmeri (?:taraf|side) se\b|मेरी (?:तरफ|ओर) से|\bgo ahead and\b|(?:னு|ன்னு) சொல்லி(?:ட்டேன்|யாச்சு)\S*|\bnu solli?(?:t+e?n?|yachu)\w*|\b(?:bola|bol|keh|kah|kaha|bata)(?: (?:to|toh|di?ya|hai|h|na|tha|chuk[ai]))*(?= *(?:$|[,.!]|(?:haa?n?|yes|ok|sahi|theek|thik|yaar|bhai|kar|kr)\b))|\bkitni baa?r (?:bol|kah|keh|bata)\w*|\bsonn?en(?:e|la)?\b|(?:बोला|बोल दिया|कहा|कह दिया|बता दिया|बोल तो दिया|कह तो दिया)(?: (?:तो|है|ना|न|था))*(?=[\s.,!।]*$|[\s.,!।]+(?:हाँ|हां|हा|जी|सही|ठीक|वापस)(?![\u0900-\u097F]))|कितनी बार (?:बोल|कह|बता)\S*|சொன்னேன(?:ே|்ல|்)\S*|(?:सही|ठीक) लिखा( है)?( आपने)?|नया वाला(?= (?:सही|ठीक))|सही बात|அதான்|அதுதான்/giu;

/** "Haan ab theek hai", "yes now it is correct": said after a correction. A bare "now" is left alone: "yes, now" asks for something else. */
const RIGHT_NOW =
  /\b(ab|abhi|now)\b(?=\W+(it'?s\s+|it is\s+|is\s+|ye?h?\s+|bilkul\s+)?(theek|thik|sahi|correct|right|fine|perfect|good)\b)|(?<=\b(correct|right|fine|perfect|good|sahi hai|theek hai|thik hai)\W+)(ab|now)\b|(?<![\u0900-\u097F])अब(?=\s+(यह\s+|ये\s+|बिल्कुल\s+|बिलकुल\s+)?(सही|ठीक))|(?<=(सही|ठीक) है\s+)अब|இப்[போ]\S*(?=\s+(சரி|ஓகே|கரெக்ட்))|\bipp?[ou](?=\s+(?:sari|seri|sariya|correct|ok)\b)/giu;

/** "Hai na?", "kar do na": a "na" that asks for agreement or adds a please. Any other "na" is a "don't". */
const NA_AS_PLEASE =
  /(?<=\b(aama|aamaa|seri|hai|hain|haan|ok|theek|thik|sahi|do|dijiye|karo|lo)\s)na(?=\W*$|\s*[,.])|(?<=(है|हैं|हाँ|ठीक|सही|दो|दीजिए|करो)\s)ना(?=\P{L}*$)/giu;
/** Never a yes, whatever the words: "correct the pincode", a question, a choice left open ("aaj ya kal"), a laugh, a greeting. */
const NOT_AN_ANSWER =
  /[?？]|^\W*(?:(?:are|r|so) )*(?:you|u) (?:sure|certain|serious)\b|^\W*(?:ok|okay|good|fine|great)\W+(?:so|for (?:you|u))\W*$|\bcorrect (?:the|my) (?:pin|address|landmark|house|flat|number|street)(?!.*\b(?:is|hai)\b \S)|^\W*(is|are(?! (?:haa?n?|han|ji|yaar|bhai|baba|bola|to|theek|thik|sahi)\b)|was|will|can|kya|क्या)(?![\p{L}\p{M}])|^\W*((yes|ok|okay|so)\W+)+(is|are|was) (it|this|that|you|the|my)\b|(சரியா|கரெக்டா)[^\p{L}\p{M}]*$|(?<!^\W*(?:ya+\W+)*ya+)(?<=\S)\s+(or|ya|या|அல்லது)\s+\S|^\W*(ha\W*){2,}$|\b(haha|hehe|lol)|[\u{1F644}\u{1F612}\u{1F914}\u{1F928}]|\b(?:i|we)(?:'?ll| will| have to| need to)? (?:go|leave|travel)\b/iu;
/** "Good morning" is no time slot and no "good". Only at either end of a message: "ghar pe hi rahunga" keeps its "hi". */
const GREETING =
  /^[^\p{L}\p{N}]*((good (morning|afternoon|evening|night|day)|hel+o+|hlo|hi+|hey+|gm|namaste|namaskar|vanakkam|namaskaram|ram ram|radhe radhe|jai shr?ee? \w+|salaam|salam|assalam\w*(?: \w+)?|hai(?= ?$)|राम राम|राधे राधे|सलाम|हेलो|हैलो|हाय|नमस्ते|नमस्कार|வணக்கம்|ஹலோ|ஹாய்)(?: (?:there|ji|sir|madam|mam|bro|dear|team|जी|सर|சார்))?(?![\p{L}\p{M}])[^\p{L}\p{N}]*)+|(?<=[,.!?]\s*)(good (morning|afternoon|evening|night|day)|नमस्ते|नमस्कार|வணக்கம்)[^\p{L}\p{N}]*$/giu;
export const withoutGreeting = (text: string): string => text.replace(GREETING, '').trim();
/** "Cancel na karo", "cancel the return", "send it back to me", "ரத்து செய்ய வேண்டாம்": they do not want it returned. */
const DO_NOT_RETURN =
  /\b(return|cancel|wapas|lauta\w*)\s+(\w+\s+)?(na|nahi+n?|nhi|mat|not)\b|\b(don'?t|do not|dont|not|never|no|nahi+n?|na|mat)\s+(want\s+|need\s+|to\s+|a\s+|the\s+)*(return|cancel|send it back|take it back|wapas)\b|(वापस|रद्द|कैंसिल|कैंसल|रिटर्न|लौटा\S*)\s+(\S+\s+)?(न|ना|नहीं|नही|मत)(?![\p{L}\p{M}])|((?<![\u0B80-\u0BFF])ரத்து|கேன்சல்|திருப்பி|ரிட்டர்ன்)\s*(\S+\s+)?(வேண்டாம்|வேணாம்|\S*ாதீ)|(?:\b(?:return|cancel)|ரிட்டர்ன்|கேன்சல்) (?:ellam |எல்லாம் |panna |பண்ண )?(?:vendam|venam|venaam|வேண்டாம்|வேணாம்)|\b(?:cancel|stop) (?:the |my |this )?return\b|\breturn (?:ko |ka )?cancel\b|\bto (?:me|us)\b|रिटर्न (?:को )?(?:कैंसिल|कैंसल|रद्द)|ரிட்டர்ன\S* (?:கேன்சல்|(?<![\u0B80-\u0BFF])ரத்து)/iu;
/** After "shall we send it back?": "ok, don't send", "haan mat bhejo" and "no problem" may mean the opposite of a return. A return is final, so we ask once more. */
const MAY_MEAN_KEEP =
  /^\W*(?:haa?n?|haan ji|ji|aa?ma|हाँ|हां|जी|ஆமா)[ ,.]+(?:mat|mt|nahi+n?|nhi|na|मत|नहीं|न|ना)\s+(?:bhej|kar|kr|le |भेज|कर|ले )|^(?:ok\w*|theek|thik|theek hai|thik hai|accha|acha|seri|sari|ठीक है|ठीक|अच्छा|சரி\S*|ஓகே)[ ,.]+(?:to |toh |तो )?(?:mat|nahi|mt|na|मत|न|नहीं|வேண்டாம்|வேணாம்|vendam|venam)(?![\p{L}\p{M}])|\bno (?:problem|prob|issues?|worries)\b|\bkoi (?:baat|dikkat) nahi|कोई (?:बात|दिक्कत) नहीं|பரவாயில்லை/iu;
export const leavesItOpen = (text: string): boolean => NOT_AN_ANSWER.test(text);
/** "Haan mat bhejo wapas", "seri cancel pannadhinga": the no and the return with a word between them, or as an ending of the verb.
 *  "Mat bhejo, wapas kar do" is a return, and so is "nahi chahiye, return". */
const NOT_BACK = new RegExp(
  [
    // "Return kyu karu?", "वापसी रोक दीजिए"
    '\\b(?:return|cancel|wapa?s|wapsi|wapasi) (?:ko )?(?:kyu\\w*|kyo\\w*|rok\\w*)\\b(?! (?:nahi|nhi|na)\\b)|(?:वापसी|वापस|रिटर्न|कैंसिल) (?:को )?(?:क्य[ोू]\\S*|रोक\\S*)(?! (?:नहीं|नही))',
    '\\b(?:mat|mt|nahi+n?|nhi)\\s+(?!chahiye|chaiye|lena|mang|padeg)(?:\\w+\\s+){1,2}(?:wapas|vapas|return|cancel)\\b(?!\\s+(?:kar|kr|bhej|le|de|ka|ki))',
    '(?<![\\p{L}\\p{M}])(?:मत|न|ना|नहीं|नही)\\s+(?!चाहिए|लेना|किया)(?:[^\\s।.,!?]+\\s+){1,2}(?:वापस|वापिस|रद्द|कैंसिल|कैंसल|रिटर्न)(?![\\p{L}\\p{M}])(?!\\s+(?:कर|कीजि|भेज|ले|दे|का|की))',
    '\\b(?:cancel|return|thirup+i|thirumba)\\s+\\w*a+[dt]h?(?:i|ee|e)ng\\w*',
  ].join('|'),
  'iu',
);
/** "Wapas aa jao", "हाँ वापस डिलीवरी कर दो", "phir se le aao": bring it to me again, the opposite of "wapas le jao". */
const BRING_BACK = new RegExp(
  [
    '\\b(?:wap[ai]s|vap[ai]s|(?:phir|fir|ph?ir) ?se) (?:(?:kal|aaj|se|ek baar|le) )?(?:aa?o|aa ?(?:jao|jana|jaiye|jaana)|aana|aaiye|la(?:o|na|iye| do| dena| dijiye)|deliver\\w*|koshish|try)\\b(?! (?:mat|mt|na|nahi+n?|nhi)\\b)',
    '(?:वापस|वापिस|फिर से|दोबारा|दुबारा) (?:(?:कल|आज|एक बार|ले) )?(?:आ(?:ओ|ना|इए| ?जा(?:ओ|ना|इए))|ला(?:ओ|ना|इए| दो| दीजिए)|डिल[िी]वर\\S*|कोशिश|ट्राई)(?![\\p{L}\\p{M}])(?! (?:मत|न|ना|नहीं|नही)(?![\\p{L}\\p{M}]))',
  ].join('|'),
  'iu',
);
/** "Paise wapas milenge na?" is about the money, and the "wapas ... na" in it is no "don't return it". */
const MONEY_BACK =
  /\b(?:pais[ae]|money|refund|amount|rupa?ye) (?:\w+ )?(?:wapas|vapas|return)(?: \w+){0,2}(?: na\b)?|(?:पैसे|पैसा|रिफंड) (?:\S+ )?(?:वापस|वापिस)(?: \S+){0,2}(?: ना)?/giu;
export const doNotReturn = (said: string): boolean => {
  const text = said.replace(MONEY_BACK, ' ');
  return DO_NOT_RETURN.test(text) || NOT_BACK.test(text) || BRING_BACK.test(text);
};

/** Words that take a yes back or put it off. */
const HOLD =
  /[?？]|\b(wait|hold|but|not|don'?t|dont|no|if|unless|until|maybe|perhaps|later|ask|think|check|first|nahi+n?|nhi|mat|ruko|ruk|rukiye|lekin|magar|baad|pehle|shayad|soch\w*|puch\w*)\b|रुक|लेकिन|मगर|नहीं|मत|बाद|पहले|शायद|सोच|पूछ|இல்ல|வேண்டாம்|ஆனால்|ஆனா|இருங்க|பிறகு|அப்புறம்|முதலில்|யோசி|கேட்(க|டு)/i;
/** "Yes, I will pay only 500", "haan agar free ho", "yes as the last agent promised": a yes to something else than what we read back.
 *  A number, an amount, a limit or a condition is enough. If it was harmless, they are asked once more. */
const ON_THEIR_TERMS = new RegExp(
  [
    '[\\d₹%]|\\b(?:only|with|without|extra|less|minus|plus|more|half|free|off|discount|reduce\\w*|cheaper|deal|promis\\w*|when|once|provided|instead|otherwise|rs|rupees?|hundred|thousand)\\b',
    '\\b(?:jais[ae]|sirf|keval|kewal|bas|kam|zyada|jyada|zada|aadh[aei]|muft|agar|tabhi|jab|warna|varna|bina|saath|par|sau|hazaa?r|rupa[iy]\\w*)\\b',
    '(?<![\\p{L}\\p{M}])(?:जैस[ाे]|सिर्फ़?|केवल|बस|कम|ज़्यादा|ज्यादा|आध[ाेी]|मुफ़्त|मुफ्त|फ्री|अगर|यदि|तभी|जब|वरना|बिना|साथ|पर|सौ|हज़ार|हजार|रुप\\S+)(?![\\p{L}\\p{M}])',
    'மட்டும்|கம்மி|குறை|அதிக|கூடுதல்|எக்ஸ்ட்ரா|பாதி|இலவச|தள்ளுபடி|ரூபா|நூறு|(?:ால்|ன்னா|னாதான்)(?![\\p{L}\\p{M}])',
  ].join('|'),
  'iu',
);

// How customers repeat the echoed outcome after their yes. Only the outcome that was echoed is allowed:
// "yes, return it" confirms a return and nothing else.
const RESTATE: Record<Pending['action'], RegExp> = {
  reattempt:
    /\brakh (?:lo|do|lijiye|dijiye)\b|\b(?:bas )?(?:cash|cod)(?: (?:hi|only|then|ready|hai|h|rahega|(?:de ?)?(?:dunga|dungi|denge)|on delivery))*\b|(?:कैश|नकद)(?: (?:ही|तैयार|है|रहेगा|दे|दूंगा|दूँगा|दूंगी|दूँगी))*(?![\p{L}\p{M}])|\b(?:that|this|the) (?:time|day|slot)\b|\bbas (?=aa|bhej|le aa|la |book|kar)|बस (?=आ|भेज|ले|ला|बुक|कर)|बुक|புக்|\b(?:vaa?ranga|vaa?nga|varalaa?m|pann?(?:unga|idunga))\b|வரலாம்|\b(i('ll| will) be (there|home|at home|available|free)|i (do )?(want|need) (it|this)|(re)?deliver(y)?|come|bring|send|drop|book(ing)?|schedule)\b|\b((main?|mei?n|me|hum) )?(ghar (pe|par) (hi )?|available )(rahunga|rahungi|rahenge|milunga|milungi|milenge|hoon|hu|hun|honga|hoga)\b|\bsee (you|u|ya)( (then|there|soon))?\b|\b(bhej|bhejo|aa|aao|aana|le aa\w*|la|lao|de|dena|delivery|chahiye)( (do|dena|dijiye|jao|jaiye|jana|jaana|kar|karo|dijiyega))*\b|(डिलीवरी|डिलिवरी|भेज|ले आ|ला|आ|दे)(ना|ओ|ो|इए|िए|िये|कर)?( (दो|देना|दीजिए|जाओ|जाइए|जाना|करो|कर))*(?![\p{L}\p{M}])|(मैं? )?घर (पर|पे) (ही )?(रहूँगा|रहूंगा|रहूँगी|रहूंगी|हूँ|हूं|मिलूँगा|मिलूंगा)|चाहिए|(டெலிவரி\s*)?(கொண்டு\s*|வந்து\s*)?(அனுப்பு|வாரு|வா|கொடு|குடு|செய்யு|பண்ணு|தா)ங்(க|கள்)(?![\p{L}\p{M}])|அனுப்பிடுங்க|வந்திடுங்க|(நான் )?வீட்(ல|டில்|டுல) (தான் )?இருப்பேன்|டெலிவரி|வேண்டும்|வேணும்/giu,
  address:
    /\b(?:this|that|ye|yeh|yahi|yehi)(?: (?:is|hi|to|h|hai))* (?:mera|my|hamara|our)(?: hi)? (?:ghar|address|pata|home|house|place)\b|(?:यही|यह|ये)(?: ही)? (?:मेरा|हमारा)(?: ही)? (?:घर|पता|एड्रेस)|\b(?:everything|all|details?|it) match(?:es|ing)?\b|\b(?:idh?u|adh?u)(?: (?:than|dhan|dhaan|thaan))? en(?:ga|noda)? (?:address|veedu)\b|(?:இதே|அதே|இது ?தான்) (?:என் |எங்க )?(?:வீடு|அட்ரஸ்|முகவரி)|(?<=\b(?:correct|sari|seri|idhu|adhu) )than\b|(?<=சரி )தான்ங்க|\b(the |my |ye |yeh )?(address|addr|pata|pin ?code|landmark|details?|everything|sab ?(kuch)?)\b|\b(update|save|note|likh)( (it|kar|lo|do|lijiye|dijiye))*\b|पता|एड्रेस|अड्रेस|(अपडेट|नोट|लिख|सेव)( (कर|लो|दो|लीजिए|दीजिए))*|पिनकोड|पिन कोड|लैंडमार्क|सब ?(कुछ)?|முகவரி|விலாசம்|அட்ரஸ்|பின்கோடு|எல்லாம்/giu,
  prepaid:
    /\bpan+(?:unga|idunga|irunga|u)\b|\b(i('ll| will| want to| can)? )?pay(ment)?( (it|online|now|by|via|with|using|through|upi|card|link))*\b|\b(send|share|give)( me)?( the| a)?( payment| upi)? link\b|\b(switch|change)( (it|me|to|kar))*\b|\bprepaid\b|\bonline\b|\bupi\b|\bg ?pay\b|\bphone ?pe\b|\bpaytm\b|\b(on|to|in) (whatsapp|sms|this number)\b|\b(?:whats ?app|sms|(?:isi|is) (?:number|no)) (?:pe|par)\b|\b(link )?(bhej\w*|send|share)( (do|dena|dijiye|kar|it))*( link)?\b|\blink\b|भेज( (दो|दें|दीजिए|दीजिये))?|(पेमेंट|भुगतान|ऑनलाइन|यूपीआई|लिंक|पेटीएम|फ़?ोनपे|गूगल पे|जीपे|पे)( (भेज|कर|से)\S*)?( (दो|दें|दीजिए|दूँगा|दूंगा|दूँगी|दूंगी))*|ऑनलाइन (ही )?(दे|कर|भर) (दूँगा|दूंगा|दूँगी|दूंगी)|(பேமெண்ட்|லிங்க்|ஆன்லைன்\S*|யுபிஐ|ஜிபே|பே)( (அனுப்|பண்|செய்|செலுத்து|கட்ட)\S*)?|அனுப்பு?\S*/giu,
  rto: /\b(i )?(want to |would like to )?(return|cancel)(ed|led)?( (it|this|that|the order|the parcel|the delivery|my order|order|kar\w*|pann\w*|ho))*( back)?( to (the )?(brand|seller|shop|company))?\b|\b(the |my |mera )?order (ko )?(?=(cancel|return|wapas|lauta)\b)|\b(take|send) (it|this|the order|the parcel) back( to (the )?(brand|seller|shop|company))?( (today|now|right now|immediately)( itself| only)?)?\b|\b(i )?(don'?t|do not|dont|no longer) (want|need)( (it|this|the order|the parcel))?\b|\bwap[ai]s( (le|kar|bhej)\w*)?( (jao|jaiye|do|dena|dijiye|jaana))*\b|\ble ?ja(o|iye|na|iyega)\b|(?<![\p{L}\p{M}])ले जा(ओ|इए|ना|इएगा)(?![\p{L}\p{M}])|எடுத்து(ட்டு|க்கிட்டு|கிட்டு)? ?போ\S*|\bl[ao]+uta\w*( (do|dena|dijiye))*\b|\b(mat|nahi) bhej\w*( (do|na))?\b|\b(order )?nahi+n? chahiye\b|\bmujhe nahi+n? (chahiye|lena)\b|(ऑर्डर )?(वापस|रद्द|कैंसिल|कैंसल|लौटा\S*)( (भेज|ले|कर)\S*)?( (दो|दें|दीजिए|दीजिये|जाओ|जाइए))*|मत भेज\S*|(मुझे )?नहीं चाहिए|(ஆர்டரை? )?(திரு(ப்பி|ம்ப) (அனுப்|எடு)\S*|(?<![\u0B80-\u0BFF])ரத்து( (செய்|பண்)\S*)?|கேன்சல்( (செய்|பண்)\S*)?|வேண்டாம்|வேணாம்)/giu,
};

/** "Book it", "kar do", "wapas bhej do", "send the link": said after "shall I ...?", and nothing else in the message. The verb is the yes. */
const DO_IT: Record<Pending['action'], RegExp> = {
  reattempt: whole(
    "(?<=(?:please|pls|plz) )do|aur kya[ ,.]+(?:bhejo|le aao|aa ?jao|KAR)|(?:book|confirm|do|fix|schedule|deliver|send|bring) (?:it|this|that)|(?:yes )?book|KAR (?:book|KAR)|KAR na|book pann?\\w+|(?:kal |tomorrow )?(?:anup+[ui]nga|pann?idunga)|come|go ahead|go for it|let.?s do (?:it|this|that)|(?:book|confirm|fix|pakka|delivery) ?KAR|KAR|(?:bhej|la|aa) ?(?:do|jao|dijiye|jaiye|jana|dena)|le aao|bhejo|aa ?jao|i (?:will|'ll) be (?:there|home|at home|available)|(?:main )?ghar (?:pe|par) (?:hi )?(?:rahunga|rahungi|hu|hoon|milunga|milungi)|ho jaa?y?ega|(?:come|bring it|deliver) (?:to )?(?:my )?home|ghar (?:pe |par )?(?:aa ?jao|aana|aaiye|le aao)",
    '(?:कर दो बुक|(?:भेज|कर) (?:दो|दीजिए|दें))|(?:बुक |कन्फर्म |पक्का |फिक्स )?(?:कर दो|कर दीजिए|कर दें|करो|कीजिए)|(?:भेज|ला) (?:दो|दीजिए|देना)|ले आओ|ले आइए|(?:जल्दी )?भेज(?:ो|िए|िये|िएगा)|आ जाओ|आ जाइए|आइए|हो जाएगा|घर (?:पर |पे )?(?:आ जाओ|आना|आइए)',
    '(?:அப்படியே |புக் |கன்ஃபார்ம் )?(?:பண்ணுங்க|பண்ணிடுங்க|பண்ணுங்கள்|செய்யுங்கள்|செய்யுங்க)|செ(?:ஞ்சி|ஞ்சு|ய்தி)டுங்க|பண்ணிருங்க|(?:வீட்டுக்கே? |தாராளமா |கண்டிப்பா |வாங்க |(?:நான் )?(?:வீட்ல|வீட்டுல) (?:தான் )?(?:இருப்பேன்|இருக்கேன்)[ ,.]+)?(?:கொண்டு )?(?:வாங்க|வாருங்கள்)|வரலாம்|அனுப்புங்க|(?:புக் )?போட(?:ுங்க|ுங்கள்)|போட்டு(?:டுங்க|ருங்க|விடுங்கள்)|அதே தான்|(?:book |confirm )?pann?(?:unga|idunga)|(?:kondu )?vaa?nga|varalaam',
  ),
  address: whole(
    '(?:save|use) (?:it|this|that)|(?:save|note) ?KAR|KAR',
    '(?:सेव |नोट )?(?:कर दो|कर दीजिए|कर लो|कर लीजिए)|यही है',
    '(?:சேவ் |அப்படியே )?(?:பண்ணுங்க|பண்ணிக்கோங்க|பண்ணிடுங்க)|அதே தான்|save pann?(?:unga|ikonga)',
  ),
  prepaid: whole(
    "(?<=(?:please|pls|plz) )do|anup+[ui]nga|(?:switch|change|do|convert) (?:it|this|that|to online)|go ahead|go for it|(?:send|share|give)(?: me)?(?: the| a)?(?: payment| upi)? link|(?:payment )?link (?:bhej\\w*|send|share)(?: ?(?:do|dijiye|KAR))?|(?:online|switch|change) ?KAR|KAR|(?:i will |i'll )?pay online|online(?: payment)?(?: hi)?",
    '(?:ऑनलाइन |स्विच |चेंज )?(?:कर दो|कर दीजिए|कर दें|करो|कीजिए)|(?:पेमेंट )?लिंक भेज(?:ो| दो| दीजिए|िए)|ऑनलाइन(?: ही)?',
    '(?:ஆன்லைன்\\S* |அப்படியே )?(?:மாத்துங்க|மாத்திடுங்க|மாற்றுங்கள்|பண்ணுங்க|பண்ணிடுங்க)|லிங்க் அனுப்பு\\S*|ஆன்லைன்\\S*|(?:online )?(?:maathunga|maathidunga|pann?unga)|link anuppunga',
  ),
  rto: whole(
    '(?<=(?:please|pls|plz) )do|(?:just |then )?(?:cancel|return)(?: (?:it|this|the order|my order|order|the delivery|delivery))?|(?:send|take) it back|(?:order )?(?:cancel|return|wap[ai]s) ?KAR|(?:order )?wap[ai]s (?:bhej|le) ?(?:do|dijiye|jao|jaiye|dena)|(?:bhej|le) (?:do|jao) wapas',
    '(?:ऑर्डर )?(?:कैंसिल|कैंसल|रद्द|वापस|रिटर्न) (?:कर दो|कर दीजिए|कर दें|करो|भेज दो|भेज दीजिए|भेज दें|ले जाओ|ले जाइए)|(?:भेज|ले) (?:दो|जाओ) वापस',
    '(?:ஆர்டரை? )?(?:கேன்சல்|ரத்து|ரிட்டர்ன்) (?:பண்ணுங்க|பண்ணிடுங்க|செய்யுங்கள்|செய்யுங்க|செய்திடுங்க)|திருப்பி(?:டுங்க|ருங்க|விடுங்க| (?:அனுப்பு|எடு)\\S*)|(?:cancel|return) pann?(?:unga|idunga)|thiruppi (?:anup+\\w+|edu\\w*)',
  ),
};

/** All details are there, so the outcome has been (or can be) echoed for a yes. */
export function isComplete(p: Pending | null | undefined): p is Pending {
  if (!p) return false;
  if (p.action === 'reattempt') return Boolean(p.date && p.slot);
  if (p.action === 'address') return Boolean(p.line1 && p.pincode && !p.awaiting);
  return true;
}

/** "Yesss", "okkk", "haaan": long letters are enthusiasm, not new words. */
const plain = (w: string) => w.replace(/(\p{L})\1{2,}/gu, '$1');
const inList = (words: Set<string>, w: string) => words.has(w) || words.has(plain(w)) || words.has(w.replace(/(\p{L})\1$/u, '$1'));

/** A yes with nothing else in it. `echoed` is the outcome the customer was asked to confirm, if any. `restated`: they said its day and time once more. */
/** "Kabhi bhi", "any time", alone, after a day and a time were read back: ours is one of them. */
const ANY_TIME_AT_ALL =
  /^\W*(?:(?:haan|ha|yes|ok|okay) )?(?:any ?time|anytime|whenever|kabhi bhi)(?: (?:is )?(?:ok|okay|fine|chalega|theek hai|aa ?jao|aa ?jana))?\W*$|^[^\p{L}]*(?:हाँ |हां )?कभी भी(?: (?:चलेगा|ठीक है|आ जाओ|आ जाना))?[^\p{L}\p{M}]*$|^[^\p{L}]*எப்ப(?:ோ)? ?(?:வேணா(?:லும்|லு)?|வேண்டுமானாலும்)(?: (?:வாங்க|ஓகே))?[^\p{L}\p{M}]*$/iu;

/** "Yes, the pincode and landmark are correct", once the address has been read back. Only behind a yes: alone it may leave the house out. */
const PARTS_ARE_RIGHT =
  /(?<=^\W*(?:yes|yeah|yep|haan?|ha|han|ji|हाँ|हां|जी|ஆமா\S*|aama)[ ,.]+)(?:(?:the|my|and|aur|both|,|और|pin ?code|pin|landmark|house(?: number| no)?|address|पिनकोड|लैंडमार्क|पता|பின்கோடு|முகவரி|லேண்ட்மார்க்) *)+(?:(?:is|are|dono|both|all|sab|hai|दोनों|सब) )*(?:correct|right|fine|ok|okay|sahi|theek|सही|ठीक|சரி\S*)(?: (?:hai|hain|h|है|हैं))?/iu;

/** "Yes, the address is same, just the pincode was wrong", "yes, rest of address is fine": what we read back holds the new pincode. */
const REST_IS_FINE =
  /(?<=^\W*(?:yes|yeah|yep|haan?|ha|ji|हाँ|हां|जी|ஆமா\S*|aama)[ ,.]+)(?:(?:the )?(?:rest(?: of (?:the )?address| address| all| sab)?|(?:the |my )?address|baa?ki(?: sab| address)?|बाकी(?: सब| पता)?|மத்தது(?: எல்லாம்)?) (?:is |are |to |तो )*(?:the )?(?:same|fine|ok|okay|correct|right|sahi|theek|wahi|सही|ठीक|वही|சரி\S*)(?: (?:hai|h|है))?)(?:[ ,.]*(?:(?:and|but|just|only|bas|sirf|the|बस|सिर्फ) )*(?:pin ?code|pin|पिनकोड|பின்கோடு)(?: (?:was|had been|galat|wrong|changed|tha|गलत|था|மட்டும்|தப்பு))+)?/iu;

/** "Sariya iruku", "correct ah iruku": it is right. As a question it ends in "iruka?" */
const IT_IS_RIGHT =
  /\b(?:(?:idh?u|adh?u|ellam|yellam|ip+[oa]) )*(?:sariya+|seriya+|(?:correct|crct|crt) ?(?:a|ah|aa)|correcta+) (?:than |dhan |dhaan |thaan )?iruk+u(?:nga)?\b|(?:(?:இது|அது|எல்லாம்|இப்ப|இப்போ|இப்போது) )*(?:சரியா|கரெக்டா) ?(?:தான் )?இருக்கு(?:ங்க|து)?(?![\p{L}\p{M}])/giu;
export function isYes(text: string, echoed: Pending | null = null, restated = false): boolean {
  if (
    NOT_AN_ANSWER.test(text) ||
    (echoed?.action === 'rto' && (doNotReturn(text) || MAY_MEAN_KEEP.test(text.trim()) || text.search(THEY_AGREE) >= 0))
  )
    return false;
  let s = text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(NO_PROBLEM, ' ok ')
    .replace(IT_IS_RIGHT, ' correct ')
    .replace(THEY_AGREE, ' ok ')
    .replace(NA_AS_PLEASE, ' ')
    .replace(/\b(sahi|theek|thik|yahi|ye|yeh) he\b/g, '$1 hai')
    .replace(COURTESY, ' ')
    .replace(RIGHT_NOW, ' ');
  if (echoed && DO_IT[echoed.action].test(s)) return true;
  if (echoed?.action === 'reattempt' && !/[?？]/.test(text) && ANY_TIME_AT_ALL.test(text)) return true;
  if (echoed?.action === 'rto' && SAID_SO.test(text.trim())) return true;
  if (echoed && echoed.action !== 'rto' && WHY_NOT.test(text)) return true; // and not "why not Wednesday"
  if (/^\s*s{1,2}[\s.!]*$/.test(s)) return true; // "s" is how many people in India type "yes"
  if (/^[\s\u{1F44D}\u{1F44C}\u{1F64F}\u2705\u2714\uFE0F\u{1F3FB}-\u{1F3FF}]+$/u.test(s) && /[\u{1F44D}\u{1F44C}\u2705\u2714]/u.test(s)) return true;
  if (echoed?.action === 'address') {
    if (NOT_THIS_ADDRESS.test(s)) return false;
    s = s.replace(COURIER_NOTE, ' ');
  }
  if (echoed?.action === 'address') s = s.replace(REST_IS_FINE, ' correct ').replace(PARTS_ARE_RIGHT, ' correct ');
  if (echoed) s = s.replace(RESTATE[echoed.action], ' ');
  if (/\d/.test(s)) return false; // "yes 411046" is a correction, not a yes
  const words = wordsOf(s);
  return words.length <= 8 && (restated || words.some((w) => inList(YES, w))) && words.every((w) => inList(YES, w) || POLITE.has(w));
}

/** "Why not?", "क्यों नहीं, भेज दो". And not "why not Wednesday". */
const WHY_NOT =
  /^[^\p{L}]*(?:(?:yes|yeah|sure|ok|haan|हाँ|हां)[^\p{L}]+)?(?:why not|ky(?:u|un|on) (?:nahi+n?|nhi)|क्यों (?:नहीं|नही))[\s,.!]*(?:(?:(?:book|send|bring|do) it|come|(?:bhej|kar|la|book kar) ?(?:do|dijiye)|aa ?jao|le aao|(?:भेज|कर|ला|बुक कर) (?:दो|दीजिए)|आ जाओ|ले आओ)[\s.!]*)?$/iu;
/** Words that agree, and as often only acknowledge: "ok, how much is it?". */
const MILD = list(
  'ok okay okey okie oky okk ohk k kk fine alright good great nice cool accha acha achha theek theekh thik thk tik hm hmm seri sari ठीक अच्छा ओके ओक சரி சரிங்க ஓகே ஓக்கே நல்லது',
);
const JOINS =
  /^[^\p{L}\p{M}\p{N}?？]*(?:(?:and|but|also|just|only|aur|or|par|pr|pe|per|lekin|magar|bas|phir|और|पर|लेकिन|मगर|बस|ஆனால்|ஆனா(?:ல்)?|அப்புறம்)(?![\p{L}\p{M}])[^\p{L}\p{M}\p{N}?？]*)*/iu;

/** "Online me discount hai kya?", "return pannala na...", "book karne ka kitna?": the outcome's name in front of a question. "Return." and
 *  "book it" are a yes in themselves, and stay one with a full stop or a "please" after them. */
const ONLY_NAMES_IT =
  /(?<![\p{L}\p{M}\p{N}])(?:online|prepaid|upi|link|switch|change|return|cancel|wapas|book|confirm|delivery|ऑनलाइन|लिंक|वापस|रिटर्न|कैंसिल|कैंसल|रद्द|बुक|ஆன்லைன்[\p{L}\p{M}]*|ரிட்டர்ன்|கேன்சல்|புக்)(?:\s+(?:payment|pay|hi|to|toh|la|ku|ah|me|mein|pe|par|se|ka|ke|ki|ko|kar|kr|पेमेंट|में|पर|पे|से|का|के|की|को|कर|तो|ही|pann(?!u|idu|iru|iko)\w*|பண்ண(?!ு|ி)[\p{L}\p{M}]*))*\s*$/iu;
const BUT = /^[^\p{L}\p{M}\p{N}?？]*(?:but|par|pr|lekin|magar|पर|लेकिन|मगर|ஆனால்|ஆனா(?:ல்)?)(?![\p{L}\p{M}])/iu;
/**
 * "Yes. And tell the boy to ring the bell": the message opens with a yes in the strict sense above, and more follows.
 * Every way to cut it, the longest yes first ("yes", "yes, tomorrow evening"). Whether the rest may stand beside a yes is for yesAnd.ts.
 */
export function afterYes(text: string, echoed: Pending, restated = false): { more: string; sure: boolean; but: boolean }[] {
  const cuts = [];
  const words = text.trim().split(/(?<=\s)/);
  for (let n = Math.min(words.length - 1, 10); n > 0; n--) {
    const head = words.slice(0, n).join('');
    const plainHead = echoed.action === 'reattempt' || echoed.action === 'address' ? withoutDayAndSlot(head) : head;
    if (!isYes(plainHead, echoed, restated)) continue;
    const more = words.slice(n).join('');
    cuts.push({
      more: more.replace(JOINS, '').trim(),
      but: BUT.test(more),
      sure:
        (DO_IT[echoed.action].test(plainHead.toLowerCase()) && !ONLY_NAMES_IT.test(head)) ||
        wordsOf(head).some((w) => inList(YES, w) && !MILD.has(w)),
    });
  }
  return cuts;
}

/** "Ok", "hmm" and nothing more. Beside a question or a wish it only says that they have read us. */
export const isMild = (text: string): boolean => wordsOf(text.toLowerCase()).every((w) => inList(MILD, w));

/** A no with nothing else in it, including "theek nahi hai", "not correct" and "சரி இல்லை". */
export function isNo(text: string): boolean {
  const s = text.toLowerCase().replace(NO_PROBLEM, ' ok ');
  if (/[?？\d]/.test(s) || /\bnot sure\b/.test(s)) return false;
  const words = wordsOf(s);
  return words.length <= 6 && words.some((w) => inList(NO, w)) && words.every((w) => inList(NO, w) || inList(YES, w) || POLITE.has(w));
}

/** A word that agrees or is only polite. What stands beside a yes in such words changes nothing. */
export const isCourtesy = (w: string): boolean => inList(YES, w) || POLITE.has(w);
/** Words that take a yes back, put it off or bind it to something. */
export const takesItBack = (s: string): boolean => HOLD.test(s) || ON_THEIR_TERMS.test(s) || hasNo(s);

/** A no-word anywhere: "that is not what I said". */
export function hasNo(text: string): boolean {
  return wordsOf(text.toLowerCase().replace(NO_PROBLEM, ' ')).some((w) => inList(NO, w));
}

/** What people add to a yes to say why, or how firmly. It names no other outcome, so with a clear yes in front it changes nothing. */
const WHY: Record<Pending['action'], RegExp> = {
  rto: /\b(?:i |maine |main |naan |nan )?(?:(?:have )?(?:never|not|did ?n[o']?t|didnt|did not) order(?:ed)?(?: (?:it|this|anything|this one))?|(?:kuch |koi |ye |yeh |isko )*(?:order )?(?:(?:hi|to|toh) )?(?:nahi+n?|nhi) (?:order )?(?:kiya|kia|manga\w*)(?: (?:hai|h|tha))?|order (?:pannala|pannave(?: illa)?|podala))\b|(?:मैंने |मैने |मेंने )?(?:(?:कुछ|कोई|ये|यह|तो) )*(?:ऑर्डर )?(?:(?:ही|तो) )?(?:नहीं|नही) (?:ऑर्डर )?(?:किया|मंगाया|मँगाया|मंगवाया|मँगवाया)(?: (?:है|था))?|(?:நான் )?ஆர்டர் (?:பண்ணல|பண்ணலை|பண்ணவே(?: இல்ல\S*)?|செய்யல|செய்யவில்லை|போடல)|\b(?:i |we |mujhe |ab |abhi )*(?:(?:do ?n[o']?t|dont|no longer) (?:want|need|require)(?: (?:it|this))?(?: (?:anymore|any more|now))?|(?:no|not) (?:need|required|interested)(?: (?:of|for|in) (?:it|this|the)?(?: ?(?:parcel|order|item|product))?)?|nahi+n? (?:chahiye|lena|chaiye)|nhi (?:chahiye|lena|chaiye)|(?:zar[ou]*rat|jar[ou]*rat) (?:nahi+n?|nhi)(?: hai| h)?|(?:already )?(?:bought|purchased|got) (?:it|one|this|another(?: one)?)?(?: ?(?:already|elsewhere|locally|from (?:a |the |another |other )?(?:shop|store|market|site)))*|(?:dukan|market|dusri jagah|kahi aur) se (?:le|kharid) (?:li|l)ya|ve+ra? vaa?ngi(?:t+en|yachu)|ve?nda+m|venam)\b(?: (?:mujhe|anymore|now|ab))?|(?:मुझे |अब |मैंने )*(?:नहीं|नही) (?:चाहिए|लेना)|(?:मुझे |अब )*(?:ज़रूरत|जरूरत) (?:नहीं|नही)(?: है)?|(?:मैंने |मैने )?(?:दुकान|बाजार|बाज़ार|दूसरी जगह|कहीं और) से (?:ले|खरीद) लिया|(?:எனக்கு |இனி )*(?:வேண்டாம்|வேணாம்|தேவையில்ல\S*)|வேற வாங்கிட்ட\S*/giu,
  prepaid:
    /\b(?:(?:i |we )?(?:have |got )?(?:no|not enough|dont have|don't have) (?:cash|change)(?: (?:at home|now|with me|today|here|right now))*|cash (?:nahi+n?|nhi)(?: (?:hai|h|mere|paas|pas|abhi|ghar|pe|par))*|(?:mere paa?s )?cash (?:illa\w*))\b|(?:मेरे पास )?कैश (?:नहीं|नही)(?: (?:है|मेरे|पास|अभी))*|(?:கையில |என்கிட்ட )?(?:கேஷ்|காசு) இல்ல\S*/giu,
  reattempt:
    /\b(?:i(?:'?m| am)|we are) (?:in (?:a )?meeting|busy|driving|at work)(?: now)?\b|\bbusy (?:hu|hoon|hun)\b|\bmeeting (?:me|mein) (?:hu|hoon|hun)\b/giu,
  address: /$^/gu,
};
/** The outcome itself, said as a wish: "cancel kar dijiye", "online kar dunga payment", "திருப்பி அனுப்பிடுங்க". */
const SAYS_IT: Record<Pending['action'], RegExp> = {
  rto: /\b(?:thirup+i|thirumba|return) (?:anup+\w*|eduthu\w*|edu\w*)(?: (?:po\w*|vidunga))?\b|\b(?:(?:cancel|return|wap[ai]s|vap[ai]s)(?: (?:and|aur|hi))?(?: (?:it|this|the (?:order|parcel)|my order|to|brand|ko|shop|seller|please|kar\w*|kr\w*|bhej\w*|le|do|dena|dijiye|jao|ho|pann\w*|anup\w*))*|(?:send|take) (?:it|this|the (?:order|parcel)) back(?: to (?:the )?(?:brand|shop|seller))?)(?![\p{L}\p{M}])|(?:ब्रांड को )?(?:वापस|वापिस|रिटर्न|रद्द|कैंसिल|कैंसल)(?: (?:कर(?:ो|ें|िए|ना)?|भेज(?:ो|ें|िए|ना)?|ले|दो|दें|दीजिए|दीजिये|देना|जाओ|जाइए|जाना|ब्रांड|को|ही)(?![\p{L}\p{M}]))*|(?:ரிட்டர்ன்|கேன்சல்|(?<![\u0B80-\u0BFF])ரத்து)(?: (?:பண்|செய்)\S*)?|திருப்பி (?:அனுப்பு?|எடு)\S*/giu,
  prepaid:
    /\b(?:online|upi|gpay|g pay|phonepe|paytm)(?: (?:payment|pay|hi|ku|la|me|mein|se|kar\w*|kr\w*|do|dunga|dungi|deta|deti|hu|hoon|dijiye|pann?\w*|panr\w*|maa?t+h?\w*))*\b|\b(?:payment )?link (?:bhej\w*|send|share)(?: (?:do|dijiye|dena))?\b|\b(?:badal|change|switch) (?:do|dijiye|kar\w*|kr\w*)(?: do)?\b|\bpay(?:ment)? (?:kar|kr)\w*(?: (?:deta|deti|dunga|dungi))?(?: (?:hu|hoon))?\b|\bmaa?th?(?:idunga|unga|idalaam|iko+nga|iru?nga)\b|(?<=^[^\p{L}]*(?:yes|yeah|ha+n?|haa?n ji|ji haa?n|हाँ|हां|हा|जी हाँ|ஆமா|ஆமாம்|aama)[\s,.!]+)(?:bhej ?(?:o|do|dijiye|dena)|send(?: it)?|भेज ?(?:ो|िए|िये|ें| ?(?:दो|दीजिए|देना))|அனுப்புங்க|anuppunga)(?=[^\p{L}\p{M}]*$)|\blink anup+unga\b|\bkattidu?ren\b|(?:मैं )?ऑनलाइन(?: (?:पेमेंट|ही|में|कर|से|दो|दूँगा|दूंगा|दूँगी|दूंगी|दीजिए))*|बदल (?:दो|दीजिए)(?: ऑनलाइन में)?|लिंक भेज (?:दो|दीजिए)|ஆன்லைன்\S*(?: (?:பேமெண்ட்|பண்\S*|மாத்\S*))*|மாத்(?:து|தி)\S*/giu,
  reattempt:
    /\b(?:do it|please arrange|arrange it|schedule it|(?:likh|laga|kar|book kar|note kar) (?:lo|do|dijiye|lijiye))\b|(?:बुकिंग |बुक )?(?:पक्की |पक्का )?कर (?:लो|लीजिए|दो|दीजिए)|लिख लो|भिजवा दीजिए|புக் செஞ்\S*|\b(?:book|bhej|bhejo|anup+[ui]\w*|pann?i?[dr]u\w*|podunga|varalaam|vaa?nga)\b(?: (?:kar|kr|do|dena|it|2|now|fast))*|(?:बुक|यस)(?: कर (?:दो|दीजिए|दें))?|(?:कर दो|कृपया|कह तो दिया|इवनिंग में)|பதிவு செய்\S*|தயவுசெய்து|புக் பண்\S*|அனுப்பு\S*/giu,
  address: /$^/gu,
};
/** Their yes, the same outcome once more in their own words, and why. Every word must fall into one of the three. */
export function agreesInOwnWords(text: string, echoed: Pending): boolean {
  if (
    echoed.action === 'address' ||
    NOT_AN_ANSWER.test(text) ||
    /\d/.test(text) ||
    CONDITIONS.test(text) ||
    (echoed.action === 'rto' && doNotReturn(text))
  )
    return false;
  const s = text.toLowerCase().replace(/\s+/g, ' ').replace(COURTESY, ' ').replace(WHY[echoed.action], ' ');
  const left = s.replace(SAYS_IT[echoed.action], ' ');
  const words = wordsOf(left);
  // "Nahi chahiye" alone says why, and not what we asked.
  return (left !== s || words.some((w) => inList(YES, w))) && words.every((w) => inList(YES, w) || POLITE.has(w) || BUSY.has(w));
}
/** Any of these beside a yes may change, limit, delay, doubt or reverse it. One is enough to ask once more. */
const TROUBLE = new RegExp(
  [
    "[?？\\d%₹]|\\b(?:no|not|\\w+n[o']?t|never|none|nobody|but|if|unless|until|till|when|only|just|instead|except|chang\\w*|earlier|later|first|before|after|wait|hold|stop|think\\w*|ask\\w*|check\\w*|see|let me|maybe|perhaps|again|then|or|why|what|how|which|who|where|else|other|another|different|half|part|free|discount|less|more|extra|refund\\w*|money|exchange\\w*|replace\\w*|address|office|shop|village|old|new|wrong\\w*|by mistake|mistak\\w*|yesterday|last|already|now|today|morning|afternoon|night|week|month|sunday|monday|tuesday|wednesday|thursday|friday|saturday|want(?:ed)?|need|keep|deliver\\w*|resend|re-?send|person|manager|human|agent|call|promis\\w*|think|hope|suppose|guess|whatever|joke|kidding|as if|sarcas\\w*|because|though|although|however|except|while|once|soon as|provided|by|got|will|message|difficult|hard|busy|cash|cod|me|us|my|mine|ordered|tell|take|receive|to|in|at|from|with|without)\\b",
    '\\b(?:na|nahi+n?|nhi|nai|mat|mt|par|pr|lekin|lekn|magar|mgr|agar|agr|warna|varna|tab|tabhi|jab|to|toh|pehle?|phle|baad|bad|phir|fir|firse|dobara|dubara|wapis|soch\\w*|puch\\w*|poo?ch\\w*|dekh\\w*|ruk\\w*|shayad|kyu\\w*|kya|kab|kaise|kitn\\w*|kaun|kahan?|kis\\w*|dus[r]?\\w*|doosr\\w*|aur|ya|galat|badal\\w*|sirf|bas|kal|aaj|parso|abhi|subah|dopahar|raat|chahiye|chaiye|paisa|paise|naya|purana|bhej\\w*|wala|wali|ghar|dukan|gaon|jagah|bata\\w*|kab|bola tha|tha|thi|the|kaha|mushkil|aa+dh[aei]|cash|nakad|mujhe|mere|mera|meri|hum\\w*|bol\\w*|le aa\\w*|la|lu+ng\\w*|lun)\\b',
    '(?<![\\p{L}\\p{M}])(?:न|ना|नहीं|नही|मत|पर|लेकिन|मगर|अगर|वरना|तब|तभी|जब|तो|पहले|बाद|फिर|दोबारा|दुबारा|सोच\\S*|पूछ\\S*|देख\\S*|रुक\\S*|शायद|क्यों|क्यूं|क्या|कब|कैसे|कितन\\S*|कौन|कहाँ|कहां|किस\\S*|दूसर\\S*|और|या|गलत|ग़लत|बदल\\S*|सिर्फ़?|बस|कल|आज|परसों|अभी|सुबह|दोपहर|रात|चाहिए|पैस\\S*|नया|नए|पुरान\\S*|भेज\\S*|वाल\\S*|घर|दुकान|गाँव|गांव|जगह|बता\\S*|था|थी|थे|कहा|में|से|मुश्किल|आध\\S*|कैश|नकद|मुझे|मेर\\S*|हम\\S*|बोल\\S*|ला|ले आ\\S*|लूं\\S*|लूँ\\S*)(?![\\p{L}\\p{M}])',
    'கேஷ்|கஷ்டம்|பாதி|எனக்கு|இல்ல|வேண்டா|வேணா|வேண்டு|வேணு|ஆனா|பிறகு|அப்புறம்|முன்|முதல்|யோசி|கேட்|பார்|இரு|நாளை|இன்னைக்கு|இன்று|காலை|மதிய|இரவு|ராத்திரி|திரும்ப|மறுபடி|வேற|வேறு|மட்டும்|எப்ப|எப்போ|ஏன்|என்ன|எவ்வளவு|எத்தனை|யார்|எங்க|பணம்|காசு|புது|பழைய|மாத்|மாற்|தப்பு|ாதீ|அல்லது|ன்னா(?![\\p{L}\\p{M}])|னா(?![\\p{L}\\p{M}])|ல்(?![\\p{L}\\p{M}])|க்கு(?![\\p{L}\\p{M}])|\\b(?:illa\\w*|ve?nd\\w*|venu\\w*|venam|aana+|aanal|apr[ou]m|appuram|piragu|mudhal\\w*|munna\\w*|yosi\\w*|kett?u\\w*|pa+r\\w*|iru\\w*|na+lai\\w*|innaiku|inniku|ka+la\\w*|madhi\\w*|thirumba|marupadi|vera|vere|mattum|eppo\\w*|yen|enna\\w*|evlo\\w*|evvalavu|yaaru?|enga|panam|kaasu|pudhu|pazhaya|maa?th\\w*|thappu\\w*|\\w+a+dh?ee?nga|\\w+n+a|\\w+ku|\\w+la)\\b',
  ].join('|'),
  'iu',
);
/** "I ordered by mistake", "galti se order ho gaya tha", "too late now", "mood badal gaya": why it goes back. */
const WHY_BACK =
  /\b(?:i )?ordered (?:it )?by mistake\b|\b(?:order )?galti se (?:order )?(?:ho|kar|kr) (?:gaya|gya|diya)(?: th?a)?\b|\bi am not (?:taking|going to take) it\b|\b(?:ab )?kaam ka (?:nahi+n?|nhi)(?: (?:raha|hai|h))?\b|\b(?:ab )?bahut late ho gaya\b|\bmood badal gaya\b|\b(?:naan )?vaanga maaten\b|\ben[na]*k?ku thevai(?: ?illa\w*)\b|गलती से (?:ऑर्डर )?(?:हो|कर) (?:गया|दिया)(?: था)?|(?:अब )?काम का (?:नहीं|नही)(?: (?:रहा|है))?|தப்பா ஆர்டர் பண்ணி\S*/giu;

/**
 * They name the outcome we read back once more, and one or two words in it are new to us: "yes, make it online please".
 * Safe because of what is NOT there: nothing on the long list of words that could change it. A second reader of the message
 * (rules.ts) must also have found this same outcome and no other in it.
 */
export function namesItAgain(text: string, echoed: Pending, sameDayAndSlot = false): boolean {
  if (echoed.action === 'address' || (echoed.action === 'rto' && doNotReturn(text)) || NOT_AN_ANSWER.test(text)) return false;
  const s = text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(NO_PROBLEM, ' ok ')
    .replace(COURTESY, ' ')
    .replace(WHY[echoed.action], ' ')
    .replace(echoed.action === 'rto' ? WHY_BACK : /$^/g, ' ');
  const left = s
    .replace(SAYS_IT[echoed.action], ' ')
    .replace(/\bto (?:me|them|prepaid|online)\b|\bfor me\b|प्रीपेड|यूपीआई से (?:दे दूंगा|दे दूँगा)?|யுபிஐ ல|ஆன்லைன்\S*/giu, ' ');
  if (TROUBLE.test(left)) return false;
  const words = wordsOf(left);
  // It must be named: "yes, send it" after a return may mean the parcel, and "yes, talk to me" is no booking. The day and the slot name a visit.
  const firm = left !== s || (echoed.action === 'reattempt' && sameDayAndSlot);
  const unread = words.filter((w) => !(inList(YES, w) || POLITE.has(w) || BUSY.has(w))).length;
  return firm && unread <= 2;
}
const BUSY = list('jldi fast baby baba ek baar in kitni times how many already told u ne');
const CONDITIONS =
  /\b(?:if|unless|until|only|when|but|agar|tab|tabhi|jab|lekin|magar|par|pehle|first|then|later|baad|kal|aaj|parso)\b|अगर|तभी|जब|लेकिन|मगर|पहले|बाद|आज|कल|ன்னா(?![\p{L}\p{M}])|னா(?![\p{L}\p{M}])|ஆனா|பிறகு|அப்புறம்/iu;

export function startsWithYes(text: string): boolean {
  return inList(YES, wordsOf(text)[0] ?? '') || inList(YES, wordsOf(withoutCourtesy(text))[0] ?? ''); // "sir yes", "arre haan"
}
export function startsWithNo(text: string): boolean {
  return inList(NO, wordsOf(withoutCourtesy(text).replace(/^\W*(?:ji|bilkul|जी|बिल्कुल|बिलकुल)[\s,]+/iu, ''))[0] ?? ''); // "ji nahi", "bilkul nahi"
}
