// One message, several wishes: which day, which time and which outcome counts when a customer names more than one.
import type { Understanding } from '../types.ts';
import { doNotReturn } from './confirm.ts';
import { aboutMoney, dropNegatedDays, extractDay, withoutDayAndSlot } from './dates.ts';
import { dropNegatedSlots, extractSlot } from './hours.ts';
import { ASKS, BRING, CLAUSE, DELIVERY, MISTAKE, NEGATIVE, ORDERED, PREPAID, REFUSAL, REFUSAL_NEGATED, WANTS_IT } from './ruleWords.ts';
import { wordsOf } from './tidy.ts';

const TAKES_BACK =
  /(?<=^|[.,;!?।\n]\s*)(?:(?:no|wait|sorry|sry|actually|ruko|arr?ey?|nahi+n?|nhi|illa|नहीं|नही|रुको|सॉरी|இல்ல|இல்லை)(?![\p{L}\p{M}])(?!\s+(?:to+h?|तो|cha+hi))[\s,.!]*)+/giu;
/** "Tomorrow please. No wait, Wednesday": only what comes after they took it back, if it names one as well. */
export function lastWord<T>(text: string, read: (s: string) => T | undefined): string {
  const parts = text.split(TAKES_BACK).filter((x) => read(x) !== undefined);
  return parts.length > 1 ? parts.at(-1)! : text;
}

/** Reads a day or a slot. When a message names two, the one in a clause that asks for something counts, not the one that explains why. */
export function requested<T>(text: string, read: (s: string) => T | undefined): T | undefined {
  const last = read(text);
  const clauses = text.split(CLAUSE).filter((x) => read(x) !== undefined);
  if (new Set(clauses.map((x) => JSON.stringify(read(x)))).size < 2) return last;
  const asking = clauses.filter((x) => (ASKS.test(x) || DELIVERY.test(x)) && !NEGATIVE.test(x) && !aboutMoney(x)).pop();
  return asking ? read(asking) : last;
}

type Wish = { intent: 'rto' | 'prepaid' | 'reschedule' | 'yes'; day?: Understanding['day']; slot?: Understanding['slot'] };

/**
 * One message, two wishes: "my father refused it, but I want it. Come tomorrow morning."
 * People end with what they want, so the last clause that asks for exactly one thing counts. It is read back before any write.
 */
export function lastWish(text: string, now: Date): Wish | undefined {
  for (const clause of text.split(CLAUSE).reverse()) {
    const c = clause.toLowerCase();
    const day = extractDay(clause, now);
    const slot = extractSlot(clause);
    const refuses =
      REFUSAL.test(dropNegatedSlots(dropNegatedDays(c))) && !REFUSAL_NEGATED.test(c) && !doNotReturn(c) && !(MISTAKE.test(c) && !ORDERED.test(c));
    const wishes: Wish[] = [];
    if (refuses) wishes.push({ intent: 'rto' });
    if (PREPAID.test(c)) wishes.push({ intent: 'prepaid' });
    if (slot || (day && DELIVERY.test(c))) wishes.push({ intent: 'reschedule', day, slot });
    else if (WANTS_IT.test(c) && !refuses) wishes.push({ intent: 'yes' }); // "I do want it": which leads to "when?"
    if (wishes.length === 1) return wishes[0];
    if (wishes.length > 1) return undefined;
  }
  return undefined;
}

/** Words that may stand around a day and a time that hold nothing else: "kal shaam ko lana". */
const AROUND_A_TIME = new Set(
  (
    'is will be if ok okay fine good best please pls possible delivery deliver come bring send it me for us at in the by works work suits suit on and hai h theek thik sahi chalega rahega ko ke me mein tak time pe la lana laana lao aana aa aao aaiye jana jao bhej bhejna bhejo dena do kar karo karna dijiye ' +
    'है ठीक सही चलेगा रहेगा को के में तक टाइम पे डिलीवरी ला लाना लाओ आना आ आओ आइए जाना जाओ भेज भेजना भेजो देना दो कर करो करना दीजिए ' +
    'டெலிவரி சரி ஓகே வாங்க வரவும் கொண்டு அனுப்புங்க பண்ணுங்க குடுங்க vaanga varanga varunga varavum kondu anuppunga pannunga ku la'
  ).split(' '),
);
/**
 * "... near Saravana Bhavan nalaiku kaalai", "... पानी टंकी के पास कल शाम को लाना": the visit at the end of an address, with no comma
 * before it. It gets one, so that it is neither lost nor read as part of the landmark. Both a day and a time must stand there: a
 * place may be called "Sunday Market" or "Morning Star".
 */
export function visitSetOff(text: string, now: Date, inside = true): string {
  const w = text.split(' ');
  const read = (from: number) => {
    const x = w.slice(from).join(' ');
    return JSON.stringify([extractDay(x, now), extractSlot(x)]);
  };
  for (let i = Math.max(1, w.length - 9); i < w.length - 1; i++) {
    const tail = w.slice(i).join(' ');
    const twoDays = /^day after\b/i.test(tail); // "day after tomorrow": without its first word it names the same day
    if (!extractDay(tail, now) || !extractSlot(tail) || (!twoDays && read(i) === read(i + 1))) continue;
    if (!wordsOf(withoutDayAndSlot(tail)).every((x) => AROUND_A_TIME.has(x))) continue;
    return `${w
      .slice(0, i)
      .join(' ')
      .replace(/[\s,.;-]+$/, '')}, ${tail}`;
  }
  // "22 Anand Nagar Kothrud tomorrow evening near depot 411038": the visit stands in the middle. It goes to the end.
  // One look at the words before the first few signs of a place: a message of nothing but "near" must not cost more.
  for (let k = 2, looks = 0; inside && k < w.length && looks < 3; k++) {
    if (!/^(?:near|nr|opp\.?|opposite|behind|beside|landmark|pin|pincode|[1-9]\d{5})$/i.test(w[k])) continue;
    looks++;
    const front = w.slice(0, k).join(' ');
    const set = visitSetOff(front, now, false);
    if (set === front) continue;
    const cut = set.lastIndexOf(', ');
    return `${set.slice(0, cut)} ${w.slice(k).join(' ')}, ${set.slice(cut + 2)}`;
  }
  return text;
}

/**
 * "Flat 5, Rose Villa, 411045. And come tomorrow evening": the time named beside an address. Only a part that orders a
 * delivery, or that holds nothing but a day and a time, counts: a street may be called "Shaniwar Peth".
 */
export function visitBeside(text: string, now: Date): Pick<Understanding, 'day' | 'slot'> {
  const said = partsOf(text).filter(isVisit).join('. ');
  const day = extractDay(said, now);
  const slot = extractSlot(said);
  return { ...(day ? { day } : {}), ...(slot ? { slot } : {}) };
}
/** The message without those parts: "opposite the water tank" of "opposite the water tank, tomorrow evening". */
export const withoutVisit = (text: string): string =>
  partsOf(text)
    .filter((x) => !isVisit(x))
    .join(', ')
    .trim();
const partsOf = (text: string): string[] =>
  text
    .split(new RegExp(`${CLAUSE.source}|\\b(?:and|aur|also)\\b|(?<![\\p{L}\\p{M}])(?:और|மற்றும்)(?![\\p{L}\\p{M}])`, 'iu'))
    .filter((x) => x && /[\p{L}\d]/u.test(x));
function isVisit(x: string): boolean {
  if (!/\p{L}/u.test(x)) return false;
  const left = wordsOf(withoutDayAndSlot(x).replace(/\bmake it\b/i, ' '));
  return (
    BRING.test(x) ||
    left.every((w) => AROUND_A_TIME.has(w)) ||
    left.every((w) =>
      /^(?:is|will|be|if|delivery|deliver|डिलीवरी|டெலிவரி|possible|pls|please|works?|suits?|me|for|us|fine|good|ok|okay|best|hai|h|theek|thik|sahi|chalega|rahega|है|ठीक|सही|चलेगा|रहेगा|சரி|ஓகே)$/iu.test(
        w,
      ),
    ) // "Thursday works"
  );
}
