// The conversation engine: a state machine that decides what the agent says and when it writes to the TMS.
//
// The rules it enforces, in one place:
//   - STOP wins in every state and is never answered twice.
//   - Nothing is written to the TMS until the customer has confirmed an echoed outcome.
//   - One booking or return per NDR. A new address or a payment switch may stand beside it. Later changes go to the ops desk.
//   - Replies are templates. The agent has no free text of its own.
//   - Dates are fixed as calendar dates when they are echoed, and re-checked before the write.
import { withDeadline, withLock, type Ctx } from '../app.ts';
import { isOutcome, type AddressPart, type Conversation, type Pending, type Shipment, type Slot, type Understanding, type Visit } from '../types.ts';
import { understand } from '../nlu/understand.ts';
import { isOptOut } from '../nlu/optout.ts';
import { asksForACall, isComplete } from '../nlu/confirm.ts';
import { detectLanguage, languageAskedFor, openingLanguage } from '../nlu/language.ts';
import { checkDate, firstOpenSlot, nearestValidDate, resolveDay } from '../nlu/dates.ts';
import { TmsUnavailable } from '../tms/client.ts';
import { RateBudgetError } from '../tms/rateLimiter.ts';
import { cancelUnanswered, writeOutcome, type WritePayload } from '../writeback/outbox.ts';
import {
  addEvent, addMessage, brandFor, closedByDesk, createConversation, getConversation, getShipment, isGuessedOptOut, isOptedOut, recordOptOut, saveConversation,
  type BrandConfig,
} from './store.ts';
import { afterOutcome, answerTo, standing, talk, whileWaiting } from './smallTalk.ts';
import { attemptLabel, dateLabel, openDays, openerKind, questionFor, render, renderOpener, rupees, slotLabel, type TemplateKey } from './templates.ts';

export class NotFound extends Error {}

/** After this many unclear or off-topic messages in a row, a person takes over. */
const MAX_UNCLEAR = 3;

export type Turn = { ctx: Ctx; conv: Conversation; ship: Shipment; brand: BrandConfig; out: string[];
  /** Template of the last thing we said: what the customer is answering. */
  asked?: string;
  /** The answer to a question that came with a request. It goes in front of the next question or read-back. */
  lead?: string;
  /** The message added a piece of the address. Asking the next question in the same words is then no circle. */
  gotPiece?: boolean };

export function say(t: Turn, key: TemplateKey, params: Record<string, string | number | undefined> = {}): void {
  send(t, key, render(key, t.conv.language, params));
}

/** Every agent message goes out here. A question that did not work twice will not work a third time: get a person. */
export function send(t: Turn, key: string, text: string): void {
  // STOP may have arrived in the customer's other chat while this one was waiting for the TMS.
  if (key !== 'optout_done' && isOptedOut(t.ctx, t.ship, t.conv.source)) return closeOptedOut(t);
  if (t.lead && /^(ask_|confirm_|propose_|pincode_|question)/.test(key)) text = `${t.lead} ${text}`;
  t.lead = undefined;
  if (!t.gotPiece && /^(ask_|confirm_|propose_|pincode_|question|talk_)/.test(key) && t.conv.state !== 'RESOLVED' && t.conv.state !== 'WITH_OPS') {
    const last = t.ctx.db.all<{ text: string; template_key: string }>("SELECT text, template_key FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 2", t.conv.id);
    // An answer ends with a question that changes its wording each time, so there the topic is what repeats.
    if (last.length === 2 && last.every((m) => (key.startsWith('talk_') ? m.template_key === key : m.text === text))) return handoff(t, 'going_in_circles');
  }
  t.out.push(text);
  addMessage(t.ctx, t.conv, 'agent', text, key);
}

// ---- starting a conversation ----------------------------------------------------------------

export function startConversation(ctx: Ctx, ship: Shipment, source: Conversation['source']): { conv: Conversation; messages: string[] } {
  const brand = brandFor(ctx, ship, source);
  let lang = openingLanguage(ship.preferred_language, ship.city, brand.hinglish_openers);
  if (!brand.languages.includes(lang)) lang = brand.languages[0] ?? 'en';

  // A customer who opted out earlier is never messaged again, on any shipment of this tenant.
  if (isOptedOut(ctx, ship, source)) {
    const conv = createConversation(ctx, ship, source, lang, isGuessedOptOut(ctx, ship, source) ? 'WITH_OPS' : 'OPTED_OUT');
    addEvent(ctx, conv, 'ndr_received', ndrSummary(ship));
    addEvent(ctx, conv, 'suppressed_opted_out');
    return { conv, messages: [] };
  }

  const conv = createConversation(ctx, ship, source, lang, 'AWAITING_REPLY');
  addEvent(ctx, conv, 'ndr_received', ndrSummary(ship));
  const kind = openerKind(ship.reason_code, ship.courier_remark);
  const text = renderOpener(kind, lang, { name: ship.customer_name, brand: ship.brand, amount: ship.cod_amount, tone: brand.tone, attempt: attemptLabel(lang, ship.attempted_at, ctx.now()), allowed: brand.allowed_actions });
  addMessage(ctx, conv, 'agent', text, 'opener_' + kind);
  saveConversation(ctx, conv);
  return { conv, messages: [text] };
}

function ndrSummary(s: Shipment): Record<string, unknown> {
  // Without the courier's remark: it is free text, and the timeline holds codes only (rule 5). The desk sees it with the shipment.
  return { reason: s.reason_code, attempt_no: s.attempt_no, brand: s.brand, attempted_at: s.attempted_at };
}

// ---- one customer message --------------------------------------------------------------------

/** Handles one customer message and returns the agent's replies. Messages for one conversation never overlap. */
export function handleInbound(ctx: Ctx, convId: string, text: string): Promise<string[]> {
  return withLock(ctx, 'conv:' + convId, () => handle(withDeadline(ctx, ctx.config.tmsDeadlineMs), convId, text));
}

async function handle(ctx: Ctx, convId: string, rawText: string): Promise<string[]> {
  const conv = getConversation(ctx, convId);
  if (!conv) throw new NotFound('conversation not found');
  const ship = getShipment(ctx, conv.shipment_id)!;
  const text = String(rawText ?? '').slice(0, 2000);
  const t: Turn = { ctx, conv, ship, brand: brandFor(ctx, ship, conv.source), out: [] };
  addMessage(ctx, conv, 'customer', text);

  try {
    // Opted out: we stay silent, whatever arrives. The STOP may have come in another chat with the same customer.
    // The one thing still heard is a real STOP after an opt-out that only the model had heard: that one goes to the TMS.
    if (conv.state === 'OPTED_OUT' || (isOptedOut(ctx, ship, conv.source) && !(isGuessedOptOut(ctx, ship, conv.source) && isOptOut(text)))) {
      closeOptedOut(t);
      return t.out;
    }

    // Mirror the customer's language from this message on (a bare STOP or a number carries none).
    const earlier = ctx.db.all<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'customer' ORDER BY id DESC LIMIT 5 OFFSET 1", conv.id);
    // "English please" counts for the messages after it too, whatever they are written in.
    const asked = [text, ...earlier.map((m) => m.text)].map(languageAskedFor).find(Boolean);
    const detected = asked ?? detectLanguage(text, earlier.some((m) => detectLanguage(m.text) === conv.language) ? conv.language : null);
    if (detected && t.brand.languages.includes(detected)) conv.language = detected;

    // STOP is checked before anything else, including during a human takeover.
    if (isOptOut(text)) {
      await optOut(t);
      return t.out;
    }

    // A person on the ops desk is handling this chat. The agent stays out of it.
    if (conv.human) {
      if (conv.state === 'RESOLVED') conv.flag = 'wrote_again'; // finished chats leave the desk's list; a new message brings this one back
      return t.out;
    }

    const lastQuestion = ctx.db.get<{ template_key: string }>(
      "SELECT template_key FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 1", conv.id)?.template_key ?? '';
    const res = await understand(
      text,
      // After "do you still want the order?" a no means what it means on a refused order.
      { state: conv.state, pending: conv.pending, reason: conv.outcome ? 'FUTURE_DELIVERY_REQUESTED' : lastQuestion === 'ask_still_wanted' ? 'CUSTOMER_REFUSED' : ship.reason_code, now: ctx.now(), customerName: ship.customer_name, lastQuestion },
      ctx.llm,
    );
    const u = res.u;
    t.asked = lastQuestion;
    if (res.llmSaw !== undefined) {
      ctx.stats.llmCalls++;
      if (!res.usage) ctx.stats.llmFallbacks++;
    }
    if (res.usage) {
      ctx.db.run('INSERT INTO llm_usage (conversation_id, model, input_tokens, output_tokens, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        conv.id, res.usage.model, res.usage.inputTokens, res.usage.outputTokens, res.usage.latencyMs, ctx.now().toISOString());
    }
    addEvent(ctx, conv, 'understood', {
      intent: u.intent, source: u.source, slot: u.slot ?? null, day: u.day ?? null, has_address: Boolean(u.address),
      // The exact text the LLM was shown, already masked. Present only when the LLM was called.
      ...(res.llmSaw !== undefined ? { llm_saw: res.llmSaw, llm_answered: Boolean(res.usage) } : {}),
    });

    // The rules hear every STOP they know before this point, so this one is the model's.
    if (u.intent === 'opt_out') guessOptOut(t);
    else await route(t, u);
    return t.out;
  } finally {
    saveConversation(ctx, conv);
  }
}

async function route(t: Turn, u: Understanding): Promise<void> {
  const { conv } = t;
  const wish = isOutcome(u.intent);

  // Already resolved: no second write. A requested change goes to the desk; "see you tomorrow evening" is no change.
  if (conv.state === 'RESOLVED') {
    if (u.intent === 'reschedule' && mayStillBook(t)) return reschedule(t, u);
    if (sameAsSaved(t, u)) return;
    return afterOutcome(t, u);
  }
  // They said yes, the TMS has not answered, and now they want something else. The first write may still land, so we do
  // not re-send it, do not claim that nothing changed, and let a person look at the shipment.
  if ((wish || u.intent === 'no') && !sameAsSaved(t, u) && cancelUnanswered(t.ctx, conv)) {
    conv.pending = null;
    return handoff(t, 'changed_mind_before_answer');
  }
  // The desk closed it, for example because nobody could be reached. Now the customer is here, so the agent listens again.
  if (conv.state === 'CLOSED' && closedByDesk(t.ctx, conv)) conv.state = 'AWAITING_REPLY';
  // Closed after abuse, or already with the desk: only a clear request reopens the chat. "Ok" to "our team will reply" is no
  // request, but it does answer a read-back that is still open: then we read it back once more before anything is written.
  if (conv.state === 'CLOSED' && !wish && u.intent !== 'yes') return;
  if (conv.state === 'WITH_OPS' && !wish) {
    const open = u.intent === 'yes' && isComplete(conv.pending);
    if (open && t.asked === 'handoff') {
      conv.state = 'AWAITING_CONFIRM';
      return ask(t, true);
    }
    // After "I couldn't save that" or "noted", another yes is worth another try: the same key, so it cannot book twice.
    if (!open || !/^write_(failed|pending)$/.test(t.asked ?? '')) return whileWaiting(t, u);
  }
  if (conv.state === 'CLOSED' || conv.state === 'WITH_OPS') {
    // Reopen where we left off: a complete pending outcome goes back to "awaiting confirmation".
    conv.state = isComplete(conv.pending) ? 'AWAITING_CONFIRM' : conv.pending ? 'COLLECTING' : 'AWAITING_REPLY';
  }

  // "How much is it? Come tomorrow evening": answer first, then the read-back. That one names the amount itself for online payment.
  if ((wish || u.topic === 'keep') && u.topic && !(u.topic === 'amount' && u.intent === 'prepaid')) t.lead = answerTo(t, u.topic, true);

  switch (u.intent) {
    case 'abuse':
      conv.pending = null;
      conv.state = 'CLOSED';
      addEvent(t.ctx, conv, 'closed_politely', { reason: 'abuse' });
      say(t, 'close_abuse', { contact: t.brand.support_contact });
      return;

    case 'promise':
      // Never promise anything. Decline, and offer the two things we can do.
      conv.pending = null;
      conv.state = 'AWAITING_REPLY';
      addEvent(t.ctx, conv, 'promise_request_declined');
      say(t, 'no_promise', { rto: t.brand.allowed_actions.includes('rto') ? 'yes' : '' });
      return;

    case 'yes':
      if (conv.state === 'AWAITING_CONFIRM' && conv.pending) {
        // "Yes, that is the address. And come tomorrow evening": the yes is for what we read back, the time is new.
        const p = conv.pending;
        if (p.action === 'address' && (u.day || u.slot)) {
          const named = visitIn(t, u, p.also);
          if (named?.date !== p.also?.date || named?.slot !== p.also?.slot) p.also = named;
        }
        return execute(t);
      }
      // "Yes", "I want it", "do not cancel it": the re-attempt is agreed, and only the day and the time are open.
      if (!conv.pending && reasonNow(t) !== 'ADDRESS_ISSUE') {
        conv.pending = { action: 'reattempt' };
        conv.state = 'COLLECTING';
      }
      return ask(t);

    case 'no': {
      const p = conv.pending;
      if (p && !(p.action === 'reattempt' && !p.date && !p.slot)) {
        const was = p.action;
        conv.pending = p.action === 'reattempt' && p.date && p.slot ? { action: 'reattempt', refused: { date: p.date, slot: p.slot } } : null;
        conv.state = 'AWAITING_REPLY';
        addEvent(t.ctx, conv, 'customer_declined_echo', { action: was });
        say(t, 'cancelled_pending', { question: questionFor(conv.language, reasonNow(t), t.brand.allowed_actions) });
        return;
      }
      // "No" to "do you still want it?" is a refusal. It still needs its own confirmation.
      if (t.ship.reason_code === 'CUSTOMER_REFUSED' || t.asked === 'ask_still_wanted') return proposeRto(t);
      // "No" to "which day?" can mean anything. The one thing to know first is whether they want it at all.
      conv.pending = null;
      conv.state = 'AWAITING_REPLY';
      return say(t, 'ask_still_wanted', { question: questionFor(conv.language, 'CUSTOMER_REFUSED', t.brand.allowed_actions) });
    }
    case 'reschedule':
      return reschedule(t, u);
    case 'address':
      return address(t, u);
    case 'prepaid':
      return proposePrepaid(t, u);
    case 'rto':
      return proposeRto(t);
    case 'person':
      conv.pending = null; // an "ok" to "they'll reply here" must not book what we read back before
      return handoff(t, 'customer_asked');
    case 'talk':
      return talk(t, u.topic);
    case 'off_topic':
      return unclear(t, 'redirect');
    default:
      return unclear(t, 'clarify');
  }
}

/** The outcome we have saved, or are still saving. */
export function savedWrite(t: Turn): { action: string; payload: string } | undefined {
  return t.ctx.db.get<{ action: string; payload: string }>(
    "SELECT action, payload FROM outbox WHERE shipment_id = ? AND action != 'opt_out' AND status IN ('applied', 'pending', 'unknown') ORDER BY id DESC LIMIT 1", t.ship.id);
}

/** They repeat what we have just saved, or are still saving. */
function sameAsSaved(t: Turn, u: Understanding): boolean {
  const row = savedWrite(t);
  if (u.intent === 'prepaid' || u.intent === 'rto') return u.intent === row?.action;
  if (u.intent !== 'reschedule' || row?.action !== 'reattempt') return false;
  const saved = JSON.parse(row.payload) as { date: string; slot: Slot };
  return Boolean((!u.day || resolveDay(u.day, t.ctx.now()) === saved.date) && (!u.slot || u.slot === saved.slot));
}

// ---- asking, clarifying, handing off ------------------------------------------------------------

/** The question that fits where the conversation stands right now. */
export function currentQuestion(t: Turn, afterAnswer = false): string {
  const { conv, ship } = t;
  const p = conv.pending;
  if (p?.action === 'address' && p.awaiting) return render(p.awaiting === 'pincode' ? 'ask_pincode' : p.awaiting === 'landmark' ? 'ask_landmark' : 'ask_line1', conv.language);
  if (p?.action === 'reattempt' && p.date && !p.slot) return render('ask_slot_again', conv.language, { date: dateLabel(conv.language, p.date, t.ctx.now()) });
  if (p?.action === 'reattempt' && p.slot && !p.date) return render('ask_day_again', conv.language, daysFor(t, p.slot));
  if (conv.state === 'AWAITING_CONFIRM' && p) return echoText(t, p, afterAnswer);
  if (!afterAnswer) return questionFor(conv.language, reasonNow(t), t.brand.allowed_actions);
  const answers = t.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND template_key LIKE 'talk_%'", conv.id)!.n;
  return questionFor(conv.language, reasonNow(t), t.brand.allowed_actions, answers);
}
const daysFor = (t: Turn, slot: Slot) => ({ slot: slotLabel(t.conv.language, slot), days: openDays(t.conv.language, slot, t.ctx.now()) });

function ask(t: Turn, again = false): void {
  const text = currentQuestion(t, again);
  const last = t.ctx.db.get<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 1", t.conv.id)?.text;
  if (!last?.endsWith(text)) return send(t, 'question', text);
  // Nobody says the same sentence twice in a row. "Tomorrow", "ok", "fine": we offer a time ourselves.
  // Anywhere else the shorter form asks for the same thing.
  const p = t.conv.pending;
  if (p?.action === 'reattempt' && p.date && !p.slot) return proposeReattempt(t, p.date, firstOpenSlot(p.date, t.ctx.now()));
  send(t, 'question', currentQuestion(t, true));
}

function unclear(t: Turn, key: 'clarify' | 'redirect'): void {
  t.conv.unclear_count++;
  if (t.conv.unclear_count >= MAX_UNCLEAR) return handoff(t, 'unclear');
  // The second miss is said in other words and shows the way to a person. The third goes to the desk.
  say(t, key === 'clarify' && t.conv.unclear_count === 2 ? 'clarify_again' : key, { brand: t.ship.brand, question: currentQuestion(t) });
}

/** What the open question is about. Once something is saved, or they said that they want a refused order, only the day is open. */
const reasonNow = (t: Turn): string =>
  t.conv.outcome || (t.conv.pending?.action === 'reattempt' && t.ship.reason_code === 'CUSTOMER_REFUSED') ? 'FUTURE_DELIVERY_REQUESTED' : t.ship.reason_code;
/** What is still to pay at the door, for a sentence. Nothing once the order is on online payment. */
export const cashDue = (s: Shipment): string | undefined => (String(s.payment_mode).toUpperCase() === 'COD' && s.cod_amount > 0 ? rupees(s.cod_amount) : undefined);

function handoff(t: Turn, reason: string): void {
  t.conv.state = 'WITH_OPS';
  addEvent(t.ctx, t.conv, 'handoff_to_ops', { reason });
  say(t, 'handoff');
}

// ---- re-attempt ----------------------------------------------------------------------------------

/** The day and slot in a message that is about something else, on top of what they said before. */
function visitIn(t: Turn, u: Understanding, before?: Visit): Visit | undefined {
  if (!mayStillBook(t)) return undefined;
  const date = u.day ? resolveDay(u.day, t.ctx.now()) : before?.date;
  const slot = u.slot ?? (u.anySlot && date ? firstOpenSlot(date, t.ctx.now()) : before?.slot);
  return date || slot ? { date, slot } : undefined;
}

/** Goes into the read-back when the TMS will take it. Otherwise it waits: the first write goes out, then we talk about the time. */
function readBeside(t: Turn, visit?: Visit): { date?: string; slot?: string } {
  if (!visit?.date || !visit.slot || checkDate(visit.date, visit.slot, t.ctx.now())) return {};
  visit.read = true;
  return { date: dateLabel(t.conv.language, visit.date, t.ctx.now()), slot: slotLabel(t.conv.language, visit.slot) };
}

function reschedule(t: Turn, u: Understanding): void | Promise<void> {
  const { conv, ctx } = t;
  // "Tomorrow evening", while an address or a payment switch is open: it belongs to it and does not replace it.
  if ((conv.pending?.action === 'address' || conv.pending?.action === 'prepaid') && !u.instead && mayStillBook(t)) {
    conv.pending.also = visitIn(t, u, conv.pending.also);
    return conv.pending.action === 'address' ? address(t, { ...u, address: {} }) : proposePrepaid(t);
  }
  if (!t.brand.allowed_actions.includes('reattempt')) return handoff(t, 'action_not_allowed');
  conv.unclear_count = 0;
  const prev = conv.pending?.action === 'reattempt' ? conv.pending : undefined;
  // After "no" to "tomorrow morning", "in the evening" means tomorrow evening. It is read back like everything else.
  const refused = prev?.refused;
  const keepsDay = refused && !u.day && u.slot && u.slot !== refused.slot;
  const date = u.day ? resolveDay(u.day, ctx.now()) : prev?.date ?? (keepsDay ? refused.date : undefined);
  const slot: Slot | undefined = u.slot ?? (u.anySlot && date ? firstOpenSlot(date, ctx.now()) : prev?.slot);

  if (date && !slot) {
    conv.state = 'COLLECTING';
    // Say at once that we cannot come that day, and why, before asking for a time.
    const problem = checkDate(date, undefined, ctx.now());
    const other = problem ? nearestValidDate(date, undefined, ctx.now()) : null;
    if (other) {
      conv.pending = { action: 'reattempt', date: other };
      return say(t, problem === 'sunday' ? 'ask_slot_sunday' : problem === 'too_far' ? (t.asked === 'ask_slot_too_far' ? 'ask_slot_latest' : 'ask_slot_too_far') : 'ask_slot_instead', { asked: dateLabel(conv.language, date, ctx.now()), date: dateLabel(conv.language, other, ctx.now()) });
    }
    conv.pending = { action: 'reattempt', date };
    return say(t, 'ask_slot', { date: dateLabel(conv.language, date, ctx.now()) });
  }
  if (slot && !date) {
    conv.pending = { action: 'reattempt', slot };
    conv.state = 'COLLECTING';
    return say(t, 'ask_day', daysFor(t, slot));
  }
  // They want it delivered but named no time, whatever the delivery failed on.
  if (!date || !slot) {
    conv.pending = prev ?? { action: 'reattempt' };
    conv.state = 'COLLECTING';
    return say(t, 'ask_day_slot');
  }
  proposeReattempt(t, date, slot);
}

/** Echo the date and slot, or, if the TMS would reject them, offer the nearest date it will accept. */
function proposeReattempt(t: Turn, date: string, slot: Slot): void {
  const { conv, ctx } = t;
  const problem = checkDate(date, slot, ctx.now());
  if (!problem) {
    conv.pending = { action: 'reattempt', date, slot };
    conv.state = 'AWAITING_CONFIRM';
    return say(t, 'confirm_reattempt', { date: dateLabel(conv.language, date, ctx.now()), slot: slotLabel(conv.language, slot) });
  }
  const alt = nearestValidDate(date, slot, ctx.now());
  addEvent(ctx, conv, 'date_not_bookable', { requested: date, slot, problem, offered: alt });
  if (!alt) return handoff(t, 'no_bookable_date');
  conv.pending = { action: 'reattempt', date: alt, slot };
  conv.state = 'AWAITING_CONFIRM';
  const key: TemplateKey = problem === 'sunday' ? 'propose_sunday' : problem === 'too_far' ? 'propose_too_far' : 'propose_slot_passed';
  say(t, key, { date: dateLabel(conv.language, alt, ctx.now()), slot: slotLabel(conv.language, slot) });
}

// ---- address --------------------------------------------------------------------------------------

/** true = served, false = not served, null = the TMS did not answer (we check again before writing). */
async function pincodeOk(ctx: Ctx, convId: string, tenantId: string, pincode: string): Promise<boolean | null> {
  const key = tenantId + ':' + pincode;
  const hit = ctx.pincodeCache.get(key);
  if (hit && ctx.now().getTime() - hit.at < 10 * 60_000) return hit.ok;
  // One chat trying pincode after pincode must not use up the calls that other customers' bookings need.
  if (!ctx.pincodeChecks.allowed(convId)) return null;
  ctx.pincodeChecks.hit(convId);
  try {
    const ok = await ctx.tmsFor(tenantId).isPincodeServiceable(pincode);
    ctx.pincodeCache.set(key, { ok, at: ctx.now().getTime() });
    return ok;
  } catch (err) {
    if (err instanceof TmsUnavailable || err instanceof RateBudgetError) return null;
    throw err;
  }
}

async function address(t: Turn, u: Understanding): Promise<void> {
  const { conv, ship, ctx } = t;
  if (!t.brand.allowed_actions.includes('address')) return handoff(t, 'action_not_allowed');
  conv.unclear_count = 0;
  const prev: Extract<Pending, { action: 'address' }> = conv.pending?.action === 'address' ? conv.pending : { action: 'address' };
  const a = u.address ?? {};
  // Once the customer has called a part wrong, the value on the order is never used for it again.
  const wrong = new Set(prev.wrong);
  if (a.wrong) wrong.add(a.wrong);
  if (a.noLandmark) wrong.add('landmark');
  if (a.moved) for (const part of ['line1', 'landmark', 'pincode'] as const) wrong.add(part);
  const next: Extract<Pending, { action: 'address' }> = {
    action: 'address',
    line1: a.line1 ?? (a.wrong === 'line1' ? undefined : prev.line1),
    landmark: a.landmark ?? (a.wrong === 'landmark' || a.noLandmark ? undefined : prev.landmark),
    pincode: a.pincode ?? (a.wrong === 'pincode' ? undefined : prev.pincode),
    pinChecked: a.pincode ? false : prev.pinChecked,
    wrong: [...wrong],
    noLandmark: a.noLandmark ?? (a.landmark ? undefined : prev.noLandmark),
    also: visitIn(t, u, prev.also),
    lone: a.landmark ? a.lone : prev.lone,
    oldLine: a.line1 || a.moved ? undefined : a.wrong === 'line1' ? prev.line1 : prev.oldLine,
  };
  conv.pending = next;
  conv.state = 'COLLECTING';
  t.gotPiece = Boolean(a.line1 && a.line1 !== prev.line1);

  // A malformed pincode is rejected in the turn it arrives. Whatever else was given is kept.
  if (a.pincodeCandidate && !a.pincode) {
    next.pincode = undefined;
    next.awaiting = 'pincode';
    next.wrong = [...wrong.add('pincode')];
    addEvent(ctx, conv, 'pincode_rejected', { reason: 'format' });
    return say(t, 'pincode_invalid', { pin: a.pincodeCandidate });
  }
  const nothing = !next.line1 && !next.landmark && !next.pincode;
  // "We moved", "send it to my office": nothing on the order is of use, so ask for all of it at once.
  if (a.moved && nothing) next.awaiting = 'line1';
  if (nothing && (a.moved || !wrong.size)) return say(t, 'ask_address');

  // The courier's remark may name the wrong part too; that part must come from the customer.
  const kind = openerKind(ship.reason_code, ship.courier_remark);
  if (kind === 'addr_house') wrong.add('line1');
  if (kind === 'addr_pincode') wrong.add('pincode');
  const onOrder = (part: AddressPart) => (wrong.has(part) ? undefined : ship[part] || undefined);
  const line1 = next.line1 ?? onOrder('line1');
  const landmark = next.landmark ?? onOrder('landmark');
  const pincode = next.pincode ?? onOrder('pincode');
  if (!line1 || !(landmark || next.noLandmark) || !pincode) {
    // "The pincode is wrong" is followed by a question about the pincode, whatever else is missing.
    const has = { line1, landmark: landmark || next.noLandmark, pincode };
    next.awaiting = a.wrong && !has[a.wrong] ? a.wrong : !line1 ? 'line1' : !has.landmark ? 'landmark' : 'pincode';
    return say(t, `ask_${next.awaiting}`);
  }

  // Check the pincode with the TMS before echoing, so a bad one never reaches the write.
  if (!next.pinChecked) {
    const ok = await pincodeOk(ctx, conv.id, ship.tenant_id, pincode);
    if (ok === false) {
      next.pincode = undefined;
      next.awaiting = 'pincode';
      next.wrong = [...wrong.add('pincode')];
      addEvent(ctx, conv, 'pincode_rejected', { reason: 'not_serviceable' });
      return say(t, 'pincode_unserviceable', { pin: pincode });
    }
    next.pinChecked = ok === true;
  }
  conv.pending = { action: 'address', line1, landmark, pincode, pinChecked: next.pinChecked, wrong: next.wrong, noLandmark: next.noLandmark, lone: next.lone, also: next.also };
  conv.state = 'AWAITING_CONFIRM';
  say(t, 'confirm_address', { line1, landmark, pincode, ...readBeside(t, next.also) });
}

// ---- prepaid and RTO ---------------------------------------------------------------------------------

function proposePrepaid(t: Turn, u?: Understanding): void {
  t.conv.unclear_count = 0;
  const before = t.conv.pending?.action === 'prepaid' ? t.conv.pending.also : undefined;
  if (!t.brand.allowed_actions.includes('prepaid') || String(t.ship.payment_mode).toUpperCase() !== 'COD') {
    t.conv.pending = null;
    t.conv.state = 'AWAITING_REPLY';
    return say(t, String(t.ship.payment_mode).toUpperCase() === 'PREPAID' ? 'prepaid_already' : 'prepaid_unavailable');
  }
  const also = u ? visitIn(t, u, before) : before;
  t.conv.pending = { action: 'prepaid', also };
  t.conv.state = 'AWAITING_CONFIRM';
  say(t, 'confirm_prepaid', { amount: rupees(t.ship.cod_amount), ...readBeside(t, also) });
}

function proposeRto(t: Turn): void {
  t.conv.unclear_count = 0;
  if (!t.brand.allowed_actions.includes('rto')) return handoff(t, 'action_not_allowed');
  t.conv.pending = { action: 'rto' };
  t.conv.state = 'AWAITING_CONFIRM';
  // Worded so that "yes" means "return it". No argument about whether they ordered it.
  say(t, 'confirm_rto', { brand: t.ship.brand });
}

/** What we are about to write, for a yes. `again`: they have read it already and asked something in between. */
function echoText(t: Turn, p: Pending, again = false): string {
  const { conv, ship, ctx } = t;
  if (p.action === 'reattempt' && p.date && p.slot) return render(again ? 'recap_reattempt' : 'confirm_reattempt', conv.language, { date: dateLabel(conv.language, p.date, ctx.now()), slot: slotLabel(conv.language, p.slot) });
  if (p.action === 'address') return render(again ? 'recap_address' : 'confirm_address', conv.language, { line1: p.line1, landmark: p.landmark, pincode: p.pincode, ...readBeside(t, p.also) });
  if (p.action === 'prepaid') return render(again ? 'recap_prepaid' : 'confirm_prepaid', conv.language, { amount: rupees(ship.cod_amount), ...readBeside(t, p.also) });
  if (p.action === 'rto') return render(again ? 'recap_rto' : 'confirm_rto', conv.language, { brand: ship.brand });
  return questionFor(conv.language, ship.reason_code, t.brand.allowed_actions);
}

// ---- the write, after the customer said yes ------------------------------------------------------------

async function execute(t: Turn): Promise<void> {
  const { conv, ship, ctx } = t;
  const p = conv.pending!;
  let payload: WritePayload;

  if (p.action === 'reattempt') {
    if (!p.date || !p.slot) return ask(t);
    // The yes may arrive hours after the echo. Check the date again before booking.
    if (checkDate(p.date, p.slot, ctx.now())) return proposeReattempt(t, p.date, p.slot);
    const said = ctx.db.all<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'customer'", conv.id);
    payload = { action: 'reattempt', date: p.date, slot: p.slot, ...(said.some((m) => asksForACall(m.text)) ? { callFirst: true } : {}) };
  } else if (p.action === 'address') {
    if (!p.line1 || !p.pincode) return ask(t);
    if (!p.pinChecked && (await pincodeOk(ctx, conv.id, ship.tenant_id, p.pincode)) === false) {
      conv.pending = { ...p, pincode: undefined, awaiting: 'pincode' };
      conv.state = 'COLLECTING';
      addEvent(ctx, conv, 'pincode_rejected', { reason: 'not_serviceable' });
      return say(t, 'pincode_unserviceable', { pin: p.pincode });
    }
    payload = { action: 'address', line1: p.line1, landmark: p.landmark ?? '', city: ship.city, pincode: p.pincode };
  } else if (p.action === 'prepaid') {
    payload = { action: 'prepaid' };
  } else {
    payload = { action: 'rto', reason: /not ordered/i.test(ship.courier_remark) ? 'customer_says_not_ordered' : 'customer_refused' };
  }

  addEvent(ctx, conv, 'customer_confirmed', { action: p.action });
  const r = await writeOutcome(ctx, conv, ship, payload);

  if (r.status === 'applied') return settle(t, payload);

  if (r.status === 'opted_out') return closeOptedOut(t);

  if (r.status === 'conflict') {
    // Another chat or the desk has already recorded an outcome for this NDR, here or in the TMS. A second one could send two couriers.
    conv.pending = null;
    conv.state = 'WITH_OPS';
    addEvent(ctx, conv, 'handoff_to_ops', { reason: 'outcome_already_recorded' });
    return say(t, 'already_resolved');
  }

  if (r.status === 'rejected') return refused(t, payload, r.error);

  // Unknown: the TMS never answered and the read-back does not show the write. Tell the truth,
  // keep the pending outcome, and let the retry job finish it with the same idempotency key.
  conv.state = 'WITH_OPS';
  addEvent(ctx, conv, 'handoff_to_ops', { reason: 'write_unconfirmed' });
  say(t, 'write_pending');
}

/** The write is not in the TMS and will not get there: ask for what the TMS did not accept, or get a person. Also called by the retry job. */
export function refused(t: Turn, payload: WritePayload, error = ''): void {
  const { conv, ship, ctx } = t;
  if (error === 'OPTED_OUT') {
    // The customer opted out through another channel. Honour it here too, without another message.
    recordOptOut(ctx, ship, conv.source);
    conv.pending = null;
    conv.state = 'OPTED_OUT';
    addEvent(ctx, conv, 'opted_out', { source: 'tms' });
    return;
  }
  const reason = error === 'SLOT_PASSED' ? 'slot_passed_before_write' : 'write_rejected';
  if (conv.human) return handoffSilent(ctx, conv, reason); // a person has the chat: they do the talking
  if (payload.action === 'reattempt' && ['SUNDAY', 'BAD_DATE', 'BAD_SLOT'].includes(error)) {
    conv.pending = { action: 'reattempt', slot: payload.slot };
    conv.state = 'COLLECTING';
    return say(t, 'ask_day', daysFor(t, payload.slot));
  }
  if (payload.action === 'address' && error === 'NOT_SERVICEABLE') {
    const also = conv.pending?.action === 'address' ? conv.pending.also : undefined; // the day they named still stands
    conv.pending = { action: 'address', line1: payload.line1, landmark: payload.landmark, awaiting: 'pincode', also };
    conv.state = 'COLLECTING';
    return say(t, 'pincode_unserviceable', { pin: payload.pincode });
  }
  conv.state = 'WITH_OPS';
  addEvent(ctx, conv, 'handoff_to_ops', { reason });
  say(t, 'write_failed');
}

/** The write is in the TMS: tell the customer, then go on with the delivery time they named beside it. */
export async function settle(t: Turn, payload: WritePayload): Promise<void> {
  const p = t.conv.pending;
  const visit = (p?.action === 'address' || p?.action === 'prepaid') && p.action === payload.action ? p.also : undefined;
  finalize(t, payload, !visit);
  if (!visit || !mayStillBook(t)) return;
  t.conv.pending = { action: 'reattempt', date: visit.date, slot: visit.slot };
  // Read back together with the first outcome: that yes covers it. Named only with the yes: it gets a read-back of its own.
  if (visit.read) return execute(t);
  reschedule(t, { intent: 'reschedule', lang: null, source: 'rules' });
}

/** An address or a payment switch is saved and no run is planned yet: the agent may still book one. */
export function mayStillBook(t: Turn): boolean {
  if (!t.brand.allowed_actions.includes('reattempt')) return false;
  return !t.ctx.db.get("SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action IN ('reattempt', 'rto') AND status IN ('applied', 'pending', 'unknown', 'cancelled')", t.ship.id);
}

/** The write is in the TMS. Close the conversation and tell the customer. `invite`: they may still name a delivery time. */
export function finalize(t: Turn, payload: WritePayload, invite = false): void {
  const { conv, ship, ctx } = t;
  const lang = conv.language;
  if (payload.action === 'address') {
    ctx.db.run('UPDATE shipments SET line1 = ?, landmark = ?, pincode = ? WHERE id = ?', payload.line1, payload.landmark, payload.pincode, ship.id);
  } else if (payload.action === 'prepaid') {
    ctx.db.run("UPDATE shipments SET payment_mode = 'PREPAID' WHERE id = ?", ship.id);
    ship.payment_mode = 'PREPAID'; // a delivery booked in the same turn must not ask for cash
  }
  conv.pending = null;
  conv.flag = '';
  conv.state = 'RESOLVED';
  conv.outcome = payload.action;
  conv.resolved_at = ctx.now().toISOString();
  conv.unclear_count = 0;
  addEvent(ctx, conv, 'resolved', { outcome: payload.action });
  if (payload.action === 'reattempt') say(t, 'done_reattempt', { date: dateLabel(lang, payload.date, ctx.now()), slot: slotLabel(lang, payload.slot), amount: cashDue(ship), call: payload.callFirst ? 'yes' : '' });
  else if (payload.action === 'address' || payload.action === 'prepaid') {
    const more = invite && mayStillBook(t) ? ' ' + render('offer_visit', lang) : '';
    send(t, `done_${payload.action}`, render(`done_${payload.action}`, lang) + more);
  }
  else if (payload.action === 'rto') say(t, 'done_rto', { brand: ship.brand });
}

export function turnFor(ctx: Ctx, conv: Conversation): Turn {
  const ship = getShipment(ctx, conv.shipment_id)!;
  return { ctx, conv, ship, brand: brandFor(ctx, ship, conv.source), out: [] };
}

// ---- opt-out -------------------------------------------------------------------------------------------

async function optOut(t: Turn): Promise<void> {
  const { conv, ship, ctx } = t;
  // Local suppression first: it holds even if the TMS is down right now.
  recordOptOut(ctx, ship, conv.source);
  conv.pending = null;
  conv.flag = '';
  conv.state = 'OPTED_OUT';
  addEvent(ctx, conv, 'opted_out');
  // One confirmation, then silence. Saved before the TMS call, which may take a while or be cut off by a restart.
  say(t, 'optout_done');
  saveConversation(ctx, conv);
  await writeOutcome(ctx, conv, ship, { action: 'opt_out' });
}

/**
 * Only the model heard an opt-out. We say that we stop, so we stop, on every shipment of this customer. But a model can be
 * wrong and the TMS never takes an opt-out back, so it is not told yet. The desk is: "Stop all messages" makes it final,
 * take over and hand back lifts it.
 */
function guessOptOut(t: Turn): void {
  const { conv, ship, ctx } = t;
  conv.pending = null;
  say(t, 'close_abuse', { contact: t.brand.support_contact });
  recordOptOut(ctx, ship, conv.source, true);
  leaveToDesk(conv);
  addEvent(ctx, conv, 'handoff_to_ops', { reason: 'stop_heard_by_the_model_only' });
}

/** On the desk's list, without a word to the customer. A finished chat keeps its outcome. */
function leaveToDesk(conv: Conversation): void {
  if (conv.state === 'RESOLVED') conv.flag = 'wrote_again';
  else conv.state = 'WITH_OPS';
}

/** The customer said STOP somewhere else. This chat ends too, without a word. */
function closeOptedOut(t: Turn): void {
  if (t.conv.state === 'OPTED_OUT') return;
  t.conv.pending = null;
  // If only the model heard it, a person may still lift it, so the chat must stay where a person sees it.
  if (isGuessedOptOut(t.ctx, t.ship, t.conv.source)) return leaveToDesk(t.conv);
  t.conv.flag = '';
  t.conv.state = 'OPTED_OUT';
  addEvent(t.ctx, t.conv, 'suppressed_opted_out');
}

// ---- what the simulated call needs (agent/call.ts) ------------------------------------------------------------

/** What the agent would ask or read back right now. The call reads this out, so there is one read-back, not two. */
export const questionNow = (ctx: Ctx, conv: Conversation): string => (conv.state === 'RESOLVED' ? standing : currentQuestion)(turnFor(ctx, conv));

export const newestMessage = (ctx: Ctx, convId: string): number =>
  ctx.db.get<{ id: number | null }>('SELECT MAX(id) AS id FROM messages WHERE conversation_id = ?', convId)?.id ?? 0;

/** A key on the call, as the sentence it stands for. null and nothing done if the chat has moved on since the call last
 *  spoke: a 1 must never confirm something the customer has not heard. Checked under the lock, like the message itself. */
export function handleKey(ctx: Ctx, convId: string, text: string, heard: number): Promise<string[] | null> {
  return withLock(ctx, 'conv:' + convId, async () => (newestMessage(ctx, convId) === heard ? handle(ctx, convId, text) : null));
}

/** Key 3 on the call: a person takes over. */
export function askForPerson(ctx: Ctx, convId: string): Promise<string[]> {
  return withLock(ctx, 'conv:' + convId, async () => {
    const t = turnFor(ctx, getConversation(ctx, convId)!);
    if (t.conv.human || ['OPTED_OUT', 'WITH_OPS'].includes(t.conv.state) || isOptedOut(ctx, t.ship, t.conv.source)) return [];
    if (t.conv.state === 'RESOLVED') await route(t, { intent: 'person', lang: null, source: 'rules' }); // a saved outcome stays saved
    else handoff(t, 'voice_call_requested_agent');
    saveConversation(ctx, t.conv);
    return t.out;
  });
}

/**
 * The desk hands the chat back. What we read back before the takeover is void: the customer has talked to a person since,
 * and their next "yes" may be meant for that person. So the agent asks its question again, which also starts the
 * reminder clock. A chat that is finished stays finished.
 */
export function resumeAfterDesk(ctx: Ctx, conv: Conversation): void {
  if (['RESOLVED', 'OPTED_OUT', 'CLOSED'].includes(conv.state)) return;
  conv.pending = null;
  conv.unclear_count = 0;
  conv.state = 'AWAITING_REPLY';
  const t = turnFor(ctx, conv);
  if (isOptedOut(ctx, t.ship, conv.source)) return closeOptedOut(t);
  // Not through `send`: a person wants this question asked, so the check for going in circles does not apply.
  addMessage(ctx, conv, 'agent', currentQuestion(t), 'question');
}

// ---- reminder and hand-off, called by the scheduler -------------------------------------------------------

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

export function handoffSilent(ctx: Ctx, conv: Conversation, reason: string): void {
  // The address or the payment is saved and only the time stayed open. The order can go out, so there is nothing for the desk to do.
  if (conv.outcome && reason === 'no_reply') {
    conv.pending = null;
    conv.state = 'RESOLVED';
    addEvent(ctx, conv, 'time_left_open');
    return saveConversation(ctx, conv);
  }
  conv.state = 'WITH_OPS';
  addEvent(ctx, conv, 'handoff_to_ops', { reason });
  saveConversation(ctx, conv);
}
