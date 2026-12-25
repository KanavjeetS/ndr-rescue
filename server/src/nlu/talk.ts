// Everyday talk that asks for nothing we can write to the TMS: a greeting, a thank-you, a question about the order, a complaint.
// The agent answers it from the shipment and then asks its own question again. Without this file it answered "hi" with
// "Sorry, I did not understand that" and closed the chat on "is this a scam?".
//
// Talk is looked for last. It never stands in for a request, a no or a STOP: rules.ts takes the phrase out of the message
// (`withoutTalk`) and reads what is left before it answers.
//
// Every pattern is a whole phrase. A single word is not enough: "exchange" is also a landmark ("Telephone Exchange"), "status"
// a hotel and "track" a railway line. The text is lower case. \b works for Latin letters only, so Hindi and Tamil phrases are
// matched as they stand. One line per language: English, Hindi and Tamil in Latin letters, Hindi, Tamil.
import type { Topic } from '../types.ts';

const any = (...parts: (RegExp | string)[]) => new RegExp(parts.map((p) => (typeof p === 'string' ? p : p.source)).join('|'), 'iu');
/** The words stand alone in the message: "status?", but not "Status Hotel". */
const alone = (words: string) => String.raw`^[^\p{L}\p{N}]*(?:${words})[^\p{L}\p{N}]*$`;
/** The text with every match of the pattern taken out. */
export const strip = (re: RegExp, s: string): string => s.replace(new RegExp(re.source, 'giu'), ' ');

/** "I will tell you by evening", "kal batata hu": about telling, not about the delivery. It is taken out before a day or a slot is read. */
const WHEN = String.raw`(?:later|soon|in (?:a|an|some|few) (?:while|time|minutes?|mins?|hours?)|in the (?:evening|morning|afternoon)|by (?:the )?(?:evening|tonight|tomorrow|morning|afternoon|eod)|after (?:some|a) ?time|(?:tomorrow|tonight)(?: (?:morning|afternoon|evening|night))?)`;
const TELL = any(
  String.raw`\b(?:(?:will|i'll|i will|shall|let me|lemme) (?:tell|text|message|msg|reply|respond|inform|let you know|get back|confirm|check and tell)(?: to)?(?: you| u)?(?: back)?|(?:tell|text|message|msg|inform|let) (?:you|u)(?: know)?) ${WHEN}\b`,
  /\b(?:kal|parso|aaj|shaam|sham|subah|raat|dopahar|ba+d|thodi der)(?: (?:subah|shaam|sham|raat|dopahar))?(?: ko| tak| me| mein| mai)? (?:soch ?(?:ke|kar) )?b(?:a)?ta\w*(?: hu| hoon| hun)?\b|\b(?:naalaiku|naalaikku|saayangaalam|maalai|kaalai|apram|apuram|apparam|appuram)(?: ?la)? sol\w+\b/,
  /(?:कल|परसों|आज|शाम|सुबह|रात|दोपहर|बाद)(?: को| तक| में)? (?:सोच ?कर )?बता\S*(?: हूँ| हूं)?/,
  /(?:நாளைக்கு|நாளை|சாயங்காலம்|மாலை|காலை|அப்புறம்|அப்பறம்|பிறகு) சொல்\S+/,
);
export const TELL_LATER = new RegExp(TELL.source, 'giu');

/** The apology itself. What is left decides: "sorry, no" is a no, "sorry, I was not at home" explains. */
const SORRY = /\b(?:sorry|sry|my bad|maa?f(?:i| kijiye| karna| karo)?|apologi[sz]e|apologies)\b|सॉरी|माफ़? ?(?:कीजिए|करना|करें|करिए)|माफी चाहत\S*|சாரி|மன்னிக்க\S*/;

/** "How do I return it if it does not fit?" asks about the seller's rules. It is no refusal of this parcel. */
export const RETURN_RULES = any(
  /\bhow (?:do|can|to|will|would) (?:i |we |one )?(?:return|exchange)\b|\b(?:can|could|may) (?:i|we) (?:return|exchange)\b.{0,30}\b(?:later|after|if|afterwards)\b|\bis (?:return|exchange) (?:possible|available|allowed)\b|\breturn (?:policy|it later|later if|it if|if it)\b|\bif (?:it|this|the \w+) (?:does ?n[o']?t|doesnt|is not|isn'?t|won'?t|will not) (?:fit|work|suit|match)\b/,
  /\bbaad (?:me|mein) (?:return|wapas|badal)\b|\b(?:return|wapas|exchange)(?: \w+)? (?:kaise|kar sakt[aei]|ho (?:jayega|jaega|sakta))\b|\b(?:return|wapas|exchange) karna ho to\b|\b(?:size|fit|pasand|colou?r|quality)\b[^.?!]{0,40}\b(?:to|toh) (?:return|wapas|exchange|badal)\w*(?: kar\w*)?/,
  /(?:बाद में|कैसे) (?:वापस|रिटर्न|बदल)|(?:पसंद|साइज़?|फिट)[^।.?!]{0,30}तो (?:वापस|रिटर्न|बदल)\S*(?: कर\S*)?/,
  /(?:பிறகு|அப்புறம்) (?:திருப்பி|ரிட்டர்ன்|மாத்த)|(?:பிடிக்கல\S*|சைஸ் சரியில்ல\S*) (?:திருப்பி|ரிட்டர்ன்|மாத்த)\S*/,
);

/** "What time is evening?", "kitne baje aaoge": what a slot means. Such a clause names no slot, and an exact hour is not ours to promise. */
export const WINDOW = any(
  /\b(?:what|which|at what) time\b(?= ?(?:$|[?.!,]|(?:will|would|can|do|does|should|is|are) (?:you|u|he|she|they|it|the (?:delivery|courier|parcel|order|slots?|rider)|delivery|morning|afternoon|evening)\b|(?:is|means?) (?:the )?(?:morning|afternoon|evening)|today|tomorrow|tonight|exactly|slot))|\b(?:exact|specific|fixed) time\b|\bwhat (?:is|are|does) (?:the )?(?:morning|afternoon|evening|slots?|timings?)\b|\b(?:morning|afternoon|evening) means?\b|\btimings?\s*[?？]/,
  /\b(?:subah|dopahar|shaam|sham|morning|afternoon|evening) (?:matlab|kab (?:se|tak)|kitne ba?je)\b|\bkitne ba?je\b(?! (?:hai|h|hain|hue|ho gaye))|\bkis (?:time|samay|waqt)\b|\bkya time\b|\btim(?:e|ing) kya\b|\bethana mani(?:kku)?\b|\benna time\b/,
  /कितने बजे(?! (?:है|हैं|हुए))|किस (?:समय|टाइम|वक्त)|टाइम क्या|(?:सुबह|दोपहर|शाम) (?:मतलब|का समय|कब)/,
  /எத்தனை மணி|எந்த நேரம்|என்ன டைம்|டைம் என்ன|(?:காலை|மதியம்|மாலை)(?:ன்னா| என்றால்)/,
  alone('time|timing'),
);

// The first topic that matches is the answer we give, so the order matters: a doubt about us comes before "who is this?".
const TOPICS: [Topic, RegExp][] = [
  // A doubt, not an insult: "is this a scam?", "fraud to nahi", "OTP nahi dunga".
  ['safe', any(
    /\b(?:is|are|r) (?:this|it|that|you|u)(?: \w+){0,2} (?:a )?(?:scam|spam|fraud|fake|real|genuine|legit|safe)\b|\b(?:looks?|seems?|sounds?|feels?) like (?:a )?(?:scam|fraud|fake)\b|\bi (?:think|feel|guess) (?:this|it) is (?:a )?(?:scam|fraud|fake)\b|\b(?:scam|fraud|fake)\b.*[?？]|[?？].*\b(?:scam|fraud|fake)\b|\b(?:will not|won'?t|not|never)(?: \w+){0,3} otp\b|\botp(?: \w+){0,2} (?:nahi+n?|nhi)(?: \w+)?\b|\botp\b|\bhow (?:do|can|will|would) i (?:know|trust|believe)\b|\b(?:can|should|why should) i trust\b/,
    /\b(?:scam|spam|fraud|fake|genuine|asli|nakli|farzi)\b(?: \w+){0,2} (?:kya|na|to (?:nahi+n?|nhi)|lag(?:ta| raha| rha)|ya (?:asli|nakli|fake))\b|\bkya\b.{0,20}\b(?:scam|fraud|fake|asli|nakli|farzi)\b|\b(?:trust|bharosa|vishwas) kaise\b|\bidhu (?:fraud|fake|scam) ?a+h?\b|\bsafe (?:to )?(?:hai|h|hain|rahega)(?: \w+)? ?(?:kya|na|\?)|\bsafe ?a+h?\?/,
    /(?:फ्रॉड|फर्जी|फ़र्ज़ी|नकली|असली|धोखा).{0,12}(?:क्या|तो नहीं|है ?[?？])|क्या.{0,20}(?:फ्रॉड|फर्जी|फ़र्ज़ी|नकली|असली)|ओटीपी|(?:सुरक्षित|सेफ) (?:तो )?है ?(?:क्या|ना|न)?(?:[?？]|$)|भरोसा (?:कैसे|कर सक)/,
    /(?:மோசடி|போலி|ஏமாத்து|ஏமாற்று).{0,12}(?:யா|ஆ|தானா)|உண்மையா|நம்ப(?:லாமா| முடியுமா)|ஓடிபி|பாதுகாப்பா(?:னதா)?(?:[?？]|$)|சேஃ?பா(?:[?？]|$)/,
  )],
  // "Nobody came", "koi call nahi aaya", "I was at home".
  ['not_attempted', any(
    /\b(?:nobody|no ?one|no ?body|none|courier|delivery (?:boy|guy|man|person|agent)|he|they|you|u)(?: \w+){0,3} (?:never|did ?n[o']?t|didnt|has ?n[o']?t|have ?n[o']?t|not) (?:even )?(?:come|came|call(?:ed)?|ring|rang|visit(?:ed)?|show(?:ed)? up|turn(?:ed)? up)\b|\b(?:nobody|no ?one|no ?body) (?:came|called|visited|rang|turned up|showed up|has come|contacted)\b|\bno (?:call|attempt|delivery)(?: was)? (?:received|came|made|done|attempted)\b|\b(?:did ?n[o']?t|didnt|never) (?:get|got|receive|received) (?:any |a )?(?:call|phone call|missed call)\b|\b(?:fake|false|wrong) (?:attempt|update|remark|status)\b|\bi was (?:at )?(?:my )?home\b/,
    /\b(?:koi|kisi ne|delivery (?:wala|boy|wale)|courier (?:wala|boy)|wo|woh)(?: \w+){0,2} (?:nahi+n?|nhi|nai|ni) (?:aa?y[ae]|kiya|kiye|kari)\b|\b(?:call|phone|fone) (?:bhi |tak )?(?:nahi+n?|nhi|nai|ni) (?:aa?y[aei]|kiya|kiye|kari)\b|\baa?ya hi (?:nahi+n?|nhi)\b|\b(?:galat|jhootha|fake) (?:update|status|remark)\b|\b(?:main?|mein|hum) (?:to |toh )?ghar (?:pe|par) (?:hi )?th[aei]\b|\byaa?rum(?:e)? (?:varala|varla|varale|(?:call|phone) pannala)\b|\bnaan veetla ?(?:dh?an|thaan)? irundh?en\b|\bdelivery (?:boy|man) varala\b/,
    /(?:कोई|किसी ने|डिलीवरी (?:बॉय|वाला)|कूरियर वाला)(?: भी)?(?: \S+){0,2} (?:नहीं|नही) (?:आया|आई|किया|की)|(?:कॉल|फ़ोन|फोन) (?:भी |तक )?(?:नहीं|नही) (?:आया|आई|किया)|आया ही (?:नहीं|नही)|(?:मैं|हम) (?:तो )?घर (?:पर|पे) (?:ही )?(?:था|थी|थे)/,
    /(?:யாரும(?:்|ே)|டெலிவரி பாய்) (?:வரல|வரலை|வரவில்லை|வரவே இல்ல)|யாரும் (?:கால்|போன்|ஃபோன்) (?:பண்ணல|பண்ணலை|செய்யவில்லை)|நான் வீட்ல\s?(?:தான் )?இருந்தேன்/,
  )],
  ['who', any(
    /\bwho(?:'?s| is| are| r)? (?:this|dis|you|u|it|speaking|calling|messaging|texting|there)\b|\bare (?:you|u) a (?:bot|robot|machine|real person|human)\b|\bwho (?:sent|gave)\b|\bwhich (?:company|courier)\b/,
    /\b(?:aap|ap|tum|tu|ye|yeh|yah)(?: log)? k(?:au|o)n\b|\bk(?:au|o)n (?:hai|ho|h|hain|bol|baat|sa courier|si company)\b|\bkahan? se (?:bol|baat|ho|hai)\b|\b(?:kis|k(?:au|o)n ?si) company\b|\bkiska number\b|\byaa?ru? pesura\w*\b|\byaa?ru? (?:neenga|idhu|pesura)\b|\bneenga yaa?ru?\b/,
    /कौन (?:है|हो|हैं|बोल|सी कंपनी)|किस कंपनी|आप कौन|कहाँ से (?:बोल|बात)/,
    /யார(?:்|ு) (?:நீங்க|நீங்கள்|இது|பேசுற|பேசுவது)|(?:நீங்க|நீங்கள்|இது) யார(?:்|ு)/,
    alone('kaun|kon|कौन|யார்|யாரு'),
  )],
  ['order', any(
    /\b(?:which|what|wich) (?:order|parcel|package|item|product)\b|\bwhat(?:'s| is| was) (?:in|inside) (?:it|this|that|the (?:parcel|order|box|package))\b|\bwhat (?:did|have) i order|\bwhat(?:'s| was| is) (?:the |my )?(?:item|order|product)\b|\bwhat is this (?:regarding|about|for)\b/,
    /\b(?:kons[ai]|kaunsa|kaun ?s[ai]|kya) (?:order|parcel|package|item|product|sa+ma+n|cheez|chiz)\b|\b(?:order|parcel|sa+ma+n|is ?me) (?:me |mein )?kya\b|\bkya hai is ?me\b|\b(?:kis site|kahan? se) (?:se )?(?:order|aa?ya)\b|\bkya (?:mang[wv]?a+ya|order kiya) (?:tha|hai|h)\b|\bkis cheez\b|\b(?:enna|endha) (?:order|parcel|porul)\b|\b(?:parcel|order) ?la enna\b/,
    /कौन ?स[ाी] (?:ऑर्डर|पार्सल|सामान)|क्या (?:ऑर्डर|सामान|मंगवाया|मंगाया|पार्सल)|(?:ऑर्डर|पार्सल|इसमें|इस में) (?:में )?क्या/,
    /என்ன (?:ஆர்டர்|பார்சல்|பொருள்)|எந்த (?:ஆர்டர்|பார்சல்)|(?:பார்சல்|ஆர்டர்)(?:ல| உள்ள| உள்ளே) என்ன/,
    alone('இது என்ன'),
  )],
  // "How much" about this order, not "how much is petrol today".
  ['amount', any(
    /\bhow much\b(?= ?(?:$|[?.!,]|is it|is this|is that|was it|(?:do|should|will|must|shall) (?:i|we)\b|i (?:have|need|should|must)|to pay|to give|to keep|money|cash|amount|(?:is|for) (?:the |my )?(?:cod|amount|bill|total|order|parcel|payment|price|cost|balance|due|it|this)))|\bwhat(?:'s| is) (?:the )?(?:amount|price|cost|total|bill|cod)\b/,
    /\b(?:amount|price|total|bill|cod|payment|paisa|paise|pese|rupa?ye|rupees?|kaa?su)(?: \w+)? (?:kitn[aei]|kya hai|how much|evlo|evvalavu|evalo|batao)\b|\bkitn[aei] (?:(?:paisa|paise|pese|rupa?ye|rupya|rupees?|rs|amount|cash)(?! (?:mil|kama))|ka (?:hai|h|pada|hua)|dena|dene|hua|lage(?:ga|nge)|bharna|pay|hai|h)\b|\b(?:evlo|evvalavu|evalavu|evalo)\b(?! (?:neram|naal|naalu|time|dhooram|days?))/,
    /कितन[ाेी] (?:पैस|रुप|पेमेंट|देन|लग|का है|हुआ|है)|(?:अमाउंट|पैसे|रकम|बिल|टोटल) कित/,
    /(?:எவ்வளவு|எவ்ளோ)(?! (?:நாள்|நேரம்|தூரம்))/,
    alone('(?:cod )?amount|price|total|cod|kitn[ae]'),
  )],
  ['window', WINDOW],
  // Where the parcel is and when it comes. "When will it rain" and "where is the nearest ATM" are somebody else's questions.
  ['status', any(
    /\bwhere(?:'?s| is| are| r)? (?:(?:my|the|this) (?:order|parcel|package|item|product|courier|delivery|shipment|stuff)|it|my)\b|\btrack(?:ing)? (?:my|the|this|it|order|parcel|id|number|no|link|details)\b|\b(?:order|parcel|delivery|courier|shipment|current|the) status\b|\bstatus (?:of|update|kya|batao|bata)\b|\bany update\b|\bwhen (?:will|would|can|do|does|is|are) (?:it|you|u|he|they|the|my|i|we)\b(?: \w+){0,3}? (?:come|coming|arriv\w+|reach\w*|deliver\w*|get|receive|bring|be here|dispatch\w*|ship\w*)\b|\bhow (?:long|much time|many days)\b|\b(?:not|have ?n[o']?t|did ?n[o']?t|didnt) (?:yet )?(?:received?|got|get|delivered)\b/,
    /\bka?b (?:tak )?(?:aa?y?eg[ai]|mileg[ai]|aaog[ei]|pahu[nc]+h?eg[ai]|deliver\w*|doge|denge|aane|aa rah[aie]|hog[ai])\b|\b(?:delivery|order|parcel) kab\b|\bkab tak\b|\bkitn[aei] (?:time|din|der|samay)\b|\b(?:parcel|order|sa+ma+n|courier)(?: abhi)? (?:kaha|kahan|kidhar)\b|\b(?:kaha|kahan|kidhar) (?:hai|h|pahu[nc]+ha|tak)\b|\babhi tak (?:nahi+n?|nhi) (?:aa?ya|mila)\b|\b(?:eppo|epo|eppa) (?:varum|varuveenga|kedaikum|kidaikum)\b|\benga iruk+u\b|\binnum varala\b|\b(?:evlo|evvalavu) (?:neram|naal)\b/,
    /कब (?:तक )?(?:आएगा|आयेगा|आएंगे|मिलेगा|आओगे|पहुँचेगा|पहुंचेगा|होगी)|डिलीवरी कब|कब तक|कितन[ाे] (?:समय|दिन|देर|टाइम)|(?:कहाँ|कहां) (?:है|तक|पहुँचा|पहुंचा)|(?:पार्सल|ऑर्डर|सामान) (?:कहाँ|कहां)|अभी तक (?:नहीं|नही) (?:आया|मिला)/,
    /(?:எங்க|எங்கே|எங்கு) (?:இருக்கு|இருக்கிறது|உள்ளது)|பார்சல் எங்க|(?:எப்போ(?:து)?|எப்ப) (?:வரும்|வருவீங்க|கிடைக்கும்|வருது)|எத்தனை நாள்|(?:எவ்வளவு|எவ்ளோ) (?:நாள்|நேரம்)|இன்னும் வரல/,
    alone('track|tracking|status|update|when'),
  )],
  ['product', RETURN_RULES],
  ['product', any(
    /\bopen (?:the |my |this )?(?:box|parcel|package|order|it)\b|\bopen and (?:check|see)\b|\bopen[- ]box\b|\bopen delivery\b|\b(?:check|see|inspect|try)(?: \w+){0,3} (?:first|before (?:paying|payment|i pay|accepting))\b|\bbefore (?:paying|payment|i pay)\b|\b(?:can|could|may|how|want to|will you|do you)\b.{0,24}\b(?:exchange|replace)\b|\b(?:exchange|replacement|return) policy\b|\bwarr[ae]nt?y\b|\bguarantee\b|\bwrong (?:size|colou?r|item|product)\b/,
    /\bkhol ?(?:ke|kar) (?:dekh|check)\b|\b(?:dekh|check kar) ?(?:ke|kar) (?:lunga|lungi|lenge|paise|payment|dunga|dungi)\b|\b(?:pehle|pahle) (?:dekh|check|khol)\w*\b|\bbadal (?:sakt[aei]|doge|denge)\b|\b(?:replacement|exchange) (?:mileg[ai]|milta|hoga)\b|\bthirandhu paar|\bopen panni paa|\b(?:maa?tha|return panna|exchange panna) mudiyuma\b/,
    /खोल ?(?:कर|के) (?:देख|चेक)|(?:एक्सचेंज|रिप्लेसमेंट|रिटर्न) (?:हो जाएगा|मिलेगा|हो सकता)|पहले (?:देख|खोल|चेक)|बदल (?:सकते|सकता|देंगे)|वारंटी|गारंटी/,
    /திறந்து பார்|மாத்த (?:முடியுமா|லாமா)|மாற்ற முடியுமா|வாரண்டி/,
  )],
  // "I am in a meeting", "baad mein batata hu", "ek minute": they will answer, but not now. "Station se do minute" is a place.
  ['later', any(
    TELL,
    /\b(?:i am|i'm|im|am) (?:a bit |a little |little |very |too |quite )?(?:busy|driving|travell?ing|in (?:a |the )?(?:meeting|office|class|hospital)|at (?:work|office)|out of (?:town|station))\b|\b(?:will|i'll|i will|let me) (?:let you know|check and (?:tell|let you know)|get back|ask my \w+)\b|\b(?:talk|chat|speak|message|ping|text) (?:to you |you )?later\b|\bgive me (?:some|a little|a few|a|5|10|two|2|five|ten) (?:time|minutes?|mins?|moment)\b|\b(?:one|a|1|two|2|five|5|10) (?:min|mins|minute|minutes|sec|moment)\b(?! (?:walk|away|far|from|door))|^(?:(?:please|pls|plz|ok|okay)[ ,]+)*(?:wait|hold on|hang on)(?: (?:a|one|1|2|5) (?:min\w*|sec\w*|moment)| please| pls| sir)*[ .!,]*$/,
    /\babhi (?:busy|time nahi+n?|baat nahi+n?)\b|\bbusy (?:hu|hoon|hun|hai)\b|\bmeeting (?:me|mein) (?:hu|hoon|hun)\b|\bba+d (?:me|mein|mai) (?:b(?:a)?ta\w*|baat|call|kart[aei]|dekh\w*|message|reply)\b|\babhi (?:nahi+n?|nhi) ba+d (?:me|mein)\b|\bpuch ?(?:ke|kar) bata\w*\b|\bkonjam wait\b|\bthodi der (?:me|mein|baad|ruk)\b|(?<!\bse )\b(?:ek|do|paanch|\d+) (?:min|mins|minute|minutes|sec)\b(?! (?:aage|pehle|peeche|door|dur|ki doori|ka rasta|se|walk|away))|^(?:(?:arre|are|bhai|ji|sir|ok)[ ,]+)*(?:ruko|rukiye|ruk jao)(?: (?:ek|1|2|5|do) (?:min\w*|sec\w*)| zara| karo| kijiye| ji| bhai| sir)*[ .!,]*$|\b(?:apram|apparam|appuram|apuram) (?:solren|pesuren|pakren)\b|\bipp?o busy\b|\boru nimisham\b/,
    /बाद में (?:बता|बात|देख)|अभी (?:व्यस्त|बिज़ी|बिजी|समय नहीं|टाइम नहीं)|थोड़ी देर (?:में|बाद)|(?:एक|दो|पाँच|पांच) मिनट(?! (?:की दूरी|दूर|का रास्ता|आगे|पहले))/,
    /(?:அப்புறம்|அப்பறம்) (?:சொல்ற|பேசு|பாக்க)|(?:இப்போ|இப்ப) (?:பிஸி|முடியாது)|கொஞ்ச நேரம்|ஒரு நிமிஷம்(?! (?:தூரம்|நடை))/,
    alone('(?:busy|driving|later|not now|in (?:a )?meeting)(?: (?:right )?now| bro| sir)?|रुको|रुकिए'),
  )],
  // A complaint without an insult. Insults are in ABUSE in rules.ts and end the chat.
  ['upset', any(
    /\b(?:\d+(?:st|nd|rd|th)?|second|third|fourth|fifth|so many|how many|many) times?\b|\b(?:very |really |so |too |such )?(?:bad|poor|terrible|horrible|slow|late) (?:service|experience|delivery|response|support)\b|\bnot (?:happy|satisfied|acceptable|fair)\b|\b(?:disappoint\w*|frustrat\w*|fed up|annoy\w*|irritat\w*|harass\w*|unacceptable|ridiculous)\b|\b(?:complain\w*|complaint|escalat\w*)\b|\bsince (?:morning|yesterday|last (?:week|month)|\d+ (?:days?|weeks?))\b|\b(?:still )?waiting (?:for|since)\b|\b(?:so|too|very) late\b|\btaking (?:so|too) long\b|\bconsumer (?:court|forum)\b|\b(?:that'?s|this is|it'?s|it is|all) (?:a |all )?(?:lies?|false|untrue|not true)\b|\b(?:are|is|r) lying\b|\b(?:do ?n[o']?t|dont|stop) (?:lie|lying)\b/,
    /\b(?:kitni|kitne|kai|bahut|teesri|doosri|dusri|chauthi|baar) (?:baa?r|dafa)\b|\bshikaa?yat\b|\b(?:kab se|kitne din se|itne din|\d+ din se)\b|\bpareshan (?:ho|hu|hoon|kar diya|kiya)\b|\btang (?:aa|kar)\b|\bintezaa?r kar\b|\b(?:bahut|bohot|itna|kitna) late\b|\b(?:bahut )?(?:kharab|faltu) service\b|\bdelay ky[ou]n?\b|\bthak ga?y[ai]\b|\bpareshaa?n kar diya\b|\bconsumer court\b|\bromba late\b|\beth?ana thadava\b|\bjh(?:oo|u)th?[ae]?(?: (?:mat|na|kyu|kyun|kyon))?(?: (?:bol|likh)\w*)?\b|\bpoi sol\w*\b/,
    /बहुत (?:खराब|बुरा|देर|लेट)|खराब सर्विस|बार बार (?:मैसेज|मेसेज|कॉल)|परेशान (?:हो|हूँ|हूं|कर दिया)|शिकायत|कब से|कितनी बार|इंतज़ार|इंतजार|दिन से|झूठ\S*(?: (?:मत|न|ना|क्यों))?(?: (?:बोल|लिख)\S*)?/,
    /எத்தனை (?:தடவ|முறை)|(?<!\p{L}\p{M}*)புகார்|ரொம்ப லேட்|காத்திரு|பொய்(?: சொல்\S*)?/u,
  )],
  // "Sorry, I was in a meeting", "phone silent tha": why they missed the courier.
  ['missed', any(
    SORRY,
    /\bi was (?:in|at|out|busy|sleeping|asleep|not (?:at )?home|away|travell?ing|on (?:a |another )?call|driving)\b|\bwas ?n[o']?t (?:at )?home\b|\bwas not (?:at )?home\b|\bcould ?n[o']?t pick ?up\b|\b(?:nobody|no ?one) was (?:at )?home\b|\b(?:my |the )?phone (?:was |is )?(?:off|switched off|silent|dead|on silent|not working)\b|\b(?:missed|could ?n[o']?t (?:pick|take|answer|attend)|did ?n[o']?t (?:see|hear|pick|notice)) (?:up )?(?:the |his |your |that )?(?:call|phone)\b/,
    /\b(?:(?:main|mai|mein|hum) )?(?:bahar|office (?:me|mein)|meeting (?:me|mein)|kaam (?:pe|par)|out of station) (?:gaya |gayi )?th[aei]\b|\b(?:veliya|veliye) poi\w+\b|\bcall pak+ala\b|\bso (?:raha|rahi|gaya|gayi) th[aei]\b|\b(?:call|phone) (?:nahi+n? )?(?:utha|dekh|sun) (?:nahi+n? )?(?:pa+y[ai]|sak[ai])\b|\b(?:call|phone) miss ho\b|\b(?:phone|mobile) (?:band|silent|off|switch off) th[ai]\b|\bghar (?:pe|par) (?:koi )?(?:nahi+n?|nhi) th[ai]\b|\b(?:veetla illai?|phone off|thoongitu)\b/,
    /फ़?ोन (?:बंद|साइलेंट)(?: पर)? था|(?:मीटिंग|मीटिंग) में (?:था|थी)|घर (?:पर|पे) (?:कोई )?(?:नहीं|नही) (?:था|थी)|(?:बाहर|ऑफिस में|सो रहा|सो रही) (?:था|थी)|कॉल (?:नहीं|नही) उठा/,
    /வீட்ல இல்ல|வீட்டில் இல்லை|போன் (?:ஆஃப்|சைலண்ட்)|தூங்கி|(?:வெளியே|வெளிய) (?:இருந்தேன்|போயிருந்தேன்)|கால் பாக்கல/,
  )],
  // Nothing but a thank-you. "Ok thanks" after a read-back is a yes, and confirm.ts sees it first.
  ['thanks', /^[\s.,!]*(?:(?:ok|okay|oky|k|acha|accha|achha|theek hai|thik hai|sari|seri|many|bahut|bohot|romba|ठीक है|अच्छा|बहुत|சரி|ஓகே|ரொம்ப)[\s.,!]+)?(?:thanks?|thank ?(?:you|u)|thankyou|thx|thnx|thnks|tnx|ty|tysm|tq|shukriya|dhanya?[vw]aa?d|nandri|धन्यवाद|शुक्रिया|थैंक्स|थैंक ?यू|थैंक्यू|நன்றி|தேங்க்ஸ்|🙏+)(?:[\s.,!]+(?:so much|very much|a lot|alot|for (?:the |your )?(?:info|information|help|update|reply|support)|bhai|bhaiya|yaar|sir|ji|madam|anna|akka|dear|bro|सर|जी|भैया|भाई|சார்|அண்ணா|🙏+))*[\s.,!]*$/iu],
];

/** The topic of a message that asks for nothing, if we have an answer for it. `s` is the tidied text in lower case. */
export const topicOf = (s: string): Topic | undefined => TOPICS.find(([, re]) => re.test(s))?.[0];
/** The message without its everyday phrase. What is left may still be a no, a STOP or a request. */
export const withoutTalk = (s: string, topic: Topic): string => TOPICS.filter(([t]) => t === topic).reduce((rest, [, re]) => strip(re, rest), s);
