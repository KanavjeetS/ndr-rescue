// What a customer asks of the courier besides the day and the time: "call me first", "ring the bell loudly", "not that boy again".
// It changes nothing in what we book, so it may stand beside a yes. It travels with the booking as a fixed sentence
// (writeback/outbox.ts), never in the customer's own words: those could hold a phone number or a name.
import { CALL_FIRST } from './confirm.ts';

export const NOTES = ['no_call', 'call_first', 'no_bell', 'bell', 'care', 'other_rider', 'receiver', 'new_number'] as const;
export type Note = (typeof NOTES)[number];

const any = (...parts: (RegExp | string)[]) => new RegExp(parts.map((p) => (typeof p === 'string' ? p : p.source)).join('|'), 'giu');

const FAMILY = 'mother|father|mom|mum|dad|wife|husband|brother|bro|sister|sis|son|daughter|uncle|aunty|aunt|cousin|friend|roommate|flatmate|neighbou?r|maid|driver|guard|watch ?man|security|family|parents|mummy|papa';
const FAMILY_HI = 'मम्मी|मम्मा|माँ|मां|पापा|पिताजी|पत्नी|पति|भाई|भैया|बहन|दीदी|बेटा|बेटी|बेटे|चाचा|चाची|पड़ोसी|गार्ड|वॉचमैन|चौकीदार|घर वाले|कोई और';
const FAMILY_TA = 'அம்மா|அப்பா|மனைவி|கணவர்|வீட்டுக்காரர்|தம்பி|தங்கச்சி|அண்ணன்|அண்ணா|அக்கா|பையன்|பொண்ணு|மகன்|மகள்|பக்கத்து வீட்\\S*|வாட்ச்மேன்|செக்யூரிட்டி';
/** "Is order ko mat bhejo" refuses the parcel. "Us ladke ko mat bhejna" is about the person who came. */
const NOT_A_THING = '(?!(?: \\S+){0,2} ?(?:order|parcel|sa+ma+n|product|message|msg|link|ऑर्डर|पार्सल|सामान|मैसेज|लिंक)(?![\\p{L}\\p{M}]))';

const PATTERNS: [Note, RegExp][] = [
  // The two "do not" come first: "don't call me before coming" holds the words of "call me before coming".
  ['no_call', any(
    /\b(?:do ?n[o']?t|dont|do not|never|no need to|without) (?:call(?:ing)?|phon(?:e|ing)|ring(?:ing)? me)\b(?: me| us)?(?: (?:before|when|while|on) (?:he |you |they |u )?(?:com\w+|reach\w*|arriv\w*|deliver\w*))?(?:[, ]+(?:the |my )?(?:baby|kid|child)[^.?!,]{0,24})?/,
    /(?:\b(?:aane|aney|aana) (?:se|ke) pe?hle )?\b(?:call|phone|fone)(?: \w+)? (?:mat|mt|na|nahi+n?) (?:kar|kr|kijiye)(?!\w* (?:pa|sak|rah))\w*(?:[, ]+(?:baby|bachch?a|bacha)[^.?!,]{0,24})?/,
    /(?:आने (?:से|के) पहले )?(?:कॉल|फ़ोन|फोन) (?:मत|न|ना|नहीं) (?:करना|करो|करिए|करें|कीजिए|करिएगा)|(?:(?:வரும்\s?போது|வர்றதுக்கு முன்னாடி|வரதுக்கு முன்னாடி) )?(?:கால்|போன்|ஃபோன்) (?:பண்ணாதீ\S*|(?:பண்ண|செய்ய) (?:வேண்டாம்|வேணாம்))/,
  )],
  ['call_first', CALL_FIRST],
  ['no_bell', any(
    /\b(?:do ?n[o']?t|dont|do not|no need to|without) (?:ring(?:ing)?|press(?:ing)?|knock(?:ing)?)\b(?: (?:the|my|door|loud\w*))*(?: ?bell| ?door)?(?:[, ]+(?:the |my )?(?:baby|kid|child)[^.?!,]{0,24})?/,
    /\b(?:bell|ghanti)(?: \w+)? (?:mat|mt|na|nahi+n?) (?:baja|bja|maar|daba)\w*(?:[, ]+(?:baby|bachch?a|bacha)[^.?!,]{0,24})?|\bbell adikka(?:dheenga|adhinga|dhinga| vendam| venam)\b/,
    /(?:घंटी|बेल)(?: \S+)? (?:मत|न|ना|नहीं) (?:बजा|दबा)\S*|(?:பெல்|காலிங் பெல்)(?: \S+)? (?:அடிக்காதீ\S*|அடிக்க வேண்டாம்|அடிக்க வேணாம்)/,
  )],
  ['bell', any(
    /\b(?:ring|press|knock)\b[^.?!,]{0,20}\b(?:bell|door|loud\w*)\b(?:[^.?!,]{0,8}\bloud\w*)?|\bknock\b|\b(?:forget|remember|about) (?:the |to ring the )?bell\b|\bbell (?:loud\w*|properly|2 times|twice)\b/,
    // Why they ask: "I don't hear so well".
    /\b(?:(?:i|she|he|we|mummy|papa|mother|father|mom|dad)(?: \w+)? )?(?:do ?n[o']?t|dont|can'?t|cant|cannot|does ?n[o']?t) hear(?: (?:so|very|too|that|the|it|bell|well|much|properly))*|\bhard of hearing\b|\b(?:kam|kum|nahi+n?|nhi) (?:sunai|sunta|sunti|sunte)\b(?: (?:deta|de|dete|hai|h))*/,
    /\b(?:bell|ghanti)(?: \w+){0,2} (?:baja|bja|maar|daba)\w*(?: (?:dena|do|dijiye|dijiyega))?|\bbell (?:nalla |sathama )?adi(?:nga|kka)\w*(?: sollunga)?/,
    /(?:घंटी|बेल)(?: \S+){0,2} (?:बजा|दबा)\S*(?: (?:देना|दो|दीजिए|दीजिएगा))?|(?:कम|नहीं) सुना(?:ई)? (?:देता|देती|पड़ता)(?: है)?/,
    /(?:காலிங் )?பெல்(?:லை)?(?: \S+){0,2} அடி\S*(?: சொல்லுங்க\S*)?|காது (?:சரியா |சரியாக )?கேட்காது/,
  )],
  ['care', any(
    /\bhandle (?:it |this )?(?:with care|carefully|gently)\b|\bcareful(?:ly)?\b(?: with (?:it|the (?:box|parcel|package)))?|\b(?:it is |it'?s )?(?:fragile|glass item|breakable)\b|\b(?:do ?n[o']?t|dont) (?:break|damage|throw|drop) (?:it|the \w+)\b/,
    /\b(?:sambha+l|sambhaal|smbhal) ?(?:kar|ke|kr)\b(?: (?:la\w*|le aa\w*|rakh\w*|deliver\w*))?|\b(?:dhyan|dhyaan|aaram) se (?:la\w*|le aa\w*|rakh\w*|deliver\w*)|\b(?:tootna|tutna|toote|tute) (?:nahi+n?|nhi|na)(?: chahiye)?|\b(?:paththirama|pathirama|bathirama|jaakiradhaiya)\w*/,
    /(?:सँभाल|संभाल|सम्भाल) ?(?:कर|के)(?: \S*ला\S*)?|(?:ध्यान|आराम) से (?:ला|ले आ|रख)\S*|(?:பத்திரமா|ஜாக்கிரதையா|கவனமா)\S*(?: (?:கொண்டு|எடுத்து)\S*)?/,
  )],
  ['other_rider', any(
    /\b(?:send |some ?|get )?(?:(?:some|an)?other|different|new) (?:delivery |courier )?(?:boy|guy|man|person|agent|rider|fellow)\b(?: this time)?(?:[, ]+not (?:the )?same (?:one|boy|guy|person|fellow))?|\bnot (?:the |that )?same (?:boy|guy|man|person|fellow|rider)\b|\b(?:do ?n[o']?t|dont|never) send (?:(?:the )?same|that) (?:one|boy|guy|man|person|fellow|rider|idiot)\b|\bsend someone else\b/,
    '\\b(?:dus[r]?[ae]|doosr[ae]|koi aur|kisi aur|kisi dus[r]?e|naye?|alag) (?:delivery |courier )?(?:ladk[ae]|boy|band[ae]|aadmi|admi|wal[ae]|rider)(?: ko)?(?: (?:bhej\\w*|aa?y?e|aana)(?: (?:do|dena|dijiye|dijiyega))?)?|\\b(?:koi aur|kisi aur ko|kisi dus[r]?e ko) (?:bhej\\w*|aa?y?e)(?: (?:do|dena|dijiye))?',
    `\\b(?:us|usi|is|isi|wahi|same|wo|woh|vo)\\b${NOT_A_THING}(?: \\w+){0,3} (?:mat|mt|na|nahi+n?|nhi) bhej\\w*|\\b(?:vera|ve+re) (?:aa?l|paiya\\w*|aala|oruth\\w*)(?: anupp\\w*)?|\\bandh?a (?:aal|aala|paiya\\w*) (?:venam|vendam|anuppadh?\\w*)`,
    '(?:किसी )?(?:दूसर[ाे]|दुसर[ाे]|कोई और|किसी और|नए|अलग) (?:डिलीवरी |कूरियर )?(?:लड़के|लड़का|बॉय|बंदे|बंदा|आदमी|वाले)(?: को)?(?: (?:भेज|आए|आना)\\S*(?: (?:दो|देना|दीजिए|दीजिएगा))?)?|(?:कोई और|किसी और को|किसी दूसरे को) (?:भेज|आए)\\S*(?: (?:दो|देना|दीजिए))?',
    `(?<![\\p{L}\\p{M}])(?:उस|उसी|इस|इसी|वही)(?![\\p{L}\\p{M}])${NOT_A_THING}(?: \\S+){0,3} (?:मत|न|ना|नहीं) भेज\\S*|(?:வேற|வேறு) (?:ஆள்|ஆளை?|பையன்\\S*|பையனை?|ஒருத்த\\S*|டெலிவரி பாய்)(?: (?:அனுப்பு|வர)\\S*)?|(?:அந்த|அதே) (?:ஆள்|ஆளை?|பையன்\\S*|பையனை?) (?:வேண்டாம்|வேணாம்|அனுப்பாதீ\\S*|அனுப்ப வேண்டாம்)`,
  )],
  // Somebody else is named as the one who will be there. Asking whether that is allowed is the topic `receiver` in talk.ts.
  ['receiver', any(
    `\\b(?:(?:my|our|his|her|the) )?(?:${FAMILY})(?: \\w+)? (?:will|can|is going to|'?ll) (?:collect|take|receive|accept|pay|be (?:there|home|at home))(?: (?:it|the parcel|and \\w+|cash|for me|from him))*|\\b(?:she|he|they)(?:'?ll| will| can) (?:collect|take|receive|accept|pay)(?: (?:it|the parcel|and \\w+|cash))*|\\bgive (?:it )?to (?:my |our |the )?(?:${FAMILY})\\b|\\b(?:his|her) name is \\w+`,
    '\\b(?:mummy|mumm[yi]|maa|papa|bhai|bhaiya|behen|bahan|didi|biwi|wife|pati|husband|beta|beti|bete|ghar wale|koi aur|padosi|guard|watchman)(?: \\w+){0,2} (?:le (?:lega|legi|lenge|lengi)|ghar (?:pe|par) (?:hoga|hogi|honge|rahega|rahegi|rahenge))\\b(?: (?:parcel|order))?|\\b(?:thambi|thangachi|anna|akka|amma|appa|paiyan|ponnu|husband|wife)(?: \\w+){0,2} vaa?ngi(?:k|p|du)\\w*',
    `(?:${FAMILY_HI})(?: \\S+){0,2} (?:ले )?(?:लेगा|लेगी|लेंगे|लेंगी)|(?:${FAMILY_HI})(?: \\S+){0,2} घर (?:पर|पे) (?:होगा|होगी|होंगे|रहेगा|रहेगी|रहेंगे)|(?:${FAMILY_HI}) को दे (?:देना|दो|दीजिए|दीजिएगा)`,
    `(?:${FAMILY_TA})(?: \\S+){0,2} (?:வாங்கி\\S*|இருப்பா\\S*)|(?:${FAMILY_TA})(?:கிட்ட| கிட்ட|ிடம்|விடம்) (?:கொடு|குடு)\\S*|(?:${FAMILY_TA}) (?:பேரு|பேர்|பெயர்) \\S+|(?:cash|கேஷ்|காசு|பணம்) (?:அவர்|அவங்க|அவன்|அவள்|அவ)\\S* ?கிட்ட (?:இருக்கும்|இருக்கு|குடுத்\\S*)`,
  )],
  // We write to the number on the order and cannot change it. The courier should know that it is an old one.
  ['new_number', any(
    /\b(?:my )?(?:number|phone|sim) (?:is |has |got )?(?:been )?changed\b|\b(?:(?:call|use|contact|note|save|update) (?:\w+ ){0,2})?(?:my )?new (?:number|phone no|mobile|contact)(?: no)?\b(?: is)?(?:[: ]+\+?\d[\d\s-]{8,14})?|\b(?:old|this) (?:number|sim|phone) (?:is |will be )?(?:closed|off|not working|switched off)\b/,
    /\b(?:naya|naye|nya|dus[r]?a) (?:number|no|nambar)\b(?: (?:hai|he|note|likh\w*|save|kar\w*|pe|par|call|phone))*(?:[: ]+\+?\d[\d\s-]{8,14})?|\bnumber (?:badal|change ho)\w*(?: (?:gaya|gya|liya|hai))*|\bpurana (?:number|wala|sim) (?:band|off)\b(?: (?:hai|h|ho|gaya))*|\bpudhu (?:number|nambar)\b/,
    /(?:नया|नए|नये|दूसरा|दूसरे) (?:नंबर|नम्बर|नं)(?![\p{L}\p{M}])(?: (?:है|नोट|लिख|सेव|पर|पे|कॉल|फ़ोन|फोन|ही|कर)\S*)*(?:[: ]+\+?\d[\d\s-]{8,14})?|(?:नंबर|नम्बर) (?:बदल|चेंज)\S*(?: (?:गया|लिया|है))*|पुराना (?:नंबर |वाला )?बंद(?: (?:है|हो गया))?|(?:புது|புதிய) (?:நம்பர்|எண்)\S*|(?:நம்பர்|எண்) (?:மாறி|மாத்தி)\S*/u,
  )],
];

/** "This time really come", "don't be late": said to the courier, but nothing one could write down for them. */
const JUST_COME = any(
  /\b(?:please |pls )?(?:come|bring it|send it|deliver it|deliver) (?:fast|quick(?:ly)?|soon|asap)\b|\bjaldi (?:se )?(?:aana|bhej ?(?:na|do|dena)|le aana|aa ?jana)\b|जल्दी (?:से )?(?:आना|भेज(?:ना| दो| देना)|ले आना)|(?:சீக்கிரம்|சீக்கிரமா) (?:வாங்க|அனுப்புங்க|கொண்டு \S+)/,
  /\b(?:but |and |please |pls )*(?:this time|atleast this time|at least this time)(?: (?:please|pls|really|actually|surely|for real|on time|properly|do|come|deliver))*\b|\b(?:please |pls )?(?:do ?n[o']?t|dont) (?:be (?:so |too )?late|come late|delay(?: it)?|forget|miss(?: it)?|make me wait)(?: (?:again|this time|please|pls))*\b|\b(?:come|be|deliver) on time\b|\bi (?:will|'?ll) (?:be )?wait(?:ing)?\b(?: for (?:you|it|him))?|\bhope (?:you|he|they|it)(?:'?ll| will)? (?:really |actually )?(?:come|comes)(?: this time)?\b/,
  /\b(?:is ?baar|iss? ?bar|abki ?baa?r|ab ?ki ?baa?r)(?: (?:sach|sahi|pakka|zaroor|zarur|jarur|time|wakt|please|pls|to|toh|me|mein|se|pe|par))*(?: (?:aana|aa ?jana|aaiyega|aa ?jaiyega|bhejna|bhej dena|le aana|deliver kar\w*))?\b|\b(?:late|der) (?:mat|na|nahi) (?:kar|ho)\w*\b|\btime (?:pe|par|se) (?:aana|aa ?jana|aaiyega|aa ?jaiyega|bhejna)\b|\bbhool\w* (?:mat|na)\b|\b(?:indh?a|intha) (?:thadava|vaati|murai)(?: \w+)? ?(?:vaa?nga|vand\w*)\b/,
  /(?:इस बार|इसबार|अबकी बार|अब की बार)(?: (?:सच|सही|पक्का|ज़रूर|जरूर|टाइम|समय|में|से|पर|पे|तो))*(?: (?:आना|आ जाना|आइएगा|आ जाइएगा|भेजना|भेज देना|ले आना))?|(?:देर|लेट) (?:मत|न|ना) (?:कर|हो)\S*|(?:टाइम|समय) (?:पर|पे|से) (?:आना|आ जाना|आइएगा|भेजना)|(?:மறக்காம|இந்த (?:தடவை|முறை)(?:யாவது)?|லேட் பண்ணாம)(?: (?:கண்டிப்பா|சரியா|கரெக்டா))?(?: (?:வாங்க|வந்துடுங்க|வந்திடுங்க|கொண்டு வாங்க))?/,
);

/** The notes in one message, each once. */
export function notesIn(text: string): Note[] {
  let s = text;
  return PATTERNS.filter(([note, re]) => {
    const left = s.replace(re, ' ');
    if (left === s) return false;
    if (note === 'no_call' || note === 'no_bell') s = left; // or "do not ring the bell" would also ask for the bell
    return true;
  }).map(([note]) => note);
}

/** The message without its notes and without "please really come this time". */
export function withoutNotes(text: string): string {
  const s = notesIn(text).includes('new_number') ? text.replace(/\+?\d[\d\s-]{8,14}/g, ' ') : text;
  return PATTERNS.reduce((left, [, re]) => left.replace(re, ' '), s).replace(JUST_COME, ' ');
}
