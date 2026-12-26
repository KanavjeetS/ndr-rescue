// What a customer asks of the courier besides the day and the time: "call me first", "ring the bell loudly", "not that boy again".
// It changes nothing in what we book, so it may stand beside a yes. It travels with the booking as a fixed sentence
// (writeback/outbox.ts), never in the customer's own words: those could hold a phone number or a name.
import { ABUSE } from './abuse.ts';
import { DAY_PATTERNS, SLOT_WORD } from './dayWords.ts';
import { phoneAndBell } from './phoneBell.ts';

export const NOTES = [
  'no_call',
  'call_first',
  'no_bell',
  'bell',
  'knock',
  'care',
  'other_rider',
  'receiver',
  'only_me',
  'dog',
  'no_lift',
  'new_number',
  'gate',
] as const;
export type Note = (typeof NOTES)[number];

const R = String.raw;
const any = (...parts: (RegExp | string)[]) => new RegExp(parts.map((p) => (typeof p === 'string' ? p : p.source)).join('|'), 'giu');

const FAMILY =
  'mother|father|mom|mum|dad|wife|husband|brother|bro|sister|sis|son|daughter|uncle|aunty|aunt|cousin|friend|roommate|flatmate|neighbou?r|maid|driver|guard|watch ?man|security|family|parents|mummy|papa';
const FAMILY_HI = 'मम्मी|मम्मा|माँ|मां|पापा|पिताजी|पत्नी|पति|भाई|भैया|बहन|दीदी|बेटा|बेटी|बेटे|चाचा|चाची|पड़ोसी|गार्ड|वॉचमैन|चौकीदार|घर वाले|कोई और';
const FAMILY_TA = 'அம்மா|அப்பா|மனைவி|கணவர்|வீட்டுக்காரர்|தம்பி|தங்கச்சி|அண்ணன்|அண்ணா|அக்கா|பையன்|பொண்ணு|மகன்|மகள்|பக்கத்து வீட்\\S*|வாட்ச்மேன்|செக்யூரிட்டி';
/** "Is order ko mat bhejo" refuses the parcel. "Us ladke ko mat bhejna" is about the person who came. */
/** "My wife will be at home. But the money comes on the 1st": that explains, and offers nobody for the parcel. */
const BUT = '[^.?!।]{0,12}[.,]?\\s*(?:\\b(?:but|par|lekin|magar)\\b|(?:पर|लेकिन|मगर)(?![\\p{L}\\p{M}])|ஆனா)';
const NOT_A_THING =
  '(?!(?: \\S+){0,2} ?(?:order|parcel|sa+ma+n|product|message|msg|link|din|time|waqt|samay|baa?r|address|pat[ae]|jagah|number|ऑर्डर|पार्सल|सामान|मैसेज|लिंक|दिन|टाइम|समय|वक़?्त|बार|पते|जगह|नंबर)(?![\\p{L}\\p{M}]))';

/** "Don't give it to the watchman", "sirf mujhe hi dena", "செக்யூரிட்டிகிட்ட கொடுக்காதீங்க". Read first: it holds the words of the opposite wish. */
const NOT_GIVE_HI =
  '(?:(?:mat|mt|na|nahi+n?|nhi) (?:de\\w*|pakda\\w*|chh?od\\w*|rakh\\w*)|(?:dena|dijiye\\w*|chh?odna) (?:mat|nahi+n?|nhi))(?: (?:do|dena|jana|dijiye\\w*|hai|h))?';
const ONLY_ME = any(
  `\\b(?:(?:please|pls|just) )?(?:do ?n[o']?t|dont|do not|never|not to|should ?n[o']?t|no need to) (?:(?:ever|just) )?(?:give|leave|keep|drop|hand|deliver)(?: (?:it|this|over|off|the \\w+|my \\w+))* (?:to|with|at) (?:(?:my|our|the|any|a|some) )*(?:${FAMILY}|any(?:one|body)|some(?:one|body)|stranger|reception|gate|shop)\\w*(?: else)?(?: (?:at|near) (?:the )?(?:main )?gate)?`,
  /\b(?:only |just )?(?:give|hand|deliver)(?: (?:it|this|over|the \w+))* (?:only |directly |personally )?to me\b(?: (?:only|directly|personally|in person))*(?=.*\b(?:only|directly|personally|person|nobody|no one|not)\b|(?<=\b(?:only|directly|personally|person)\b.*))|\b(?:and )?(?:nobody|no ?one|not any(?:one|body)|not to any(?:one|body)) else\b|\bonly to me\b/,
  `\\b(?:${FAMILY}|padosi|chowkidar|chaukidar|bhai|bhaiya|kisi|kisi (?:aur|bhi|dus[r]?e)|ghar walo?n?) (?:ko|ke pa+s) (?:bhi )?${NOT_GIVE_HI}\\b|\\bkisi aur ko (?:bhi )?(?:nahi+n?|nhi|mat)\\b|\\b(?:sirf|only|bas) (?:mujhe|mujhko|mere ko|mere haa?th(?: me| mein)?) (?:hi )?(?:de\\w*|pakda\\w*)(?: (?:do|dena|dijiye\\w*))?|\\bmujhe hi (?:de\\w*)(?: (?:do|dena|dijiye\\w*))?`,
  `(?:${FAMILY_HI}|किसी(?: (?:और|भी|दूसरे))?) (?:को|के पास) (?:भी )?(?:(?:मत|न|ना|नहीं|नही) (?:दे|छोड़|रख|पकड़ा)\\S*(?: (?:दो|देना|दीजिए|दीजिएगा|जाना))?|(?:देना|दीजिएगा) (?:मत|नहीं))|किसी और को (?:भी )?(?:नहीं|नही|मत)|(?:सिर्फ़?|केवल|बस) (?:मुझे|मुझको|मेरे हाथ(?: में)?) (?:ही )?(?:दे\\S*|पकड़ा\\S*)(?: (?:दो|दीजिए|दीजिएगा))?|मुझे ही (?:दे\\S*)(?: (?:दो|दीजिए|दीजिएगा))?`,
  `(?:(?:${FAMILY_TA}|(?:வேற|வேறு) (?:யார்|யாரு|ஆள்)|யார்|யாரு)\\S*(?: கிட்ட\\S*)?) (?:மட்டும் )?(?:(?:கொடுக்க|குடுக்க|கொடு|குடு|தர)(?:க்க)?ாதீ\\S*|(?:கொடுக்க|குடுக்க|தர) ?(?:வேண்டாம்|வேணாம்|கூடாது))|(?:என்கிட்ட|என்னிடம்|எங்கிட்ட) (?:மட்டும்|தான்|மட்டும் தான்) (?:கொடு|குடு|தா)\\S*|\\b(?:security|guard|watchman|vera yaar|yaar|neighbou?r|amma|appa) ?(?:kitta\\w*|kita\\w*) (?:kuduk+a|koduk+a|kudu|kodu)(?:dh?|th)(?:ee|[ie])\\w*|\\b(?:enkitta|en kitta) (?:mattum|dhaan|than) (?:kudu|kodu)\\w*`,
);
/** "Be careful of the dog", "gate pe kutta hai": worth knowing for whoever comes. Read first: "careful" alone means the parcel. */
const DOG_THERE = any(
  /\b(?:(?:just|please|pls|and) )*(?:(?:be )?(?:careful|aware|cautious)(?: of| about| with)?|beware(?: of)?|mind|watch out for|there(?:'?s| is| are)|(?:i|we) have) (?:(?:a|an|the|my|our|two|big|small|street|pet|angry) )*dogs?\b(?: (?:at|in|near|outside|by) (?:(?:the|my|our|main) )*(?:gate|door|house|building|entrance|compound|home|street))?(?:[, ]+(?:so )?(?:please )?(?:be |come )?careful(?:ly)?)?/,
  /\b(?:(?:gate|ghar|darwaz[ae]|bahar|andar|gali)(?: ke bahar)?(?: (?:pe|par|me|mein))? )?(?:ek )?kutt?[ae](?: (?:hai|h|hain|rehta|bandh[ae]|khula|ka|se|bach\w*|sambh?a+l\w*|dhyan|rakh\w*|ke|kar\w*|aana|aa\w*|jara|zara))*\b/,
  /(?:(?:गेट|घर|दरवाज़े|दरवाजे|बाहर|अंदर|गली)(?: (?:पर|पे|में|के बाहर))? )?(?:एक )?कुत्त[ाे](?: (?:है|हैं|रहता|बँधा|खुला|का|से|बच\S*|सँभल\S*|संभल\S*|ध्यान|रख\S*|कर|आना|आइ\S*|ज़रा|जरा))*/,
  /(?:(?:வாசல்ல|வாசல்|கேட்ல|கேட்டுல|வீட்ல|வீட்டுல|வெளிய) )?(?:ஒரு )?நாய் (?:இருக்கு|இருக்குது|இருக்கும்)(?:[, ]+(?:கொஞ்சம் )?(?:ஜாக்கிரதையா|பார்த்து|பாத்து|கவனமா)(?: (?:வர|வாங்க|வந்து)\S*)?(?: சொல்\S*)?)?|\b(?:vaasal(?:la)? |gate ?la )?naa?i (?:katti (?:than |dhan )?)?iruk+u\w*/,
);
/** "But he is tied, no need to worry": the "no need" in it is no refusal. */
const TIED = R`(?:[,. ]+(?:(?:but|and|so|par|lekin|पर|लेकिन|ஆனா) )?(?:(?:he|she|it|they|wo|वो)(?:'?s| is| are)? |always )?(?:tied|leashed|locked|chained|friendly|bandha|bandhe|बँधा|बंधा|बंधे|katti|கட்டி)(?: (?:up|inside|rahega|rehta|hai|रहेगा|रहता|है|than|dhan|தான்|iruk\w+|(?:இருக்|வெச்சிருக்|வச்சிருக்)\S+))*)?`;
const NO_FEAR = R`(?:no need to (?:worry|fear|be (?:afraid|scared))|(?:do ?n[o']?t|dont|do not) (?:worry|be (?:afraid|scared))|dar(?:o|na|iye) mat|darne ki (?:koi )?(?:baat|zarurat|jarurat) nahi+n?(?: hai)?|डर(?:ो|ना|िए) मत|डरने की (?:कोई )?(?:बात|ज़रूरत|जरूरत) (?:नहीं|नही)(?: है)?|bayapp?ada v[ea]nda+m?|பயப்பட (?:வேண்டாம்|வேணாம்|தேவையில்லை))`;
const DOG = new RegExp(`(?:${DOG_THERE.source})${TIED}(?:[,. ]+(?:so |to |toh |तो )?${NO_FEAR})?`, 'giu');

const PATTERNS: [Note, RegExp][] = [
  ['only_me', ONLY_ME],
  ['dog', DOG],
  [
    'no_lift',
    any(
      /\b(?:(?:please |also )?(?:tell|inform|let) (?:him|them|the (?:\w+ )?(?:boy|guy|man|rider|driver|courier))(?: know)? (?:that )?)?(?:the |our |my )?(?:lift|elevator) (?:is |has |was )?(?:currently )?(?:not working|broken|out of (?:order|service)|stopped working|under (?:repair|maintenance)|closed|down)\b|\b(?:there(?:'?s| is) )?no (?:lift|elevator)\b(?: (?:here|in (?:the|my|our) (?:building|society|apartment)))?/,
      /\b(?:(?:usko|use|unko|unhe|us se) )?(?:(?:bol|bata|keh)\w*(?: (?:dena|do|dijiye|dijiyega))? )?(?:ki )?lift (?:nahi+n? hai|nhi (?:hai|h)|(?:khara+b|khrab|band|bandh)(?: (?:hai|h|padi hai))?|(?:nahi+n?|nhi) chal\w*(?: (?:rahi|rhi))?(?: (?:hai|h))?|kaam (?:nahi+n?|nhi) kar\w*(?: (?:rahi|rhi))?(?: (?:hai|h))?|illa\w*|work aagala)\b|\blift (?:nahi+n?|nhi)$/,
      /(?:(?:उसको|उसे|उनको) )?(?:(?:बोल|बता|कह)\S*(?: (?:देना|दो|दीजिए|दीजिएगा))? )?(?:कि )?लिफ़?्ट (?:नहीं है|नही है|ख़?राब(?: है)?|बंद(?: है)?|(?:नहीं|नही) चल (?:रही|रहा)(?: है)?)|(?:லிஃப்ட்|லிப்ட்) (?:இல்ல\S*|வேலை செய்ய(?:ல|லை|வில்லை)|ஒர்க் ஆகல\S*|ரிப்பேர்\S*)/,
    ),
  ],
  [
    'knock',
    any(
      /\b(?:the |my |our |mera |meri )?(?:door ?bell|bell|ghanti|calling bell) (?:is |has |to |toh |hi )*(?:not working|(?:does|do) ?n[o']?t work|dead|broken|khara+b|band|(?:nahi+n?|nhi) baj\w*|work aagala|work aagadhu|velai seiyala|ripair\w*)\b(?: (?:hai|h|padi hai))?/,
      /(?:घंटी|घण्टी|डोरबेल|बेल) (?:तो )?(?:ख़?राब|बंद|(?:नहीं|नही) बज\S*|काम (?:नहीं|नही) कर\S*)(?: (?:है|रही है|रही|पड़ी है))?|(?:காலிங் ?)?பெல் (?:வேலை செய்ய(?:ல|லை|ாது)|ஒர்க் ஆகல\S*|ரிப்பேர்\S*|அடிக்காது)/,
    ),
  ],
  [
    'bell',
    any(
      // "I don't hear so well". The wishes that name the bell or the phone are read by phoneBell.ts.
      /\b(?:(?:i|she|he|we|mummy|papa|mother|father|mom|dad)(?: \w+)? )?(?:do ?n[o']?t|dont|can'?t|cant|cannot|does ?n[o']?t) hear(?: (?:so|very|too|that|the|it|bell|well|much|properly))*|\bhard of hearing\b|\b(?:kam|kum|nahi+n?|nhi) (?:sunai|sunta|sunti|sunte)\b(?: (?:deta|de|dete|hai|h))*/,
      /(?:कम|नहीं) सुना(?:ई)? (?:देता|देती|पड़ता)(?: है)?|காது (?:சரியா |சரியாக )?கேட்காது/,
    ),
  ],
  [
    'care',
    any(
      /\bhandle (?:it |this )?(?:with care|carefully|gently)\b|\bcareful(?:ly)?\b(?: with (?:it|the (?:box|parcel|package)))?|\b(?:it is |it'?s )?(?:fragile|glass item|breakable)\b|\b(?:do ?n[o']?t|dont) (?:break|damage|throw|drop) (?:it|the \w+)\b/,
      /\b(?:sambha+l|sambhaal|smbhal) ?(?:kar|ke|kr)\b(?: (?:la\w*|le aa\w*|rakh\w*|deliver\w*))?|\b(?:dhyan|dhyaan|aaram) se (?:la\w*|le aa\w*|rakh\w*|deliver\w*)|\b(?:tootna|tutna|toote|tute) (?:nahi+n?|nhi|na)(?: chahiye)?|\b(?:paththirama|pathirama|bathirama|jaakiradhaiya)\w*/,
      /(?:सँभाल|संभाल|सम्भाल) ?(?:कर|के)(?: \S*ला\S*)?|(?:ध्यान|आराम) से (?:ला|ले आ|रख)\S*|(?:பத்திரமா|ஜாக்கிரதையா|கவனமா)\S*(?: (?:கொண்டு|எடுத்து)\S*)?/,
    ),
  ],
  [
    'other_rider',
    any(
      /\b(?:send |some ?|get )?(?:(?:some|an)?other|different|new) (?:delivery |courier )?(?:boy|guy|man|person|agent|rider|fellow)\b(?: this time)?(?:[, ]+not (?:the )?same (?:one|boy|guy|person|fellow))?|\bnot (?:the |that )?same (?:boy|guy|man|person|fellow|rider)\b|\b(?:do ?n[o']?t|dont|never) send (?:(?:the )?same|that) (?:one|boy|guy|man|person|fellow|rider|idiot)\b|\bsend someone else\b/,
      /\b(?:ladk[ae]|boy|band[ae]|aadmi|rider) (?:dus[r]?[ae]|doosr[ae]|naya|alag)(?: bhej\w*(?: (?:do|dena|dijiye))?)?(?: na)?\b|(?:लड़क[ाे]|बॉय|आदमी|बंदा) (?:दूसर[ाे]|दुसर[ाे]|नया|अलग)(?: (?:भेज|आए)\S*)?(?: ना)?/,
      '\\b(?:dus[r]?[ae]|doosr[ae]|koi aur|kisi aur|kisi dus[r]?e|naye?|alag) (?:delivery |courier )?(?:ladk[ae]|boy|band[ae]|aadmi|admi|wal[ae]|rider)(?: ko)?(?: (?:bhej\\w*|aa?y?e|aana)(?: (?:do|dena|dijiye|dijiyega))?)?(?:[, ]+(?:wo|woh|vo|us) wal[ae] (?:nahi+n?|nhi|mat))?|\\b(?:koi aur|kisi aur ko|kisi dus[r]?e ko) (?:bhej\\w*|aa?y?e\\b)(?: (?:do|dena|dijiye))?',
      `\\b(?:us|usi|is|isi|wahi|same|wo|woh|vo)\\b${NOT_A_THING}(?: \\w+){0,3} (?:mat|mt|na|nahi+n?|nhi) bhej\\w*|\\b(?:vera|ve+re) (?:aa?l|paiya\\w*|aala|oruth\\w*)(?: anupp\\w*)?|\\bandh?a (?:aal|aala|paiya\\w*) (?:venam|vendam|anuppadh?\\w*)`,
      '(?:किसी )?(?:दूसर[ाे]|दुसर[ाे]|कोई और|किसी और|नए|अलग) (?:डिलीवरी |कूरियर )?(?:लड़के|लड़का|बॉय|बंदे|बंदा|आदमी|वाले)(?: को)?(?: (?:भेज|आए|आना)\\S*(?: (?:दो|देना|दीजिए|दीजिएगा))?)?(?:[, ]+(?:वो|वह|उस) वाल[ाे] (?:नहीं|नही|मत))?|(?:कोई और|किसी और को|किसी दूसरे को) (?:भेज\\S*|आए(?![\\p{L}\\p{M}]))(?: (?:दो|देना|दीजिए))?',
      `(?<![\\p{L}\\p{M}])(?:उस|उसी|इस|इसी|वही)(?![\\p{L}\\p{M}])${NOT_A_THING}(?: \\S+){0,3} (?:मत|न|ना|नहीं) भेज\\S*|(?:வேற|வேறு) (?:ஆள்|ஆளை?|பையன்\\S*|பையனை?|ஒருத்த\\S*|டெலிவரி பாய்)(?: (?:அனுப்பு|வர)\\S*)?|(?:அந்த|அதே) (?:ஆள்|ஆளை?|பையன்\\S*|பையனை?) (?:வேண்டாம்|வேணாம்|அனுப்பாதீ\\S*|அனுப்ப வேண்டாம்)`,
    ),
  ],
  // Somebody else is named as the one who will be there. Asking whether that is allowed is the topic `receiver` in talk.ts.
  [
    'receiver',
    any(
      // "And if I'm not there, give it to Sharma ji next door"
      `(?:(?:और|तो|பிறகு) )?(?:अगर |यदि )?(?:मैं |मै |हम )?(?:घर (?:पर|पे|में) )?(?:न|ना|नहीं|नही) (?:मिल(?:ूं|ूँ|े|ें)|हो(?:ऊं|ऊँ|ऊ)|रह(?:ूं|ूँ)|हूं|हूँ),? तो (?:(?!नहीं|नही|कैंस|वापस|रिटर्न|मत)[^\\s।.,!?]+ ){1,5}(?:को|के पास|पर|में|पे) (?:ही )?(?:दे (?:देना|दो|दीजिए|दीजिएगा|जाना)|छोड़ (?:देना|दो|दीजिए|जाना)|छोड़ (?:देना|दो|जाना)|रख (?:देना|दो))`,
      '\\b(?:(?:aur|and) )?(?:agar |yadi )?(?:main |mai |me |hum )?(?:ghar (?:pe|par) )?(?:na|nahi+n?|nhi) (?:milu|milun|mila|mili|mile|hua|hui|hu|rahu|raha),? to+h? (?:(?!nahi|nhi|cancel|wapas|return|mat\\b)\\w+ ){1,5}(?:ko|ke pa+s|pe|par|me|mein) (?:hi )?(?:de ?(?:dena|do|dijiye|dijiyega|jana)|chh?od ?(?:dena|do|jana)|rakh ?(?:dena|do))\\b',
      `\\b(?:(?:my|our|his|her|the) )?(?:${FAMILY})(?: \\w+)? (?:will|can|is going to|'?ll) (?:collect|take|receive|accept|pay|be (?:there|home|at home)(?!${BUT}))(?: (?:it|the parcel|and \\w+|cash|for me|from him))*|\\b(?:she|he|they)(?:'?ll| will| can) (?:collect|take|receive|accept|pay)(?: (?:it|the parcel|and \\w+|cash))*|\\b(?:give|leave|keep|drop|hand|deliver)(?: (?:it|this|over|the parcel|the order))* (?:to|with|at) (?:my |our |the )?(?:${FAMILY})\\b(?: (?:at|near|in) (?:the )?(?:main )?gate(?: no\\.?)?(?: ?\\d{1,2})?)?|\\b(?:his|her|their|uska|unka|iska)(?: (?:phone|mobile|contact))? (?:no|number|num)\\b\\.?(?: (?:is|hai|h))?[: ]*\\+?\\d[\\d\\s-]{8,14}|\\b(?:his|her) name is \\w+`,
      '\\b(?:mummy|mumm[yi]|maa|papa|bhai|bhaiya|behen|bahan|didi|biwi|wife|pati|husband|beta|beti|bete|ghar wale|koi aur|padosi|guard|watchman)(?: \\w+){0,2} (?:le (?:lega|legi|lenge|lengi)|ghar (?:pe|par) (?:hoga|hogi|honge|hongi|rahega|rahegi|rahenge|rahengi)(?!' +
        BUT +
        '))\\b(?: (?:parcel|order))?|\\b(?!(?:mujh|mere|hum|ham|boy|rider|wale|courier|ladk|driver|kis|is|aap|order|parcel|return|wapas)\\w*)\\w+ (?:ko|ke pa+s) (?:hi |parcel |order |cash )?(?:de ?(?:do|de|dena|dijiye|dijiyega|jana)|dena|chh?od ?(?:do|dena|jana)|rakh ?(?:do|dena)|rakhwa dena)\\b|\\b(?:usko|unko|unhe) (?:hi )?(?:de ?(?:do|dena|dijiye)|dena)\\b|\\bpakkathu vee?t+\\w*(?: kitta| kitte)? (?:kudu\\w*|kodu\\w*)|\\b(?:security|guard|watchman|amma|appa|thambi|anna|akka|neighbou?r|pakkathu veetu?\\w*) ?(?:kitta|kita|kite) (?:kudu\\w*|kodu\\w*)|\\b(?:thambi|thangachi|anna|akka|amma|appa|paiyan|ponnu|husband|wife)(?: \\w+){0,2} vaa?ngi(?:k|p|du)\\w*|\\b(?:thambi|thangachi|anna|akka|amma|appa|paiyan|ponnu|husband|wife) (?:veetla |veettula |home la )?irup+[ae]\\w*(?:[\\s,]+(?:avanga|avar|avan|ava|aval)\\w* ?(?:kitta|kita) (?:kudu|kodu)\\w*)?|\\b(?:avanga|avar|avan|ava|aval) ?(?:kitta|kita) (?:kudu|kodu)\\w*',
      `(?:${FAMILY_HI})(?: \\S+){1,2} को (?:दे (?:देना|दो|दीजिए|दीजिएगा)|देना)|(?:${FAMILY_HI})(?: \\S+){0,2} (?:ले )?(?:लेगा|लेगी|लेंगे|लेंगी)|(?:${FAMILY_HI})(?: \\S+){0,2} घर (?:पर|पे) (?:होगा|होगी|होंगे|होंगी|रहेगा|रहेगी|रहेंगे|रहेंगी)(?!${BUT})|(?:${FAMILY_HI})(?: (?:वहाँ|वहां|ही|तो|जी))* (?:रहेगा|रहेगी|रहेंगे)(?!${BUT})|(?:(?:${FAMILY_HI}) (?:को|के पास)|उसको|उनको|उन्हें|उन्हीं? को) (?:ही )?(?:दे (?:देना|दो|दीजिए|दीजिएगा|जाना)|देना|छोड़ (?:देना|दो|दीजिए|जाना)|रख (?:देना|दो))`,
      `(?:${FAMILY_TA})(?: \\S+){0,2} (?:வாங்கி\\S*|இருப்பா[\\p{L}\\p{M}]*(?!${BUT}))|(?:${FAMILY_TA})(?:கிட்ட| கிட்ட|ிடம்|விடம்) (?:கொடு|குடு)\\S*|பக்கத்து (?:வீட்|கடை)\\S* (?:கொடு|குடு)\\S*|(?:அவன்|அவர்|அவங்க|அவள்|அவ)\\S*(?:கிட்ட| கிட்ட) (?:கொடு|குடு)\\S*|(?:${FAMILY_TA}) (?:பேரு|பேர்|பெயர்) \\S+|(?:cash|கேஷ்|காசு|பணம்) (?:அவர்|அவங்க|அவன்|அவள்|அவ)\\S* ?கிட்ட (?:இருக்கும்|இருக்கு|குடுத்\\S*)`,
    ),
  ],
  // We write to the number on the order and cannot change it. The courier should know that it is an old one.
  [
    'new_number',
    any(
      /\b(?:call|phone|contact|ring)(?: me)?(?: (?:on|at))?:? \+?\d[\d\s-]{8,14}/,
      /\b(?:my )?(?:number|phone|sim) (?:is |has |got )?(?:been )?changed\b|\b(?:(?:call|use|contact|note|save|update) (?:\w+ ){0,2})?(?:my )?new (?:number|phone no|mobile|contact)(?: no)?\b(?! ?\d{1,4}\b)(?: is)?(?:[: ]+\+?\d[\d\s-]{8,14})?|\b(?:old|this) (?:number|sim|phone) (?:is |will be )?(?:closed|off|not working|switched off)\b/,
      /\b(?:naya|naye|nya|dus[r]?a) (?:number|no|nambar)\b(?! ?\d{1,4}\b)(?: (?:hai|he|note|likh\w*|save|kar\w*|pe|par|call|phone))*(?:[: ]+\+?\d[\d\s-]{8,14})?|\bnumber (?:badal|change ho)\w*(?: (?:gaya|gya|liya|hai))*|\bpurana (?:number|wala|sim) (?:band|off)\b(?: (?:hai|h|ho|gaya))*|\bpudhu (?:number|nambar)\b(?! ?\d{1,4}\b)/,
      /(?:नया|नए|नये|दूसरा|दूसरे) (?:नंबर|नम्बर|नं)(?![\p{L}\p{M}])(?! ?\d{1,4}(?!\d))(?: (?:है|नोट|लिख|सेव|पर|पे|कॉल|फ़ोन|फोन|ही|कर)\S*)*(?:[: ]+\+?\d[\d\s-]{8,14})?|(?:नंबर|नम्बर) (?:बदल|चेंज)\S*(?: (?:गया|लिया|है))*|पुराना (?:नंबर |वाला )?बंद(?: (?:है|हो गया))?|(?:புது|புதிய) (?:நம்பர்|எண்)(?! ?\d{1,4}(?!\d))\S*|(?:நம்பர்|எண்) (?:மாறி|மாத்தி)\S*/u,
    ),
  ],
];

/** "This time really come", "don't be late": said to the courier, but nothing one could write down for them. */
const JUST_COME = any(
  // "Yes, and don't do drama this time"
  /\b(?:do ?n[o']?t|dont|no)(?: (?:do|make|create|any|more|this|the|your|same|again))* (?:drama|excuses?|natak|nautanki)\b|\b(?:drama|bahana|bahane|natak|nautanki) (?:mat|na|nahi+n?) (?:kar|bana)\w*|(?:ड्रामा|बहाना|बहाने|नाटक) (?:मत|न|ना) (?:कर|बना)\S*/,
  /\bpah(?:u|oo)n?ch?h?a (?:dena|do|dijiye|dijiyega)\b|पहु[ँं]?चा (?:देना|दो|दीजिए|दीजिएगा)/,
  /\b(?:please |pls )?(?:come|bring it|send it|deliver it|deliver) (?:fast|quick(?:ly)?|soon|asap)\b|\bjaldi (?:se )?(?:aana|bhej ?(?:na|do|dena)|le aana|aa ?jana)\b|जल्दी (?:से )?(?:आना|भेज(?:ना| दो| देना)|ले आना)|(?:சீக்கிரம்|சீக்கிரமா) (?:வாங்க|அனுப்புங்க|கொண்டு \S+)/,
  /\b(?:but |and |please |pls )*(?:this time|atleast this time|at least this time)(?: (?:please|pls|really|actually|surely|for real|on time|properly|do|come|deliver))*\b|\b(?:please |pls )?(?:do ?n[o']?t|dont) (?:be (?:so |too )?late|come late|delay(?: it)?|forget|miss(?: it)?|make me wait)(?: (?:again|this time|please|pls))*\b|\b(?:come|be|deliver) on time\b|\bi (?:will|'?ll) (?:be )?wait(?:ing)?\b(?: for (?:you|it|him))?|\bhope (?:you|he|they|it)(?:'?ll| will)? (?:really |actually )?(?:come|comes)(?: this time)?\b/,
  /\b(?:is ?baar|iss? ?bar|abki ?baa?r|ab ?ki ?baa?r)(?: (?:sach|sahi|pakka|zaroor|zarur|jarur|time|wakt|please|pls|to|toh|me|mein|se|pe|par))*(?: (?:aana|aa ?jana|aaiyega|aa ?jaiyega|bhejna|bhej dena|le aana|deliver kar\w*))?\b|\b(?:late|der) (?:mat|na|nahi) (?:kar|ho)\w*\b|\btime (?:pe|par|se) (?:aana|aa ?jana|aaiyega|aa ?jaiyega|bhejna)\b|\bbhool\w* (?:mat|na)\b|\b(?:indh?a|intha) (?:thadava|vaati|murai)(?: \w+)? ?(?:vaa?nga|vand\w*)\b/,
  /(?:इस बार|इसबार|अबकी बार|अब की बार)(?: (?:सच|सही|पक्का|ज़रूर|जरूर|टाइम|समय|में|से|पर|पे|तो))*(?: (?:आना|आ जाना|आइएगा|आ जाइएगा|भेजना|भेज देना|ले आना))?|(?:देर|लेट) (?:मत|न|ना) (?:कर|हो)\S*|(?:टाइम|समय) (?:पर|पे|से) (?:आना|आ जाना|आइएगा|भेजना)|(?:மறக்காம|இந்த (?:தடவை|முறை)(?:யாவது)?|லேட் பண்ணாம)(?: (?:கண்டிப்பா|சரியா|கரெக்டா))?(?: (?:வாங்க|வந்துடுங்க|வந்திடுங்க|கொண்டு வாங்க))?/,
);

/** "Give it to the guard if I'm not there": no condition for us, only the reason for the note. */
const IF_NOT_IN = any(
  /\b(?:(?:if|in ?case) (?:i(?:'?m| am)?|we(?:'?re| are)?|nobody(?:'?s| is)?|no ?one(?:'?s| is)?)|(?:when|as) i(?:'?m| am)) (?:not )?(?:there|(?:at )?home|around|available|in|reachable)\b/,
  /\b(?:agar )?(?:main|mai|mein|hum) (?:ghar (?:pe|par) )?(?:na|nahi+n?|nhi) (?:mil|hu|ho|rah)\w*(?: ghar (?:pe|par))?(?: toh?)?\b|(?:अगर )?(?:मैं|हम) (?:घर (?:पर|पे) )?(?:ना|न|नहीं|नही) (?:मिल|हु|हो|रह)\S*(?: तो)?/,
  /(?:நான் )?(?:வீட்ல )?(?:நான் )?இல்ல(?:ை)?(?:ன்னா|னா)(?:லும்)?|\b(?:naan )?(?:veetla )?illan?na\b/,
);

/** "My mom will be home, not me. That's ok na?", "gate pe guard ko de de" */
const NOT_ME =
  /,? ?\b(?:and )?not me\b|\b(?:is )?(?:that|this|it)(?:'?s| is)? (?:ok|okay|fine)(?: with you| na| right| no)? ?\?|\b(?:chalega|theek|thik) (?:hai )?na\b ?\??|(?:चलेगा|ठीक है) (?:ना|न)(?![\p{L}\p{M}]) ?\??|\bgate (?:pe|par)\b|गेट (?:पर|पे)(?![\p{L}\p{M}])/giu;

/** "Gate no 3 se aana", "flat is on 2nd floor", beside a yes. The number stays in the chat, where the desk can read it: beside an address it
 *  would be a part of the address, so courier.ts and yesAnd.ts look for it only where a time was read back. */
export const GATE = any(
  /\b(?:(?:come|enter|use|from|by|the|through|via|please|pls|aana) )*(?:back|side|front|main|rear|peeche(?: wale)?|pichl[ae]) (?:gate|entrance)\b(?! (?:is|was|band|closed|locked)\b)(?: (?:se|pe|par|la|vazhiya|side|aana|aa ?jana|aaiye|vaanga|please|pls))*/,
  /(?:पीछे|पिछले|आगे|साइड|मेन|सामने)(?: वाले)? गेट(?: (?:से|पर|पे|आना|आइए|आइएगा|आ जाना))*|(?:பின்|முன்|பின்னாடி|சைடு|மெயின்) ?(?:பக்க )?கேட்[\p{L}\p{M}]*(?: (?:வழியா|வழியாக|வாங்க|வரவும்|கிட்ட))*/u,
  /\b(?:(?:come|enter|use|from|to|by|the|my|our|at|is|flat|house|it|its|it's|we|are|i|am|on|live|stay) )*(?:gate (?:no\.?|number|num)? ?\d{1,2}|\d{1,2}(?:st|nd|rd|th) (?:floor|flr)|(?:ground|first|second|third|fourth|fifth|top) floor)\b(?: (?:se|pe|par|ke paas|me|mein|hai|h|aana|aa ?jana|aa ?jao|aaiye|aaiyega|side|please|pls|plz))*/,
  /(?:(?:घर|फ्लैट|फ़्लैट|मेरा|हमारा) )*(?:गेट (?:नंबर |नं\.? ?|न\. ?)?\d{1,2}|(?:पहली|दूसरी|तीसरी|चौथी|पाँचवीं|\d{1,2}(?:वीं)?) मंज़?िल|\d{1,2}(?:st|nd|rd|th)? ?(?:फ्लोर|फ़्लोर))(?: (?:से|पर|पे|है|में|आना|आइए|आइएगा|आ जाना))*/,
  /(?:வீடு )?(?:கேட் (?:நம்பர் |எண் )?\d{1,2}|(?:\d{1,2}(?:-?(?:வது|ஆவது|ம்))?|முதல்|இரண்டாவது|ரெண்டாவது|மூணாவது|மூன்றாவது) (?:மாடி|ஃப்ளோர்|தளம்))[\p{L}\p{M}]*(?: (?:இருக்கு|வாங்க|வந்து\S*|வரவும்|கிட்ட))*/u,
);

/** "Kal shaam ko de dena", "31 ko dena": the "ko" belongs to the time, and nobody is named who takes the parcel. */
const A_TIME_KO = new RegExp(
  `(?:${SLOT_WORD}|${DAY_PATTERNS.map((p) => p.re.source).join('|')}|\\b(?:\\d{1,2}(?:st|nd|rd|th)?|tari+kh?|baje|bje|din|time|january|jan|december|dec|weekend)\\b|तारीख|बजे|दिन)\\s+(?:ko|को)(?=\\s)`,
  'giu',
);

/** The notes in one message, each once. */
export function notesIn(said: string): Note[] {
  const text = said.replace(A_TIME_KO, ' ');
  const { wishes, left } = phoneAndBell(text);
  const rest = left.replace(ONLY_ME, ' ').replace(DOG, ' ');
  const insult = ABUSE.test(text); // "saale kutte, kal shaam bhej" keeps no dog
  const found = new Set<Note>([
    ...wishes,
    ...PATTERNS.filter(([, re]) => !(insult && re === DOG) && (re === ONLY_ME || re === DOG ? left : rest).search(re) >= 0).map(([note]) => note),
  ]);
  if (found.has('receiver')) found.delete('only_me'); // "not to the guard, give it to my wife": she is the one to name
  return NOTES.filter((n) => found.has(n));
}

const I_AM_OUT = any(
  /\b(?:(?:i|we)(?:'?m| am|'re| are|'?ll| will)? )?(?:not|won'?t|wont)(?: be)? (?:at )?(?:home|there|in|available|around)\b/,
  /\b(?:(?:main|mai|mein|me|hum) )?(?:ghar (?:pe|par|me) )?(?:nahi+n?|nhi) (?:hu|hoon|hun|rahung[ai]|rahenge|hounga|milung[ai])\b(?: ghar (?:pe|par))?/,
  /(?:(?:मैं|मै|हम) )?(?:घर (?:पर|पे|में) )?(?:नहीं|नही) (?:हूँ|हूं|हू|रहूँगा|रहूंगा|रहूँगी|रहूंगी|रहेंगे|मिलूँगा|मिलूंगा)(?![\p{L}\p{M}])/u,
  /(?:(?:நான்|நாங்க) )?(?:வீட்ல |வீட்டுல |வீட்டில் )?(?:நான் )?இருக்க ?மாட்ட(?:ேன்|ோம்)|\b(?:naan )?(?:veetla )?irukka ?maa?t+en\b/,
  /\b(?:naan )?(?:ve+t+(?:la|le|ula|il) (?:illa|illai|ille)|(?:office|velai|work|ooru|vera ooru) ?(?:la|le|ku)? iru(?:p+en|k+en|ppen))(?![a-z])/,
);
const FROM_THERE_ON = /[.,;!?।]|\b(?:but|and|so|par|lekin|magar|aur)\b|(?:पर|लेकिन|मगर|और)(?![\p{L}\p{M}])|ஆனா/iu;
/** "Not home tomorrow afternoon but my wife will take it": the afternoon suits, because somebody is there. The message without the "not home".
 *  Unless they name another time after it, or say "if": then it stays as it was said. */
export function whenOthersAreIn(text: string): string {
  const out = [...text.matchAll(I_AM_OUT)][0];
  if (!out) return text;
  const before = text.slice(0, out.index),
    after = text.slice(out.index + out[0].length);
  const others = after.slice(Math.max(0, after.search(FROM_THERE_ON)));
  const sayIf = /\b(?:if|agar|when|in case|or)\b|अगर/iu.test(before);
  return sayIf || new RegExp(SLOT_WORD, 'iu').test(others) || /\d/.test(others) || !notesIn(others).includes('receiver')
    ? text
    : `${before} ${after}`;
}

/** The message without its notes and without "please really come this time". */
export function withoutNotes(text: string): string {
  const notes = notesIn(text);
  const s = notes.includes('new_number') ? text.replace(/\+?\d[\d\s-]{8,14}/g, ' ') : text;
  const left = PATTERNS.reduce((x, [, re]) => x.replace(re, ' '), phoneAndBell(s).left).replace(JUST_COME, ' ');
  return notes.includes('receiver') ? left.replace(IF_NOT_IN, ' ').replace(NOT_ME, ' ') : left;
}
