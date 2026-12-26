// What the customer asks of the courier: a fixed note ("ring the bell loudly") or an hour inside the slot ("after 6").
// The TMS books three slots and no hours, so an hour is never promised. It is passed on in the note of the booking.
import type { Ctx } from '../app.ts';
import type { Conversation, HourWish, Lang, Slot } from '../types.ts';
import { isYes } from '../nlu/confirm.ts';
import { hoursInside } from '../nlu/dates.ts';
import { GATE, NOTES, notesIn, type Note } from '../nlu/notes.ts';
import { topicOf } from '../nlu/talk.ts';
import { tidy } from '../nlu/tidy.ts';
import { slotLabel } from './labels.ts';

const messages = (ctx: Ctx, conv: Conversation) =>
  ctx.db.all<{ sender: string; text: string; template_key: string }>(
    'SELECT sender, text, template_key FROM messages WHERE conversation_id = ? ORDER BY id',
    conv.id,
  );

/** The notes from anywhere in this chat, the last word counting. After "if you'd like a call, just say so" a yes asks for one. */
export function courierNotes(ctx: Ctx, conv: Conversation): Note[] {
  const notes = new Set<Note>();
  let asked = '';
  for (const m of messages(ctx, conv)) {
    if (m.sender !== 'customer') {
      asked = m.template_key;
      continue;
    }
    const said = notesIn(tidy(m.text));
    if (asked === 'talk_rider' && isYes(m.text)) said.push('call_first');
    if (/^(confirm_reattempt|propose_|recap_reattempt|yes_heard)/.test(asked) && tidy(m.text).search(GATE) >= 0) said.push('gate');
    for (const note of said) {
      notes.delete(({ call_first: 'no_call', no_call: 'call_first', bell: 'no_bell', no_bell: 'bell' } as Partial<Record<Note, Note>>)[note]!);
      notes.add(note);
    }
  }
  return NOTES.filter((n) => notes.has(n));
}

/** They say that the order is paid already. We cannot see payments, so our team has to look. */
export const saysPaid = (ctx: Ctx, conv: Conversation): boolean =>
  messages(ctx, conv).some((m) => m.sender === 'customer' && topicOf(tidy(m.text).toLowerCase()) === 'paid');

/** "Her number is 98...": a phone number that is not said to be their new one. The note of a booking may not hold it (rule 5). */
export const gaveAnotherNumber = (ctx: Ctx, conv: Conversation): boolean =>
  messages(ctx, conv).some(
    (m) =>
      m.sender === 'customer' &&
      /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/.test(tidy(m.text)) &&
      !notesIn(tidy(m.text)).includes('new_number'),
  );

/** The hours they named last inside this slot. "After 6" says nothing about a morning they choose later. "5 to 7", and then "not before 5":
 *  the end they do not mention again still stands. */
export function courierHours(ctx: Ctx, conv: Conversation, slot: Slot): HourWish | undefined {
  return messages(ctx, conv)
    .filter((m) => m.sender === 'customer')
    .map((m) => hoursInside(m.text, slot, ctx.now()))
    .reduce((had, now) => {
      if (!had || !now || now.around) return now ?? had;
      const from = now.from ?? had.from,
        to = now.to ?? had.to;
      return from !== undefined && to !== undefined && from < to ? { from, to } : now;
    }, undefined);
}

/** Our own words, never the customer's: those could hold a name or a phone number. */
const FOR_THE_COURIER: Record<Note, string> = {
  no_call: 'Asks not to be phoned.',
  call_first: 'Asks for a call before arrival.',
  no_bell: 'Do not ring the bell.',
  bell: 'Ring the bell loudly.',
  knock: 'Knock on the door.',
  care: 'Handle with care.',
  other_rider: 'Asks for a different delivery person.',
  receiver: 'Somebody else will receive the parcel.',
  only_me: 'Hand it to the customer only, not to a guard or a neighbour.',
  dog: 'There is a dog at the address.',
  no_lift: 'There is no working lift.',
  new_number: 'Says that the phone number has changed.',
  gate: 'Named a gate or a floor in the chat: our desk can tell you which.',
};
export type BookedBy = 'chat' | 'call' | 'desk';
const WHO: Record<BookedBy, string> = {
  chat: 'Customer confirmed on chat.',
  call: 'Customer confirmed on the call.',
  desk: 'Booked by the NDR desk.',
};
/** What the courier reads beside a booking. */
export const noteToCourier = (by: BookedBy, p: { notes?: Note[]; hours?: HourWish }): string =>
  [WHO[by], ...(p.hours ? [`Would like it ${hourWords('en', p.hours)}.`] : []), ...(p.notes ?? []).map((n) => FOR_THE_COURIER[n])].join(' ');

/** Everything the courier should know, for the payload of a booking. */
export function forTheCourier(ctx: Ctx, conv: Conversation, slot: Slot): { notes: Note[]; hours?: HourWish } {
  const hours = courierHours(ctx, conv, slot);
  return { notes: courierNotes(ctx, conv), ...(hours ? { hours } : {}) };
}

const HOUR_WORDS: Record<
  Lang,
  { at: (h: string) => string; from: (h: string) => string; to: (h: string) => string; both: (a: string, b: string) => string }
> = {
  en: { at: (h) => `around ${h}`, from: (h) => `after ${h}`, to: (h) => `before ${h}`, both: (a, b) => `between ${a} and ${b}` },
  hinglish: {
    at: (h) => `${h} baje ke aas-paas`,
    from: (h) => `${h} baje ke baad`,
    to: (h) => `${h} baje se pehle`,
    both: (a, b) => `${a} se ${b} baje ke beech`,
  },
  hi: { at: (h) => `${h} बजे के आसपास`, from: (h) => `${h} बजे के बाद`, to: (h) => `${h} बजे से पहले`, both: (a, b) => `${a} से ${b} बजे के बीच` },
  ta: { at: (h) => `${h} மணி வாக்கில்`, from: (h) => `${h} மணிக்கு மேல்`, to: (h) => `${h} மணிக்கு முன்`, both: (a, b) => `${a} முதல் ${b} மணிக்குள்` },
};
export function hourWords(lang: Lang, h: HourWish): string {
  /** 17.5 is "5:30 pm". */
  const clock = (n: number) =>
    `${Math.floor(n >= 13 ? n - 12 : n)}${n % 1 ? ':' + String(Math.round((n % 1) * 60)).padStart(2, '0') : ''}${lang === 'en' ? (n < 12 ? ' am' : ' pm') : ''}`;
  // "8 baje ke baad" may be meant for the night, so 8 and 9 in the morning say "subah". English has its am.
  const early = (n: number, said: string) => (n < 10 && lang !== 'en' ? `${slotLabel(lang, 'morning')} ${said}` : said);
  const w = HOUR_WORDS[lang];
  if (h.from !== undefined && h.to !== undefined)
    return early(h.from, w.both(h.from < 12 === h.to < 12 ? clock(h.from).replace(/ [ap]m/, '') : clock(h.from), clock(h.to)));
  if (h.around) return early(h.from!, w.at(clock(h.from!)));
  return h.from !== undefined ? early(h.from, w.from(clock(h.from))) : early(h.to!, w.to(clock(h.to!)));
}
