// More everyday talk, beside the list in talk.ts: feelings, doubts, reasons and the questions people put in their own words.
// Two lists: FIRST is read before the topics of talk.ts, because nothing else in the message matters as much. LAST is read after
// them, so it only answers what had no answer before. The same rule as there: a whole phrase, one line per language.
import type { Topic } from '../types.ts';

export const any = (...parts: (RegExp | string)[]) => new RegExp(parts.map((p) => (typeof p === 'string' ? p : p.source)).join('|'), 'iu');
/** The words stand alone in the message: "status?", but not "Status Hotel". */
export const alone = (words: string) => String.raw`^[^\p{L}\p{N}]*(?:${words})[^\p{L}\p{N}]*$`;
/** Hindi and Tamil have no \b: no letter may stand in front, or behind. */
const START = '(?<![\\p{L}\\p{M}])',
  END = '(?![\\p{L}\\p{M}])';

/** A number that nobody should ever send: UPI PIN, card number, CVV, OTP. Not "pin 560034", "pin code" or a tracking number. */
export const SECRET = any(
  // "Near SBI bank pin 411045" ends in a pincode. So a card or a bank has a PIN of four digits here, or it is "my" PIN.
  /\b(?:upi|gpay|g pay|phone ?pe|paytm|(?:my|mera|mere|en|enoda) (?:\w+ )?(?:atm|card|bank))(?: (?:ka|ki|app|id))? pin\b(?! ?code)[^.?!\d]{0,14}\d{4,6}(?!\d)|\b(?:atm|card|bank)(?: (?:ka|ki))? pin\b(?! ?code)[^.?!\d]{0,14}\d{4}(?! ?\d)|\b(?:my|mera|mere|en|enoda|secret) pin\b(?! ?code)[^.?!\d]{0,10}\d{4}(?! ?\d)/,
  /\bcvv\b\D{0,12}\d{3,4}(?!\d)|\botp\b[^.?!\d]{0,14}\d{4,8}(?!\d)|(?<!\d)\d{4,8}[^.?!\d]{0,10}\botp\b/,
  /\bcard\b[^.?!\d]{0,20}(?:\d[ -]?){12,19}(?!\d)|(?<!\b(?:awb|track\w*|order|parcel|docket|consignment|shipment|waybill)\b[^.?!]{0,24})(?<!\d)[3-6]\d{3}(?:[ -]?\d{4}){2}[ -]?\d{1,4}(?!\d)/,
  /(?:\ba+dh?a+r\b|\buidai\b|आधार|ஆதார்)[^.?!।\d]{0,24}\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/,
  /यूपीआई(?: (?:का|की))? पिन(?! ?कोड)[^।?!\d]{0,14}\d{4,6}(?!\d)|(?:एटीएम|कार्ड|बैंक)(?: (?:का|की))? पिन(?! ?कोड)[^।?!\d]{0,14}\d{4}(?! ?\d)|मेरा पिन(?! ?कोड)[^।?!\d]{0,10}\d{4}(?! ?\d)|(?:ओटीपी|सीवीवी)[^।?!\d]{0,14}\d{3,8}(?!\d)/,
  /யுபிஐ(?:ஓட)? பின்(?! ?கோடு)[^.?!\d]{0,14}\d{4,6}(?!\d)|(?:ஏடிஎம்|கார்டு|பேங்க்)(?:ஓட)? பின்(?! ?கோடு)[^.?!\d]{0,14}\d{4}(?! ?\d)|என்(?:னோட)? பின்(?! ?கோடு)[^.?!\d]{0,10}\d{4}(?! ?\d)|(?:ஓடிபி|சிவிவி)[^.?!\d]{0,14}\d{3,8}(?!\d)/,
);

const FAMILY =
  '(?:father|mother|dad|mom|mum|grand\\w+|husband|wife|uncle|aunty?|brother|sister|son|daughter|papa|mummy|maa|dada|dadi|nana|nani|bhai|behen|chacha|appa|amma|anna|akka|paati|thatha|mama)';
/** A death, a hospital, an illness at home. Not a landmark: "near City Hospital", "hospital road". */
export const ILL = any(
  // The job is gone: no illness, and the parcel can wait as well
  /\b(?:lost my job|laid off|got fired|(?:meri )?(?:naukri|nokri|job) (?:chali ga[yi]\w*|chut ga[yi]\w*|chhut ga[yi]\w*)|velai (?:po(?:yidu|che|chu)\w*))\b|नौकरी (?:चली गई|छूट गई|चली गयी|छूट गयी)|வேலை (?:போயிடு|போச்சு|போய்)\S*/,
  // "Appa thavaritaru", "veetla oru saavu", "வீட்ல ஒரு சாவு"
  /\bthavar[ia]+(?:t+a|d[iu]|po)\w*|\b(?:veetla|veetula|family la|kudumbathula)(?: \w+)? sa+vu\b|(?:வீட்ல|வீட்டில்|குடும்பத்துல)(?: ஒரு)? (?:சாவு|இறப்பு|துக்கம்)\S*|\bsa+vu (?:veedu|vee?tu)\b/,
  /(?<![\p{L}\p{M}])(?:वो|वे|वह)(?: अब)? (?:नहीं|नही) रहे(?![\p{L}\p{M}])|\b(?:wo|woh|ve) ab (?:nahi+n?|nhi) rahe\b|உயிரோட ?(?:வே )?இல்ல\S*|\buyiro+da illa\w*|\bpassed away\b|(?:\bthere(?:'s| is) an? )?\bfuneral\b(?: (?:at|in) (?:my|our) (?:home|house|family))?(?: today| tomorrow)?|\bin (?:the )?icu\b|\bicu (?:me|mein|la) \w+|\b(?:death|deth) ho (?:ga?y[ai]|gy[ai])\b|\b(?:death|demise) (?:in|of) (?:my|our|the)\b|\b(?:is|are) no more\b|\b(?:death|bereavement) (?:in|at) (?:family|home|house)\b|\bmet with an accident\b|\bheart attack\b/u,
  `\\b${FAMILY}(?: \\w+){0,3} (?:expired?|died)\\b|\\b(?:customer|he|she)(?: has| is)? (?:died|dead|expired)\\b|\\b${FAMILY} (?:ab )?(?:nahi+n?|nhi) rah[ei]\\b`,
  /\b(?:am|i'm|im|is|are|we're)(?: \w+){0,2} (?:unwell|sick(?! of)|ill|admitted|hospitali[sz]ed|not (?:feeling |keeping )?well)\b|\b(?:am|i'm|im|is|are|was|were)(?: \w+)? (?:in|at) (?:the |a )?hospital\b|\b(?:have|has|having|got) (?:a |high |viral )*(?:fever|dengue|covid|surgery|operation)\b/,
  /\b(?:deha+nt|swa?rgwa+s|maut|mrit[iy]u)\b(?: ho)?|\bgami ho\b|\bg[uo][zj]a?r ga?y[aei]\b|\b(?:hospital|haspatal|aspatal) (?:me|mein|mai) (?:hu|hoon|hun|hai|hain|h|admit|bh?arti)\b|\b(?:admit|bh?arti) (?:hu|hoon|hai|hain|h|hua|hue|ki)\b|\btab(?:i?y)?[ae]*t (?:\w+ )?(?:kharab|(?:theek|thik|sahi) nahi+n?)\b|\bbee?ma+r (?:hu|hoon|hun|hai|hain|h|ho|pad)\b|\bbukha+r (?:hai|h|aa)\b|\baccident ho ga?ya\b/,
  /गुज़?र (?:गई|गए|गये|गया)|(?:देहांत|देहान्त|निधन|स्वर्गवास|मौत हो|मृत्यु हो|ग़?मी हो)|(?:दादा|दादी|नाना|नानी|पापा|पिता|मम्मी|माता|माँ|मां|पति|पत्नी|भाई|बहन|चाचा|चाची|मामा|ससुर|सास|बेटा|बेटी)(?: ?जी)? (?:अब )?(?:नहीं|नही) रह(?:े|ी|ीं|ा)(?=\s*(?:[,.।!]|$|(?:अब|अभी|कुछ|इस)(?![\p{L}\p{M}])))|(?:हॉस्पिटल|हास्पिटल|अस्पताल) (?:में|मे) (?:हूँ|हूं|हु|है|हैं|भर्ती|एडमिट)|(?:भर्ती|एडमिट) (?:हूँ|हूं|है|हैं|हुआ|हुए|हुई|कर)|तब[िी]यत (?:\S+ )?(?:खराब|ख़राब|(?:ठीक|सही) (?:नहीं|नही))|बीमार (?:हूँ|हूं|है|हैं|हो|पड़)|बुखार (?:है|आ)|एक्सीडेंट हो गय?ा/u,
  /உடம்பு (?:சரி ?யில்ல|சரி ?இல்ல|முடியல)\S*|(?:ஆஸ்பத்திரி|ஆஸ்பிடல்|ஹாஸ்பிட்டல்|மருத்துவமனை)(?:ல|யில|யில்|லே)\S* (?:இருக்க|இருக்கா|சேர்த்|அட்மிட்)\S*|(?:இறந்து|காலமா|தவறி)(?:ட்ட|டுட்ட|ப் ?போ|யிட்ட|னாங்க|னார்)\S*|காய்ச்சல்/,
  /\budambu (?:sari ?(?:y?illa\w*)|mudiyala)\b|\b(?:hospital|aaspathiri) ?(?:la|le) (?:iruk\w+|sert\w+|admit)\b|\bjuram (?:iruk\w+|adik\w+)\b|\b(?:irandhu|iranthu|erandhu)t\w+\b/,
);

/** Thanks in the form of a blessing. */
const BLESSING = any(
  /\b(?:have|hav) (?:a |an )?(?:(?:very|really) )?(?:nice|good|great|lovely|wonderful|blessed|pleasant) (?:day|evening|one|time|weekend)(?: ahead)?\b|\bgod bless\b|\bbless you\b|\bstay blessed\b/,
  /\b(?:aap ?ka|apka) din (?:shubh|achh?a|accha) (?:ho|rahe|jaye)\b|\bjeete raho\b|\bkhush raho\b|\bbhagwan (?:aapka |apka |tumhara |sabka )?bhala kar\w*\b|\bnalla iru(?:nga|pa|ppa)?\b/,
  /(?:आपका|आप का) दिन (?:शुभ|मंगलमय|अच्छा)(?: (?:हो|रहे|जाए|बीते))?|भगवान (?:आपका |तुम्हारा |सबका )?भला कर\S*|जीते रहो|ख़?खुश रहो|सुखी रहो/,
  /நல்லா (?:இருங்க|இருப்பா|இருக்கணும்)|கடவுள் ஆசி\S*|இனிய நாள்\S*(?: வாழ்த்து\S*)?|நல்ல நாள\S* (?:அமைய|இருக்க)\S*/,
);

/** An insult beside this is about the job, and the customer still wants the parcel: "loosu payale call panna mattiya". See ABUSE in rules.ts. */
const JOB_NOT_DONE = any(
  /\b(?:call|phone) (?:kooda )?(?:panna(?: ?ma+t+\w+|dh?a\w*|la\w*|ve illa\w*)|varala|varave illa\w*)\b|\b(?:velai|vela) (?:paa?kka|seiya) ?ma+t+\w+/,
  /(?:வேல|வேலை)\S* (?:பாக்க|பார்க்க|செய்ய) ?மாட்ட\S*|(?:கால்|போன்|ஃபோன்) (?:கூட )?(?:பண்ண|செய்ய) ?மாட்ட\S*/,
  /(?:கால்|போன்|ஃபோன்|போனே|காலே)(?: கூட| எதுவும்)? (?:வரல|வரவே ?இல்ல|வரவில்லை|பண்ணல|பண்ணவே ?இல்ல)\S*/,
);

/**
 * Four topics get the answer of another one, but not its place beside a yes (BESIDE_YES in yesAnd.ts). "Yes, how much is it?" books.
 * "Yes, the size is wrong", "yes, nobody is home" and "yes, why not Friday?" must not.
 */
const ANSWERED_AS = { quality: 'product', away: 'missed', other_day: 'limits', pay_how: 'door_pay' } as const;
export const answered = (topic: Topic): Exclude<Topic, keyof typeof ANSWERED_AS> =>
  topic in ANSWERED_AS ? ANSWERED_AS[topic as keyof typeof ANSWERED_AS] : (topic as Exclude<Topic, keyof typeof ANSWERED_AS>);

export const FIRST: [Topic, RegExp][] = [
  ['secret', SECRET],
  ['ill', ILL],
  // "Should I reply STOP?" asks what the word does. It is no STOP (optout.ts), and it needs an answer.
  [
    'how_to_stop',
    /\b(?:should|shall|do|must|can) i (?:have to |need to )?(?:reply|send|type|write|say|text) stop\b|\b(?:kya )?(?:main |mujhe )?stop (?:likhu|likhun|bheju|bhejun|likhna|bhejna)\w*(?: (?:hai|hoga|padega))? ?(?:kya ?)?\?/iu,
  ],
  // "I have a second parcel too, when will that come?"
  [
    'other_order',
    /\b(?:my |mera |meri |mere )(?:other|another|second|2nd|dus[r]?a|dusri|dusre|doosra|doosri|doosre) (?:wala )?(?:order|parcel|package|delivery|one)\b(?!.{0,20}\b(?:cancel|return|wapas))|(?:मेरा|मेरे|मेरी) (?:दूसर[ाेी]|दुसर[ाेी]) (?:वाला )?(?:पार्सल|ऑर्डर|डिलीवरी)|(?:என்|என்னோட|எனக்கு) (?:இன்னொரு|வேற|மற்ற) (?:பார்சல்|ஆர்டர்)|\b(?:en|ennoda) (?:innoru|vera) (?:parcel|order)\b/iu,
  ],
  // "The app says delivered, but I did not get it": somebody has to look
  [
    'received',
    /\b(?:app|site|website|tracking|status|system|it)\b[^.?!]{0,16}\bdelivered\b[^.?!]{0,24}\b(?:but|par|lekin|magar|and|aur|nahi+n?|nhi|not|never)\b|(?:ऐप|एप|ट्रैकिंग|स्टेटस)[^।?!]{0,16}डिलीवर\S*[^।?!]{0,24}(?:पर|लेकिन|मगर|नहीं)|(?:ஆப்|ஸ்டேட்டஸ்|டிராக்கிங்)\S*[^.?!]{0,16}டெலிவர\S*[^.?!]{0,24}(?:ஆனா|வரல|கிடைக்கல)/iu,
  ],
  [
    'greeting',
    /^\W*(?:(?:wish you )?(?:a )?(?:merry|happy) (?:christmas|xmas|new ?year|diwali|holi|pongal|eid|holidays)|season'?s greetings)(?: (?:to you|too|sir|bhai|everyone|all|in advance|and \w+ \w+(?: \w+)?))*\W*$|^[^\p{L}]*(?:(?:मेरी|हैप्पी) (?:क्रिसमस|न्यू ईयर|दिवाली|होली)|नए साल की शुभकामना\S*|(?:கிறிஸ்துமஸ்|புத்தாண்டு|பொங்கல்) (?:நல் ?)?வாழ்த்து\S*)[^\p{L}\p{M}]*$/iu,
  ],
  // "You wasted my time, say sorry first"
  [
    'upset',
    /\b(?:say sorry|apologi[sz]e|sorry bol(?:o|iye|na)?|ma+fi+ ma+ngo\w*)\b|\b(?:wast(?:ed|ing) my time|(?:mera )?(?:time|samay) (?:waste|kharab|barbaad|barbad) (?:kiya|kar\w*|ho))\b|(?:मेरा )?(?:टाइम|समय) (?:वेस्ट|ख़?राब|बर्बाद)|(?:सॉरी|माफ़?ी) (?:बोलो|माँगो|मांगो)|மன்னிப்பு (?:கேளு|கேட்க)\S*|(?:டைம்|நேரம்|நேரத்த)\S* (?:வேஸ்ட்|வீண்)/iu,
  ],
  ['not_attempted', JOB_NOT_DONE],
  // "Why can't it be Friday?", "how many days at most?": about our limit, not about the visit that failed.
  [
    'other_day',
    /क्यों (?:नहीं|नही) हो सकत[ाी]|(?:எவ்ளோ|எவ்வளவு|எத்தனை|எத்தன) நாள் ?(?:வரைக்கும்|வரை)|\bky(?:u|un|on) (?:nahi+n?|nhi) ho (?:sakt\w*|skt\w*)\b/iu,
  ],
  [
    'product',
    /\bexchange (?:pan+(?:unga|una|anum|alama|uvinga|a mudiyuma)|venum|kedaik\w*)\b|\bsize (?:chinna\w*|perus\w*|periy\w*|sariya? illa|set ag\w*)\b/iu,
  ],
  // "Enna service ithu, 3 naala wait panren": waited for days, in Tamil
  ['upset', /\benna(?:da)? service\b|\b\d+ na+la+ (?:wait|kaathu)\w*/iu],
  // "And if it comes broken?": not yet, so no complaint.
  [
    'product',
    /(?:सामान|चीज़?|प्रोडक्ट|माल|पार्सल)[^।?!]{0,12}(?:टूट|खराब|ख़राब|फट)\S*(?: (?:निकल|आ|हु)\S*)? तो(?![\p{L}\p{M}])|\b(?:sa+ma+n|product|maal|parcel)\b[^.?!]{0,12}\b(?:toot|tut|kharab|phat|fat)\w*(?: (?:nikl|aa|hu)\w*)? to+h?\W*$/iu,
  ],
];

const APP = '(?:upi|apps?|gpay|g pay|google pay|phone ?pe|paytm|bhim)';
const YES_WORDS = '(?:(?:yes|yeah|ok|okay|fine|sure|hmm+|haan?|ji|theek hai|हाँ|हां|जी|ठीक है)[ ,.]+)*';
const DAY_NAMED =
  "(?:friday|saturday|sunday|monday|tuesday|wednesday|thursday|tomorrow|new year(?:'?s?)?(?: day)?|holidays?|\\d{1,2}(?:st|nd|rd|th))";

export const LAST: [Topic, RegExp][] = [
  ['thanks', BLESSING],
  // "Can I get it today?" names a day and no word of bringing. The day is read back like any other (smallTalk.ts).
  [
    'today',
    any(
      /\btoday (?:itself |only )?(?:is )?(?:possible|ok(?:ay)?)\b|\b(?:can|could|will) (?:i|we) (?:get|have|receive) (?:it|this|the parcel|my (?:order|parcel)) (?:by )?today\b|\bis (?:it )?(?:today|delivery) possible today\b/,
      /\baaj (?:hi )?(?:mil (?:sakta|jayega|jaega)|ho (?:sakta|jayega|jaega)|possible)\b|\binn(?:ai|i|e)?kk?u?e? (?:vara?|kidai\w*|kedai\w*) ?mudiyuma\b|\binnaikke (?:kidai|kedai)\w*/,
      /आज (?:ही )?(?:मिल (?:सकता|जाएगा|जायेगा)|हो (?:सकता|जाएगा|जायेगा)|पॉसिबल)/,
      /(?:இன்னிக்கே|இன்னைக்கே|இன்றே|இன்னிக்கு|இன்னைக்கு) (?:\S+ )?(?:முடியுமா|கிடைக்குமா|வருமா|வருவீங்களா)/,
    ),
  ],
  // "Will it surely come?" We plan it. Nobody can swear to it.
  [
    'sure',
    any(
      /\bguarantee (?:me|us|do|de do|dijiye|deni|kudu\w*)\b(?!.*\d)|(?:गारंटी|गैरंटी) (?:दो|दे दो|दीजिए|दोगे|देंगे)(?!.*\d)/,
      /\b(?:will|would) (?:it|he|you|u|they|someone)(?: \w+)? (?:surely|definitely|really|actually|for sure)\b|\b(?:surely|definitely) (?:come|coming|deliver\w*)\b[^.!]{0,12}[?？]|\bcome for sure\b|\bfor sure\s*[?？]/,
      /\b(?:pakka|pucca|sach me|zaroor|jarur) (?:aa?ye?g[ai]|aaeg[ai]|aaoge|aa?ye?nge|aa jao?ge|milega)\b(?=.*(?:[?？]|\bna\b|\bkya\b))|^\W*(?:pakka|sure|confirm) (?:na|hai na|kya)\W*$|\b(?:kandippa|nichayama|urudhiya)\b.{0,14}\bvaru\w+a+h?\b/,
      /(?:पक्का|ज़रूर|जरूर|सच में) (?:आएगा|आयेगा|आएंगे|आएँगे|आओगे|मिलेगा)(?=.*(?:[?？]|ना|न|क्या))|^[^\p{L}]*पक्का (?:ना|न|है ना|क्या)[^\p{L}]*$/u,
      /(?:கண்டிப்பா|நிச்சயமா|உறுதியா)\S*(?: \S+)? (?:வருவீங்களா|வருவாங்களா|வருமா|வருவாரா|கிடைக்குமா)/,
    ),
  ],
  // "What happens if I don't take it?"
  [
    'if_not',
    any(
      /\bwhat (?:will |would |if )?(?:happens?|happen)?(?: \w+)? ?if (?:i|we) (?:do ?n[o']?t|dont|do not|refuse to) (?:take|accept|receive|collect|want)\b/,
      /\b(?:nahi+n?|nhi) (?:liya|lunga|lungi|lenge|lu) (?:to+h?) kya (?:hoga|karoge)\b|\bvaa?ngala(?:na|nna|ina) (?:enna aagum|enna)\b/,
      /(?:नहीं|नही) (?:लिया|लूँगा|लूंगा|लेंगे) तो क्या (?:होगा|करोगे)/,
      /(?:வாங்க|எடுத்துக்க)(?:லனா|லன்னா|லைன்னா|லேன்னா|ாட்டி) என்ன (?:ஆகும்|ஆகுது|பண்ணுவீங்க)/,
    ),
  ],
  // "Which app do I pay with?": the link shows it. "Paytm at the door" is DOOR_PAY.
  [
    'apps',
    any(
      `\\b(?:which|what|kaun ?s[aei]|kons[aei]|kis|endha|enna) (?:\\w+ )?${APP}\\b|\\b${APP} (?:ok|okay|works?|accepted|allowed)\\b[^.!]{0,8}[?？]`,
      /(?:कौन ?सी|कौन ?सा|किस) (?:यूपीआई )?(?:ऐप|एप|यूपीआई)|(?:எந்த|என்ன) (?:யுபிஐ )?(?:ஆப்|ஆப்ல|யுபிஐ)/,
    ),
  ],
  [
    'no_cash',
    any(
      /\batm\b(?: \w+){0,3} (?:band|bandh|closed|not working|kharab|down|nahi+n?|nhi|nikal\w*|withdraw\w*)\b|\batm (?:bhi |to )?(?:ja|jaa|jana|jaana|po+ga\w*)\b|\b(?:withdraw|nikal\w*)\b[^.?!]{0,16}\batm\b/,
      /एटीएम (?:से |में |मे |तक |पर )?(?:निकाल|जाना|बंद|खराब|नहीं)\S*(?: (?:पड़ेगा|है|था|होगा))?|ஏடிஎம்\S*(?: \S+)? (?:போக|எடுக்க|வேலை)\S*/,
    ),
  ],
  // The price is the seller's.
  [
    'price',
    any(
      /\b(?:too|very|so|bit|quite) (?:expensive|costly|pricey)\b|^\W*(?:expensive|costly)\W*$|\b(?:cheaper|less price|lower price)\b[^.?!]{0,20}\b(?:on|in|at|from|elsewhere|online|outside|there)\b/,
      /\b(?:bahut|bohot|bhut|kaafi|itna|zyada|jyada|thoda)? ?(?:me?h[ea]n?ga|mahanga)\b(?: (?:hai|h|lag\w*))?|\bsast[aeiy]\w* (?:me |mein )?(?:mil|hai|h)\w*|\b(?:romba|jaasthi) (?:vilai|costly)\b|\bvilai (?:romba|jaasthi|adhigam)\b/,
      /(?:बहुत |काफ़ी |काफी |इतना |ज़्यादा |ज्यादा )?(?:महंगा|महँगा|महंगी|महँगी)(?: (?:है|लग\S*))?|सस्त[ाेी] (?:में |मे )?(?:मिल|है)\S*/,
      /(?:கம்மி|குறைஞ்ச) (?:விலை|ரேட்)\S*(?: \S+)? ?கிடை\S*|(?:ரொம்ப|அதிக) (?:விலை|காஸ்ட்லி)\S*/,
    ),
  ],
  [
    'charges',
    any(
      /\bwill i (?:be charged|have to pay|need to pay|pay) (?:anything|something|any)\b|\bwhat (?:is|are|'s) the (?:extra |delivery )?charges?\b|\bpais[ae] (?:to |toh )?(?:nahi+n?|nhi) (?:(?:dena|dene) (?:pad|par|ho)\w*|lagega|lagenge|katenge|katega)\b/,
      /पैस[ेा] (?:तो )?(?:नहीं|नही) (?:(?:देना|देने) (?:पड|पड़|हो)\S*|लगेगा|लगेंगे)|(?:பணம்|காசு) (?:எதுவும்|ஏதாவது|ஏதும்|எதாவது) (?:கட்ட|குடுக்க|கொடுக்க)\S*|\b(?:kaa?su|panam) (?:edh?uvum|ed?h?avadh?u) (?:katt?a\w*|kudu\w*)|ஏதாவது (?:பணம்|காசு) (?:கட்டணுமா|குடுக்கணுமா|கொடுக்கணுமா)/,
    ),
  ],
  [
    'pay_how',
    any(
      /\b(?:pay|payment) (?:at|on) (?:the |my )?(?:door|delivery)\b|\b(?:card|swipe|swiping|pos) machine\b|\b(?:scanner|qr) (?:hoga|hai|rahega|laa?ye?ga|irukk?um\w*|irukk?a)\b|\bcash (?:is )?(?:ok|okay|accepted)\s*[?？]/,
      /(?:कार्ड|स्वाइप) मशीन|(?:स्कैनर|क्यूआर) (?:होगा|है|रहेगा|लाएगा)|चेक से (?:दे|पेमेंट)\S*|(?:கார்டு|ஸ்வைப்) மெஷின்|ஸ்கேனர் (?:இருக்குமா|இருக்கா|கொண்டு)|\bcheque\b/,
    ),
  ],
  ['receiver', /பக்கத்து ?(?:வீட்|வீட்டு)\S*(?: \S+)? (?:குடு|கொடு|தர|விட)\S*/iu],
  // About us: "naam batao company ka", "எங்கிருந்து பேசறீங்க".
  [
    'who',
    any(
      /\b(?:company|courier) (?:name|ka na+m)\b|\bna+m (?:to |toh )?(?:batao|bataiye|bolo|kya hai)\b[^.?!]{0,10}\b(?:company|courier|apna|aapka)\b|\benga ?irundhu pes\w+|\bende?r?ndhu pes\w+/,
      /யார(?:ு|்)?(?:ங்க)? பேச\S*|\bya+ru? pes[aur]\w*|ரோபோ\S*|மெஷினா|\brobo(?:va|vaa|ah?)\b|(?:कंपनी|कूरियर) का नाम|नाम (?:बताओ|बताइए) (?:कंपनी|अपना)/,
      /யாருங்க|(?:எங்க|எங்கே|எங்கி|எந்த ஊர்ல)\S*(?: இருந்து|ருந்து|லேருந்து|ல இருந்து)? ?(?:பேசற|பேசுற|பேசுறீ|பேசறீ)\S*/,
    ),
  ],
  [
    'order',
    any(
      /\bwhat(?:'?s| is) (?:inside|in)\b|\b2 (?:parcels?|orders?)\b[^.?!]{0,20}\b(?:both|dono)\b|\benna (?:product|item|saaman|saman)\b|\byaa?ru? (?:anupp?i\w*|send panni\w*)\b|\bkisne bheja\b/,
      /உள்ள(?:ே)? என்ன (?:இருக்|பொருள்)\S*|\bulla(?:e)? enna (?:iru\w*|porul)|யார(?:ு|்)?(?:ங்க)? (?:அனுப்பி|அனுப்ப|ஆர்டர்|போட்டா)\S*|(?:அது |இது )?என்ன (?:புராடக்ட்|ப்ராடக்ட்|ஐட்டம்|சாமான்)|(?:उसमें|इसमें|पैकेट में|डिब्बे में) (?:है )?क्या|किसने (?:किया|भेजा)/,
    ),
  ],
  [
    'window',
    any(
      /\b(?:what|which|until|till)\b[^.?!]{0,10}\b(?:latest|earliest|max(?:imum)?) (?:possible )?(?:time|timing)\b|\bhow late\b|\bwhat (?:are the |all )?tim(?:es|ings?) (?:are |is )?(?:there|available|do you)\b|\bkitne baje tak\b/,
      /(?:எத்தன|எத்தனை) மணி\S*|(?:என்னென்ன|என்ன|எந்த|வேற) (?:நேரம்|நேரத்துல|டைம்)\S* (?:இருக்கு|வரலாம்|வருவீங்க|கிடைக்கும்)\S*/,
    ),
  ],
  [
    'other_day',
    any(
      `\\bwhy (?:not|no|can'?t(?: you)?|only)(?: on| come on| deliver on)? ${DAY_NAMED}\\b|\\b(?:is )?(?:there )?(?:any )?(?:${DAY_NAMED}) (?:delivery|working|open)\\b[^.!]{0,12}[?？]?$|\\bdelivery (?:there |available |open )?on ${DAY_NAMED}\\b`,
      /\b(?:how many days|till when|until when|which date) (?:can|will|max)\b|\buske baa?d (?:nahi+n?|nhi) ho\w*\b/,
      /(?:उसके बाद|बाद में) (?:नहीं|नही) हो सकत[ाी]|ஏன் (?:வெள்ளி|சனி|ஞாயிறு)\S*/,
    ),
  ],
  ['status', /(?:எவ்ளோ|எவ்வளவு) சீக்கிரம்|\bevlo (?:sikki|seeki|sikk?i)ram\b|\bhow (?:soon|fast|early)\b|\bkitni jaldi\b|कितनी जल्दी/iu],
  // Size, colour, quality, a damaged piece, "why should I trust the photo": the seller answers for the product.
  [
    'quality',
    any(
      /\b(?:if|agar)\b[^.?!]{0,30}\b(?:damaged?|broken|torn|defective|opened|kharab|toot\w*|tut\w*|phat\w*)\b[^?!]*$|\b(?:want|need|get|give(?: me)?|do|possible|like) (?:an? |the |to )?(?:exchange|replacement|replace)\b|^\W*(?:exchange|replacement|replace)(?: (?:it|this|please|pls|possible|karna|karo|kar|do|hai))*\W*$|\b(?:size|colou?r|quality|material|fabric|fitting)\b[^.?!]{0,30}\b(?:wrong|different|bad|poor|big|small|tight|loose|issue|problem|not (?:good|ok|right|same|correct))\b|\b(?:bad|poor|negative) reviews?\b|\breviews?\b[^.?!]{0,20}\b(?:bad|poor|not good)\b|\b(?:looks?|seems?) (?:bad|cheap|poor|fake)\b[^.?!]{0,20}\breviews?\b|\b(?:they|you|u) (?:sent|gave) (?:me )?(?:a |the )?(?:wrong|different|small|big|size|xs|s|m|l|xl|xxl)\b/,
      /\b(?:size|colou?r|item|product|design)\b[^.?!]{0,24}\bbadal ?(?:ke|kar) (?:de|bhej|la)\w*(?: (?:do|dena|dijiye|sakte))?|\b(?:exchange|badal|replace|replacement)\b[^.?!]{0,14}\b(?:hoga|ho ?ga|milega|doge|sakta|sakte|karna|chahiye|kar)\w*|\b(?:colou?r|size|quality|product|design)\b[^.?!]{0,20}\b(?:pasand|acch?[ai]|galat|chh?ota|bada|kharab|theek|sahi)\b[^.?!]{0,16}|\bkhol ?(?:ke|kar) dekhne\b|\bdekh ?(?:ke|kar) le\b|\bnay[ai] bhej\w*|\b(?:dus[r]?[ai]|doosr[ai]|alag) (?:colou?r|size|rang)\b(?: (?:chahiye|do|dena|bhej\w*))?|\b(?:nakli|duplicate) (?:sa+ma+n|product|maal|cheez|item)\b|\b(?:quality|product) (?:\w+ )?(?:epdi|eppadi)\b/,
      /एक्सचेंज|(?:साइज़?|कलर|रंग|क्वालिटी|डिज़?ाइन)[^।?!]{0,16}(?:गलत|ग़लत|बड़[ाी]|छोट[ाी]|खराब|पसंद|अलग|ठीक)\S*|बदल (?:दोगे|दो|दीजिए|के दो)|नय[ाी] (?:भेज|दे)\S*|(?:दूसर|दुसर|अलग)\S* (?:साइज़?|कलर|रंग)(?: (?:चाहिए|दो|दे\S*|भेज\S*))?|नकली (?:सामान|माल|चीज़?|प्रोडक्ट)|(?:सामान|चीज़?|प्रोडक्ट|माल)[^।?!]{0,12}(?:टूट|खराब|ख़राब|फट)\S*(?: \S+)? तो/,
      /(?:எக்ஸ்சேஞ்ச்|எக்ஸ்சேஞ்சு)\S*|மாத்தி (?:தரு|தர|குடு|கொடு)\S*|(?:வேற|வேறு) (?:கலர்|சைஸ்|டிசைன்)\S*(?: (?:வேணும்|வேண்டும்|குடு\S*|கொடு\S*|அனுப்பு\S*))?|(?:கலர்|சைஸ்|குவாலிட்டி)[^.?!]{0,16}(?:பிடிக்கல|சரியில்ல|தப்பு|வேற|பெரிசு|சின்ன)\S*|(?:பொருள்|பார்சல்|சாமான்)[^.?!]{0,14}(?:டேமேஜ்|உடைஞ்ச|கிழிஞ்ச)\S*[^.?!]{0,14}(?:இருந்தா|ஆனா|ன்னா)\S*/,
    ),
  ],
  // They no longer need it, or never did. The question behind it asks whether they still want it.
  [
    'reason',
    any(
      /\b(?:already )?(?:bought|purchased|ordered|got) (?:it |one |another |this |the same )*(?:elsewhere|somewhere else|from (?:another|other|a shop|the shop|amazon|flipkart)|locally|outside)\b|\balready bought\b|\b(?:ordered|order(?:ed)? (?:it )?(?:was )?(?:placed )?)(?: it)? (?:by )?(?:mistake|mistakenly|accident(?:ally)?)\b|\bby mistake\b|\bbirthday (?:is |was )?(?:over|gone|finished)\b|\b(?:not needed|no need|do ?n[o']?t need)(?: it)? (?:any ?more|now)\b/,
      /\bgal(?:a)?ti se\b[^.?!]{0,16}|\b(?:dus[r]?[ai]|doosr[ai]|kisi aur|bahar) (?:jagah |shop |dukan )?(?:se )?(?:\w+ )?(?:le|kharid|khareed|mang[wv]?a) ?(?:liya|li|chuk\w*)\b|\bkharee?d liya\b|\bbirthday\b[^.?!]{0,16}\b(?:nikal|chala|khatam|ho) ga?ya\b|\b(?:maine|mene|humne) (?:to |toh )?(?:ye |yeh )?mang[wv]?a+ya (?:hi )?(?:nahi+n?|nhi)\b/,
      /गलती से[^।?!]{0,16}|(?:दूसर[ाीे]|दुसर[ाीे]|बाहर)(?: जगह| दुकान)?(?: से)? (?:ही )?(?:ले|खरीद|ख़रीद|मंगा|मँगा) ?(?:लिया|ली|चुक)\S*|(?:खरीद|ख़रीद) लिया|(?:मैंने|मैने|हमने) (?:तो |ये |यह )?(?:मंगाया|मँगाया|मंगवाया|मँगवाया) (?:ही )?(?:नहीं|नही)/,
      /(?:வேற|வெளி)(?: \S+)? (?:கடைல|கடையில|இடத்துல|சைட்ல) (?:\S+ )?வாங்கி\S*|(?:ஏற்கனவே|முன்னாடியே) வாங்கி\S*|தெரியாம(?:ல)? ஆர்டர்\S*|ஆர்டர\S* (?:நான் )?(?:பண்ணல|பண்ணவே ?இல்ல|போடல|போடவே ?இல்ல)\S*/,
    ),
  ],
  [
    'not_attempted',
    any(
      /(?<!\b(?:can|could|will|would|shud|should) )\b(?:he|boy|guy|courier|they|you|u) (?:came|come) (?:at|in|on) (?:the )?(?:wrong|\d)[^.?!]{0,14}/,
      /(?:பண்ணவே|வரவே|அடிக்கவே) ?இல்ல\S*/,
    ),
  ],
  [
    'upset',
    any(
      /\bwhy (?:are |r |do )?(?:you|u) (?:keep )?(?:call|messag|text|disturb|irritat)ing?\b(?: me)?|\b(?:again and again|daily|every ?day) (?:call|messag|text|calling|same)\w*|\b(?:call|messag|text)\w* (?:me )?(?:again and again|so many times|daily)\b|\b(?:boy|guy|rider|courier|person) is (?:so |very |too )?(?:lazy|careless|rude|useless|bad)\b|\bwaste (?:service|company|courier|fellow)\b/,
      /\bbaa?r baa?r (?:kyu|kyun|pareshan|tang|disturb)\w*|\bth?ollai (?:pann?a|kudu|tara)\w*|\b(?:drama|natak) (?:mat|band)\b/,
      /बार ?बार (?:क्यों|परेशान|फोन|फ़ोन)|आलसी|लापरवाह/,
    ),
  ],
  [
    'complaint',
    /கன்ஸ்யூமர்|(?:கோர்ட்|போலீஸ்)\S* (?:\S+ )?(?:போ|கேஸ்|சொல்)\S*|\b(?:consumer|court|police)\b[^.?!]{0,16}\b(?:case|complain\w*|jau?nga|poven|file)\b|कोर्ट(?! (?:के|रोड))|कंज़?्यूमर|पुलिस(?! ?(?:चौकी|स्टेशन|थान|लाइन|कॉलोनी|कालोनी|क्वार्टर))/iu,
  ],
  [
    'safe',
    any(
      /\b(?:bharosa|vishwas|trust|yakeen) (?:to |toh )?(?:nahi+n?|nhi|illa)\b|\bdo ?n[o']?t trust\b|\blink\b[^.?!]{0,30}\b(?:kat|hack|safe|trust|fraud)\w*/,
      /(?:भरोसा|विश्वास|यकीन) (?:नहीं|नही)|நம்பிக்கை ?(?:யே )?இல்ல\S*/,
    ),
  ],
  [
    'wrong_person',
    /(?:मैं|मै|मे) (?:वो|वह) (?:नहीं|नही) (?:हूँ|हूं|हु)|(?:किसे|किसको) ढू[ंँ]ढ\S*|\b(?:kisko|kise) dhu+nd\w*|\bwho are (?:you|u) looking for\b|யார(?:ை|)? தேட\S*/iu,
  ],
  [
    'pickup',
    any(
      /\b(?:warehouse|godown|depot|store) se\b[^.?!]{0,20}\b(?:le|utha|collect)\b|\bkhud (?:le|utha|aa)\b/,
      /(?:ஆபீஸ்|ஆபிஸ்|ஆஃபீஸ்|office)\S* (?:வந்து|நேர்ல)\S* (?:வாங்கி|எடுத்து)\S*|(?:எங்க|எந்த இடத்துல) (?:இருக்கு |உங்க )?(?:ஆபீஸ்|ஆபிஸ்)/,
    ),
  ],
  // They are busy or away, or nobody is there just now, and name no day.
  [
    'later',
    any(
      // "Samajh nahi aa raha, lu ya nahi": they are thinking about it
      /समझ (?:में )?(?:नहीं|नही) आ रहा[^।?!]{0,16}(?:या (?:नहीं|नही|न)|लूं|लूँ|लें)|\bsama?jh?(?: me| mein)? (?:nahi+n?|nhi) aa ra?ha\b[^.?!]{0,16}\b(?:ya nahi+n?|lu|lun|lein)\b/u,
      // "Veetla kettutu solren", "salary aane pe le lunga": they come back to us
      /(?:கேட்டு(?:ட்டு)?|பார்த்துட்டு|பாத்துட்டு) (?:சொல்|சொள்)\S*|\bke+t+u(?:t+u)? (?:sol|chol)\w*|(?:सैलरी|सेलरी|वेतन|पैसे) (?:आने|मिलने) (?:पर|पे|के बाद) (?:ले ?ल|मंग|बता)\S*|\b(?:salary|pais[ae]) (?:aane|milne) (?:pe|par|ke baa?d) (?:le lu\w*|mang\w*|bata\w*)|(?:சம்பளம்|காசு|பணம்) வந்ததும் (?:வாங்கி|சொல்)\S*|\b(?:sambalam|kaa?su|panam) vand?h?ad?h?um\b/u,
      // "I don't know yet", and nothing else: no answer to a day question, and no fault of theirs
      /^\W*(?:abhi |mujhe |muje |mereko )*(?:pata|maloom|malum) (?:nahi+n?|nhi)(?: (?:hai|abhi|kab\b.*))?\W*$|^\W*(?:abhi |mujhe |muje )*(?:nahi+n?|nhi) pata(?: kab\b.*)?\W*$|^\W*(?:i )?(?:do ?n[o']?t|dont) know(?: yet| when\b.*)?\W*$|^\W*(?:no idea|not sure)(?: yet)?\W*$/,
      /^[^\p{L}]*(?:अभी |मुझे )*(?:(?:पता|मालूम) (?:नहीं|नही)|(?:नहीं|नही) (?:पता|मालूम))(?: (?:है|अभी|कब .*))?[^\p{L}\p{M}]*$|^[^\p{L}]*(?:எனக்கு |இப்போ )*தெரியல(?:ை|ங்க)?(?: எப்ப.*)?[^\p{L}\p{M}]*$/u,
      // "My brother ordered it, I have to ask him"
      /(?:उससे|उनसे|उस से|उन से|उसको|भाई से|पति से|पत्नी से|घर पर|घर में) पूछ(?:ना (?:पड़ेगा|पड़ेगा|है|होगा)|(?:ूंगा|ूँगा|ूंगी|ूँगी|ता हूं|ता हूँ|ती हूं|ती हूँ))/u,
      /\b(?:us|un|usse|unse|bhai|pati|wife|husband|ghar)(?: ?se| pe| par)? (?:puch|pooch|puchh?)na (?:padega|padeg[ai]|hai|hoga|h)\b|\b(?:kekk?anum|kettukk?anum|kettu(?:tu)? (?:than|dhan) sol\w*)\b|(?:கேக்கணும்|கேட்கணும்|கேட்க வேண்டும்)/u,
      /^[^\p{L}]*(?:मतलब|matlab|i mean)[ ,]+(?:अभी|abhi|right now|now)[ ,]*(?:(?:नहीं|नही|nahi+n?|nhi)(?: (?:है|hai|h))?|i do ?n[o']?t(?: have)?)[^\p{L}\p{M}]*$/u,
      /(?:சம்பளம்|பணம்|காசு) (?:வந்ததும்|வந்தா|வந்த ?பிறகு|வந்த ?அப்புறம்)\S*|\b(?:salary|sambalam|panam|pais[ae]) (?:aa?ne|aate|aa jaye|milne|vandhad?h?um|vandha) (?:pe|par|hi|to|ke baad|dhaan|tharen|kudukk?\w*)/u,
      /\b(?:on|in) (?:a |the )?(?:bus|train|call|class|road|way)(?: now| right now)?$|\bi (?:am|'m) (?:out|outside|away|on (?:a |the )?\w+)(?: now| right now)?\b|\bdo ?n[o']?t know when i\b[^.?!]{0,24}/,
      /\b(?:gaa?di|bike|car|drive|driving) (?:chala|kar) (?:raha|rahi|rha|rhi)\b|\bmeeting (?:me|mein) (?:hu|hoon|hai)\b|\b(?:busy|bus la|train la|meeting la|office la|class la|velaila|velila|veliya|oorla) (?:irukk?\w*|illa\w*)\b|\bapp?[aou]?r[ao]m (?:pes|sol|call|paa?r|paak)\w*|\byosi(?:chu|kk?a?n?u?m?)\w*(?: sol\w*)?|\boo?ril? illa\w*/,
      /(?:मीटिंग|क्लास|बस|ट्रेन|रास्ते) (?:में|मे) (?:हूँ|हूं|हु|हैं)|(?:गाड़ी|गाड़ी|बाइक|कार) चला (?:रह[ाी]|रहे)\S*/,
      /(?:பிஸி|பிசி)\S*(?: இருக்க\S*)?|(?:மீட்டிங்|க்ளாஸ்|கிளாஸ்|பஸ்|ட்ரெயின்|டிரெயின்|வேலை|ஆபீஸ்)(?:ல|லே|யில) இருக்க\S*|(?:வெளிய|வெளியே|வெளில) இருக்க\S*|(?:வண்டி|பைக்|கார்) ஓட்ட\S*(?: இருக்க\S*)?|ஊர்ல ?(?:ல )?இல்ல\S*/,
    ),
  ],
  [
    'away',
    any(
      /(?:पता|मालूम) (?:ही )?(?:नहीं|नही) चला|\b(?:pata|maloom) (?:hi )?(?:nahi+n?|nhi) chala\b/u,
      /\b(?:phone|mobile|cell)(?: \w+){0,2} (?:aa?yidu\w*|aayi?tt?\w*|irundh?u\w*|off aa\w*)\b|\b\w+ (?:la|le) irundh?(?:en|om)\b|\bbattery (?:dead|over|khatam|low|illa)\b|\bveetla (?:yaa?rum|aal) ?(?:e )?illa\w*(?: ippo)?\W*$|\bghar (?:pe|par) (?:nahi+n?|nhi) the\b/,
      /(?:போன்|மொபைல்)(?: \S+){0,2} (?:ஆயிடு|ஆஃப்|ஆகிடு|சைலண்ட்|இருந்துச்சு)\S*|வீட்ல யாரும் ?இல்ல\S*/,
    ),
  ],
  [
    'explain',
    any(
      /\bwhat (?:are (?:the |my )?|(?:other )?)options?\b(?: do i have| are there)?|\bwhat (?:shall|can|do|should) (?:i|we)(?: \w+)? do\b|\bwhich day\?*$|^\W*what day\W*$|\b(?:to |toh |ab )?kya kar(?:u|un|e|ein|na)\b\W*$|\benna pann?a(?:num|rathu|radhu|lam)\b|\bbol(?:o|iye) na\b/,
      /(?:तो |अब )?क्या कर(?:ूँ|ूं|ें|ना)[^\p{L}]*$|என்ன (?:பண்றது|பண்ணணும்|பண்ணலாம்|செய்யலாம்)|வேற வழி/u,
    ),
  ],
  // "Cash is ready now": good, so which day?
  [
    'nudge',
    /\b(?:cash|pais[ae]) (?:ab |to |toh )?ready(?: (?:hai|h|ab))+\W*$|(?:कैश|पैसे) (?:अब )?(?:तैयार|रेडी) है(?: अब)?|(?:காசு|பணம்|கேஷ்) (?:ரெடி|தயார்)\S*(?: (?:பண்ணிட்ட|வச்சிருக்|வெச்சிருக்|இருக்)\S*)?|\b(?:kaa?su|panam|cash) (?:ippo )?ready (?:pann?it\w*|vech\w*|vach\w*|iruk\w*)/iu,
  ],
  // "As you like", behind a read-back: no yes, and nothing to answer. The question is put once more.
  [
    'nudge',
    /\bas (?:you|u) (?:like|wish)\b|\bjais[ae] (?:aap|tum)\w*(?: ko)? (?:theek|thik|sahi|acch?a) lag\w*|जैसा (?:आप|तुम)\S*(?: को)? (?:ठीक|सही|अच्छा) लग\S*|உங்க இஷ்டம்/iu,
  ],
  // "How are you?", "khana khaya?": a friendly word back. The weather and jokes stay off topic.
  [
    'chat',
    any(
      /\bhow (?:are|r) (?:you|u)\b|\bhow'?s (?:it going|life)\b|\bhow is your day\b|\bhave (?:you|u) (?:eaten|had (?:lunch|dinner|food|breakfast))\b|\bwhat(?:'s| is) up\b/,
      /\b(?:kaise|kaisi|kaisa) (?:ho|hai|hain|h)(?: (?:aap|tum|bhai|ji))?\W*$|\bkhana (?:kha|khay)\w*\b|\bsaa?pt?ing?a(?:la|cha)?\b|\bepp?a?di iruk\w+\b/,
      /(?:कैसे|कैसी) (?:हो|हैं)[^\p{L}]*$|खाना खा\S*/u,
      /(?:நல்லா|எப்படி|எப்டி) இருக்கீங்க\S*|(?:சாப்ட|சாப்பிட்ட)(?:ீங்களா|ாச்சா)/,
    ),
  ],
  // Behind a read-back mostly: "yes maybe", "ok, if I am free", "my phone will be off". The last of all: any answer above is better.
  [
    'doubt',
    any(
      // With nothing else beside it: "maybe say phoenix mall" gives us a landmark.
      alone(
        `${YES_WORDS}(?:maybe|may be|perhaps|probably|possibly|i (?:think|guess|hope|suppose)(?: so)?)(?:[ ,.]+(?:yes|ok|okay|fine|so))*|${YES_WORDS}(?:shaya+d|शायद)(?:[ ,.]+(?:haan?|हाँ|हां))?`,
      ),
      /\bnot (?:so |very |really |fully |100% )*(?:sure|certain)\W*$|\b(?:may|might|wo ?n'?t|will not|may ?be)(?: not)? be (?:at )?(?:home|there|available|around|free)\b|\bif (?:i(?: am|'m)?|my \w+|we|someone|somebody)(?: (?:is|am|are|will be))? (?:free|home|at home|there|available|around|back)\b|\bphone (?:will|may|might) (?:be |go )?(?:off|silent|not reachable)\b|\bcannot (?:say|confirm)\b/,
      /\bsha+ya+d\b[^.?!]{0,24}\b(?:ghar|nahi+n?|nhi|na)\b|\bpakka (?:to |toh )?(?:nahi+n?|nhi)\b|\b(?:agar|yadi)\b(?![^.?!]*\b(?:cancel|wapas|return)\b)[^.?!]{0,40}\b(?:to|toh)\b|\b(?:dekhte|dekhenge) (?:hai|hain|h)?\b/,
      `${START}शायद${END}[^।?!]{0,24}(?:घर|नहीं|नही|${START}न${END})|पक्का (?:तो )?(?:नहीं|नही)|(?:अगर|यदि)(?![^।?!]*(?:कैंस|वापस|रद्द))[^।?!]{0,40}तो${END}|इंतज़?ाम हो (?:गया|जाए) तो|घर (?:पर|पे) (?:न|ना|नहीं|नही) (?:रहूँ|रहूं|रहूंगा|मिलूँ|मिलूं)\\S*|देखते (?:हैं|है)`,
      alone(
        '(?:(?:சரி|ம்ம்|ஓகே|ok|எனக்கு|இப்போ|இப்ப|அது)[ ,.]+)*(?:(?:சரியா|கரெக்டா|உறுதியா|இன்னும்) )?(?:தெரிய(?:ல|லை|லே|வில்லை|லப்பா|லங்க)|பா(?:ர்)?க்கலாம்|பார்ப்போம்)(?: (?:பாக்கலாம்|பார்க்கலாம்|பார்ப்போம்))?|(?:(?:ok|seri|sari|mm|hmm)[ ,.]+)*(?:theriyala?i?|parpom|paa?rpom|paa?kk?alam)(?: (?:parpom|paa?rpom|paa?kk?alam))?',
      ),
      /(?:வீட்ல|வீட்டுல|வீட்டில்|வீட்டுல) (?:\S+ )?இருக்க ?மாட்ட\S*|(?:நான் |ஆனா )இருக்க ?மாட்ட\S*|\biruk?ka ?ma+t+[eo]n\b|(?:ஒருவேளை|மேபி)/,
    ),
  ],
];
