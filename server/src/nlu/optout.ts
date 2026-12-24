// Opt-out: a fixed list of patterns, on purpose.
// Legal: "STOP" means never message again. It must not depend on a model's mood.
// Two ways to get it wrong: missing a STOP, and silencing a customer who only wrote "near the bus stop".
import { tidy } from './tidy.ts';

/** "stop" as a place, not as an instruction. Removed before the patterns run. */
const BUS_STOP =
  /\b(bus|metro|auto|tram|taxi|cab|truck)\s*stop\b|\b(near|opp(osite)?|behind|beside|at|next to)\s+(the\s+)?(\w+\s+){0,2}stop\b|\bstop\s+(ke|k)\s+(paas|pass|saamne|samne|peeche|piche|bagal)|(बस|मेट्रो|ऑटो)\s*(स्टॉप|स्टॉप)|(பஸ்|பேருந்து|மெட்ரோ)\s*(ஸ்டாப்|நிறுத்தம்?|நிறுத்தத்)/gi;

/** "Stop" about something other than our messages: anger ("stop wasting my time") or the parcel ("stop the delivery"). */
const OTHER_STOP = '(?!\\s+(?:wasting|cheating|lying|fooling|playing|joking|acting|being|the\\b|this\\s+(?:order|delivery|nonsense)|my\\s+(?:order|parcel)|delivery|delivering|order|parcel|shipment|courier|it\\s+at|at|by|near))';

const NOT = "(?:don'?t|do not|dont|never)";
const MESSAGES = '(?:messag\\w*|msgs?|sms(?:es)?|texts?|texting|whatsapps?)';

const OPT_OUT: RegExp[] = [
  // The word on its own, or at the start of a short message: "STOP", "Stop!!! Enough", "stop kar do yaar".
  /^[^\p{L}\p{N}]*(stop|unsubscribe|opt\s?out|स्टॉप|रोको|நிறுத்து(ங்கள்|ங்க)?|ஸ்டாப்)[^\p{L}\p{N}]*$/iu,
  new RegExp(`^[^\\p{L}\\p{N}]*(?:(?:please|pls|plz|kindly|just)\\s+)?stop\\b${OTHER_STOP}(?:[^\\p{L}]+[\\p{L}\\p{M}]+){0,4}[^\\p{L}]*$`, 'iu'),
  // "Stop" with our messages as its object, inside one clause.
  new RegExp(`\\bstop\\b[^,.;!?]{0,25}\\b(?:${MESSAGES}|bhej\\w*|contact\\w*|sending|bothering|disturbing|spamming|pestering|harassing)`, 'i'),
  /\b(unsubscribe|opt\s?out|do not disturb)\b/i,
  // "Don't message me", "I don't want any messages", "no more messages".
  new RegExp(`\\b${NOT}\\s+(?:ever\\s+)?(?:message|msg|text|contact|whatsapp)\\b(?!\\s+my\\s+(?!number|phone))`, 'i'),
  new RegExp(`\\b${NOT}\\s+(?:want|need|like|send|wish)\\s+(?:(?:me|to|get|receive|any|more|your|these|such|further|the)\\s+){0,4}${MESSAGES}\\b`, 'i'),
  new RegExp(`\\bno\\s+(?:more|further)\\s+${MESSAGES}|^\\W*no\\s+${MESSAGES}(?:\\s+(?:please|pls))?\\W*$`, 'i'),
  /\b(remove|delete)\s+(my|this)\s+(number|no\b|contact)|take me off|\bnumber\s+(hata|delete|remove)|\bleave me alone\b|\bno (more|further) (contact|communication)|\b(mujhe|number) block kar/i,
  // Hinglish: the messages must be what is to end, so "message dekha, ghar band tha" is not one of these.
  /\b(message|msg|sms|whatsapp)\w*\b[^,.;!?]{0,15}\b(roko|rok (do|dijiye)|bandh? (karo|kar|kijiye|karna|kardo|krdo|ho))/i,
  /\bbandh?\s*(karo|kar ?do|kijiye|karna)\b[^,.;!?]{0,20}\b(message|msg|sms|whatsapp)/i,
  /\b(message|msg|sms|whatsapp|contact)\w*\s*(mat|na|nahi+n?|nhi)\s*(karo|kare|karein|bhejo|bheje|karna|bhejna|kijiye|kariye|chahiye)|bhejna band|(message|msg) band/i,
  /\b(message|msg|sms|whatsapp)\w*\s+(vendam?|pannad\w+|anupp?ad\w+|panna vendam?)\b/i,
  // Hindi and Tamil.
  /(मैसेज|मेसेज|संदेश|एसएमएस|व्हाट्सएप)[^,.।!?]{0,12}(मत|बंद|चाहिए नहीं|नहीं चाहिए|(न|ना|नहीं) (भेज|कर))|भेजना बंद|(संपर्क|कॉन्टैक्ट) (मत|न|ना|नहीं) (कर|कीजिए)|^\s*स्टॉप (करो|करें|कीजिए|कर दो)|(मेरा )?नंबर (हटा|डिलीट|ब्लॉक)/,
  /(மெசேஜ்|மேசேஜ்|மெசேஜ|செய்தி|குறுஞ்செய்தி|தொடர்பு)[^,.!?]{0,20}(வேண்டாம்|அனுப்பாத|பண்ணாத|செய்யாத|கொள்ளாத|நிறுத்து)|இனி(மேல்|மே)?\s+(எதுவும்\s+)?அனுப்ப(ாதீ|\s*வேண்டாம்)|^\s*ஸ்டாப் (பண்ணு|செய்யு)|நம்பரை? (நீக்கு|எடுத்து|டெலீட்)/,
];

export function isOptOut(text: string): boolean {
  const s = tidy(text).trim().replace(BUS_STOP, ' ');
  return OPT_OUT.some((re) => re.test(s));
}
