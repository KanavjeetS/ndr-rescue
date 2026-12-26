// Does a message that a person at the desk is about to send promise money? Then they are asked once more before it goes out.
// PROMISE knows how customers ask for money ("discount?"). The sentences here are ones that only we would write.
// It may ask once too often: "Send it anyway" is one click. So a doubtful sentence counts as a promise.
import { PROMISE } from './nlu/ruleWords.ts';
import { tidy } from './nlu/tidy.ts';

/** "You will not be charged twice", "nothing to pay online": true, and no gift. Taken out before we look. */
const NO_GIFT = new RegExp(
  [
    "\\b(?:not|never|no|nothing|\\w+n'?t) (?:(?!for\\b|delivery\\b|shipping\\b)\\w+ ){0,5}?(?:twice|again|double|(?:two|2) times|in advance|upfront|online|now|before)\\b",
    '\\b(?:do baar|2 baar|dobara|abhi|pehle|advance|online) (?:(?!charge|delivery)\\w+ ){0,3}?(?:nahi+n?|nhi)\\b',
    '(?:दो बार|2 बार|दोबारा|अभी|पहले|एडवांस|ऑनलाइन) (?:(?!चार्ज|डिलीवरी)[^\\s।.!?]+ ){0,3}?(?:नहीं|नही)',
    '(?:(?:இரண்டு|ரெண்டு|2) (?:முறை|தடவை)|மறுபடியும்|மீண்டும்|இப்போது?|முன்கூட்டியே|ஆன்லைனில்) (?:(?!கட்டண|டெலிவரி)[^\\s.!?]+ ){0,3}?\\S*(?:மாட்டோம்|வேண்டாம்|வேண்டியதில்லை)',
  ].join('|'),
  'gi',
);

/** Where a number is a house or a pincode, "flat 302 instead of 203" is an address. */
const NOT_A_HOUSE = '(?<!(?:flat|house|door|room|plot|floor|number|no\\.?|address|pin ?code|फ्लैट|मकान|नंबर|பிளாட்|வீடு|எண்) (?:\\d+[a-z]? )?)';

const DESK_PROMISE = new RegExp(
  [
    // English
    'compensat',
    // A delivery is never certain either: the courier plans the run, not we
    "\\b(?:i|we)(?: can|'ll| will)? (?:personally )?guarantee\\b",
    "\\b(?:it|this|that|delivery) (?:will not|won'?t|does not|doesn'?t) cost you\\b",
    '\\b(?:you )?(?:can |may |just |only |have to |need to )*pay (?:only|just) (?:rs\\.? ?|inr |₹ ?)?\\d',
    '\\b(?:only|just) (?:have to |need to )?pay (?:rs\\.? ?|inr |₹ ?)?\\d',
    '\\badjust\\w* (?:(?:rs\\.?|inr|₹|the|your|some) ?)?(?:\\d|amount|bill|price|money)',
    '\\b(?:bas|sirf|only) (?:rs\\.? ?|₹ ?)?\\d{2,5} ?(?:rs|rupa?y\\w*|rupees?)? ?(?:hi )?(?:de|dena|dedo|dijiye|dijiyega|pay)\\b',
    '(?:बस|सिर्फ़?|केवल) (?:₹ ?)?\\d{2,5} ?(?:रु\\S*)? ?(?:ही )?(?:दे|दीजिए|दीजिएगा|पे)',
    '\\b(?:guarantee|garanti|pakki guarantee) (?:hai|deta|dete|de)\\w*|(?:गारंटी|गारन्टी) (?:है|दे)',
    'reimburs',
    // "Shipping is on us", "we will bear the cost", "I'll throw in a gift"
    "\\b(?:is|are|it'?s|be|goes) on us\\b",
    "\\b(?:we|i)(?:'ll| will| can| shall)? (?:\\w+ )?(?:bear|cover|absorb|waive|take care of) (?:\\w+ ){0,4}?(?:costs?|charges?|fees?|amount|shipping|delivery fee|expenses?)\\b",
    '\\b(?:waiv(?:e|ed|er|ing)|knock(?:ed)? off|slash(?:ed)?)\\b',
    '\\bthrow in\\b|\\b(?:free|surprise|small|little|extra) gifts?\\b|\\bgifts? (?:for you|with (?:it|your|the)|from us)\\b|\\b(?:send|give|add) (?:you )?a (?:\\w+ )?gift\\b',
    '\\b\\d{1,3} ?(?:%|percent|per cent|pratishat|प्रतिशत|परसेंट|சதவீத\\S*)(?! ?(?:sure|certain|confirm|pakka|safe|cotton|genuine|original))',
    '\\b(?:half|less|lower) (?:the )?(?:price|amount|money)\\b',
    '\\bmake (?:it|this) up to you',
    // "We can settle at 700", "I will reduce it by 100", "you can pay 100 less"
    '\\b(?:settle|close|finali[sz]e) (?:it |this |the deal )?(?:at|for|on) (?:rs\\.? ?|inr |₹ ?)?\\d{2,}',
    '\\b(?:reduc|lower|decreas|minus|deduct|cut)\\w* (?:it |this |that |the (?:price|amount|bill|total) )?(?:by |of |down )?(?:rs\\.? ?|inr |₹ ?)?\\d{2,}',
    '\\b(?:reduce|lower) (?:the |your )?(?:price|amount|bill|total|cost)\\b',
    '\\b(?:rs\\.? ?|₹ ?)?\\d{2,4} ?(?:rs|rupa?y\\w*|rupees?)? (?:kam|chho?d+|chor|ghata|maaf) (?:\\w+ ){0,2}?(?:de|du|kar|kr|den|sak)\\w*|\\b\\d{2,4} ?(?:rs|rupa?y\\w*|rupees?) (?:chho?d|ghata|kam)\\w*',
    '(?:₹ ?)?\\d{2,4} ?(?:रु\\S*)? (?:छोड़|छोड|कम|घटा)',
    '\\d{2,4} ?(?:ரூ\\S*)? (?:குறை|கம்மி|தள்ளுபடி)|\\d{2,4} ?(?:rs|roo?ba+i|rooba)? (?:kora?i|kammi)',
    '\\bgift ?card',
    '\\bcomplimentary\\b',
    '\\bon the house\\b',
    '\\bfree of c(?:ost|harge)\\b',
    '\\b(?:at )?no (?:extra |additional )?cost\\b',
    '\\bcredit(?:s|ed|ing)?\\b(?! ?-?cards?\\b)',
    "\\b(?:not|never|\\w+n'?t|without) (?:be |being |get |getting |have to be )?charg(?:e|ed|ing)\\b",
    '\\bno (?:\\w+ ){0,2}?(?:charges?|fees?)\\b',
    "\\b(?:need not|needn'?t|not have to|(?:do|will|wo)(?:n'?t| not) (?:have|need) to|no need to) pay\\b",
    '\\bnothing to pay\\b',
    "\\b(?:delivery|shipping|return|pickup|order|parcel|product|item|everything|it|this|that)(?:'s|'ll)? (?:\\w+ ){0,3}?free\\b(?! (?:to|at|on|from|after|before|between|now|today|tomorrow|then)\\b)",
    '\\bfree (?:return|pick ?up|replacement|item|product)\\b',
    '\\b(?:give|send|pay|transfer|refund) (?:to )?you (?:back )?(?:rs\\b|inr\\b|₹|\\d+ ?(?:rs|rupees?)\\b)',
    '\\bpay you back\\b',
    '\\b(?:return|send back|give back) (?:you )?(?:your |the )?money\\b',
    '\\brevers(?:e|ed|ing|al)\\b[^.!?]{0,20}\\b(?:payments?|amount|money|charges?|transaction|debit)\\b|\\b(?:payments?|amount|money|charges?|transaction|debit) (?:\\w+ ){0,3}?revers(?:ed|al)\\b',
    '\\b(?:special|better|lower|reduced|best|good) (?:price|rate|deal|offer)\\b',
    '\\bmoney (?:will be |is |has been |is being )?(?:returned|sent back|given back)\\b',
    '(?:\\brs\\b|₹|\\d|\\bmoney|\\bamount) [^.!?]{0,30}?\\b(?:to|in|into) your (?:account|wallet)\\b',
    NOT_A_HOUSE + '\\binstead of (?:(?:rs\\.?|inr|₹) ?\\d|\\d{3,5}(?!\\d)|\\d+ ?(?:rs|rupees?)\\b)',
    // Hinglish, and Tamil in Latin letters
    '\\baa?pko (?:rs\\.? ?|₹ ?)?\\d+ ?(?:rs|rupa?y\\w*|rupees?)? (?:wapa?s|vapas|denge|du+nga|du+ngi|milenge|milega)',
    '\\bkam (?:pais[ea]|rupa?y\\w*|daam|price|me|mein) ?',
    '\\b(?:fees?|charges?|shulk|kharch\\w*|pais[ea]|amount) (?:\\w+ ){0,2}?(?:ma+f|mu?a+f)\\b|\\bma+f (?:kar|kr) (?:\\w+ ){0,2}?(?:charges?|fees?|pais[ea])',
    '\\b(?:charges?|kharch\\w*|fees?|shipping|delivery) (?:\\w+ ){0,2}?(?:hum|ham) (?:de|bhar|utha)\\w*|\\b(?:hum|ham) (?:\\w+ ){0,3}?(?:charges?|kharch\\w*|fees?) (?:de|bhar|utha)\\w*',
    '\\btohfa\\b|\\baadh[ei] (?:daam|pais[ea]|price)\\b',
    '(?:चार्ज|शुल्क|फ\u093C?ीस|पैस[ेा]|खर्च[ाे]?) (?:\\S+ ){0,2}?माफ|कम (?:दाम|कीमत|पैस)|(?:आधे|आधी) (?:दाम|कीमत|पैस)|(?:खर्च[ाे]?|चार्ज|शुल्क) (?:\\S+ ){0,2}?हम (?:दे|उठा|भर)|उपहार|तोहफ|गिफ्ट',
    'பரிசு|கிஃப்ட்|பாதி (?:விலை|பணம்|காசு)|(?:செலவ|கட்டண|சார்ஜ்)\\S* (?:\\S+ ){0,2}?(?:நாங்க\\S*|நாங்கள்) (?:ஏற்|பார்த்து|கொடு|குடு)|(?:கட்டண|சார்ஜ்)\\S* (?:\\S+ ){0,2}?(?:தள்ளுபடி|ரத்து)',
    '\\bungalukku \\d+ ?(?:rs|rupees?|roo?ba+i)? (?:tharu|kudup|thiru)',
    '\\bfree[ -]?ah (?:deliver|thar|kudu)',
    'pais[ea] (?:aapko |aap ko )?(?:wapis|vapas|lauta|return)',
    '\\bbharpa+i\\b',
    '\\bhar?ja+na\\b',
    '\\bmua+[vw]j?z?a\\b',
    '\\b(?:khaa?te|account|wallet) (?:me|mein|main|mai) (?:\\w+ ){0,3}?(?:da+l|jama|bhej)',
    '\\b(?:charges?|fees?|pais[ea]|kharch\\w*|shulk) (?:\\w+ ){0,2}?(?:nahi+n?|nhi) (?:lag|len|lun?g|de[nt]|dijiye|hoga)',
    NOT_A_HOUSE + '\\b\\d{3,5}(?!\\d) ?(?:rs|rupa?y\\w*|rupees?)? ?(?:ki jagah|ke badle|ke bajaa?ye?)\\b',
    '\\b(?:panam|kaa?su|paisa) (?:\\w+ )?(?:thiru?p|tiru?p|return)',
    '\\b(?:charges?|kattanam) (?:\\w+ ){0,2}?(?:ill\\w*|kidaiya\\w*|vend[au]a?m|vena+m)\\b',
    '\\b(?:panam|kaa?su|charge|kattanam) (?:\\w+ )?(?:vaanga|edukka|kekka) ?maa?tt\\w+',
    '\\b(?:panam|kaa?su|charge|kattanam) (?:\\w+ )?(?:kudukka|kodukka|katta|thara) ?(?:vend[au]a?m|vena+m|thevai ?ill\\w*)',
    '\\b[ie]la?vasa',
    '\\bnasht?a ?i+du',
    '\\bnasht?a ?eedu',
    '\\b\\d{3,5} ?(?:rs|roo?ba+i)?(?:kku|ku)? ?bathi?l',
    // Hindi. NFC keeps the dot of फ़ (\u093C) apart.
    '(पैसे|पैसा|रकम|राशि) (आपको )?(वापस|वापिस|लौटा)',
    'र[िी]फ\u093C?(ं|न्|ण्)ड',
    'धन ?वापसी',
    'कैश ?बैक',
    'कूपन',
    'वाउचर',
    'मुआवज',
    'नि[ः:]?शुल्क',
    'भरपाई',
    'हर्जान',
    'क्षतिपूर्ति',
    'क्रेडिट(?! ?कार्ड)',
    'आपको (?:₹ ?)?\\d+ ?(?:रु\\S*)? (?:वापस|देंगे|दूँग|दूंग|मिलेंगे)',
    '(?:खाते|अकाउंट|वॉलेट) में (?:\\S+ ){0,3}?(?:डाल|जमा|भेज)',
    '(?:चार्ज|शुल्क|फ\u093C?ीस|पैस[ेा]|खर्च[ाे]?) (?:\\S+ ){0,2}?(?:नहीं|नही) (?:लग|ल[ेू]|दे|होगा)',
    '(?:डिलीवरी|शिपिंग|ऑर्डर|पार्सल|यह|ये|बिल्कुल|एकदम) (?:(?!आप)\\S+ ){0,2}?फ\u093C?्री',
    NOT_A_HOUSE + '(?<!\\d)\\d{3,5}(?!\\d) ?(?:रु\\S*)? ?(?:की जगह|के बदले|के बजाय)',
    // Tamil
    'பண(ம்|த்தை|த்தைத்) (உங்களுக்கு )?திரு(ப்பி|ம்ப)',
    'ர[ிீ]ஃ?பண்ட்',
    'கேஷ் ?பேக்',
    'கூப்பன்',
    'சலுகை',
    'இழப்பீடு',
    'நஷ்ட ?ஈடு',
    'கிரெடிட்(?! ?கார்ட)',
    '(?:கணக்கில்|கணக்குக்கு|அக்கவுண்ட்\\S*) [^.!?]{0,30}?(?:வரவு|போடு|செலுத்து|அனுப்பு|தரு)',
    '(?:கட்டண|சார்ஜ்?)\\S* (?:\\S+ ){0,2}?(?:இல்லை|இல்ல|கிடையாது)',
    '(?:கட்டண|சார்ஜ்?|பண|காசு)\\S* (?:\\S+ ){0,2}?(?:வசூலிக்க|வாங்க|எடுக்க|கேட்க) ?மாட்டோம்',
    '(?:கட்டண|சார்ஜ்?|பண|காசு)\\S* (?:\\S+ ){0,2}?(?:கொடுக்க|குடுக்க|கட்ட|தர|செலுத்த) ?(?:வேண்டாம்|வேணாம்|வேண்டியதில்லை|தேவையில்லை)',
    '(?:டெலிவரி|பார்சல்|ஆர்டர்|இது)\\S* (?:\\S+ ){0,2}?(?:ஃப்ரீ|ஃபிரீ|ப்ரீ|பிரீ)',
    'உங்களுக்கு \\d+ ?(?:ரூ\\S*)? (?:தரு|கொடுப்|திரு)',
    '(?<!\\d)\\d{3,5}(?!\\d)[- ]?(?:ரூபாய்)?[- ]?(?:க்கு)? ?பதிலாக?',
  ].join('|'),
  'i',
);

export function soundsLikePromise(text: string): boolean {
  // tidy() reads only the ends of a message over 600 characters, and the desk may write 1,000. So it is read in pieces.
  for (let at = 0; at < text.length; at += 500) {
    const said = tidy(text.slice(at, at + 600));
    if (PROMISE.test(said) || DESK_PROMISE.test(said.replace(NO_GIFT, ' '))) return true;
  }
  return false;
}
