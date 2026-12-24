// Opt-out: fixed word lists, on purpose. Legal: "STOP" means never message again, so it must not depend on a model.
// There are two ways to get it wrong: missing a STOP, and silencing a customer who only wrote "stop delaying my order".
// So a STOP is one of two things, looked for clause by clause:
//   1. a clause that says nothing but "stop", with fillers around it: "I said STOP", "ok stop please", "बंद करो"
//   2. a clause in which our messages are what must end: "don't text me", "message mat karo", "மெசேஜ் வேண்டாம்"
import { tidy, wordsOf } from './tidy.ts';

const list = (s: string) => new Set(s.split(/\s+/));

const STOP_WORDS = list('stop unsubscribe optout स्टॉप रोको நிறுத்து நிறுத்துங்க நிறுத்துங்கள் ஸ்டாப்');
/** Words that may stand next to "stop" without giving it another object. */
const FILLERS = list(
  'please pls plz kindly just now it this all that enough i said say told you already ok okay right away immediately completely sir madam bro no yes and forever here everything ' +
  'kar karo kro kardo krdo kijiye karna karein do dijiye na yaar bhai bhaiya ab abhi yeh ye sab isko maine kaha bola haan nahi bas ' +
  'कर करो करें कीजिए दो दीजिए ना यार भाई अब अभी यह ये सब इसे मैंने कहा बोला बस तुरंत कृपया प्लीज ' +
  'பண்ணு பண்ணுங்க பண்ணுங்கள் செய்யுங்க செய்யுங்கள் இதை இத இப்போ உடனே எல்லாம் போதும் ப்ளீஸ் தயவுசெய்து ' +
  // "Third time I am saying STOP", "kitni baar bolu stop karo": they said it before, and it is still a STOP.
  'how many times time second third fourth 2nd 3rd 4th am saying telling have to again ' +
  'kitni kitne baar dafa bolu bolun bolna kahu kahun phir fir कितनी कितने बार बोलूँ बोलूं कहूँ कहूं फिर எத்தனை தடவ தடவை முறை சொல்றது சொல்லணும்',
);
/** "stop" as a place, not as an instruction. */
const BUS_STOP =
  /\b(bus|metro|auto|tram|taxi|cab|truck) ?stop\b|\b(near|opp|opposite|behind|beside|at|next to) (the )?(\w+ ){0,2}stop\b|\bstop (ke|k) (paas|pass|saamne|samne|peeche|piche|bagal)|(बस|मेट्रो|ऑटो) ?स्टॉप|(பஸ்|பேருந்து|மெட்ரோ) ?(ஸ்டாப்|நிறுத்தம்?|நிறுத்தத்)/gi;

const MSG = '(?:messag\\w*|msgs?|sms(?:es)?|texts?|texting|whatsapps?|notifications?)';
const HI_MSG = '(?:मैसेज|मेसेज|संदेश|एसएमएस|व्हाट्सएप|संपर्क|कॉन्टैक्ट)(?:ों|ेज)?';
const TA_MSG = '(?:மெசேஜ்|மேசேஜ்|மெசேஜ|குறுஞ்செய்தி|செய்தி|எஸ்எம்எஸ்|தொடர்பு)(?:கள்|கள|ஸ்)?';

/** Our messages are the thing to end. The "no" has to sit next to the message word, or "message dekha, nahi chahiye" would count. */
const END_MESSAGES: RegExp[] = [
  new RegExp(`\\bstop (?:\\w+ ){0,3}${MSG}\\b|\\bstop (?:\\w+ )?(?:contacting|bothering|disturbing|spamming|pestering|harassing)\\b|\\bstop sending (?:me |us )?(?:this|these|such|any|all|more|$)`, 'i'),
  new RegExp(`\\b(?:don'?t|do not|dont|never) (?:ever )?(?:(?:call|sms|email) (?:or|and|/) )?(?:message|msg|text|contact|whatsapp|disturb|bother|spam)(?: or call)?(?: (?:me|us|again|any ?more|further|here|this number|on this|my (?:number|phone))\\b| ?$)`, 'i'),
  new RegExp(`\\b(?:don'?t|do not|dont|never) (?:want|need|like|send|wish) (?:(?:me|to|get|receive|any|more|your|these|such|further|the) ){0,4}${MSG}\\b`, 'i'),
  new RegExp(`\\bno (?:more|further) (?:${MSG}|contact|communication)|^no ${MSG}(?: please| pls)?$`, 'i'),
  /\b(remove|delete) (me from|my (number|no|contact)|this number)\b|\btake me off\b|\bunsubscribe\b|\bopt ?out\b|\bleave me alone\b|\bdo not disturb\b|\bdisturb (mat|na) (kar\w*|kr\w*|kijiye)\b|डिस्टर्ब (मत|न|ना) कर|\bnumber (hata|delete|remove)|\b(mujhe|number) block kar/i,
  new RegExp(`\\b(?:message|msg|sms|whatsapp|contact)\\w*(?: karna| bhejna| krna)? (?:mat|na|nahi+n?|nhi|bandh?|roko|rok) ?(?:kar\\w*|kr\\w*|bhej\\w*|kijiye|chahiye|ho|do|dijiye|$)`, 'i'),
  new RegExp(`\\b(?:mat|na|bandh?) (?:kar\\w*|kr\\w*|bhej\\w*)(?: do)? (?:(?:ye|yeh|mujhe|aur|itne) )?(?:message|msg|sms|whatsapp|contact)|\\bbhejna bandh?\\b|\\b(?:message|msg|sms)\\w* (?:vendam?|pannad\\w+|anupp?ad\\w+|panna vendam?)\\b`, 'i'),
  new RegExp(`${HI_MSG}(?: भेजना| करना)? (?:मत|बंद|नहीं चाहिए|चाहिए नहीं|(?:न|ना|नहीं) (?:भेज|कर))|(?:मत|बंद|न|ना) (?:भेज|कर)\\S*(?: दो)? (?:ये |यह |मुझे )?${HI_MSG}|भेजना बंद|(?:मेरा )?नंबर (?:हटा|डिलीट|ब्लॉक)`),
  new RegExp(`${TA_MSG}(?: எதுவும்)?(?: அனுப்ப| பண்ண| கொள்ள| செய்ய| அனுப்புவதை| அனுப்புறத)? ?(?:வேண்டாம்|வேணாம்|அனுப்பாத|பண்ணாத|செய்யாத|கொள்ளாத|நிறுத்து)|இனி(?:மேல்|மே)? (?:எதுவும் )?அனுப்ப(?:ாதீ| ?வேண்டாம்)|நம்பரை? (?:நீக்கு|எடுத்து|டெலீட்)`),
];

/** "Stop. Deliver tomorrow evening": the bare stop is about something else, because they ask for a delivery. */
const ASKS_FOR_DELIVERY = /\b(deliver|come|bring|send it|bhej do|aa ?jao|aana|kal|parso|tomorrow|today)\b|भेज दो|आ जा|कल|परसों|நாளை|வாங்க|கொண்டு/i;

export function isOptOut(text: string): boolean {
  const s = tidy(text).replace(BUS_STOP, ' ').replace(/\bopt[ -]?out\b/gi, 'optout').replace(/ऑप्ट ?आउट/g, 'optout');
  const clauses = s.split(/[.,;:!?।()"\n]+/).map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (clauses.some((c) => END_MESSAGES.some((re) => re.test(c)))) return true;
  const bareStop = (c: string) => {
    const words = wordsOf(c);
    // "Band karo", also as "ye sab band karo" and "band karo ye sab": stop all this.
    const closing = /^((ye|yeh|ab|sab|bas) )*(band|bandh) (karo|kro|kar do|kardo|kijiye)( (ye|yeh|sab|ab|yaar|bhai))*$|^((ये|यह|अब|सब|बस) )*बंद (करो|करें|कर दो|कीजिए)( (ये|यह|सब|अब))*$/i.test(words.join(' '));
    return closing || (words.some((w) => STOP_WORDS.has(w)) && words.every((w) => STOP_WORDS.has(w) || FILLERS.has(w)));
  };
  return clauses.some(bareStop) && !clauses.some((c) => !bareStop(c) && ASKS_FOR_DELIVERY.test(c));
}
