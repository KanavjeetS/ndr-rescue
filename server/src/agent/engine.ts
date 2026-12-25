// The conversation engine: a state machine that decides what the agent says and when it writes to the TMS.
//
// The rules it enforces, in one place:
//   - STOP wins in every state and is never answered twice.
//   - Nothing is written to the TMS until the customer has confirmed an echoed outcome.
//   - One booking or return per NDR. A new address or a payment switch may stand beside it. Later changes go to the ops desk.
//   - Replies are templates. The agent has no free text of its own.
//   - Dates are fixed as calendar dates when they are echoed, and re-checked before the write.
import { withDeadline, withLock, type Ctx } from '../app.ts';
import { isOutcome, type AddressPart, type Pending, type Slot, type Understanding, type Visit } from '../types.ts';
import { understand } from '../nlu/understand.ts';
import { goesElsewhere } from '../nlu/rules.ts';
import { topicOf } from '../nlu/talk.ts';
import { isOptOut, wantsFewerMessages } from '../nlu/optout.ts';
import { isComplete } from '../nlu/confirm.ts';
import { detectLanguage, languageAskedFor, namesAPlaceInEnglish } from '../nlu/language.ts';
import { checkDate, firstOpenSlot, nearestValidDate, resolveDay, ruledOutDays, sameHours } from '../nlu/dates.ts';
import { TmsUnavailable } from '../tms/client.ts';
import { RateBudgetError } from '../tms/rateLimiter.ts';
import { cancelUnanswered } from '../writeback/outbox.ts';
import { addEvent, addMessage, brandFor, closedByDesk, getConversation, getShipment, isGuessedOptOut, isOptedOut, saveConversation } from './store.ts';
import { execute, mayStillBook } from './outcome.ts';
import { courierHours, hourWords } from './courier.ts';
import { afterOutcome, answerTo, hourAfterBooking, readsTheNote, standing, talk, whileWaiting } from './smallTalk.ts';
import { closeOptedOut, guessOptOut, optOut } from './stop.ts';
import { dateLabel, openDays, openerKind, questionFor, render, rupees, slotLabel, type TemplateKey } from './templates.ts';
import { handoff, say, send, type Turn } from './turn.ts';

export class NotFound extends Error {}

/** After this many unclear or off-topic messages in a row, a person takes over. */
const MAX_UNCLEAR = 3;

// ---- one customer message --------------------------------------------------------------------

/** Handles one customer message and returns the agent's replies. Messages for one conversation never overlap. */
export function handleInbound(ctx: Ctx, convId: string, text: string): Promise<string[]> {
  return withLock(ctx, 'conv:' + convId, () => handle(withDeadline(ctx, ctx.config.tmsDeadlineMs), convId, text));
}

/** The same without the lock, for a caller that holds it already (agent/call.ts). */
export async function handle(ctx: Ctx, convId: string, rawText: string): Promise<string[]> {
  const conv = getConversation(ctx, convId);
  if (!conv) throw new NotFound('conversation not found');
  const ship = getShipment(ctx, conv.shipment_id)!;
  const text = String(rawText ?? '').slice(0, 2000);
  const t: Turn = { ctx, conv, ship, brand: brandFor(ctx, ship, conv.source), out: [], text };
  addMessage(ctx, conv, 'customer', text);

  try {
    // Opted out: we stay silent, whatever arrives. The STOP may have come in another chat with the same customer.
    // The one thing still heard is a real STOP after an opt-out that only the model had heard: that one goes to the TMS.
    if (conv.state === 'OPTED_OUT' || (isOptedOut(ctx, ship, conv.source) && !(isGuessedOptOut(ctx, ship, conv.source) && isOptOut(text)))) {
      closeOptedOut(t);
      return t.out;
    }

    // Mirror the customer's language from this message on (a bare STOP or a number carries none).
    const earlier = ctx.db.all<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'customer' ORDER BY id DESC LIMIT 100 OFFSET 1", conv.id);
    // "English please" counts for all the messages after it, whatever they are written in.
    const asked = [text, ...earlier.map((m) => m.text)].map(languageAskedFor).find(Boolean);
    const detected = asked ?? detectLanguage(text, earlier.some((m) => detectLanguage(m.text) === conv.language) ? conv.language : null)
      ?? (!ship.preferred_language && namesAPlaceInEnglish(text) && earlier.every((m) => !detectLanguage(m.text)) ? 'en' : null);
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
    // "Bring it tomorrow evening, and don't message me": booked, and nobody writes again without need. The desk can make it a STOP.
    if (conv.state === 'RESOLVED' && !conv.flag && wantsFewerMessages(text)) conv.flag = 'quiet';
    return t.out;
  } finally {
    saveConversation(ctx, conv);
  }
}

export async function route(t: Turn, u: Understanding): Promise<void> {
  const { conv } = t;
  const wish = isOutcome(u.intent);
  // "Did you note that he should call me?"
  if (['talk', 'unclear', 'off_topic', 'person'].includes(u.intent) && ['RESOLVED', 'AWAITING_CONFIRM', 'COLLECTING', 'AWAITING_REPLY'].includes(conv.state) && readsTheNote(t, u)) return;

  // Already resolved: no second write. A requested change goes to the desk; "see you tomorrow evening" is no change.
  if (conv.state === 'RESOLVED') {
    // "Can I pay online?" after the booking: read back like everything else, and the booking stands whatever they say to it.
    if (conv.pending?.action === 'prepaid') {
      if (u.intent === 'yes') return execute(t);
      if (u.intent === 'no') {
        conv.pending = null;
        addEvent(t.ctx, conv, 'customer_declined_echo', { action: 'prepaid' });
        return say(t, 'cancelled_pending', { question: standing(t) });
      }
      if (['talk', 'unclear', 'off_topic'].includes(u.intent)) {
        if (u.intent === 'talk') await afterOutcome(t, u);
        return ask(t, true);
      }
      if (u.intent !== 'prepaid' && !(u.intent === 'reschedule' && mayStillBook(t))) conv.pending = null;
    }
    if ((u.intent === 'prepaid' || u.topic === 'link') && maySwitch(t)) return proposePrepaid(t, u);
    // "If a day suits you, tell me." "Yes." Which one, then? An "ok" only says that they have read it.
    const wantsADay = u.intent === 'yes' && /^done_(address|prepaid)$/.test(t.asked ?? '') && /^\W*(?:yes|yeah|yep|sure|haa?n|ji haa?n|aama\w*|हाँ|हां|जी हाँ|ஆமா)/iu.test(t.text ?? '');
    if ((u.intent === 'reschedule' || wantsADay) && mayStillBook(t)) return reschedule(t, wantsADay ? { ...u, intent: 'reschedule' } : u);
    // "To kal koi aayega ya nahi?", "but Thursday is fixed, right?": they want to hear it once more.
    if (!u.asks && (sameAsSaved(t, u) || !(wish || u.intent === 'yes')) && hourAfterBooking(t)) return;
    if (sameAsSaved(t, u)) return u.asks ? send(t, 'talk_status', standing(t)) : undefined;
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
  const wantsIt = u.intent === 'yes' && !conv.pending && u.topic === 'not_attempted'; // "I never refused it, your boy did not come"
  if ((wish || wantsIt || (u.topic === 'keep' && u.intent !== 'talk')) && u.topic) t.lead = answerTo(t, u.topic, true, wish ? u.intent : undefined);

  // "Only the address. The day I'll tell you later."
  if (u.noVisit && conv.pending?.action === 'address') {
    conv.pending.also = undefined;
    if (u.intent !== 'yes') return ask(t, true);
  }

  if (u.pay && !stillToSwitch(t)) {
    addEvent(t.ctx, conv, 'online_payment_asked');
    if (u.intent === 'address' && maySwitch(t)) t.lead = [t.lead, render('lead_pay_next', conv.language)].filter(Boolean).join(' ');
  }
  switch (u.intent) {
    case 'abuse':
      conv.pending = null;
      conv.state = 'CLOSED';
      addEvent(t.ctx, conv, 'closed_politely', { reason: 'abuse' });
      say(t, 'close_abuse', { contact: t.brand.support_contact });
      return;

    case 'promise':
      // Never promise anything. Decline, and offer the two things we can do. The third time a person takes over.
      // A time they have agreed on stays in mind: "ok fine, bring it" gets it read back once more.
      if (conv.pending?.action !== 'reattempt') conv.pending = null;
      conv.state = 'AWAITING_REPLY';
      addEvent(t.ctx, conv, 'promise_request_declined');
      if (t.asked === 'no_promise_again') return handoff(t, 'going_in_circles');
      return say(t, t.asked === 'no_promise' ? 'no_promise_again' : 'no_promise', { brand: t.ship.brand, rto: t.brand.allowed_actions.includes('rto') ? 'yes' : '' });

    case 'yes':
      if (conv.state === 'AWAITING_CONFIRM' && conv.pending) {
        // "Yes, that is the address. And come tomorrow evening": the yes is for what we read back, the time is new.
        const p = conv.pending;
        // They wanted to think, or have no cash. The next "ok" may answer that, so what we would write is read back once more.
        if (/^talk_(later|no_cash)$/.test(t.asked ?? '')) return ask(t, true);
        t.beside = u.topic;
        if ((p.action === 'address' || p.action === 'prepaid') && (u.day || u.slot)) {
          const named = visitIn(t, u, p.also);
          if (named?.date !== p.also?.date || named?.slot !== p.also?.slot) p.also = named;
        }
        return execute(t);
      }
      // A day and a time are known, but our last message was about something else: read them back.
      if (conv.pending?.action === 'reattempt' && isComplete(conv.pending)) return proposeReattempt(t, conv.pending.date!, conv.pending.slot!);
      // "Yes", "I want it", "do not cancel it": the re-attempt is agreed, and only the day and the time are open.
      if (!conv.pending && reasonNow(t) !== 'ADDRESS_ISSUE') {
        conv.pending = { action: 'reattempt' };
        conv.state = 'COLLECTING';
      }
      return ask(t);

    case 'no': {
      // "Could somebody else take it by then?" "No, nobody is there."
      if (t.asked === 'ask_slot_latest') return handoff(t, 'wants_a_later_day', 'handoff_later_day');
      const p = conv.pending;
      // "No" to a return that we understood by mistake: what we were doing before is still open.
      if (p?.action === 'rto' && p.before) {
        conv.pending = p.before;
        conv.state = isComplete(p.before) ? 'AWAITING_CONFIRM' : 'COLLECTING';
        addEvent(t.ctx, conv, 'customer_declined_echo', { action: 'rto' });
        return say(t, 'cancelled_pending', { question: currentQuestion(t, true) });
      }
      if (p && !(p.action === 'reattempt' && !p.date && !p.slot)) {
        const was = p.action;
        conv.pending = p.action === 'reattempt' && p.date && p.slot ? { action: 'reattempt', refused: { date: p.date, slot: p.slot } } : null;
        conv.state = 'AWAITING_REPLY';
        addEvent(t.ctx, conv, 'customer_declined_echo', { action: was });
        const question = questionFor(conv.language, reasonNow(t), t.brand.allowed_actions);
        // "I won't be home on the 31st. Can't you hold it a few days?"
        if (topicOf((t.text ?? '').toLowerCase()) === 'limits') return send(t, 'talk_limits', `${answerTo(t, 'limits')} ${question}`);
        return say(t, 'cancelled_pending', { question });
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
      dropOpen(t); // an "ok" to "they'll reply here" must not book what we read back before
      if (u.topic === 'who') send(t, 'talk_who', answerTo(t, 'who')); // "are you a machine? Call me": first the honest answer
      return handoff(t, 'customer_asked');
    case 'talk':
      return talk(t, u.topic);
    case 'off_topic':
      return unclear(t, 'redirect');
    default:
      return unclear(t, u.yesHeard ? 'yes_heard' : 'clarify');
  }
}

/** The outcome we have saved, or are still saving. */
export function savedWrite(t: Turn): { action: string; payload: string } | undefined {
  return t.ctx.db.get<{ action: string; payload: string }>(
    "SELECT action, payload FROM outbox WHERE shipment_id = ? AND action != 'opt_out' AND status IN ('applied', 'pending', 'unknown') ORDER BY id DESC LIMIT 1", t.ship.id);
}

/** They repeat what we have just saved, or are still saving. A time that was read back beside an open address is part of that. */
function sameAsSaved(t: Turn, u: Understanding): boolean {
  const row = savedWrite(t);
  if (u.intent === 'prepaid' || u.intent === 'rto') return u.intent === row?.action;
  const p = t.conv.pending;
  const beside = p && 'also' in p && p.also?.read ? p.also : undefined;
  const saved: Visit | undefined = beside ?? (row?.action === 'reattempt' ? JSON.parse(row.payload) : undefined);
  if (u.intent !== 'reschedule' || !saved) return false;
  return Boolean((!u.day || resolveDay(u.day, t.ctx.now()) === saved.date) && (!u.slot || u.slot === saved.slot));
}

// ---- asking, clarifying, handing off ------------------------------------------------------------

/** The question that fits where the conversation stands right now. */
export function currentQuestion(t: Turn, afterAnswer = false): string {
  const { conv } = t;
  const p = conv.pending;
  if (p?.action === 'address' && p.awaiting) return render(p.awaiting === 'pincode' ? 'ask_pincode' : p.awaiting === 'landmark' ? 'ask_landmark' : 'ask_line1', conv.language);
  if (p?.action === 'reattempt' && p.date && !p.slot) return render('ask_slot_again', conv.language, { date: dateLabel(conv.language, p.date, t.ctx.now()) });
  if (p?.action === 'reattempt' && p.slot && !p.date) return render('ask_day_again', conv.language, daysFor(t, p.slot));
  if ((conv.state === 'AWAITING_CONFIRM' || conv.state === 'RESOLVED') && p) return echoText(t, p, afterAnswer);
  if (!afterAnswer) return questionFor(conv.language, reasonNow(t), t.brand.allowed_actions);
  const answers = t.ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND template_key LIKE 'talk_%'", conv.id)!.n;
  return questionFor(conv.language, reasonNow(t), t.brand.allowed_actions, answers);
}
export const daysFor = (t: Turn, slot: Slot) => ({ slot: slotLabel(t.conv.language, slot), days: openDays(t.conv.language, slot, t.ctx.now()) });

export function ask(t: Turn, again = false): void {
  const text = currentQuestion(t, again);
  const last = t.ctx.db.get<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 1", t.conv.id)?.text;
  if (!last?.endsWith(text)) return send(t, 'question', text);
  // Nobody says the same sentence twice in a row. "Tomorrow", "ok", "fine": we offer a time ourselves.
  // Anywhere else the shorter form asks for the same thing.
  const p = t.conv.pending;
  if (p?.action === 'reattempt' && p.date && !p.slot) return proposeReattempt(t, p.date, firstOpenSlot(p.date, t.ctx.now()));
  send(t, 'question', currentQuestion(t, true));
}

function unclear(t: Turn, key: 'clarify' | 'yes_heard' | 'redirect'): void {
  t.conv.unclear_count++;
  if (t.conv.unclear_count >= MAX_UNCLEAR) return handoff(t, 'unclear');
  // A yes with something we cannot read, twice: say how to finish. A yes is never guessed.
  if (key === 'yes_heard' && t.asked === key) return say(t, 'yes_heard_again', { question: currentQuestion(t, true) });
  // The second miss is said in other words and shows the way to a person. The third goes to the desk.
  say(t, t.conv.unclear_count === 2 && (key === 'clarify' || t.asked === key) && key !== 'redirect' ? 'clarify_again' : key, { brand: t.ship.brand, question: currentQuestion(t) });
}

/** What the open question is about. Once something is saved, or they said that they want a refused order, only the day is open. */
const reasonNow = (t: Turn): string =>
  t.conv.outcome || (t.conv.pending?.action === 'reattempt' && t.ship.reason_code === 'CUSTOMER_REFUSED') ? 'FUTURE_DELIVERY_REQUESTED' : t.ship.reason_code;
// ---- re-attempt ----------------------------------------------------------------------------------

/** The day and slot in a message that is about something else, on top of what they said before. */
function visitIn(t: Turn, u: Understanding, before?: Visit): Visit | undefined {
  if (!mayStillBook(t)) return undefined;
  const date = u.day ? resolveDay(u.day, t.ctx.now()) : before?.date;
  const slot = u.slot ?? (u.anySlot && date ? firstOpenSlot(date, t.ctx.now()) : before?.slot);
  return date || slot ? { date, slot, told: date === before?.date ? before?.told : undefined } : undefined;
}

/** Goes into the read-back when the TMS will take it. Otherwise it waits: the first write goes out, then we talk about the time. */
function readBeside(t: Turn, visit?: Visit): { date?: string; slot?: string; day?: string } {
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
  const date = u.day ? resolveDay(u.day, ctx.now()) : prev?.date ?? (keepsDay ? refused.date : undefined);
  const slot: Slot | undefined = u.slot ?? (u.anySlot && date ? firstOpenSlot(date, ctx.now()) : prev?.slot);

  if (date && !slot) {
    conv.state = 'COLLECTING';
    // Say at once that we cannot come that day, and why, before asking for a time.
    const problem = checkDate(date, undefined, ctx.now());
    const other = problem ? nearestValidDate(date, undefined, ctx.now(), problem === 'too_far' ? [] : ruledOut(t)) : null;
    if (other) {
      if (problem === 'too_far' && tooFar(t, other)) return;
      conv.pending = { action: 'reattempt', date: other };
      return say(t, problem === 'sunday' ? 'ask_slot_sunday' : problem === 'too_far' ? 'ask_slot_too_far' : 'ask_slot_instead', { asked: dateLabel(conv.language, date, ctx.now()), date: dateLabel(conv.language, other, ctx.now()) });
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

/** The days the customer has spoken against in this chat. We never offer one of them ourselves; they may still name it. */
const ruledOut = (t: Turn): string[] =>
  t.ctx.db.all<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'customer'", t.conv.id).flatMap((m) => ruledOutDays(m.text, t.ctx.now()));

/** They need a day beyond the limit and say so again. The same offer once more helps nobody: could somebody else take it, or
 *  shall a person look? After that a person does. False the first time. */
function tooFar(t: Turn, last: string, slot?: Slot): boolean {
  const { conv, ctx } = t;
  const before = ctx.db.all<{ template_key: string }>("SELECT template_key FROM messages WHERE conversation_id = ? AND template_key IN ('ask_slot_too_far', 'propose_too_far', 'ask_slot_latest')", conv.id);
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
      const noted = t.lead === render('talk_note', conv.language); // one "noted" for "after 6, and don't ring the bell"
      t.lead = [noted ? '' : t.lead, render('lead_hours', conv.language, { hours: hourWords(conv.language, hours), also: noted ? 'yes' : '' })].filter(Boolean).join(' ');
    }
    conv.pending = { action: 'reattempt', date, slot, ...(hours ? { hours } : {}) };
    conv.state = 'AWAITING_CONFIRM';
    return say(t, 'confirm_reattempt', { date: dateLabel(conv.language, date, ctx.now()), slot: slotLabel(conv.language, slot) });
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

// ---- address --------------------------------------------------------------------------------------

/** true = served, false = not served, null = the TMS did not answer (we check again before writing). */
export async function pincodeOk(ctx: Ctx, convId: string, tenantId: string, pincode: string): Promise<boolean | null> {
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
  // `instead`: "that was no address". What we had put together goes.
  const prev: Extract<Pending, { action: 'address' }> = conv.pending?.action === 'address' && !u.instead ? conv.pending : { action: 'address' };
  // The time we were about to book is not lost. We come back to it once the address is saved, or dropped.
  const visit: Visit | undefined = conv.pending?.action === 'reattempt' && conv.pending.date ? { date: conv.pending.date, slot: conv.pending.slot, waits: true } : prev.also;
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
    also: u.day || u.slot || u.anySlot ? visitIn(t, u, visit) : visit,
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
  if (nothing && (a.moved || !wrong.size)) {
    // "Only after Sunday, and at my sister's": the day is too far, wherever it goes. They should know before they type an address.
    if (u.day && checkDate(resolveDay(u.day, ctx.now()), undefined, ctx.now()) === 'too_far') t.lead = [t.lead, answerTo(t, 'limits')].filter(Boolean).join(' ');
    return say(t, 'ask_address', { there: a.moved && goesElsewhere(t.text ?? '') ? 'yes' : '' });
  }

  // The courier's remark may name the wrong part too; that part must come from the customer.
  const kind = openerKind(ship.reason_code, ship.courier_remark);
  if (kind === 'addr_house') wrong.add('line1');
  if (kind === 'addr_pincode') wrong.add('pincode');
  if (a.rest && kind !== 'addr_landmark') next.noLandmark = true;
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
    addEvent(ctx, conv, 'pincode_checked', { result: ok === null ? 'no_answer' : 'served' });
    next.pinChecked = ok === true;
  }
  conv.pending = { action: 'address', line1, landmark, pincode, pinChecked: next.pinChecked, wrong: next.wrong, noLandmark: next.noLandmark, lone: next.lone, also: next.also };
  conv.state = 'AWAITING_CONFIRM';
  say(t, 'confirm_address', { line1, landmark, pincode, ...readBeside(t, next.also) });
}

// ---- prepaid and RTO ---------------------------------------------------------------------------------

/** The payment may still be switched: also after a booking or a new address, never on the way back to the brand. */
export function maySwitch(t: Turn): boolean {
  if (!t.brand.allowed_actions.includes('prepaid') || String(t.ship.payment_mode).toUpperCase() !== 'COD') return false;
  return !t.ctx.db.get("SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action IN ('prepaid', 'rto') AND status IN ('applied', 'pending', 'unknown')", t.ship.id);
}

/** "Yes, and I will pay online": they asked for it beside something else, and we have not read it back yet. */
export function stillToSwitch(t: Turn): boolean {
  const last = t.ctx.db.get<{ type: string }>("SELECT type FROM events WHERE conversation_id = ? AND type IN ('online_payment_asked', 'online_payment_read_back') ORDER BY id DESC LIMIT 1", t.conv.id);
  return last?.type === 'online_payment_asked' && maySwitch(t);
}

/** What was open goes, and the timeline says so. */
function dropOpen(t: Turn): void {
  if (isComplete(t.conv.pending)) addEvent(t.ctx, t.conv, 'read_back_dropped', { action: t.conv.pending!.action });
  t.conv.pending = null;
}

export function proposePrepaid(t: Turn, u?: Understanding): void {
  const { conv } = t;
  conv.unclear_count = 0;
  // An open address comes first: both are written, one after the other. "Forget it, send me the link" drops it.
  if (conv.pending?.action === 'address' && !u?.instead && maySwitch(t)) {
    if (!stillToSwitch(t)) addEvent(t.ctx, conv, 'online_payment_asked');
    if (u) conv.pending.also = visitIn(t, u, conv.pending.also);
    t.lead = render('lead_pay_next', conv.language);
    return ask(t, true);
  }
  // A time that was agreed or named stays beside it, and the same yes covers both.
  const open = conv.pending;
  const before: Visit | undefined = open?.action === 'prepaid' ? open.also : open?.action === 'reattempt' && !u?.instead && (open.date || open.slot) ? { date: open.date, slot: open.slot } : undefined;
  if (!t.brand.allowed_actions.includes('prepaid') || String(t.ship.payment_mode).toUpperCase() !== 'COD') {
    t.conv.pending = null;
    t.conv.state = 'AWAITING_REPLY';
    return say(t, String(t.ship.payment_mode).toUpperCase() === 'PREPAID' ? 'prepaid_already' : 'prepaid_unavailable');
  }
  const also = u ? visitIn(t, u, before) : before;
  if (open?.action === 'reattempt' && u?.instead) dropOpen(t);
  if (stillToSwitch(t)) addEvent(t.ctx, conv, 'online_payment_read_back');
  conv.pending = { action: 'prepaid', also };
  // Once something is saved the chat stays resolved: silence, a no or a hand-over must not undo that.
  if (conv.state !== 'RESOLVED') conv.state = 'AWAITING_CONFIRM';
  say(t, 'confirm_prepaid', { amount: rupees(t.ship.cod_amount), ...readBeside(t, also) });
}

function proposeRto(t: Turn): void {
  t.conv.unclear_count = 0;
  if (!t.brand.allowed_actions.includes('rto')) return handoff(t, 'action_not_allowed');
  const before = t.conv.pending;
  t.conv.pending = { action: 'rto', ...(before && (before.action !== 'reattempt' || before.date || before.slot) ? { before: before.action === 'rto' ? before.before : before } : {}) };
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
