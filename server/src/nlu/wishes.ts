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

/**
 * "Flat 5, Rose Villa, 411045. And come tomorrow evening": the time named beside an address. Only a part that orders a
 * delivery, or that holds nothing but a day and a time, counts: a street may be called "Shaniwar Peth".
 */
export function visitBeside(text: string, now: Date): Pick<Understanding, 'day' | 'slot'> {
  const suits = (x: string) =>
    wordsOf(withoutDayAndSlot(x).replace(/\bmake it\b/i, ' ')).every((w) =>
      /^(?:is|will|be|if|delivery|deliver|डिलीवरी|டெலிவரி|possible|pls|please|works?|suits?|me|for|us|fine|good|ok|okay|best|hai|h|theek|thik|sahi|chalega|rahega|है|ठीक|सही|चलेगा|रहेगा|சரி|ஓகே)$/iu.test(
        w,
      ),
    ); // "Thursday works"
  const parts = text
    .split(new RegExp(`${CLAUSE.source}|\\b(?:and|aur|also)\\b|(?<![\\p{L}\\p{M}])(?:और|மற்றும்)(?![\\p{L}\\p{M}])`, 'iu'))
    .filter((x) => x && /\p{L}/u.test(x) && (BRING.test(x) || suits(x)));
  const said = parts.join('. ');
  const day = extractDay(said, now);
  const slot = extractSlot(said);
  return { ...(day ? { day } : {}), ...(slot ? { slot } : {}) };
}
