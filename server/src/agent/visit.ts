// The visit: which day and which time suit both the customer and the TMS, and the read-back of it.
// A day ruled out, a full Sunday, a date too far away: each is said, and the nearest day that works is offered.
import { type Slot, type Understanding, type Visit } from '../types.ts';
import {
  checkDate,
  firstOpenSlot,
  inNextWeek,
  nearestValidDate,
  resolveDay,
  ruledOutDays,
  sameHours,
  saysNextWeek,
  slotsOutOn,
} from '../nlu/dates.ts';
import { addEvent } from './store.ts';
import { mayStillBook } from './outcome.ts';
import { courierHours, hourWords } from './courier.ts';
import { address } from './addressStep.ts';
import { proposePrepaid } from './payment.ts';
import { dateLabel, openDays, openSlots, slotLabel } from './labels.ts';
import { noteWords } from './answers.ts';
import { notesIn } from '../nlu/notes.ts';
import { tidy } from '../nlu/tidy.ts';
import { render, type TemplateKey } from './templates.ts';
import { handoff, say, type Turn } from './turn.ts';

export const daysFor = (t: Turn, slot: Slot) => ({
  slot: slotLabel(t.conv.language, slot),
  days: openDays(t.conv.language, slot, t.ctx.now(), ruledOut(t)) || openDays(t.conv.language, slot, t.ctx.now()),
});
// ---- re-attempt ----------------------------------------------------------------------------------

/** The day and slot in a message that is about something else, on top of what they said before. */
export function visitIn(t: Turn, u: Understanding, before?: Visit): Visit | undefined {
  if (!mayStillBook(t)) return undefined;
  const date = u.day ? resolveDay(u.day, t.ctx.now()) : before?.date;
  const slot = u.slot ?? (u.anySlot && date ? firstOpenSlot(date, t.ctx.now()) : before?.slot);
  return date || slot ? { date, slot, told: date === before?.date ? before?.told : undefined } : undefined;
}

/** Goes into the read-back when the TMS will take it. Otherwise it waits: the first write goes out, then we talk about the time. */
export function readBeside(t: Turn, visit?: Visit): { date?: string; slot?: string; day?: string } {
  if (!visit?.date || visit.waits || checkDate(visit.date, visit.slot, t.ctx.now())) return {};
  if (!visit.slot) {
    // "And come tomorrow": said once that we have heard it, or our question sounds deaf.
    const day = visit.told ? undefined : dateLabel(t.conv.language, visit.date, t.ctx.now());
    visit.told = true;
    return { day };
  }
  visit.read = true;
  return { date: dateLabel(t.conv.language, visit.date, t.ctx.now()), slot: slotLabel(t.conv.language, visit.slot) };
}

export function reschedule(t: Turn, u: Understanding): void | Promise<void> {
  const { conv, ctx } = t;
  // "Tomorrow evening", while an address or a payment switch is open: it belongs to it and does not replace it.
  if ((conv.pending?.action === 'address' || conv.pending?.action === 'prepaid') && !u.instead && mayStillBook(t)) {
    conv.pending.also = visitIn(t, u, conv.pending.also);
    return conv.pending.action === 'address' ? address(t, { ...u, address: {} }) : proposePrepaid(t);
  }
  if (!t.brand.allowed_actions.includes('reattempt')) return handoff(t, 'action_not_allowed');
  conv.unclear_count = 0;
  const prev = conv.pending?.action === 'reattempt' ? conv.pending : undefined;
  if (prev && u.asks) prev.hours = undefined; // "exactly at 6?": they ask, so they hear once more that no hour is fixed
  // After "no" to "tomorrow morning", "in the evening" means tomorrow evening. It is read back like everything else.
  const refused = prev?.refused;
  const keepsDay = refused && !u.day && u.slot && u.slot !== refused.slot;
  // "Come next week." "Monday morning": the Monday of that week.
  const nextWeek = u.day?.kind === 'weekday' && saysNextWeek(theirWords(t).at(-2) ?? '') ? inNextWeek(u.day.weekday, ctx.now()) : undefined;
  const date = u.day ? (nextWeek ?? resolveDay(u.day, ctx.now())) : u.not?.day ? undefined : (prev?.date ?? (keepsDay ? refused.date : undefined));
  const kept = prev?.slot && u.not?.slots.includes(prev.slot) ? undefined : prev?.slot;
  const slot: Slot | undefined = u.slot ?? (u.anySlot && date ? firstOpenSlot(date, ctx.now()) : kept);

  if (date && !slot) {
    conv.state = 'COLLECTING';
    // Say at once that we cannot come that day, and why, before asking for a time.
    const problem = checkDate(date, undefined, ctx.now());
    const other = problem ? nearestValidDate(date, undefined, ctx.now(), problem === 'too_far' ? [] : ruledOut(t)) : null;
    if (other) {
      if (problem === 'too_far' && tooFar(t, other)) return;
      conv.pending = { action: 'reattempt', date: other };
      return say(t, problem === 'sunday' ? 'ask_slot_sunday' : problem === 'too_far' ? 'ask_slot_too_far' : 'ask_slot_instead', {
        asked: dateLabel(conv.language, date, ctx.now()),
        date: dateLabel(conv.language, other, ctx.now()),
      });
    }
    const notSlots = slotsOut(t, date);
    conv.pending = { action: 'reattempt', date, notSlots };
    return say(t, 'ask_slot', { date: dateLabel(conv.language, date, ctx.now()), slots: openSlots(conv.language, date, ctx.now(), notSlots) });
  }
  if (slot && !date) {
    conv.pending = { action: 'reattempt', slot, notDay: u.not?.day ? prev?.date : prev?.notDay };
    conv.state = 'COLLECTING';
    return say(t, 'ask_day', daysFor(t, slot));
  }
  // They want it delivered but named no time, whatever the delivery failed on.
  if (!date || !slot) {
    conv.pending = (!u.not && prev) || { action: 'reattempt' };
    conv.state = 'COLLECTING';
    const not = ruledOut(t),
      days = not.length ? openDays(conv.language, 'evening', ctx.now(), not) : '';
    return days ? say(t, 'ask_open_days', { days }) : say(t, 'ask_day_slot');
  }
  proposeReattempt(t, date, slot);
}

/** The days the customer has spoken against in this chat. We never offer one of them ourselves; they may still name it. */
const ruledOut = (t: Turn): string[] => [
  // "Ok but nobody will be home" names no day: the one we had read back.
  ...(t.conv.pending?.action === 'reattempt' && t.conv.pending.notDay ? [t.conv.pending.notDay] : []),
  ...theirWords(t).flatMap((text) => ruledOutDays(text, t.ctx.now())),
];
/** The parts of that day they have spoken against in this chat. */
const slotsOut = (t: Turn, date: string): Slot[] => theirWords(t).flatMap((text) => slotsOutOn(text, date, t.ctx.now()));
const theirWords = (t: Turn): string[] =>
  t.ctx.db.all<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'customer'", t.conv.id).map((m) => m.text);

/** They need a day beyond the limit and say so again. The same offer once more helps nobody: could somebody else take it, or
 *  shall a person look? After that a person does. False the first time. */
export function tooFar(t: Turn, last: string, slot?: Slot): boolean {
  const { conv, ctx } = t;
  const before = ctx.db.all<{ template_key: string }>(
    "SELECT template_key FROM messages WHERE conversation_id = ? AND template_key IN ('ask_slot_too_far', 'propose_too_far', 'ask_slot_latest')",
    conv.id,
  );
  const away = ruledOut(t).includes(last); // "Thursday I am away, only after Sunday": then Thursday is no offer
  if (!before.length && !away) return false;
  conv.pending = away ? { action: 'reattempt', slot } : { action: 'reattempt', date: last, slot };
  conv.state = 'COLLECTING';
  if (before.some((m) => m.template_key === 'ask_slot_latest')) handoff(t, 'wants_a_later_day', 'handoff_later_day');
  else say(t, 'ask_slot_latest', { date: dateLabel(conv.language, last, ctx.now()) });
  return true;
}

/** Echo the date and slot, or, if the TMS would reject them, offer the nearest date it will accept. */
export function proposeReattempt(t: Turn, date: string, slot: Slot): void {
  const { conv, ctx } = t;
  const problem = checkDate(date, slot, ctx.now());
  if (!problem) {
    const hours = courierHours(ctx, conv, slot);
    // "After 6 please": said once that no hour can be fixed. A yes that names the same hour again is then a yes.
    if (hours && !(conv.pending?.action === 'reattempt' && sameHours(conv.pending.hours, hours))) {
      const noted =
        Boolean(t.lead) && t.lead === render('talk_note', conv.language, { notes: noteWords(conv.language, notesIn(tidy(t.text ?? ''))) }); // one "noted" for "after 6, and don't ring the bell"
      t.lead = [noted ? '' : t.lead, render('lead_hours', conv.language, { hours: hourWords(conv.language, hours), also: noted ? 'yes' : '' })]
        .filter(Boolean)
        .join(' ');
    }
    conv.pending = { action: 'reattempt', date, slot, ...(hours ? { hours } : {}) };
    conv.state = 'AWAITING_CONFIRM';
    // The courier could not find the address, and they named only a day: say where we would come, so that they can object.
    const same =
      t.ship.reason_code === 'ADDRESS_ISSUE' && !ctx.db.get("SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action = 'address'", t.ship.id);
    return say(t, 'confirm_reattempt', {
      date: dateLabel(conv.language, date, ctx.now()),
      slot: slotLabel(conv.language, slot),
      same: same ? 'yes' : '',
    });
  }
  const alt = nearestValidDate(date, slot, ctx.now(), problem === 'too_far' ? [] : ruledOut(t));
  addEvent(ctx, conv, 'date_not_bookable', { requested: date, slot, problem, offered: alt });
  if (!alt) return handoff(t, 'no_bookable_date');
  if (problem === 'too_far' && tooFar(t, alt, slot)) return;
  conv.pending = { action: 'reattempt', date: alt, slot };
  conv.state = 'AWAITING_CONFIRM';
  const key: TemplateKey = problem === 'sunday' ? 'propose_sunday' : problem === 'too_far' ? 'propose_too_far' : 'propose_slot_passed';
  say(t, key, { date: dateLabel(conv.language, alt, ctx.now()), slot: slotLabel(conv.language, slot) });
}
