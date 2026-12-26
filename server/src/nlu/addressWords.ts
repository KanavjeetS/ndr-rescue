// The word lists address.ts works with, in English, Hinglish, Hindi and Tamil. The reading itself is in address.ts.
const list = (s: string) => new Set(s.trim().split(/\s+/));

/** Parts of an address: kinds of building, street, area and village. */
const PLACE = list(`
  flat flt house h.no h.no. hno door plot shop room rm block blk wing tower towers floor flr manzil building bldg apartment apartments apt apts appartment society soc chs quarters qtr
  nagar colony street st road rd lane marg path cross sector sec phase stage gali galli mohalla muhalla chawl kholi gala quarter pg hostel hostal
  residency heights enclave vihar villa villas bhavan bhawan niwas nivas sadan complex plaza market bazar bazaar layout extension extn estate
  village gaon gram gramam kiramam post tehsil taluk taluka district dist jila zila ward khand puram theru teru salai veedhi nilayam illam kothi haveli
  makan makaan dukan dukaan township park garden gardens chowk pally halli peth wadi wada tola bypass number no no. nr godown factory office
  मकान हाउस हाऊस फ्लैट फ़्लैट प्लॉट प्लाट पेठ बायपास दुकान रूम कमरा ब्लॉक विंग टावर मंजिल मंज़िल फ्लोर बिल्डिंग अपार्टमेंट सोसाइटी सोसायटी नगर कॉलोनी स्ट्रीट रोड मार्ग गली सेक्टर फेज फेज़
  मोहल्ला मुहल्ला चाल खोली गाला क्वार्टर पीजी हॉस्टल रेजिडेंसी हाइट्स एन्क्लेव एनक्लेव विहार भवन निवास सदन कॉम्प्लेक्स मार्केट बाजार बाज़ार लेआउट एक्सटेंशन
  गांव गाँव ग्राम पोस्ट तहसील जिला ज़िला वार्ड खंड रास्ता पुरम कंपाउंड नंबर नं संख्या
  வீட்டு கதவு பிளாட் ஃபிளாட் மனை கடை ரூம் அறை பிளாக் டவர் மாடி தளம் பில்டிங் கட்டிடம் அபார்ட்மெண்ட் அபார்ட்மெண்ட்ஸ் நகர் காலனி தெரு நடுத்தெரு வீதி சாலை ரோடு
  சந்து குறுக்கு என்கிளேவ் லேஅவுட் கிராமம் தாலுகா வட்டம் மாவட்டம் ஹாஸ்டல் விடுதி எண் நம்பர்`);

/** Words of somebody talking. No house line begins or ends with them. */
const TALK = list(`
  as think guess probably shayad शायद add usse isse rakhna rakho रखना रखो நம்ம acha accha achha asli असली अच्छा रहने लगा लगी लगे தம்பி சீக்கிரம் seekiram mean means about knows badal badalna badalni badalwana badalwani badlo badlna karwana chahta chahti chahte hurry haan han haa हाँ हां ஆம் ஆமா missing thappa முடியுமா
  i'm i'll i've im ive we we're we've we'll you you're your my his their he she they him them us it it's its this that thats that's these those which who whose
  is are am was were be been would will can could should shall must have has had does did don't dont didn't didnt doesn't isn't isnt not never nobody
  just so because since if when while till until from to for with at on and or but then than there there's here again also only already actually maybe instead
  please pls plz kindly send sending deliver delivered delivery come comes coming came call calling bring give go going gone note use write put update change make say said says tell
  ask see get what why how where before after anymore every everybody everyone anyone nobody any very reach reached leave left keep want wants need needs help shifted shifting move moved moving live lives living stay stays staying stayed missed miss drop
  correct wrong right actual vacated address addr adress addrs sorry thanks thank thankyou hello hi hey hii heyy madam mam maam bro dude guys yaar
  courier parcel package today tomorrow yesterday ok okay yes yeah yep oh oops arre arey yaa
  mera meri mere hamara hamari hamare hum maine mujhe mujhko ye yeh wo woh wahi wahin yahi yahin yahan wahan vo uska uski uske unka aap aapka aapke aapko tum
  hai hain he hu hun hoon ho hoga hogi tha thi raha rahi rahe rehta rehti rehte rahta rahti rahte padta padti gaya gayi gaye liya kiya kiye diya bhej bhejo bhejna bhejiye bhejen bheje bhejdo
  dijiye dijiyega dena lena lijiye likho likhiye likhna likhu likhun likha likh likhdo karo karna karke kariye kijiye aana aao aaiye aajao jana jao nahi nahin nhi pata galat sahi thik theek
  abhi aur toh fir koi kuch kya kyu kyun kaise kitni kitna kitne batau batao bataya batata bhaiya bhaiyya janab ji namaste namaskar namaskaar isliye lekin magar
  log phone fone prakar miya saamaan jaldi dhanyavaad dhanyavad shukriya barabar barobar usme jisme
  naan enga engal inga ange veedu veetla veettukku iruku irukku iruken dhan dhaan thaan kudunga anuppunga anupunga vaanga sollunga maathanum mathanum maatanum maathiten maathitom seri aama illa illana
  मेरा मेरी मेरे हमारा हमारी हमारे हम मैं मैंने मुझे ये यह वो वह वही वहीं यही यहीं यहाँ यहां वहाँ वहां उसका उसकी उसके उसी इसी आप आपका आपकी आपके तुम उसमें
  है हैं हूँ हूं हो होगा था थी थे रहा रही रहे रहता रहती रहते पड़ता पड़ती गया गई गयी गए गये लिया ली किया किए दिया भेज भेजो भेजना भेजिए भेजिये भेजें भेजता भेजती भेजदो
  दीजिए दीजिये दीजिएगा देना लेना लीजिए लीजिये लिखो लिखिए लिखिये लिखें लिखना लिखा लिख करो करना करें करके करिए कीजिए कर आना आओ आइए आए आया आकर जाना जाओ मत नहीं नही पता एड्रेस अड्रेस ऐड्रेस गलत ग़लत सही ठीक
  अभी अब और तो फिर भी जोड़ जोड़ो कोई क्या क्यों कैसे कितनी कितना बताओ भैया यार जी जनाब नमस्ते नमस्कार हेलो हैलो सॉरी कृपया प्लीज प्लीज़ इसलिए लेकिन मगर दीदी सर मैडम
  बदलना बदलनी बदलवाना बदलवानी करवाना चाहता चाहती चाहते कुछ
  लोग फोन फ़ोन प्रकार नोट कॉल पार्सल डिलीवरी डिलिवरी ऑर्डर सामान झूठ जल्दी धन्यवाद शुक्रिया श्रीमान बदल बदला अगली वाला
  என் என்னோட என்னுடைய எனது எங்க எங்கள் எங்களோட நான் நாங்க நாங்கள் நீங்க நீங்கள் உங்க உங்கள் இது இதுதான் அது அதான் இந்த அந்த இங்க இங்கே இங்கேயே அங்க அங்கே அங்கேயே இப்போ இப்ப இனிமே
  வீட்டுக்கு வீட்ல வீட்டுல வீட்டில் முகவரி விலாசம் அட்ரஸ் சரியான சரியானது சரி தப்பு தவறு இருக்கு இருக்கிறது உள்ளது வணக்கம் நன்றி ஐயா சார் மேடம் ஹலோ மன்னிக்கவும் சாரி தயவு தயவுசெய்து செய்து
  வந்து வந்தா போன் ஃபோன் பார்சல் ஆர்டர் டெலிவரி இல்ல இல்லை ஆனா ஆனால் அப்புறம் மற்றும் தான் தாங்க இருந்து மாற்ற மாத்த வேண்டும்
  भेजूँ भेजूं लिखूँ लिखूं bheju bhejun closest nearest matlab मतलब rakh रख lo लो locked daytime chalo चलो zarurat zaroorat jarurat zaroori ज़रूरत जरूरत hona chahiye chaiye karlo krlo kardo krdo होना चाहिए mine god हे கடவுளே yo heya hmm hm idk btw dunno wdym theres remove delete hata hatao baithta baithti बैठता बैठती हटा हटाओ sry srry wait waiting typing omg lol told typed sirf sirph rahega rahegi lega legi milega milegi rha rhi bola bolo bol boliye kaha suno suniye ruko rukiye mattum sonnen sonnene
  सिर्फ सिर्फ़ रहेगा रहेगी रहेंगे लेगा लेगी मिलेगा मिलेगी कहा बोला बोली बोलो बोल सुनो सुनिए रुको रुकिए अरे மட்டும் சொன்னேன் சொன்னேனே அதுக்கு இதுக்கு`);

/** Talk that may also open a name: "Naya Bazaar", "Good Shepherd Road", "Beta 2". It goes only when more talk stands next to it. */
const TALK_OR_NAME = list(`
  morning evening pudhu pudhiya area ஏரியா a an and i u ur our fine the her in of no-one now one new old place home good dear uncle aunty sir boss man boy guy take time order same order shift full complete h bas बस
  bhai apna apni apne ghar naya nayi purana purani purane pehle poora pura beta didi seth saab sab saara kar do lo de ho baar hi bhi main mai na en nan than sari wala wali kal daal dal final haha hehe type word let
  भाई घर नया नयी नई पुराना पुरानी पुराने पहले पूरा पूरी बेटा बेटी सेठ साहब सब दूसरा दूसरी दो लो ले बार ही ना न फाइनल
  அண்ணா வீடு புது புதிய பழைய முழு கால்`);
/** What may stand after the last word of an address: "Sector 5 me", "MG Road pe bhej do". */
const PARTICLE = list('bhi भी hi ही pe par pr mein me ko ke ka ki se tak में पर पे को के का की से तक ல ல்');

/** "அனுப்புங்க", "சொல்றேன்", "மாறிட்டோம்", "மாத்தணும்", "anuppunga": endings that only Tamil verbs have. */
const TAMIL_VERB =
  /(?:ங்க|(?<!ம)ங்களா|ங்களேன்|றேன்|றோம்|ட்டேன்|ட்டோம்|க்கேன்|ந்தேன்|றது|றதில்ல|ச்சு|விட்டோம்|விட்டேன்|ங்கள்|வும்|ணும்|(?<!^த)ில்லை|(?<!^த)ில்ல|லைங்க)$|(?:dunga|nunga|konga|dheenga|duven|ruven|ppen|kkiren)$|^tharen$|^(?:anupp?u|pottu|vittu|kudu|sollu|pann[iu]|vaang|maath)\w*$/;

/** A piece with one of these is about a person, a call or the shop's hours. */
const NOTE =
  list(`name naam நாம father mother husband wife pita father's receive receives pick puchh puch pooch puchna call calls phone fone knock security guard watchman ask
  open opens closed closes timing timings contact mobile whatsapp alternate lift reception colour color rang number's check
  नाम पिता माता पति पूछ पूछना पूछिए पूछकर फोन फ़ोन कॉल रंग घंटी गार्ड चेक பெயர் பேரு பேர் போன் ஃபோன் கால் கேளுங்க செக்யூரிட்டி`);

/** "Mere bhai ko", "friend kitta", "guard ke paas": who takes the parcel, and no place. */
const PEOPLE =
  list(`brother bro bhai bhaiya friend friends dost sister behen son daughter wife husband mom mum mummy dad papa mother father amma appa anna akka thambi uncle aunty
  neighbour neighbor neighbours padosi watchman guard security maid servant chowkidar भाई भैया दोस्त बहन बेटा बेटी पत्नी पति मम्मी पापा माँ मां पिता पड़ोसी गार्ड चौकीदार
  அம்மா அப்பா அண்ணா அண்ணன் அக்கா தம்பி தங்கச்சி நண்பன் பிரண்ட் ஃப்ரெண்ட் மனைவி கணவர் வாட்ச்மேன்`);

/** "IT Park", "US Club". */
const SHORT_NAME = /^(?:IT|US|HE)$/;

const bare = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}#]+|[^\p{L}\p{M}\p{N}]+$/gu, '');

export const isPlaceWord = (w: string): boolean => PLACE.has(bare(w));
export const isTalkWord = (w: string): boolean => !SHORT_NAME.test(w) && (TALK.has(bare(w)) || TAMIL_VERB.test(bare(w))) && !PLACE.has(bare(w));
export const isTalkOrName = (w: string): boolean => TALK_OR_NAME.has(bare(w));
export const isParticle = (w: string): boolean => PARTICLE.has(bare(w));
export const isNoteWord = (w: string): boolean => NOTE.has(bare(w));
export const isPeople = (w: string): boolean => PEOPLE.has(bare(w));

const NEXT_DOOR = '(?:neighbou?r|padosi|pados|पड़ोसी|पड़ोस|பக்கத்து\\s+வீட|pakk?athu\\s+veed)[\\p{L}\\p{M}]*';
const SOMEBODY =
  '(?:aunt(?:y|ie)|uncle|lady|guy|family|friend|sister|brother|(?:mrs?|ms|miss)\\.?\\s+[\\p{L}\\p{M}]+|आंटी|अंकल|ஆன்ட்டி|அங்கிள்)[\\p{L}\\p{M}]*';
const THEIR_DOOR =
  '(?:(?:flat|house|makaa?n|door|room|plot|no|number|फ्लैट|मकान|घर|नंबर|நம்பர்|எண்)\\.?\\s*){0,3}(?<![\\p{L}\\p{M}])\\S?-?\\d[^\\s.,;]*(?:\\s+(?:wal[aei]|वाल[ाेी]|ko|को|ஆம்|நம்பர்))*';
/**
 * "Give it to my neighbour Suresh, flat 302", "the lady in 14B", "301 वाली आंटी": where to hand it over, and not where the customer
 * lives. A pincode after a neighbour makes it an address after all: "send it to my neighbour, flat 5, MG Road 411001".
 */
const NEIGHBOUR = new RegExp(
  [
    `(?<![\\p{L}\\p{M}])${NEXT_DOOR}[\\s,]+(?:[\\p{L}\\p{M}]+[\\s,]+){0,2}?${THEIR_DOOR}(?!.*(?<!\\d)\\d{6}(?!\\d))`,
    `(?<![\\p{L}\\p{M}])(?:${NEXT_DOOR}|${SOMEBODY})\\s+(?:[\\p{L}\\p{M}]+\\s+)?(?:in|at|of|from)\\s+${THEIR_DOOR}(?![^.!?।]*(?<!\\d)\\d{6}(?!\\d))`,
    '(?<![\\p{L}\\p{M}\\d])[\\p{L}]?-?\\d[^\\s.,;]*(?:\\s+(?:floor|मंज़िल|मंजिल|number|नंबर))?\\s+(?:wal[aei]|वाल[ाेी])\\s+(?:ko|ne|se|ke\\s+pa+s|aunt\\p{L}*|uncle|bhai\\p{L}*|log|को|ने|से|के\\s+पास|आंटी|अंकल|भाई|भैया|लोग)(?![\\p{L}\\p{M}])',
  ].join('|'),
  'giu',
);
/** "Send it to my friend in Flat 8, Rose Court, Pune 411001": a whole address, and the friend is no part of it. */
const PERSON_AT = new RegExp(`(?<![\\p{L}\\p{M}])(?:${NEXT_DOOR}|${SOMEBODY})\\s+(?:in|at|of)\\s+(?=${THEIR_DOOR})`, 'giu');
export const withoutNeighbour = (s: string): string => s.replace(NEIGHBOUR, ' ; ').replace(PERSON_AT, ' ; ');

const MONTH =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|जनवरी|फ़?रवरी|फरवरी|मार्च|अप्रैल|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर|ஜனவரி|பிப்ரவரி|மார்ச்|ஏப்ரல்|ஜூன்|ஜூலை|ஆகஸ்ட்|செப்டம்பர்|அக்டோபர்|நவம்பர்|டிசம்பர்';
const STREET_NAME = '(?:road|rd|marg|street|nagar|chowk|colony|path|kalyan|seva|मार्ग|रोड|चौक|कल्याण|सेवा)';
/** "5 jan", "31st night", "5 tarikh", "ஜனவரி 4", "7 manikku": a day or an hour, and no house number. But "15 August Marg" is a street. */
export const DATE = [
  `(?<!\\d)\\d{1,2}(?:st|nd|rd|th)?\\s*(?:${MONTH})(?![\\p{L}\\p{M}]|\\s+${STREET_NAME})`,
  `(?<![\\p{L}\\p{M}])(?:${MONTH})\\.?\\s*\\d{1,2}(?:st|nd|rd|th)?(?!\\d)`,
  '(?<!\\d)\\d{1,2}(?:st|nd|rd|th)\\s+(?:night|morning|evening|afternoon|ko|tak|se|ke)\\b',
  '(?<!\\d)\\d{1,2}\\s*(?:ta+re?i?e?kh|तारीख|(?:ஆம்\\s*|ம்\\s*)?தேதி|manikk?u)',
  '(?<![\\d/-])\\d{1,2}\\s*(?:ko|को|k?ku|tak|तक|க்கு)(?![\\p{L}\\p{M}])(?:\\s*(?:me+la?|mele|ap+u?ra?m|mun+[ae]\\p{L}*|மேல\\S*|அப்புறம்|முன்\\S*|பிறகு)(?![\\p{L}\\p{M}]))?', // "30 को", "31 ku", "5 ku mela"
  '\\bon\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?(?=\\s*(?:[.,;!?]|$|(?:and|but|so|because|also|morning|evening|afternoon)\\b))',
  // "11 से 5 के बीच", "10 to 4": when they are at home. "Shop 3 to 5" is a door.
  '(?<!(?:flat|no|number|shop|plot|room|house|sector|phase|gali|gala|floor|गली|सेक्टर|मकान|प्लॉट|दुकान|எண்|நம்பர்)\\.?\\s*)(?<![\\d/-])\\d{1,2}(?:[.:]\\d\\d)?\\s*(?:to|till|se|से)\\s*\\d{1,2}(?:[.:]\\d\\d)?(?![\\d/-])(?:\\s*(?:am|pm|baje|bje|बजे))?(?:\\s*(?:ke\\s+be?i?ch|के\\s+बीच))?',
].join('|');

/** A kind of place, and no name for one. */
export const isGeneric = (w: string): boolean =>
  /^(?:pg|hostel|quarters?|building|village|gaon|city|town|society|colony|hotel|office|गांव|गाँव|शहर)$/i.test(w);

// ---- the parts of a house line ------------------------------------------------------------------------

/** What a number in a house line counts. The words of one row name the same part. A number with none of them is the house number. */
const UNITS = [
  'plot प्लॉट प्लाट மனை',
  'floor flr manzil manjil mala मंज़िल मंजिल माला फ्लोर மாடி தளம்',
  'tower टावर டவர்',
  'wing विंग',
  'block blk ब्लॉक பிளாக்',
  'building bldg बिल्डिंग பில்டிங்',
  'sector sec सेक्टर',
  'phase फेज फेज़',
  'stage part',
  'pocket पॉकेट',
  'gali galli gully lane street st गली தெரு வீதி சந்து theru',
  'cross क्रॉस குறுக்கு',
  'main',
  'road rd marg रोड मार्ग சாலை ரோடு',
  'feet ft फीट फुट',
  'scheme स्कीम',
  'ward वार्ड',
].map(list);
export const HOUSE_NUMBER = -1;
export const unitOf = (w: string): number => UNITS.findIndex((row) => row.has(bare(w)));
/** "Village Rampur", "गांव रामपुर पोस्ट बिशनपुर": here the name comes behind the word, and a house has no number. */
export const VILLAGE = /^(?:village|vill|gaon|gram|gramam|kiramam|गांव|गाँव|ग्राम|கிராமம்)(?=\s|$)/iu;
/** Words for the door and for "number": they name nothing without the number behind them. */
const DOOR_WORD = list(
  'flat flt house h h.no hno door room rm shop unit no no. number makan makaan ghar dukan dukaan kamra row veetu veettu मकान घर हाउस हाऊस एच फ्लैट फ़्लैट रूम कमरा दुकान नंबर नं வீட்டு கதவு பிளாட் ஃபிளாட் ரூம் கடை எண் நம்பர்',
);
export const isDoorWord = (w: string): boolean => DOOR_WORD.has(bare(w));
/** "Second floor" and "2nd floor" are one floor. */
export const ORDINALS: Record<string, string> = {
  first: '1',
  second: '2',
  third: '3',
  fourth: '4',
  fifth: '5',
  pehli: '1',
  pehla: '1',
  dusri: '2',
  doosri: '2',
  teesri: '3',
  tisri: '3',
  पहली: '1',
  पहला: '1',
  दूसरी: '2',
  दूसरा: '2',
  तीसरी: '3',
  तीसरा: '3',
  முதல்: '1',
  இரண்டாம்: '2',
  மூன்றாம்: '3',
};

/** A street or an area: with one of these a house line says where the house stands. */
const WHERE = list(`
  street st road rd lane marg path cross main sector sec gali galli mohalla muhalla nagar colony vihar puram layout enclave extension extn phase stage chawl salai theru veedhi peth pally village gaon market bazar bazaar bypass
  स्ट्रीट रोड मार्ग गली सेक्टर मोहल्ला मुहल्ला पेठ बायपास नगर कॉलोनी विहार पुरम लेआउट एन्क्लेव एनक्लेव एक्सटेंशन फेज फेज़ चाल गांव गाँव ग्राम बाजार बाज़ार खंड பேட்டை நகர் காலனி தெரு நடுத்தெரு வீதி சாலை ரோடு சந்து கிராமம் புரம்`);
export const isWhereWord = (w: string): boolean => WHERE.has(bare(w));

// ---- landmarks ------------------------------------------------------------------------------------

export const LANDMARK_WORD = '(?:land\\s?marks?|लैंड\\s?मार्क|लैण्डमार्क|पहचान|pehcha+n|निशानी|nisha+ni|லேண்ட்\\s?மார்க்|அடையாளம்)';

const NONE =
  '(?:nahi+n?|nhi|nai|none|nothing|nil|illa\\w*|k[ei]daiyathu|नहीं|नही|இல்ல\\S*|இல்லீ\\S*|கிடையாது)(?![\\p{L}\\p{M}]|\\s+(?:pata|malum|maloom|yaad|पता|मालूम|याद))(?:\\s+(?:hai|h|है)(?![\\p{L}\\p{M}]))?';
const ANY = '(?:koi|kuch|edh?uvum|ethuvum|edhum|onnum|कोई|कुछ|எதுவும்|ஒண்ணும்|ஒன்னும்|ஒன்றும்)';
const FILLER = `(?:${ANY}|bhi|hi|to|toh|aisa|waisa|khaa?s|bada|famous|special|yaha\\w*|waha\\w*|me|mein|pe|hai|h|is|there|here|inga|nu|jagah|जगह|place|இடம்|भी|ही|तो|ऐसा|वैसा|खास|ख़ास|बड़ा|यहाँ|यहां|वहाँ|वहां|में|पर|है|இங்க\\S*|னு|பெரிய|பெரிசா)`;
const NEARBY = '(?:(?:aas\\s?-?)?pa+s+|nazdeek|pakk?ath[iu]la?|(?:आस\\s?-?)?पास|नज़दीक|नजदीक|பக்கத்துல|பக்கத்தில்|அருகில்|கிட்ட)';
/** "There is no landmark", "koi khaas landmark nahi hai", "आस-पास कुछ नहीं है", "லேண்ட்மார்க் எதுவும் இல்ல". */
export const NO_LANDMARK = new RegExp(
  [
    `(?<![\\p{L}\\p{M}])(?:there(?:'s| is| are)?\\s+|we\\s+|i\\s+)?(?:no|not any|without|(?:don'?t|do not) have|have no|(?:is|are)n'?t)\\s+(?:(?:a|any|as|such|proper|particular|specific|real|big|famous|known|major|nearby|good|clear)\\s+){0,3}${LANDMARK_WORD}(?!\\s+(?:is|should|hai)\\s+(?!there|available|here|near))(?:\\s+(?:here|nearby|near(?:\\s+(?:by|us|me|here|my house))?|as such|to give|available|there))*`,
    `(?:${NEARBY}\\s+)?(?:${FILLER}\\s+){0,4}${LANDMARK_WORD}(?:\\s+(?:${FILLER}|${NEARBY})){0,4}\\s*(?:[:=–-]\\s*|\\s)(?:${NONE}|n\\.?a\\.?(?![\\p{L}\\p{M}]))`,
    `(?<![\\p{L}\\p{M}])(?:remove|delete|drop|skip|ignore|leave)\\s+(?:out\\s+)?(?:the\\s+|that\\s+)?${LANDMARK_WORD}(?:\\s+out)?`,
    `(?<![\\p{L}\\p{M}])${LANDMARK_WORD}\\s+(?:hata|nikal|rehne|chh?od|हटा|निकाल|रहने|छोड़|வேண்டாம்|வேணாம்|vendam|venam)(?![\\p{L}\\p{M}])(?:\\s+(?:do|dijiye|dena|दो|दीजिए|देना))?`,
    `\\bnothing\\s+(?:\\w+\\s+){0,2}(?:near|nearby|around|close by)\\b(?:\\s+(?:here|us|me|it|by|my house|the house))?`,
    `${NEARBY}(?:\\s+${FILLER}){0,2}\\s+${ANY}(?:\\s+${FILLER}){0,2}\\s+${NONE}`,
    `${ANY}(?:\\s+${FILLER}){0,2}\\s+${NONE}\\s+${NEARBY}(?:\\s+${FILLER}){0,2}`,
  ].join('|'),
  'iu',
);
/** The whole answer to "which landmark?": "none", "nahi hai", "kuch nahi", "எதுவும் இல்லை". Every word must be one of these. */
const NOTHING =
  list(`no nope none nothing nil na not any really as such special famous specific there is isn isnt t here nearby sorry sir ji bhai yaar
  nahi nahin nahii nhi nai hai h koi kuch bhi aisa waisa khaas khas to toh paas me mein illa illai illainga illenga edhuvum ethuvum edhum onnum inga
  नहीं नही है कोई कुछ भी ऐसा वैसा खास ख़ास तो जी पास में இல்ல இல்லை இல்லைங்க இல்லங்க இல்லீங்க எதுவும் ஒண்ணும் ஒன்னும் ஒன்றும் இங்க கிடையாது`);
const NO_WORD = /^(?:no|nope|none|nothing|nil|na|not|isnt|isn|nahi+n?|nhi|nai|illa\w*|नहीं|नही|இல்ல\S*|இல்லீ\S*|கிடையாது)$/iu;
export const saysNothing = (words: string[]): boolean =>
  words.length > 0 && words.every((w) => NOTHING.has(bare(w))) && words.some((w) => NO_WORD.test(bare(w)));
/** "Rest all same", "baaki sab sahi hai", "மத்ததெல்லாம் சரி": about the parts they do not name. */
export const REST_SAME =
  /\b(?:and\s+)?same\s+(?:street|road|area|building|society|locality|lane|colony)\b(?!\s+as)|(?<![\p{L}\p{M}])(?:(?:the\s+)?(?:rest|remaining|everything\s+else|other\s+(?:things?|details)|baa?ki)(?:\s+(?:is|are|all|sab|details?|address|everything|of|it|the|kuch|bhi|to|toh))*\s+(?:same|fine|ok|okay|correct|right|sahi|theek|thik|wahi|wohi|vahi)|(?:all|sab|everything)\s+(?:is\s+|kuch\s+|else\s+)?same|(?:बाकी|बाक़ी)(?:\s+(?:सब|कुछ|पता|तो|भी))*\s+(?:सही|ठीक|वही|सेम)|(?:மத்த|மற்ற|மீதி)\S*(?:\s+எல்லாம்)?\s+(?:சரி|அதே|கரெக்ட்)\S*)(?:\s+(?:hai|h|है|hi|ही|தான்))*(?![\p{L}\p{M}])/iu;

/** "That was my old address", said of the one we read back. */
export const OLD_ADDRESS =
  /\b(?:that|this|it)(?:'?s| is| was) (?:my |our |the |an )?(?:old|previous|earlier) (?:address|house|flat|place|home)\b(?! is)|\b(?:ye|yeh|wo|woh|vo) (?:to |toh )?(?:mera |hamara )?(?:purana|purani) (?:address|pata|ghar)\b|(?:ये|यह|वो|वह) (?:तो )?(?:मेरा |हमारा )?पुराना (?:पता|एड्रेस|अड्रेस|घर)|(?:இது|அது) (?:என் |எங்க )?பழைய (?:முகவரி|அட்ரஸ்|வீடு)/iu;
const OTHER_PLACE =
  "(?:office|workplace|work|shop|dukaa?n|hostel|clinic|factory|(?:other|another|different|new|second)\\s+(?:address|place|location|house|flat)|(?:friend|cousin|brother|sister|parent|mother|father|uncle|aunt)(?:'?s|s'?)?\\s+(?:house|home|place|address|flat|office))";
const NOT_AT_HOME = '(?:(?!ghar|घर|h[ou]|rah|reh|हू|रह|வீட்|இருக்|இருந்|போயிடு|போய்டு|irun[dt]h)[^\\s,.;।]+\\s+){0,3}';
/** "Can you deliver to my office instead", "office ke address pe bhej do", "ऑफिस के पते पर भेज दो", "ஆபீஸுக்கு அனுப்புங்க": not to the address on the order. */
export const ELSEWHERE = new RegExp(
  [
    `\\b(?:deliver|send|bring|ship|drop|redirect|divert|change|give)\\w*\\s+(?:(?:it|this|that|delivery|the|my|parcel|order|package|address|off)\\s+){0,3}(?:to|at|in)\\s+(?:(?:my|our|the|a|an|this|some)\\s+){0,2}${OTHER_PLACE}\\b`,
    '\\boffice\\b.{0,40}\\b(?:(?:send|bring|deliver)(?:\\s+it)?\\s+(?:there|here)|(?:waha?n?|wahi+n?|yaha?n?|udhar|idhar)\\s+(?:hi\\s+|pe\\s+|par\\s+)?(?:bhej|deliver|la\\b|le\\b|de\\b))',
    `\\b(?:office|dukaa?n|shop|hostel|clinic|factory|(?:dusr[aei]|doosr[aei]|nay[aei]|naye|alag|kisi\\s+(?:aur|dusre))\\s+(?:address|pat[ae]|jagah))\\s+(?:(?:ke|ka|wal[aei]|waal[aei])\\s+)?(?:(?:address|adress|pat[ae])\\s+)?(?:pe|par|pr|mein|me)\\s+${NOT_AT_HOME}(?:bhej|bhijwa|deliver|send|dena|de\\s?d|la\\s?d|le\\s?aa?|mang|pahu[nc]ch?a|chahiye)`,
    `(?:ऑफ़िस|ऑफिस|आफिस|दफ़्तर|दफ्तर|दुकान|हॉस्टल|(?:दूसरे|दूसरी|नए|नये|अलग|किसी और)\\s+(?:पते|एड्रेस|जगह))\\s+(?:(?:के|वाले)\\s+)?(?:(?:पते|एड्रेस|अड्रेस)\\s+)?(?:पर|पे|में)\\s+${NOT_AT_HOME}(?:भेज|भिजवा|डिलीवर|डिलिवर|दे दो|दे दीजिए|देना|ला दो|ले आ|मँगवा|मंगवा|पहुँचा|पहुंचा|चाहिए)`,
    `(?:(?:ஆபீஸ|ஆபிஸ|ஆஃபீஸ|அலுவலக)\\S*|கடைக்கு|கடையில|ஹாஸ்டலு?க்கு|வேற|வேறு|\\boffice(?:\\s?k?ku|\\s?la)?)\\s+(?:(?:அட்ரஸ்|முகவரி|விலாச|address)\\S*\\s+(?:ku\\s+)?)?${NOT_AT_HOME}(?:அனுப்ப|அனுப்பு|கொண்டு|டெலிவரி|குடு|கொடு|தர|வாங்க|anupp?|kondu|kudu)`,
    '\\b(?:office|dukaa?n|hostel|factory)\\s+(?:bhej|bhijwa)\\w*', // "office bhej do"
    // "At my sister's": her house, not "my sister is at home".
    `\\b(?:behen|bahan|behan|didi|bhai|bhaiya|mummy|maa|papa|dost|friend|sister|brother|chacha|mama|maasi|bua|sasural|padosi)\\s+(?:ke|k)\\s+(?:ghar|address|yaha+n?|flat)\\s+(?:(?:pe|par|pr|mein|me)\\s+)?${NOT_AT_HOME}(?:bhej|bhijwa|deliver|send|dena|de\\s?(?:d|sak|skt)|la\\s?d|le\\s?aa?|pahu[nc]ch?a)`,
    `(?:बहन|दीदी|भाई|भैया|मम्मी|माँ|मां|पापा|दोस्त|चाचा|मामा|मौसी|बुआ|सिस्टर|ससुराल)\\s+के\\s+(?:घर|पते|यहाँ|यहां|फ्लैट)\\s+(?:(?:पर|पे|में)\\s+)?${NOT_AT_HOME}(?:भेज|भिजवा|डिलीवर|दे (?:दो|सक|दीजिए)|देना|ला दो|ले आ|पहुँचा|पहुंचा)`,
    `(?:(?:அக்கா|தங்கச்சி|தங்கை|அண்ணன்|அண்ணா|தம்பி|அம்மா|அப்பா|ஃப்ரெண்ட்|ஃபிரண்ட்|நண்பர்|மாமா|அத்தை|சொந்தக்காரர்|அவங்க)\\S*\\s+(?:வீட்|அட்ரஸ்|முகவரி)\\S*|\\b(?:akka|thangachi|thangai|anna|annan|thambi|amma|appa|friend|mama|avanga)\\w*\\s+(?:veetla|veetuku\\w*|veettu\\w*|veetukku|address(?:\\s?k?ku|\\s?la)?))\\s+${NOT_AT_HOME}(?:அனுப்ப|குடு|கொடு|கொண்டு|தர|டெலிவரி|anupp?|kondu|kudu|kodu|tha(?:ra|nga))`,
  ].join('|'),
  'iu',
);

/** A place everybody finds: "60 Feet Road chauraha" answers "which landmark?", though it has a number and a road in it. */
export const MEETING_WORD =
  /(?:chow?k|chaura\w*|circle|signal|crossing|junction|gate|station|stand|stop|mandir|temple|masjid|church|school|college|hospital|bank|atm|pump|park|market|mall|चौक|चौराहा|मंदिर|मस्जिद|स्कूल|कॉलेज|अस्पताल|बैंक|गेट|स्टेशन|स्टैंड|पार्क|मॉल|metro|मेट्रो|கோவில்|கோயில்|பள்ளி|நிலையம்|சிக்னல்|ஸ்டேஷன்|மெட்ரோ|பூங்கா)[\u0B80-\u0BFF]*/iu;
export const MEETING_POINT = new RegExp(`${MEETING_WORD.source}[^\\p{L}\\p{M}\\p{N}]*$`, 'iu');
/** After "landmark - Kendriya Vidyalaya," a "Mother Dairy" is one more of them, and "Kothrud" is the area. */
export const SHOP_NAME =
  /\s(?:dairy|hotel|bakery|sweets|medicals?|stores?|mart|cinema|theatre|dhaba|cafe|pharmacy|clinic|डेयरी|होटल|बेकरी|स्वीट्स|मेडिकल|स्टोर|सिनेमा|ढाबा|ஹோட்டல்|பேக்கரி|மெடிக்கல்|ஸ்டோர்|தியேட்டர்)$/iu;

/** What people name to be found by, and what is hardly ever the name of a street or an area. */
export const FINDABLE =
  '(?:mandir|temple|masjid|mosque|church|gurudwara|hospital|school|college|bank|atm|petrol\\s+pump|(?:railway|metro|bus|police)\\s+(?:station|stand|stop)|मंदिर|मस्जिद|गुरुद्वारा|अस्पताल|हॉस्पिटल|स्कूल|कॉलेज|बैंक|एटीएम|पेट्रोल\\s+पंप|(?:रेलवे|मेट्रो|बस)\\s+(?:स्टेशन|स्टैंड|स्टॉप)|கோவில்|கோயில்|பள்ளி|மருத்துவமனை|வங்கி|(?:பேருந்து|ரயில்|பஸ்|மெட்ரோ)\\s+(?:நிலையம்|ஸ்டாண்ட்|ஸ்டேஷன்))';

/** A kind of place one can see from the road, with or without a name of its own: "medical store", "peepal ka ped". */
export const LOOKED_FOR = new RegExp(
  `${MEETING_WORD.source}|${FINDABLE}|${SHOP_NAME.source.slice(2, -1)}|(?<![\\p{L}\\p{M}])(?:shops?|supermarket|tree|ped|dukaa?n|kirana|tank|tower|theatre|office|garage|workshop|parlou?r|salon|gym|statue|lake|flyover|bridge|dispensary|chemist|पेड़|पेड़|दुकान|टंकी|टावर|दफ़्तर|ऑफिस|केमिस्ट|பள்ளி|கடை|மரம்|வங்கி|மருத்துவமனை|பெட்ரோல் பங்க்|ஹோட்டல்)(?![\\p{L}\\p{M}])`,
  'iu',
);

/** The landmark follows: "near SBI ATM". */
export const BEFORE_NAME =
  '(?:near\\s*to|near\\s*by|near|nr\\.?|close\\s+to|next\\s+to|adjacent\\s+to|adj\\.?\\s+to|besides?|opposite(?:\\s+to)?|opp\\.?(?:\\s+to)?|behind|in\\s*front\\s+of|across(?:\\s+from)?|just\\s+after|just\\s+before|(?:(?:a|\\d+|one|two|five|ten|few|couple\\s+of)\\s+)?(?:mins?|minutes?|steps?|metres?|meters?|doors?)(?:\\s+walk)?(?:\\s+away)?\\s+from|na[zj]d(?:ee|i)k|निकट|नियर|नज़दीक|नजदीक)';

const LATIN = 'pa+s+|na[zj]d(?:ee|i)k|kar(?:ee|i)b|ba+gal|ba+[zj]u|sa+mne|pe*i?ch+h?e|a+ge|ne+che|niche';
const HINDI = 'पास|नज़दीक|नजदीक|करीब|क़रीब|बगल|बाजू|बाज़ू|सामने|पीछे|आगे|नीचे|निकट';
const TAMIL =
  '(?:பக்கம்|pakkam|அருகில்|அருகே|அருகாமையில்|பக்கத்தில்|பக்கத்துல|பக்கத்திலேயே|கிட்ட|கிட்டே|எதிரில்|எதிரில|எதிருல|எதிரே|எதிர்ல|எதிர்புறம்|பின்னால்|பின்னால|பின்புறம்|பின்னாடி|முன்னால்|முன்னாடி|தாண்டி|கீழே|pakk?ath[iu]la?|kitta|arugil|arugey|edh?ir(?:la|il|e)|ethir(?:la|il|e)|pinna+di|munna+di|tha+ndi)(?:ங்க)?';
export const NEXT_TO = `(?:${LATIN}|${HINDI}|${TAMIL})`;
export const POINT_WORD = NEXT_TO;
/** The landmark stands before it: "SBI ATM ke paas", "मंदिर के ठीक सामने", "கோவில் எதிரில்", "Tunday Kababi se do dukaan aage". */
export const AFTER_NAME = `(?:(?:ke|k|के)\\s+(?:(?:theek|thik|bilkul|just|thoda|थोड़ा|ठीक|बिल्कुल|बिलकुल|एकदम)\\s+)?(?:${LATIN}|${HINDI}|ba+har|बाहर)|(?:se|से)\\s+(?:\\S+\\s+){0,3}(?:aage|pehle|andar|sat[ai]|lag[ai]|min|minute|आगे|पहले|अंदर|सट[ाी]|लग[ाी]|मिनट)|${TAMIL})`;
/** It opens the sentence and the landmark follows: "saamne sarkari school hai", "पास में पेट्रोल पंप है", "பக்கத்துல கனரா வங்கி". */
export const POINTS_AT = `(?:(?:ghar|घर)\\s+(?:ke|k|के)\\s+)?(?:(?:theek|ठीक)\\s+)?(?:${LATIN}|${HINDI}|${TAMIL})(?:\\s+(?:me|mein|mai|hi|में|ही))*`;
/** The landmark stands before it, without a "ke": "Decathlon paas me hai", "डिस्ट्रिक्ट सेंटर नज़दीक है". */
export const IS_CLOSE = `(?:${LATIN}|${HINDI})(?:\\s+(?:me|mein|hi|में|ही))*\\s+(?:hai|h|है)`;

// ---- cities ---------------------------------------------------------------------------------------

/**
 * The big cities: the pincodes that begin like this are theirs | the name we write | in Hindi | in Tamil | other spellings.
 * Only what is certain stands here: with any other pincode the city on the order stays, and the desk looks. Gaya has no Hindi
 * spelling to be found by, because that word is also "went".
 */
const CITIES = `
110|Delhi|दिल्ली|டெல்லி|new delhi,dilli,नई दिल्ली,தில்லி,புது டெல்லி
1220|Gurugram|गुरुग्राम|குருகிராம்|gurgaon,गुड़गांव,गुड़गाँव,गुरुग्राम
1210|Faridabad|फ़रीदाबाद|ஃபரிதாபாத்|फरीदाबाद
2010|Ghaziabad|ग़ाज़ियाबाद|காசியாபாத்|gaziabad,गाजियाबाद,गाज़ियाबाद
2013|Noida|नोएडा|நொய்டா|greater noida
16000,16001,16002,16003,16004|Chandigarh|चंडीगढ़|சண்டிகர்|चंडीगढ
1410|Ludhiana|लुधियाना|லூதியானா|
1430|Amritsar|अमृतसर|அமிர்தசரஸ்|
302|Jaipur|जयपुर|ஜெய்ப்பூர்|
3420|Jodhpur|जोधपुर|ஜோத்பூர்|
3240|Kota|कोटा|கோட்டா|
3050|Ajmer|अजमेर|அஜ்மீர்|
380|Ahmedabad|अहमदाबाद|அகமதாபாத்|amdavad,ahmadabad
395|Surat|सूरत|சூரத்|
3900|Vadodara|वडोदरा|வதோதரா|baroda,बड़ौदा
3600|Rajkot|राजकोट|ராஜ்கோட்|
4000,4001|Mumbai|मुंबई|மும்பை|bombay,बंबई,मुम्बई,பம்பாய்
4006|Thane|ठाणे|தானே|
4007|Navi Mumbai|नवी मुंबई|நவி மும்பை|
411|Pune|पुणे|புனே|poona,पूना,பூனா
4220|Nashik|नासिक|நாசிக்|nasik,नाशिक
440|Nagpur|नागपुर|நாக்பூர்|
452|Indore|इंदौर|இந்தூர்|indor,इन्दौर
462|Bhopal|भोपाल|போபால்|
4740|Gwalior|ग्वालियर|குவாலியர்|
4920|Raipur|रायपुर|ராய்ப்பூர்|
500|Hyderabad|हैदराबाद|ஹைதராபாத்|hyd,secunderabad,सिकंदराबाद,ஐதராபாத்,செகந்திராபாத்
530|Visakhapatnam|विशाखापट्टनम|விசாகப்பட்டினம்|vizag
5200|Vijayawada|विजयवाड़ा|விஜயவாடா|
560|Bengaluru|बेंगलुरु|பெங்களூரு|bangalore,banglore,bengalore,bangaluru,बैंगलोर,बेंगलूर,बंगलौर,பெங்களூர்
5700|Mysuru|मैसूर|மைசூரு|mysore,மைசூர்
5750|Mangaluru|मंगलुरु|மங்களூரு|mangalore,மங்களூர்
600|Chennai|चेन्नई|சென்னை|madras,मद्रास
6410|Coimbatore|कोयंबटूर|கோயம்புத்தூர்|kovai,cbe,கோவை
6250|Madurai|मदुरै|மதுரை|
6200|Tiruchirappalli|तिरुचिरापल्ली|திருச்சிராப்பள்ளி|trichy,tiruchi,त्रिची,திருச்சி
6360|Salem|सेलम|சேலம்|
6270|Tirunelveli|तिरुनेलवेली|திருநெல்வேலி|nellai,நெல்லை
6320|Vellore|वेल्लोर|வேலூர்|
682|Kochi|कोच्चि|கொச்சி|cochin,ernakulam
6950|Thiruvananthapuram|तिरुवनंतपुरम|திருவனந்தபுரம்|trivandrum
700|Kolkata|कोलकाता|கொல்கத்தா|calcutta,कलकत्ता
7510|Bhubaneswar|भुवनेश्वर|புவனேஸ்வர்|
7810|Guwahati|गुवाहाटी|குவஹாத்தி|
8000|Patna|पटना|பாட்னா|
8230|Gaya|गया|கயா|
8340|Ranchi|रांची|ராஞ்சி|राँची
8310|Jamshedpur|जमशेदपुर|ஜாம்ஷெட்பூர்|
226|Lucknow|लखनऊ|லக்னோ|लखनउ
2080|Kanpur|कानपुर|கான்பூர்|
2820|Agra|आगरा|ஆக்ரா|
2210|Varanasi|वाराणसी|வாரணாசி|banaras,benares,बनारस
2110|Prayagraj|प्रयागराज|பிரயாக்ராஜ்|allahabad,इलाहाबाद
2500|Meerut|मेरठ|மீரட்|
2480|Dehradun|देहरादून|டேராடூன்|`
  .normalize('NFC')
  .trim()
  .split('\n')
  .map((row) => {
    const [pins, en, hi, ta, more] = row.split('|');
    return {
      pins: pins.split(','),
      en,
      hi,
      ta,
      names: [en.toLowerCase(), hi, ta, ...more.split(',')].filter((n) => n && n !== 'गया' && n !== 'gaya'),
    };
  });
export type City = (typeof CITIES)[number];
export const cityOf = (pincode = ''): City | undefined => CITIES.find((c) => c.pins.some((p) => pincode.startsWith(p)));

/** Longest first, or "Navi Mumbai" would be found as "Mumbai". Tamil adds its endings to the name: "மதுரையில". */
export const CITY_NAME = `(?:${CITIES.flatMap((c) => c.names)
  .sort((a, b) => b.length - a.length)
  .join('|')})[\\u0B80-\\u0BFF]*`;
const byName = (name: string) =>
  CITIES.find((c) => c.names.includes(name.toLowerCase())) ??
  CITIES.find((c) => name.startsWith(c.ta) || c.names.some((n) => /[\u0B80-\u0BFF]/.test(n) && name.startsWith(n)));
/** The city a house line ends with: "Laxmi Nagar Delhi", "MG Road, Pune, Maharashtra". Not the one in "Delhi Road" or "Hotel Madras". */
export function cityNamed(line = ''): City | undefined {
  return [...line.matchAll(new RegExp(`(?<![\\p{L}\\p{M}])(${CITY_NAME})(?=[\\s.।]*(?:[,\\d-]|$))`, 'giu'))].map((m) => byName(m[1])).pop();
}
/** Is the pincode in the city of the order? Of a pincode outside our table only the region is known: its first digit. */
export function inCity(pincode: string, city: string, orderPin = ''): boolean {
  const here = cityOf(pincode);
  const there = byName(city.trim());
  return here ? here === there || city.trim().toLowerCase() === here.en.toLowerCase() : pincode[0] === (there?.pins[0] ?? orderPin)[0];
}
