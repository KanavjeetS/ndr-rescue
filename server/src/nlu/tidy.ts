// Phones produce the same words in different characters: curly quotes, Hindi or Tamil digits, invisible joiners.
// Every reader below works on this one plain form. The message itself is stored exactly as the customer typed it.
/** A longer message is stored whole, but only its beginning and its end are read: a STOP may be the last word. */
const MAX_READ = 600;
const readable = (text: string) => (text.length > MAX_READ ? text.slice(0, MAX_READ - 200) + '. ' + text.slice(-200) : text);

/** Everyday spellings on a phone keyboard. The word lists behind us need to know one form only. */
const SPELLINGS: [RegExp, string][] = [
  [/(?<![\p{L}\p{M}])(?:नही|नहि|नहिं)(?![\p{L}\p{M}])/gu, 'नहीं'],
  [/(?<![\p{L}\p{M}])(?:मैने|मेने|मेंने)(?![\p{L}\p{M}])/gu, 'मैंने'],
  [/(?<![\p{L}\p{M}])(?:आर्डर|ओर्डर|ऑडर|आडर)(?![\p{L}\p{M}])/gu, 'ऑर्डर'],
  [/(?<![\p{L}\p{M}])वाप[िी]स(?![\p{L}\p{M}])/gu, 'वापस'],
  [/பன்ன/gu, 'பண்ண'],
  [/பன்ணு|பன்னு(?=ங்க)/gu, 'பண்ணு'],
];

export function tidy(text: string): string {
  return SPELLINGS.reduce(
    (t, [from, to]) => t.replace(from, to),
    readable(text)
      .normalize('NFC')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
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
      // A new line separates parts, like a comma: "Flat 5 / Rose Villa / 411045".
      .replace(/[^\S\n]+/g, ' ')
      .replace(/([^\s.,;:!?।]) ?\n\s*/g, '$1, ')
      .replace(/\s+/g, ' ')
      .replace(/(?: ?[,;]){2,}/g, ',')
      .replace(/([.!?।-])\1{2,}/g, '$1$1')
      .trim(),
  );
}

/** The words of a message, in any script. Punctuation, digits and emoji are dropped. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);
}
