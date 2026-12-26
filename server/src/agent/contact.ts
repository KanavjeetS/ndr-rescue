// The messages that we send first: the opener, the one reminder, and our question again when the desk hands a chat back.
import type { Ctx } from '../app.ts';
import { isOutcome, type Conversation, type Shipment, type Visit } from '../types.ts';
import { openingLanguage } from '../nlu/language.ts';
import { isComplete, startsWithNo, startsWithYes } from '../nlu/confirm.ts';
import { checkDate, extractDay, resolveDay } from '../nlu/dates.ts';
import { extractSlot } from '../nlu/hours.ts';
import { ruleUnderstand } from '../nlu/rules.ts';
import { currentQuestion } from './engine.ts';
import { mayStillBook } from './outcome.ts';
import { dropOpen } from './payment.ts';
import { closeOptedOut } from './stop.ts';
import { keepOptOut, type Plan } from '../writeback/outbox.ts';
import { addEvent, addMessage, brandFor, createConversation, getShipment, isGuessedOptOut, isOptedOut, saveConversation } from './store.ts';
import { attemptLabel } from './labels.ts';
import { openerKind, renderOpener } from './openers.ts';
import { handoffSilent, say, turnFor } from './turn.ts';

/** By the last two digits of the AWB: they say nothing about brand, city or reason, so both sides get the same mix, and a parcel never changes sides. */
export const isDesksShare = (awb: string, pct: number): boolean => pct > 0 && Number(awb.replace(/\D/g, '').slice(-2)) < pct;
export const KEPT_FOR_DESK = 'kept_for_desk';

export function startConversation(ctx: Ctx, ship: Shipment, source: Conversation['source']): { conv: Conversation; messages: string[] } {
  const brand = brandFor(ctx, ship, source);
  let lang = openingLanguage(ship.preferred_language, ship.city, brand.hinglish_openers);
  if (!brand.languages.includes(lang)) lang = brand.languages[0] ?? 'en';

  // A customer who opted out earlier is never messaged again, on any shipment of this tenant.
  if (isOptedOut(ctx, ship, source)) {
    const conv = createConversation(ctx, ship, source, lang, isGuessedOptOut(ctx, ship, source) ? 'WITH_OPS' : 'OPTED_OUT');
    addEvent(ctx, conv, 'ndr_received', ndrSummary(ship));
    addEvent(ctx, conv, 'suppressed_opted_out');
    // We may not write, and this parcel still needs a decision: the desk phones. And the TMS learns of the STOP for this parcel too.
    if (conv.state === 'OPTED_OUT' && source !== 'eval') {
      conv.flag = 'stopped_elsewhere';
      keepOptOut(ctx, conv, ship);
      saveConversation(ctx, conv);
    }
    return { conv, messages: [] };
  }

  // The pilot compares us with the desk: its share of the parcels goes there as today, and the agent says nothing.
  if (source === 'live' && isDesksShare(ship.awb, ctx.config.deskSharePct)) {
    const conv = createConversation(ctx, ship, source, lang, 'WITH_OPS');
    addEvent(ctx, conv, 'ndr_received', ndrSummary(ship));
    addEvent(ctx, conv, 'handoff_to_ops', { reason: KEPT_FOR_DESK });
    return { conv, messages: [] };
  }

  const conv = createConversation(ctx, ship, source, lang, 'AWAITING_REPLY');
  addEvent(ctx, conv, 'ndr_received', ndrSummary(ship));
  const kind = openerKind(ship.reason_code, ship.courier_remark);
  const text = renderOpener(kind, lang, {
    name: ship.customer_name,
    brand: ship.brand,
    amount: ship.cod_amount,
    tone: brand.tone,
    attempt: attemptLabel(lang, ship.attempted_at, ctx.now()),
    allowed: brand.allowed_actions,
  });
  addMessage(ctx, conv, 'agent', text, 'opener_' + kind);
  saveConversation(ctx, conv);
  return { conv, messages: [text] };
}

function ndrSummary(s: Shipment): Record<string, unknown> {
  // Without the courier's remark: it is free text, and the timeline holds codes only (rule 5). The desk sees it with the shipment.
  return { reason: s.reason_code, attempt_no: s.attempt_no, brand: s.brand, attempted_at: s.attempted_at };
}

export function sendReminder(ctx: Ctx, conv: Conversation): string | null {
  const t = turnFor(ctx, conv);
  if (isOptedOut(ctx, t.ship, conv.source)) {
    closeOptedOut(t);
    saveConversation(ctx, conv);
    return null;
  }
  conv.reminder_count = 1;
  addEvent(ctx, conv, 'reminder_sent');
  say(t, 'reminder', { brand: t.ship.brand, question: currentQuestion(t) });
  saveConversation(ctx, conv);
  return t.out[0] ?? null;
}

/** Somebody has settled it in the TMS, by phone for example, so there is nothing left to ask. The chat closes as if the desk had
 *  closed it: what we read back is void, a saved outcome stays saved, and when the customer writes, the agent listens again. */
export function settledInTms(ctx: Ctx, conv: Conversation, plan: Plan): void {
  // The customer was agreeing something else with us, and still waits for it. Two plans that differ are for a person.
  const open = conv.pending;
  const same =
    open?.action === plan.recorded &&
    (open.action !== 'reattempt' || ((!open.date || open.date === plan.date) && (!open.slot || open.slot === plan.slot)));
  if (open && !same) {
    addEvent(ctx, conv, 'settled_in_tms', plan);
    return handoffSilent(ctx, conv, 'outcome_already_recorded');
  }
  conv.pending = null;
  conv.state = conv.outcome ? 'RESOLVED' : 'CLOSED';
  addEvent(ctx, conv, 'settled_in_tms', plan);
  saveConversation(ctx, conv);
}

/** The parcel failed again and got a chat of its own. Two reminders for one parcel would be one too many, so the older chat closes. When
 *  the customer writes there all the same, the agent listens. Eval chats never: each one is a test of its own. */
export function closeForNewerChat(ctx: Ctx, conv: Conversation): boolean {
  const newer =
    conv.source !== 'eval' &&
    ctx.db.get(
      `SELECT 1 AS x FROM conversations c JOIN shipments s ON s.id = c.shipment_id, shipments mine
       WHERE mine.id = ? AND s.tenant_id = mine.tenant_id AND s.awb = mine.awb AND s.id <> mine.id AND c.source = ? AND c.rowid > (SELECT rowid FROM conversations WHERE id = ?) LIMIT 1`,
      conv.shipment_id,
      conv.source,
      conv.id,
    );
  if (!newer) return false;
  conv.pending = null;
  conv.state = conv.outcome ? 'RESOLVED' : 'CLOSED';
  addEvent(ctx, conv, 'newer_chat_opened');
  saveConversation(ctx, conv);
  return true;
}

const FINISHED = ['RESOLVED', 'OPTED_OUT', 'CLOSED'];

/**
 * Where the agent goes on. If the customer named a day and a time to the desk, or said yes to the desk's, asking "which day?" again
 * would show that nobody listened. It is only read back: the booking still needs their yes to the agent. Half an address stays: the
 * agent asks for the part that is missing.
 */
function afterDesk(ctx: Ctx, conv: Conversation): Pick<Conversation, 'pending' | 'state'> {
  const said = ctx.db.all<{ sender: string; text: string }>(
    "SELECT sender, text FROM messages WHERE conversation_id = ? AND id > (SELECT IFNULL(MAX(id), 0) FROM messages WHERE conversation_id = ? AND sender = 'agent') ORDER BY id",
    conv.id,
    conv.id,
  );
  let offered: Visit | undefined, visit: Visit | undefined;
  for (const { sender, text } of said) {
    if (sender !== 'customer') {
      const day = extractDay(text, ctx.now()),
        open = /\b(?:or|ya)\b|(?<!\p{L})या(?!\p{L}|\p{M})|அல்லது/iu.test(text); // "morning or evening?" offers none that a yes could take
      offered = { ...(day && !open ? { date: resolveDay(day, ctx.now()) } : {}), slot: open ? undefined : extractSlot(text) };
      continue;
    }
    const { u } = ruleUnderstand(text, {
      state: 'AWAITING_REPLY',
      pending: null,
      reason: getShipment(ctx, conv.shipment_id)!.reason_code,
      now: ctx.now(),
    });
    const named = u.intent === 'reschedule' && !u.not ? { date: u.day && resolveDay(u.day, ctx.now()), slot: u.slot } : undefined;
    if (named) visit = { ...offered, ...visit, ...(named.date ? { date: named.date } : {}), ...(named.slot ? { slot: named.slot } : {}) };
    else visit = startsWithYes(text) && offered ? offered : isOutcome(u.intent) || startsWithNo(text) ? undefined : visit;
  }
  if (!visit?.date || !visit.slot || checkDate(visit.date, visit.slot, ctx.now()) || !mayStillBook(turnFor(ctx, conv)))
    return conv.pending?.action === 'address' && !isComplete(conv.pending)
      ? { pending: conv.pending, state: 'COLLECTING' }
      : { pending: null, state: 'AWAITING_REPLY' };
  return { pending: { action: 'reattempt', date: visit.date, slot: visit.slot }, state: 'AWAITING_CONFIRM' };
}

/** What the customer is asked at once when the desk hands the chat back, for the desk to read first. Null: nothing is sent. */
export function questionAfterDesk(ctx: Ctx, conv: Conversation): string | null {
  const ship = getShipment(ctx, conv.shipment_id)!;
  // An opt-out that only the model heard is lifted by the hand-back itself (setOwner). A STOP is not.
  const stopped = isOptedOut(ctx, ship, conv.source) && !isGuessedOptOut(ctx, ship, conv.source);
  if (stopped || FINISHED.includes(conv.state)) return null;
  return currentQuestion(turnFor(ctx, { ...conv, ...afterDesk(ctx, conv) }));
}

/**
 * The desk hands the chat back. What we read back before the takeover is void: the customer has talked to a person since,
 * and their next "yes" may be meant for that person. That holds for a finished chat too, where a payment switch may be open:
 * it stays finished, and whoever still wants the switch asks again. In any other chat the agent asks its question again, or
 * reads back the time they agreed with the desk, which also starts the reminder clock.
 */
export function resumeAfterDesk(ctx: Ctx, conv: Conversation): void {
  const t = turnFor(ctx, conv);
  const next = afterDesk(ctx, conv);
  dropOpen(t);
  if (FINISHED.includes(conv.state)) return;
  conv.unclear_count = 0;
  if (isOptedOut(ctx, t.ship, conv.source)) return closeOptedOut(t);
  Object.assign(conv, next);
  // Not through `send`: a person wants this question asked, so the check for going in circles does not apply.
  addMessage(ctx, conv, 'agent', currentQuestion(t), conv.pending?.action === 'reattempt' ? 'confirm_reattempt' : 'question');
}
