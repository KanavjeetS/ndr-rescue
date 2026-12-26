// Phones produce the same words in different characters: curly quotes, Hindi or Tamil digits, invisible joiners.
// Every reader below works on this one plain form. The message itself is stored exactly as the customer typed it.
/** A longer message is stored whole, but only its beginning and its end are read: a STOP may be the last word. */
const MAX_READ = 600;
const readable = (text: string) => (text.length > MAX_READ ? text.slice(0, MAX_READ - 200) + '. ' + text.slice(-200) : text);

/** What we keep of one message. Of a longer one the middle goes and never the end: "... and STOP" has to reach us. */
export const kept = (text: unknown): string => {
  const all = String(text ?? '');
  return all.length > 2000 ? all.slice(0, 1790) + ' ... ' + all.slice(-200) : all;
};

/** Everyday spellings on a phone keyboard. The word lists behind us need to know one form only. */
const SPELLINGS: [RegExp, string][] = [
  [/(?<![\p{L}\p{M}])(?:नही|नहि|नहिं)(?![\p{L}\p{M}])/gu, 'नहीं'],
  [/(?<![\p{L}\p{M}])(?:मैने|मेने|मेंने)(?![\p{L}\p{M}])/gu, 'मैंने'],
  [/(?<![\p{L}\p{M}])(?:आर्डर|ओर्डर|ऑडर|आडर)(?![\p{L}\p{M}])/gu, 'ऑर्डर'],
  [/(?<![\p{L}\p{M}])वाप[िी]स(?![\p{L}\p{M}])/gu, 'वापस'],
  [/(?<![\p{L}\p{M}])(?:सुभह|सुबाह|सुबहा|शुबह)(?![\p{L}\p{M}])/gu, 'सुबह'],
  [/சாய்ங்கால/gu, 'சாயங்கால'],
  [/நாளைக்கி(?![\p{L}\p{M}])/gu, 'நாளைக்கு'],
  [/(?<![\p{L}\p{M}])करदो(?![\p{L}\p{M}])/gu, 'कर दो'],
  [/பன்ன/gu, 'பண்ண'],
  [/பன்ணு|பன்னு(?=ங்க)/gu, 'பண்ணு'],
];

export function tidy(text: string): string {
  return SPELLINGS.reduce(
    (t, [from, to]) => t.replace(from, to),
    readable(text)
      .normalize('NFC')
      // Signs nobody sees: joiners, marks for the writing direction. And the private signs, which our own readers use for days and times.
      .replace(/\p{Cf}/gu, '')
      .replace(/[\uE000-\uF8FF]/g, ' ')
      .replace(/\u00A0/g, ' ')
      .replace(/[\u2018\u2019\u02BC]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
      .replace(/[\u0BE6-\u0BEF]/g, (d) => String(d.charCodeAt(0) - 0x0be6))
      // "Phone 1st, then come up" names no date.
      .replace(/\b(call|phone|ring|fone)( me| us)? 1st\b/gi, '$1$2 first')
      // "Tomorrow am", "friday am". Not "tomorrow am at home"
      .replace(
        /\b(tomorrow|tmrw|tmr|today|kal|(?:mon|tues|wednes|thurs|fri|satur|sun)day) am(?=\s*(?:$|[,.!?]|ok\b|is\b|please\b|pls\b|ko\b|works\b))/gi,
        '$1 morning',
      )
      // No real message repeats a sign fifty times, and such runs are what makes text patterns slow.
      .replace(/([\p{M}])\1{2,}/gu, '$1')
      .replace(/(\d{20})\d+/g, '$1')
      .replace(/(?<![\p{L}\p{M}])([\p{L}\p{M}]{1,12})(?:[\s,.!?]+\1(?![\p{L}\p{M}])){4,}/giu, '$1 $1 $1')
      .replace(/([\p{L}])\1{5,}/gu, '$1$1$1')
      .replace(/([\p{L}\p{M}]{2,8}?)\1{4,}/gu, '$1$1')
      // A new line separates parts, like a comma: "Flat 5 / Rose Villa / 411045".
      .replace(/[^\S\n]+/g, ' ')
      .replace(/([^\s.,;:!?।]) ?\n\s*/g, '$1, ')
      .replace(/\s+/g, ' ')
      .replace(/(?: ?[,;]){2,}/g, ',')
      .replace(/([.!?।-])\1{2,}/g, '$1$1')
      .trim(),
  );
}

const COURTESY =
  '(?:please|pls|plz|plss|kindly|sir|sirji|madam|mam|bhai|bhaiya|bhaiyya|yaar|yaa?r|arre|are bhai|ji|anna|akka|thambi|bro|dear|thanks|thank you|thx|जी|प्लीज़?|सर|मैडम|भाई|भैया|यार|अरे|கொஞ்சம்|சார்|மேடம்|ப்ளீஸ்|அண்ணா|அக்கா)';
const IN_FRONT = new RegExp(`^(?:[^\\p{L}\\p{M}\\p{N}]*${COURTESY}(?![\\p{L}\\p{M}\\p{N}'])[\\s,.!]*)+`, 'iu');
const BEHIND = new RegExp(`(?:[\\s,.!]+${COURTESY}(?=[\\s,.!]|$))+[\\s,.!]*$`, 'iu');
/** "Sir, dont send again please" is "dont send again". A politeness at either end must not hide what the message says. Not for
 *  addresses: "Anna Nagar". A message that is nothing but polite stays as it is. */
export const withoutCourtesy = (text: string): string => text.replace(IN_FRONT, '').replace(BEHIND, '').trim() || text;

/** Emoji say something beside a yes. In a house line they would be sent to the courier. */
export const withoutEmoji = (text: string): string =>
  text
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u20E3]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '');

/** The words of a message, in any script. Punctuation, digits and emoji are dropped. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);
}
