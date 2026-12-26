// The conversation engine: a state machine that decides what the agent says and when it writes to the TMS.
//
// The rules it enforces, in one place:
//   - STOP wins in every state and is never answered twice.
//   - Nothing is written to the TMS until the customer has confirmed an echoed outcome.
//   - One booking or return per NDR. A new address or a payment switch may stand beside it. Later changes go to the ops desk.
//   - Replies are templates. The agent has no free text of its own.
//   - Dates are fixed as calendar dates when they are echoed, and re-checked before the write.
import { withDeadline, withLock, type Ctx } from '../app.ts';
import { isOutcome, type Conversation, type Lang, type Pending, type Slot, type Understanding, type Visit } from '../types.ts';
import { understand } from '../nlu/understand.ts';
import { TAKES_IT_FURTHER, topicOf } from '../nlu/talk.ts';
import { kept, tidy } from '../nlu/tidy.ts';
import { isOptOut, wantsFewerMessages } from '../nlu/optout.ts';
import { isComplete, isMild, isNo } from '../nlu/confirm.ts';
import { CLAUSE, STOP_WORD } from '../nlu/ruleWords.ts';
import { detectLanguage, languageAskedFor, namesAPlaceInEnglish } from '../nlu/language.ts';
import { bookable, checkDate, firstOpenSlot, resolveDay, theDateAgain } from '../nlu/dates.ts';
import { cancelUnanswered } from '../writeback/outbox.ts';
import { IN_DOUBT, NOT_ORDERED, SOMEBODY_ORDERED } from '../nlu/secondThoughts.ts';
import {
  addEvent,
  addMessage,
  brandFor,
  closedByDesk,
  getConversation,
  getShipment,
  isGuessedOptOut,
  isOptedOut,
  saveConversation,
} from './store.ts';
import { execute, mayStillBook } from './outcome.ts';
import { address, inWords, newCity } from './addressStep.ts';
import { dropOpen, maySwitch, proposePrepaid, stillToSwitch, wantsCashAgain } from './payment.ts';
import { afterOutcome, answerTo, hourAfterBooking, readsTheNote, standing, talk, tellDesk, whileWaiting } from './smallTalk.ts';
import { closeOptedOut, guessOptOut, hearStop, optOut } from './stop.ts';
import { dateLabel, openSlots, rupees, slotLabel } from './labels.ts';
import { questionFor } from './openers.ts';
import { render } from './templates.ts';
import { handoff, say, seeTakeover, send, type Turn } from './turn.ts';
import { daysFor, visitIn, readBeside, reschedule, tooFar, proposeReattempt } from './visit.ts';

export class NotFound extends Error {}

/** After this many unclear or off-topic messages in a row, a person takes over. */
const MAX_UNCLEAR = 3;

// ---- one customer message --------------------------------------------------------------------

/** Handles one customer message and returns the agent's replies. Messages for one conversation never overlap.
 *  `sentId`: the sender's own id for it. The same message delivered twice must not become the yes to its own read-back. */
export function handleInbound(ctx: Ctx, convId: string, text: string, sentId?: string): Promise<string[]> {
  hearStop(ctx, convId, text); // may not wait for its turn
  return withLock(ctx, 'conv:' + convId, () => handle(withDeadline(ctx, ctx.config.tmsDeadlineMs), convId, text, sentId));
}

/** The same without the lock, for a caller that holds it already (agent/call.ts). */
export async function handle(ctx: Ctx, convId: string, rawText: string, sentId?: string): Promise<string[]> {
  const conv = getConversation(ctx, convId);
  if (!conv) throw new NotFound('conversation not found');
  if (sentId && ctx.db.get('SELECT 1 AS x FROM messages WHERE conversation_id = ? AND sent_id = ?', convId, sentId)) return [];
  const ship = getShipment(ctx, conv.shipment_id)!;
  const text = kept(rawText);
  const t: Turn = { ctx, conv, ship, brand: brandFor(ctx, ship, conv.source), out: [], text };
  addMessage(ctx, conv, 'customer', text, null, null, sentId);

  try {
    // Opted out: we stay silent, whatever arrives. The STOP may have come in another chat with the same customer.
    // The one thing still heard is a real STOP after an opt-out that only the model had heard: that one goes to the TMS.
    if (conv.state === 'OPTED_OUT' || (isOptedOut(ctx, ship, conv.source) && !(isGuessedOptOut(ctx, ship, conv.source) && isOptOut(text)))) {
      closeOptedOut(t);
      return t.out;
    }

    // Mirror the customer's language from this message on (a bare STOP or a number carries none).
    const earlier = ctx.db.all<{ text: string }>(
      "SELECT text FROM messages WHERE conversation_id = ? AND sender = 'customer' ORDER BY id DESC LIMIT 100 OFFSET 1",
      conv.id,
    );
    // "English please" counts for all the messages after it, whatever they are written in.
    const asked = [text, ...earlier.map((m) => m.text)].map(languageAskedFor).find(Boolean);
    const detected =
      asked ??
      heardIn(text, conv.language, conv.language === 'hinglish' || earlier.some((m) => detectLanguage(m.text) === conv.language)) ??
      (!ship.preferred_language && namesAPlaceInEnglish(text) && earlier.every((m) => !detectLanguage(m.text)) ? 'en' : null);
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

    const lastQuestion =
      ctx.db.get<{ template_key: string }>(
        "SELECT template_key FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 1",
        conv.id,
      )?.template_key ?? '';
    const res = await understand(
      theDateAgain(text, earlier[0]?.text ?? ''),
      // After "do you still want the order?" a no means what it means on a refused order.
      {
        state: conv.state,
        pending: conv.pending,
        reason: conv.outcome ? 'FUTURE_DELIVERY_REQUESTED' : lastQuestion === 'ask_still_wanted' ? 'CUSTOMER_REFUSED' : ship.reason_code,
        now: ctx.now(),
        due: ship.cod_amount,
        customerName: ship.customer_name,
        lastQuestion,
      },
      ctx.llm,
    );
    const u = res.u;
    t.asked = lastQuestion;
    seeTakeover(t); // the model may take seconds, and somebody at the desk may have pressed "Take over" in them
    if (res.llmSaw !== undefined) {
      ctx.stats.llmCalls++;
      if (!res.usage) ctx.stats.llmFallbacks++;
    }
    if (res.usage) {
      ctx.db.run(
        'INSERT INTO llm_usage (conversation_id, model, input_tokens, output_tokens, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        conv.id,
        res.usage.model,
        res.usage.inputTokens,
        res.usage.outputTokens,
        res.usage.latencyMs,
        ctx.now().toISOString(),
      );
    }
    addEvent(ctx, conv, 'understood', {
      intent: u.intent,
      source: u.source,
      topic: u.topic ?? null,
      slot: u.slot ?? null,
      day: u.day ?? null,
      has_address: Boolean(u.address),
      // The exact text the LLM was shown, already masked. Present only when the LLM was called.
      ...(res.llmSaw !== undefined ? { llm_saw: res.llmSaw, llm_answered: Boolean(res.usage) } : {}),
    });

    if (conv.human) return t.out;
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

/** Why the desk has this chat. */
const lastHandoff = (ctx: Ctx, conv: Conversation): string | undefined =>
  ctx.db.get<{ r: string }>(
    "SELECT json_extract(data, '$.reason') AS r FROM events WHERE conversation_id = ? AND type = 'handoff_to_ops' ORDER BY id DESC LIMIT 1",
    conv.id,
  )?.r;
/** The template of the last thing that anybody said to the customer. None if that was a person. */
const lastWord = (ctx: Ctx, conv: Conversation): string | null | undefined =>
  ctx.db.get<{ k: string | null }>(
    "SELECT template_key AS k FROM messages WHERE conversation_id = ? AND sender != 'customer' ORDER BY id DESC LIMIT 1",
    conv.id,
  )?.k;

export async function route(t: Turn, u: Understanding): Promise<void> {
  const { conv } = t;
  const wish = isOutcome(u.intent);
  // "Did you note that he should call me?"
  if (
    ['talk', 'unclear', 'off_topic', 'person'].includes(u.intent) &&
    ['RESOLVED', 'AWAITING_CONFIRM', 'COLLECTING', 'AWAITING_REPLY'].includes(conv.state) &&
    readsTheNote(t, u)
  )
    return;

  // Already resolved: no second write. A requested change goes to the desk; "see you tomorrow evening" is no change.
  if (conv.state === 'RESOLVED') {
    // "No, I will pay cash. Come tomorrow evening", after the switch: they must not wait at the door with the wrong money in hand.
    if (wantsCashAgain(t) && u.intent !== 'prepaid') {
      const first = !t.ctx.db.get("SELECT 1 AS x FROM messages WHERE conversation_id = ? AND template_key = 'cash_again'", conv.id);
      tellDesk(t, 'cash');
      if (first) say(t, 'cash_again');
      if (!(u.intent === 'reschedule' && (u.day || u.slot) && mayStillBook(t))) return first ? undefined : say(t, 'passed_on');
    }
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
    const wantsADay =
      u.intent === 'yes' &&
      /^done_(address|prepaid)$/.test(t.asked ?? '') &&
      /^\W*(?:yes|yeah|yep|sure|haa?n|ji haa?n|aama\w*|हाँ|हां|जी हाँ|ஆமா)/iu.test(t.text ?? '');
    if ((u.intent === 'reschedule' || wantsADay) && mayStillBook(t)) return reschedule(t, wantsADay ? { ...u, intent: 'reschedule' } : u);
    // "To kal koi aayega ya nahi?", "but Thursday is fixed, right?": they want to hear it once more.
    if (!u.asks && (sameAsSaved(t, u) || !(wish || u.intent === 'yes')) && hourAfterBooking(t)) return;
    if (sameAsSaved(t, u)) return u.asks ? send(t, 'talk_status', standing(t)) : undefined;
    return afterOutcome(t, u);
  }
  // They said yes, the TMS has not answered, and now they want something else. The first write may still land, so we do
  // not re-send it, do not claim that nothing changed, and let a person look at the shipment.
  // A time says nothing against a payment switch that still waits beside a booking.
  const run = conv.state === 'WITH_OPS' && u.intent === 'reschedule' ? savedRun(t) : undefined;
  if (run && sameAsSaved(t, u))
    return send(
      t,
      'talk_status',
      render('status_booked', conv.language, { date: dateLabel(conv.language, run.date, t.ctx.now()), slot: slotLabel(conv.language, run.slot) }),
    );
  if ((wish || u.intent === 'no') && !sameAsSaved(t, u) && !run && cancelUnanswered(t.ctx, conv, Boolean(wish))) {
    conv.pending = null;
    return handoff(t, 'changed_mind_before_answer');
  }
  // The desk closed it, for example because nobody could be reached. Now the customer is here, so the agent listens again.
  if (conv.state === 'CLOSED' && closedByDesk(t.ctx, conv)) conv.state = 'AWAITING_REPLY';
  // Closed after abuse, or already with the desk: only a clear request reopens the chat. "Ok" to "our team will reply" is no
  // request, but it does answer a read-back that is still open: then we read it back once more before anything is written.
  if (conv.state === 'CLOSED' && !wish && u.intent !== 'yes') {
    if (u.intent === 'person' || ['complaint', 'damaged'].includes(u.topic ?? '') || TAKES_IT_FURTHER.test(t.text ?? ''))
      return handoff(t, 'customer_asked');
    if (u.topic !== 'status') return;
  }
  // The TMS holds something that this chat did not write. Reading it back and refusing it once more helps nobody: a person has to sort it out.
  if (conv.state === 'WITH_OPS' && wish && lastHandoff(t.ctx, conv) === 'outcome_already_recorded') return whileWaiting(t, u);
  // Our reminder asked "Shall I book it?", and the desk got the chat because nobody answered. Their yes is still the answer to that question.
  const answersReminder = u.intent === 'yes' && lastWord(t.ctx, conv) === 'reminder';
  if (conv.state === 'WITH_OPS' && !wish && !answersReminder) {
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
  const wantsIt = u.intent === 'yes' && !conv.pending && ['not_attempted', 'complaint', 'upset'].includes(u.topic ?? ''); // "I never refused it, your boy did not come"
  // "Can you hold it for 10 days?": the offer of the last day says how far ahead we book. Not twice.
  const limitsSaid =
    u.topic === 'limits' && u.intent === 'reschedule' && u.day && checkDate(resolveDay(u.day, t.ctx.now()), u.slot, t.ctx.now()) === 'too_far';
  if (!limitsSaid && (wish || wantsIt || (u.topic === 'keep' && u.intent !== 'talk')) && u.topic)
    t.lead = answerTo(t, u.topic, true, wish ? u.intent : undefined);

  // "The latest I can offer is Thursday." "Before that nobody is at home": the last day we have is no help to them.
  if (
    /^(?:(?:ask_slot|propose)_too_far|ask_slot_latest)$/.test(t.asked ?? '') &&
    conv.pending?.action === 'reattempt' &&
    !u.day &&
    NOBODY_BEFORE.test(t.text ?? '') &&
    tooFar(t, conv.pending.date ?? bookable(t.ctx.now()).at(-1)!.date)
  )
    return;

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
      // "Refund, or I go to the consumer court": we decline the money, and a person has to see the threat.
      if (TAKES_IT_FURTHER.test(t.text ?? '')) {
        conv.flag = 'complaint';
        addEvent(t.ctx, conv, 'complaint_noted', { topic: 'complaint' });
      }
      // "Is delivery free tomorrow evening?": the answer about the money first, then the time they named.
      if ((u.day || u.slot) && (!conv.pending || conv.pending.action === 'reattempt') && reasonNow(t) !== 'ADDRESS_ISSUE') {
        addEvent(t.ctx, conv, 'promise_request_declined');
        t.lead = [t.lead, render('no_promise_short', conv.language)].filter(Boolean).join(' ');
        return reschedule(t, { ...u, intent: 'reschedule' });
      }
      // "Haan par thoda discount do": the money is declined, and the same thing is read back once more.
      if (u.yesHeard && conv.state === 'AWAITING_CONFIRM' && isComplete(conv.pending) && !/^no_promise/.test(t.asked ?? '')) {
        addEvent(t.ctx, conv, 'promise_request_declined');
        t.lead = render('no_promise_short', conv.language);
        return ask(t, true);
      }
      // Never promise anything. Decline, and offer the two things we can do. The third time a person takes over.
      // A time they have agreed on stays in mind: "ok fine, bring it" gets it read back once more.
      if (conv.pending?.action !== 'reattempt') conv.pending = null;
      conv.state = 'AWAITING_REPLY';
      addEvent(t.ctx, conv, 'promise_request_declined');
      if (t.asked === 'no_promise_again') return handoff(t, 'going_in_circles');
      return say(t, t.asked === 'no_promise' ? 'no_promise_again' : 'no_promise', {
        brand: t.ship.brand,
        rto: t.brand.allowed_actions.includes('rto') ? 'yes' : '',
      });

    case 'yes':
      if (conv.state === 'AWAITING_CONFIRM' && conv.pending) {
        // "Yes, that is the address. And come tomorrow evening": the yes is for what we read back, the time is new.
        const p = conv.pending;
        // They wanted to think, or have no cash. The next "ok" may answer that, so what we would write is read back once more.
        // "Haan theek hai kar do" after "take your time" answers it.
        if (t.asked === 'talk_no_cash' || (t.asked === 'talk_later' && isMild(t.text ?? ''))) return ask(t, true);
        // "Yes, 500 only na?" for an order of 799: they agree to another amount than we will ask for.
        if (u.topic === 'amount' && anotherAmount(t)) return talk(t, 'amount');
        t.beside = u.topic;
        t.money = u.money;
        if (u.money) addEvent(t.ctx, conv, 'promise_request_declined');
        if ((p.action === 'address' || p.action === 'prepaid') && (u.day || u.slot)) {
          const named = visitIn(t, u, p.also);
          if (named?.date !== p.also?.date || named?.slot !== p.also?.slot) p.also = named;
        }
        return execute(t);
      }
      // A day and a time are known, but our last message was about something else: read them back.
      if (conv.pending?.action === 'reattempt' && isComplete(conv.pending)) return proposeReattempt(t, conv.pending.date!, conv.pending.slot!);
      // "Do you take GPay?" "You can pay online, I can switch it now." "Ok, do that."
      if (t.asked === 'talk_door_pay' && !u.day && !u.slot && DO_THAT.test(t.text ?? '') && t.brand.allowed_actions.includes('prepaid'))
        return proposePrepaid(t, u);
      // "Yes", "I want it", "do not cancel it": the re-attempt is agreed, and only the day and the time are open.
      // "Take care, the parcel can wait." "Ok." Then we do wait.
      if (t.asked === 'talk_later' && !conv.pending && isMild(t.text ?? '')) return;
      if (!conv.pending && reasonNow(t) !== 'ADDRESS_ISSUE') {
        conv.pending = { action: 'reattempt' };
        conv.state = 'COLLECTING';
      }
      return ask(t);

    case 'no': {
      // "Could somebody else take it by then?" "No, nobody is there."
      if (t.asked === 'ask_slot_latest') return handoff(t, 'wants_a_later_day', 'handoff_later_day');
      const p = conv.pending;
      // "The latest I can offer is Thursday." "No, nobody is at home": the day is their trouble, so asking for one again helps nobody.
      if (t.asked === 'ask_slot_too_far' && p?.action === 'reattempt' && p.date && tooFar(t, p.date)) return;
      // "No" to a return that we understood by mistake: what we were doing before is still open.
      if (p?.action === 'rto' && p.before) {
        conv.pending = p.before;
        conv.state = isComplete(p.before) ? 'AWAITING_CONFIRM' : 'COLLECTING';
        addEvent(t.ctx, conv, 'customer_declined_echo', { action: 'rto' });
        return say(t, 'cancelled_pending', { question: currentQuestion(t, true) });
      }
      // "Don't cancel it", "no no, I want it" to a return: what is left to settle is the day. A bare "no" says less, and we ask.
      if (p?.action === 'rto' && !isNo((t.text ?? '').split(CLAUSE)[0]) && reasonNow(t) !== 'ADDRESS_ISSUE') {
        conv.pending = { action: 'reattempt' };
        conv.state = 'COLLECTING';
        addEvent(t.ctx, conv, 'customer_declined_echo', { action: 'rto' });
        return say(t, 'cancelled_pending', { question: currentQuestion(t, true) });
      }
      if (p && !(p.action === 'reattempt' && !p.date && !p.slot) && !('dropped' in p && p.dropped)) {
        const was = p.action;
        conv.pending =
          p.action === 'reattempt' && p.date && p.slot
            ? { action: 'reattempt', refused: { date: p.date, slot: p.slot } }
            : p.action === 'address' && isComplete(p) && t.ship.reason_code === 'ADDRESS_ISSUE'
              ? { action: 'address', dropped: { line1: p.line1, landmark: p.landmark, pincode: p.pincode } }
              : null;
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
      // An "ok" to "they'll reply here" must not book what we read back before. Half an address cannot be booked, and the desk goes on from it.
      if (conv.pending?.action !== 'address' || isComplete(conv.pending)) dropOpen(t);
      if (u.topic === 'who') send(t, 'talk_who', answerTo(t, 'who')); // "are you a machine? Call me": first the honest answer
      return handoff(t, 'customer_asked');
    case 'talk':
      return talk(t, u.topic);
    case 'off_topic':
      return unclear(t, 'redirect');
    default:
      if (u.either) return keepOrReturn(t);
      return unclear(t, u.yesHeard ? 'yes_heard' : 'clarify');
  }
}

/** The language of this message. `used`: they have written in the language of the chat before. A chat that we opened in Tamil goes on in
 *  Tamil after "gpay la anupiten" or "near phoenix mall". Only a clear English sentence changes that. */
function heardIn(text: string, chat: Lang, used: boolean): Lang | null {
  const heard = detectLanguage(text, used ? chat : null);
  return heard === 'en' && chat === 'ta' ? detectLanguage(text, 'ta') : heard;
}

/** The outcome we have saved, or are still saving. */
export function savedWrite(t: Turn): { action: string; payload: string } | undefined {
  return t.ctx.db.get<{ action: string; payload: string }>(
    "SELECT action, payload FROM outbox WHERE shipment_id = ? AND action != 'opt_out' AND status IN ('applied', 'pending', 'unknown') ORDER BY id DESC LIMIT 1",
    t.ship.id,
  );
}

/** The booking we have saved, also when something else was saved or tried after it. A return ends it. */
function savedRun(t: Turn): (Visit & { date: string; slot: Slot }) | undefined {
  const row = t.ctx.db.get<{ action: string; payload: string }>(
    "SELECT action, payload FROM outbox WHERE shipment_id = ? AND action IN ('reattempt', 'rto') AND status = 'applied' ORDER BY id DESC LIMIT 1",
    t.ship.id,
  );
  return row?.action === 'reattempt' ? JSON.parse(row.payload) : undefined;
}

/** They repeat what we have just saved, or are still saving. A time that was read back beside an open address is part of that. */
function sameAsSaved(t: Turn, u: Understanding): boolean {
  const row = savedWrite(t);
  if (u.intent === 'prepaid' || u.intent === 'rto') return u.intent === row?.action;
  const p = t.conv.pending;
  const beside = p && 'also' in p && p.also?.read ? p.also : undefined;
  const saved: Visit | undefined = beside ?? (row?.action === 'reattempt' ? JSON.parse(row.payload) : savedRun(t));
  if (u.intent !== 'reschedule' || !saved) return false;
  return Boolean((!u.day || resolveDay(u.day, t.ctx.now()) === saved.date) && (!u.slot || u.slot === saved.slot));
}

// ---- asking, clarifying, handing off ------------------------------------------------------------

/** The question that fits where the conversation stands right now. */
export function currentQuestion(t: Turn, afterAnswer = false): string {
  const { conv } = t;
  const p = conv.pending;
  if (p?.action === 'address' && p.awaiting)
    return render(p.awaiting === 'pincode' ? 'ask_pincode' : p.awaiting === 'landmark' ? 'ask_landmark' : 'ask_line1', conv.language);
  if (p?.action === 'reattempt' && p.date && !p.slot)
    return render('ask_slot_again', conv.language, {
      date: dateLabel(conv.language, p.date, t.ctx.now()),
      slots: openSlots(conv.language, p.date, t.ctx.now(), p.notSlots),
    });
  if (p?.action === 'reattempt' && p.slot && !p.date) return render('ask_day_again', conv.language, daysFor(t, p.slot));
  if ((conv.state === 'AWAITING_CONFIRM' || conv.state === 'RESOLVED') && p) return echoText(t, p, afterAnswer);
  if (!afterAnswer) return questionFor(conv.language, reasonNow(t), t.brand.allowed_actions);
  const answers = t.ctx.db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND template_key LIKE 'talk_%'",
    conv.id,
  )!.n;
  return questionFor(conv.language, reasonNow(t), t.brand.allowed_actions, answers);
}

export function ask(t: Turn, again = false): void {
  const text = currentQuestion(t, again);
  const last = t.ctx.db.get<{ text: string }>(
    "SELECT text FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 1",
    t.conv.id,
  )?.text;
  if (!last?.endsWith(text)) return send(t, 'question', text);
  // Nobody says the same sentence twice in a row. "Tomorrow", "ok", "fine": we offer a time ourselves.
  // Anywhere else the shorter form asks for the same thing.
  const p = t.conv.pending;
  if (p?.action === 'reattempt' && p.date && !p.slot) return proposeReattempt(t, p.date, firstOpenSlot(p.date, t.ctx.now()));
  send(t, 'question', currentQuestion(t, true));
}

function unclear(t: Turn, key: 'clarify' | 'yes_heard' | 'redirect'): void {
  // "Yes, but I will give 500": less than the order costs. We say that the price stays, and read the same thing back.
  if (key === 'yes_heard' && GIVES_AN_AMOUNT.test(t.text ?? '') && anotherAmount(t) && t.lead !== render('no_promise_short', t.conv.language)) {
    addEvent(t.ctx, t.conv, 'promise_request_declined');
    t.lead = render('no_promise_short', t.conv.language);
    return ask(t, true);
  }
  t.conv.unclear_count++;
  // A "stop" that is no STOP for us and that we cannot place: the next "ok" must not book what we read back before it.
  if (STOP_WORD.test(t.text ?? '') && t.conv.pending?.action === 'reattempt') dropOpen(t);
  if (t.conv.unclear_count >= MAX_UNCLEAR) return handoff(t, 'unclear');
  // A yes with something we cannot read, twice: say how to finish. A yes is never guessed.
  // "Haan bhej do", after "shall we send it back?": clear enough to them, and it may mean either. "I didn't follow" would be rude.
  if (key === 'yes_heard' && (t.asked === key || t.conv.pending?.action === 'rto'))
    return say(t, 'yes_heard_again', { question: currentQuestion(t, true) });
  // The second miss is said in other words and shows the way to a person. The third goes to the desk.
  say(t, t.conv.unclear_count === 2 && (key === 'clarify' || t.asked === key) && key !== 'redirect' ? 'clarify_again' : key, {
    brand: t.ship.brand,
    question: currentQuestion(t, t.conv.unclear_count > 1),
    doubt: IN_DOUBT.test(t.text ?? '') ? 'yes' : '',
  });
}

const DO_THAT =
  /\b(?:do|switch|change|make) (?:it|that|this|so)\b|\b(?:switch|change|online|waisa|wahi|aisa|vaisa) (?:hi )?(?:kar|kr) ?(?:do|dijiye|lo)\b|^\W*(?:(?:ok|okay|haan|theek hai|thik hai)\W+)*(?:kar|kr) ?(?:do|dijiye)\W*$|(?:वैसा|वही|ऐसा|ऑनलाइन)(?: ही)? कर (?:दो|दीजिए)|(?:அப்படியே|மாத்தி|மாத்திடு)\S*/iu;
const GIVES_AN_AMOUNT =
  /\b(?:give|pay)\b[^.?!]{0,12}\d{2,5}|\d{2,5}[^.?!]{0,16}(?:\b(?:d(?:u|oo)ng[ai]|denge|de sak\w*|tharu?ve\w*|kuduppe\w*|tharen)\b|द[ूे]\S*|தரு\S*|தர்\S*|குடுப்\S*|கொடுப்\S*)/iu;
const NOBODY_BEFORE =
  /\b(?:before (?:that|then)|till then|until then|(?:us|is)(?: ?se)? pe?hle|tab tak|uske? pe?hle|adh?uk+u mun\w*|athuk+u mun\w*|adhu ?varai\w*)\b|(?:उससे|उस से|उसके|इससे) पहले|तब तक|அதுக்கு முன்\S*|அதுவரை\S*|அது வரை\S*/iu;
/** An amount in the message that is not the one of this order. A clock time or a pincode is none. */
const anotherAmount = (t: Turn): boolean =>
  (tidy(t.text ?? '').match(/(?<![\d:.,/])\d{3,5}(?![\d:/])/g) ?? []).some((n) => Number(n) !== t.ship.cod_amount);
/** What the open question is about. Once something is saved, or they said that they want a refused order, only the day is open. */
const reasonNow = (t: Turn): string =>
  t.conv.outcome || (t.conv.pending?.action === 'reattempt' && t.ship.reason_code === 'CUSTOMER_REFUSED')
    ? 'FUTURE_DELIVERY_REQUESTED'
    : t.ship.reason_code;

// ---- return and read-backs ----------------------------------------------------------------------------

const ASKS_IT_BACK =
  /\b(?:send|take) (?:it|this|the (?:parcel|order)) back\b|\b(?:wapas|vapas|wapis) (?:bhej|bhijwa)\w*|(?:वापस|वापिस) (?:भेज|भिजवा)\S*|திரு(?:ப்பி|ம்ப) அனுப்\S*|\b(?:thiruppi|thirumba) anup\w*/iu;
function proposeRto(t: Turn): void {
  t.conv.unclear_count = 0;
  if (!t.brand.allowed_actions.includes('rto')) return handoff(t, 'action_not_allowed');
  const before = t.conv.pending;
  const notOrdered = NOT_ORDERED.test(tidy(t.text ?? '')) || (before?.action === 'rto' && before.notOrdered && !SOMEBODY_ORDERED.test(t.text ?? ''));
  t.conv.pending = {
    action: 'rto',
    ...(notOrdered ? { notOrdered: true as const } : {}),
    ...(ASKS_IT_BACK.test(tidy(t.text ?? '')) ? { theirWish: true as const } : {}),
    ...(lastWord(t.ctx, t.conv) === 'keep_or_return' ? { insists: true as const } : {}),
    ...(before && (before.action !== 'reattempt' || before.date || before.slot) ? { before: before.action === 'rto' ? before.before : before } : {}),
  };
  t.conv.state = 'AWAITING_CONFIRM';
  // Somebody gets messages about a parcel that is not theirs.
  if (notOrdered && before?.action !== 'rto' && !t.lead) t.lead = render('lead_upset', t.conv.language);
  // Worded so that "yes" means "return it". No argument about whether they ordered it.
  say(t, 'confirm_rto', { brand: t.ship.brand });
}

/** "Theek hai, bhej do" to a return: the return is off the table, so no yes can write it, and we ask which of the two they mean. */
function keepOrReturn(t: Turn): void {
  t.conv.pending = null;
  t.conv.state = 'AWAITING_REPLY';
  addEvent(t.ctx, t.conv, 'customer_declined_echo', { action: 'rto' });
  say(t, 'keep_or_return', { brand: t.ship.brand });
}

/** What we are about to write, for a yes. `again`: they have read it already and asked something in between. */
function echoText(t: Turn, p: Pending, again = false): string {
  const { conv, ship, ctx } = t;
  if (p.action === 'reattempt' && p.date && p.slot)
    return render(again ? 'recap_reattempt' : 'confirm_reattempt', conv.language, {
      date: dateLabel(conv.language, p.date, ctx.now()),
      slot: slotLabel(conv.language, p.slot),
    });
  if (p.action === 'address')
    return render(again ? 'recap_address' : 'confirm_address', conv.language, {
      line1: p.line1,
      landmark: p.landmark,
      pincode: p.pincode,
      city: inWords(newCity(ship, p.pincode ?? ship.pincode), conv.language),
      ...readBeside(t, p.also),
    });
  if (p.action === 'prepaid')
    return render(again ? 'recap_prepaid' : 'confirm_prepaid', conv.language, { amount: rupees(ship.cod_amount), ...readBeside(t, p.also) });
  if (p.action === 'rto') return render(again ? 'recap_rto' : 'confirm_rto', conv.language, { brand: ship.brand });
  return questionFor(conv.language, ship.reason_code, t.brand.allowed_actions);
}
