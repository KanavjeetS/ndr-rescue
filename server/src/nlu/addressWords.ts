// The word lists address.ts works with, in English, Hinglish, Hindi and Tamil. The reading itself is in address.ts.
const list = (s: string) => new Set(s.trim().split(/\s+/));

/** Parts of an address: kinds of building, street, area and village. */
const PLACE = list(`
  flat flt house h.no h.no. hno door plot shop room rm block blk wing tower floor flr building bldg apartment apartments apt apts appartment society soc chs quarters qtr
  nagar colony street st road rd lane marg path cross sector sec phase stage gali galli mohalla muhalla chawl kholi gala quarter pg hostel hostal
  residency heights enclave vihar villa villas bhavan bhawan niwas nivas sadan complex plaza market bazar bazaar layout extension extn estate
  village gaon gram post tehsil taluk taluka district dist jila zila ward khand puram theru teru salai veedhi nilayam illam kothi haveli
  makan makaan dukan dukaan township park garden gardens chowk pally halli peth wadi wada tola number no no. nr godown factory office
  मकान फ्लैट फ़्लैट प्लॉट दुकान रूम कमरा ब्लॉक विंग टावर मंजिल मंज़िल फ्लोर बिल्डिंग अपार्टमेंट सोसाइटी सोसायटी नगर कॉलोनी स्ट्रीट रोड मार्ग गली सेक्टर फेज फेज़
  मोहल्ला मुहल्ला चाल खोली गाला क्वार्टर पीजी हॉस्टल रेजिडेंसी हाइट्स एन्क्लेव एनक्लेव विहार भवन निवास सदन कॉम्प्लेक्स मार्केट बाजार बाज़ार लेआउट एक्सटेंशन
  गांव गाँव ग्राम पोस्ट तहसील जिला ज़िला वार्ड खंड रास्ता पुरम कंपाउंड नंबर नं संख्या
  வீட்டு கதவு பிளாட் ஃபிளாட் மனை கடை ரூம் அறை பிளாக் டவர் மாடி தளம் பில்டிங் கட்டிடம் அபார்ட்மெண்ட் அபார்ட்மெண்ட்ஸ் நகர் காலனி தெரு நடுத்தெரு வீதி சாலை ரோடு
  சந்து குறுக்கு என்கிளேவ் லேஅவுட் கிராமம் தாலுகா வட்டம் மாவட்டம் ஹாஸ்டல் விடுதி எண் நம்பர்`);

/** Words of somebody talking. No house line begins or ends with them. */
const TALK = list(`
  as add usse isse rakhna rakho रखना रखो நம்ம acha accha achha अच्छा रहने लगा लगी लगे தம்பி சீக்கிரம் seekiram mean means about knows badal badalna badlo hurry haan han haa हाँ हां ஆம் ஆமா missing thappa முடியுமா
  i'm i'll i've im ive we we're we've we'll you you're your my his their he she they him them us it it's its this that thats that's these those which who whose
  is are am was were be been would will can could should shall must have has had does did don't dont didn't didnt doesn't isn't isnt not never nobody
  just so because since if when while till until from to for with at on and or but then than there there's here again also only already actually maybe instead
  please pls plz kindly send sending deliver delivered delivery come comes coming came call calling bring give go going gone note use write put update change make say said says tell
  ask see get what why how where before after anymore every everybody everyone anyone nobody any very reach reached leave left keep want wants need needs help shifted shifting move moved moving live lives living stay stays staying stayed missed miss drop
  correct wrong right address addr adress addrs sorry thanks thank thankyou hello hi hey hii heyy morning evening madam mam maam bro dude guys yaar
  courier parcel package today tomorrow yesterday ok okay yes yeah yep oh oops arre arey yaa
  mera meri mere hamara hamari hamare hum maine mujhe mujhko ye yeh wo woh wahi wahin yahi yahin yahan wahan uska uski uske unka aap aapka aapke aapko tum
  hai hain he hu hun hoon ho hoga hogi tha thi raha rahi rahe rehta rehti rehte rahta rahti rahte padta padti gaya gayi gaye liya kiya kiye diya bhej bhejo bhejna bhejiye bhejen bheje bhejdo
  dijiye dijiyega dena lena lijiye likho likhiye likhna likhu likhun likha likh likhdo karo karna karke kariye kijiye aana aao aaiye aajao jana jao nahi nahin nhi pata galat sahi thik theek
  abhi aur toh fir koi kya kyu kyun kaise kitni kitna kitne batau batao bataya batata bhaiya bhaiyya janab ji namaste namaskar namaskaar isliye lekin magar
  phone fone prakar miya saamaan jaldi dhanyavaad dhanyavad shukriya barabar barobar usme jisme
  naan enga engal inga ange veedu veetla veettukku iruku irukku iruken dhan dhaan thaan kudunga anuppunga anupunga vaanga sollunga maathanum maathiten maathitom seri aama illa illana
  मेरा मेरी मेरे हमारा हमारी हमारे हम मैं मैंने मुझे ये यह वो वह वही वहीं यही यहीं यहाँ यहां वहाँ वहां उसका उसकी उसके उसी इसी आप आपका आपकी आपके तुम उसमें
  है हैं हूँ हूं हो होगा था थी थे रहा रही रहे रहता रहती रहते पड़ता पड़ती गया गई गयी गए गये लिया ली किया किए दिया भेज भेजो भेजना भेजिए भेजिये भेजें भेजता भेजती भेजदो
  दीजिए दीजिये दीजिएगा देना लेना लीजिए लीजिये लिखो लिखिए लिखिये लिखें लिखना लिखा लिख करो करना करें करके करिए कीजिए कर आना आओ आइए आए आया आकर जाना जाओ मत नहीं नही पता एड्रेस अड्रेस ऐड्रेस गलत ग़लत सही ठीक
  अभी अब और तो फिर भी कोई क्या क्यों कैसे कितनी कितना बताओ भैया यार जी जनाब नमस्ते नमस्कार हेलो हैलो सॉरी कृपया प्लीज प्लीज़ इसलिए लेकिन मगर दीदी सर मैडम
  फोन फ़ोन प्रकार नोट कॉल पार्सल डिलीवरी डिलिवरी ऑर्डर सामान झूठ जल्दी धन्यवाद शुक्रिया श्रीमान बदल बदला अगली वाला
  என் என்னோட என்னுடைய எனது எங்க எங்கள் எங்களோட நான் நாங்க நாங்கள் நீங்க நீங்கள் உங்க உங்கள் இது இதுதான் அது அதான் இந்த அந்த இங்க இங்கே இங்கேயே அங்க அங்கே அங்கேயே இப்போ இப்ப இனிமே
  வீட்டுக்கு வீட்ல வீட்டுல வீட்டில் முகவரி விலாசம் அட்ரஸ் சரியான சரி தப்பு தவறு இருக்கு இருக்கிறது உள்ளது வணக்கம் நன்றி ஐயா சார் மேடம் ஹலோ மன்னிக்கவும் சாரி தயவு தயவுசெய்து செய்து
  வந்து வந்தா போன் ஃபோன் பார்சல் ஆர்டர் டெலிவரி இல்ல இல்லை ஆனா ஆனால் அப்புறம் மற்றும் தான் தாங்க இருந்து`);

/** Talk that may also open a name: "Naya Bazaar", "Good Shepherd Road", "Beta 2". It goes only when more talk stands next to it. */
const TALK_OR_NAME = list(`
  pudhu pudhiya area ஏரியா a an and i u ur our fine the her in of no-one now one new old place home good dear uncle aunty sir boss man boy guy take time order same order shift full complete
  bhai apna apni apne ghar naya nayi purana purani purane pehle poora pura beta didi seth saab sab saara kar do lo de ho baar hi bhi main mai na en nan than sari wala wali kal daal dal
  भाई घर नया नयी नई पुराना पुरानी पुराने पहले पूरा पूरी बेटा बेटी सेठ साहब सब दूसरा दूसरी दो लो बार ही ना न
  அண்ணா வீடு புது புதிய பழைய முழு கால்`);
/** What may stand after the last word of an address: "Sector 5 me", "MG Road pe bhej do". */
const PARTICLE = list('bhi भी hi ही pe par pr mein me ko ke ka ki se tak में पर पे को के का की से तक ல ல்');

/** "அனுப்புங்க", "சொல்றேன்", "மாறிட்டோம்", "anuppunga": endings that only Tamil verbs have. */
const TAMIL_VERB = /(?:ங்க|ங்களேன்|றேன்|றோம்|ட்டேன்|ட்டோம்|க்கேன்|ந்தேன்|றது|றதில்ல|ச்சு|விட்டோம்|விட்டேன்|ங்கள்|வும்|ில்லை|ில்ல|லைங்க)$|(?:dunga|nunga|konga|dheenga)$|^(?:anupp?u|pottu|vittu|kudu|sollu|pann[iu]|vaang|maath)\w*$/;

/** A piece with one of these is about a person, a call or the shop's hours. */
const NOTE = list(`name naam நாம father mother husband wife pita father's receive receives pick puchh puch pooch puchna call calls phone fone knock security guard watchman ask
  open opens closed closes timing timings contact mobile whatsapp alternate lift reception colour color rang number's
  नाम पिता माता पति पूछ पूछना पूछिए पूछकर फोन फ़ोन कॉल रंग घंटी गार्ड பெயர் பேரு பேர் போன் ஃபோன் கால் கேளுங்க செக்யூரிட்டி`);

/** "IT Park", "US Club". */
const SHORT_NAME = /^(?:IT|US|HE)$/;

const bare = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}#]+|[^\p{L}\p{M}\p{N}]+$/gu, '');

export const isPlaceWord = (w: string): boolean => PLACE.has(bare(w));
export const isTalkWord = (w: string): boolean => !SHORT_NAME.test(w) && (TALK.has(bare(w)) || TAMIL_VERB.test(bare(w))) && !PLACE.has(bare(w));
export const isTalkOrName = (w: string): boolean => TALK_OR_NAME.has(bare(w));
export const isParticle = (w: string): boolean => PARTICLE.has(bare(w));
export const isNoteWord = (w: string): boolean => NOTE.has(bare(w));

// ---- landmarks ------------------------------------------------------------------------------------

export const LANDMARK_WORD = '(?:land\\s?marks?|लैंड\\s?मार्क|लैण्डमार्क|पहचान|pehcha+n|निशानी|nisha+ni|லேண்ட்\\s?மார்க்|அடையாளம்)';

/** The landmark follows: "near SBI ATM". */
export const BEFORE_NAME =
  '(?:near\\s*to|near\\s*by|near|nr\\.?|close\\s+to|next\\s+to|adjacent\\s+to|adj\\.?\\s+to|besides?|opposite(?:\\s+to)?|opp\\.?(?:\\s+to)?|behind|in\\s*front\\s+of|across(?:\\s+from)?|just\\s+after|just\\s+before|(?:(?:a|\\d+|one|two|five|ten|few|couple\\s+of)\\s+)?(?:mins?|minutes?|steps?|metres?|meters?|doors?)(?:\\s+walk)?(?:\\s+away)?\\s+from|निकट|नियर)';

const LATIN = 'pa+s+|na[zj]d(?:ee|i)k|kar(?:ee|i)b|ba+gal|ba+[zj]u|sa+mne|pe*i?ch+h?e|a+ge|ne+che|niche';
const HINDI = 'पास|नज़दीक|नजदीक|करीब|क़रीब|बगल|बाजू|बाज़ू|सामने|पीछे|आगे|नीचे|निकट';
const TAMIL = 'பக்கம்|pakkam|அருகில்|அருகே|அருகாமையில்|பக்கத்தில்|பக்கத்துல|பக்கத்திலேயே|கிட்ட|கிட்டே|எதிரில்|எதிரே|எதிர்ல|எதிர்புறம்|பின்னால்|பின்புறம்|பின்னாடி|முன்னால்|முன்னாடி|தாண்டி|கீழே|pakk?ath[iu]la?|kitta|arugil|arugey|edh?ir(?:la|il|e)|ethir(?:la|il|e)|pinna+di|munna+di|tha+ndi';
export const NEXT_TO = `(?:${LATIN}|${HINDI}|${TAMIL})`;
/** The landmark stands before it: "SBI ATM ke paas", "मंदिर के ठीक सामने", "கோவில் எதிரில்", "Tunday Kababi se do dukaan aage". */
export const AFTER_NAME = `(?:(?:ke|k|के)\\s+(?:(?:theek|thik|bilkul|just|thoda|थोड़ा|ठीक|बिल्कुल|बिलकुल|एकदम)\\s+)?(?:${LATIN}|${HINDI}|ba+har|बाहर)|(?:se|से)\\s+(?:\\S+\\s+){0,3}(?:aage|pehle|andar|sat[ai]|lag[ai]|min|minute|आगे|पहले|अंदर|सट[ाी]|लग[ाी]|मिनट)|${TAMIL})`;
/** It opens the sentence and the landmark follows: "saamne sarkari school hai", "पास में पेट्रोल पंप है", "பக்கத்துல கனரா வங்கி". */
export const POINTS_AT = `(?:(?:ghar|घर)\\s+(?:ke|k|के)\\s+)?(?:(?:theek|ठीक)\\s+)?(?:${LATIN}|${HINDI}|${TAMIL})(?:\\s+(?:me|mein|mai|hi|में|ही))*`;
/** The landmark stands before it, without a "ke": "Decathlon paas me hai", "डिस्ट्रिक्ट सेंटर नज़दीक है". */
export const IS_CLOSE = `(?:${LATIN}|${HINDI})(?:\\s+(?:me|mein|hi|में|ही))*\\s+(?:hai|h|है)`;
