// What the agent says to a message that asks for no outcome: a question, a complaint, a "hmm", or anything after the order is settled.
// The engine (engine.ts) decides what gets written. Nothing in this file writes to the TMS.
import { isOutcome, type Slot, type Topic, type Understanding } from '../types.ts';
import { bookable } from '../nlu/dates.ts';
import { isComplete } from '../nlu/confirm.ts';
import { addEvent } from './store.ts';
import { currentQuestion, savedWrite } from './engine.ts';
import { mayStillBook } from './outcome.ts';
import { cashDue, say, send, type Turn } from './turn.ts';
import { attemptLabel, dateLabel, lastDay, openerKind, render, slotLabel, whyFailed } from './templates.ts';

/** Answered from the shipment, so they get their answer whoever is looking after the chat. */
const FACTS: Topic[] = ['who', 'safe', 'order', 'amount', 'door_pay', 'charges', 'price', 'window', 'limits', 'why', 'product', 'receiver'];
/** Only a person can take these further. The sentence says that our team has been told, so the chat goes to the desk. */
const FOR_THE_DESK: Topic[] = ['wrong_person', 'received', 'paid'];
/** Answers that have a short form, for beside a request and for the second time. */
const SHORT: Topic[] = ['missed', 'upset', 'not_attempted'];

const agentSaid = (t: Turn, limit: number) =>
  t.ctx.db.all<{ text: string; template_key: string }>("SELECT text, template_key FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT ?", t.conv.id, limit);

/** The answer alone, filled from the shipment, and a note on the timeline that it was given. */
export function answerTo(t: Turn, topic: Topic, brief = false): string {
  const { conv, ship, ctx } = t;
  const lang = conv.language;
  // "Nobody came" is the customer's word against the courier's. The desk should see it on the timeline.
  addEvent(ctx, conv, topic === 'not_attempted' ? 'attempt_disputed' : 'question_answered', { topic });
  const short = SHORT.includes(topic) && (brief || agentSaid(t, 20).some((m) => m.template_key === `talk_${topic}`));
  const attempt = attemptLabel(lang, ship.attempted_at, ctx.now());
  return render(short ? (`lead_${topic}` as 'lead_missed') : `talk_${topic}`, lang, {
    brand: ship.brand, item: ship.item_name, awb4: ship.awb.slice(-4), attempt,
    amount: cashDue(ship), gone: conv.outcome === 'rto' ? 'yes' : '',
    why: whyFailed(openerKind(ship.reason_code, ship.courier_remark), lang, { amount: ship.cod_amount, attempt }),
    last: lastDay(lang, ctx.now()),
    online: conv.state !== 'RESOLVED' && t.brand.allowed_actions.includes('prepaid') ? 'yes' : '',
    done: conv.state === 'RESOLVED' ? 'yes' : '',
  });
}

/** Everyday talk while the order is still open: answer from the shipment, then put our own question again. It does not count as a miss. */
export function talk(t: Turn, topic: Topic = 'greeting'): void {
  const { conv, ctx } = t;
  if (FOR_THE_DESK.includes(topic)) {
    const text = answerTo(t, topic);
    conv.pending = null;
    conv.state = 'WITH_OPS';
    addEvent(ctx, conv, 'handoff_to_ops', { reason: `customer_${topic}` });
    return send(t, `talk_${topic}`, text);
  }
  // A read-back explains itself. "We want to bring it to you" in front of "shall I send it back?" would only confuse.
  const answer = topic === 'explain' && isComplete(conv.pending) ? '' : answerTo(t, topic);
  send(t, `talk_${topic}`, [answer, topic === 'later' || topic === 'no_cash' ? '' : currentQuestion(t, true)].filter(Boolean).join(' '));
}

/** Where things stand once the outcome is saved. */
export function standing(t: Turn): string {
  const { conv, ctx, ship } = t;
  const lang = conv.language;
  const saved = savedWrite(t);
  if (saved?.action === 'reattempt') {
    const { date, slot } = JSON.parse(saved.payload) as { date: string; slot: Slot };
    return render('status_booked', lang, { date: dateLabel(lang, date, ctx.now()), slot: slotLabel(lang, slot) });
  }
  if (saved?.action === 'rto') return render('status_returning', lang, { brand: ship.brand });
  return [render('status_no_day', lang), mayStillBook(t) && bookable(ctx.now()).length ? render('offer_visit', lang) : ''].filter(Boolean).join(' ');
}

/** The desk has to look at this chat again. */
function tellDesk(t: Turn, intent: string): void {
  t.conv.flag = 'wrote_again';
  addEvent(t.ctx, t.conv, 'change_requested_after_resolution', { intent });
}

/** Said once. A second message about the same thing is flagged, but the same sentence twice in a row reads like a machine. */
function sayOnce(t: Turn, key: string, text: string): void {
  if (text && agentSaid(t, 1)[0]?.text !== text) send(t, key, text);
}

/** A message after the outcome is saved. Nothing is open any more: a question gets its answer, everything else goes to the desk. */
export function afterOutcome(t: Turn, u: Understanding): void {
  const lang = t.conv.language;
  if (u.intent === 'talk' || (u.intent === 'yes' && u.topic === 'keep')) {
    const topic = u.topic ?? 'greeting';
    switch (topic) {
      case 'later': case 'nudge': case 'no_cash': case 'location': return;
      case 'keep': break; // "I never cancelled it", after a return: a change
      case 'greeting': return sayOnce(t, 'talk_greeting', `${answerTo(t, topic)} ${standing(t)}`);
      case 'status': case 'explain':
        addEvent(t.ctx, t.conv, 'question_answered', { topic });
        return sayOnce(t, `talk_${topic}`, standing(t));
      case 'window': case 'limits': return sayOnce(t, `talk_${topic}`, answerTo(t, topic));
      case 'link':
        tellDesk(t, topic);
        return sayOnce(t, 'link_waiting', render('link_waiting', lang));
      case 'upset': case 'call_first': case 'rider': {
        tellDesk(t, topic);
        const answer = topic === 'call_first' ? '' : answerTo(t, topic, true);
        return sayOnce(t, `talk_${topic}`, [answer, render('passed_on', lang)].filter(Boolean).join(' '));
      }
      default: {
        const answer = answerTo(t, topic, topic === 'missed');
        // Asked again right after the answer: it did not help them, so a person looks.
        const again = agentSaid(t, 1)[0]?.text === answer;
        if (again || FOR_THE_DESK.includes(topic) || topic === 'not_attempted') tellDesk(t, topic);
        return again ? say(t, 'passed_on') : send(t, `talk_${topic}`, answer);
      }
    }
  }
  if (u.intent === 'yes') return;
  if (u.intent === 'promise') return sayOnce(t, 'no_promise_short', render('no_promise_short', lang));
  tellDesk(t, u.intent);
  if (u.intent === 'abuse') return;
  const change = isOutcome(u.intent) || u.intent === 'no' || u.topic === 'keep';
  // One "our team has it" is enough, however many messages follow.
  if (agentSaid(t, 2).some((m) => ['already_resolved', 'passed_on'].includes(m.template_key))) return;
  say(t, change ? 'already_resolved' : 'passed_on');
}

/** The desk has the chat, but nobody has taken it over yet. Facts we know are still answered; the rest waits for a person. */
export function whileWaiting(t: Turn, u: Understanding): void {
  if (u.intent === 'talk' && FACTS.includes(u.topic!)) return sayOnce(t, `talk_${u.topic}`, answerTo(t, u.topic!));
  if (u.intent === 'yes' || u.intent === 'abuse' || (u.intent === 'talk' && ['thanks', 'later', 'missed'].includes(u.topic!))) return;
  if (!agentSaid(t, 6).some((m) => m.template_key === 'team_has_it')) say(t, 'team_has_it');
}
