// What the agent says to a message that asks for no outcome: a question, a complaint, a "hmm", or anything after the order is settled.
// The engine (engine.ts) decides what gets written. Nothing in this file writes to the TMS.
import { isOutcome, type HourWish, type Slot, type Topic, type Understanding } from '../types.ts';
import { bookable, checkDate, hoursInside, resolveDay, ruledOutDays, sameHours } from '../nlu/dates.ts';
import { isComplete, isYes } from '../nlu/confirm.ts';
import { addEvent } from './store.ts';
import { currentQuestion, savedWrite } from './engine.ts';
import { reschedule } from './visit.ts';
import { courierHours, courierNotes, hourWords, saysPaid } from './courier.ts';
import { HOURS, noteWords } from './answers.ts';
import { notesIn, type Note } from '../nlu/notes.ts';
import { HE_ASKED_MORE } from '../nlu/plainly.ts';
import { HE_TOOK_MORE } from '../nlu/secondThoughts.ts';
import { answered } from '../nlu/talkMore.ts';
import { NOT_ONLINE } from '../nlu/ruleWords.ts';
import { tidy } from '../nlu/tidy.ts';
import { mayStillBook } from './outcome.ts';
import { cashDue, say, send, type Turn } from './turn.ts';
import { attemptLabel, dateLabel, lastDay, slotLabel } from './labels.ts';
import { openerKind, whyFailed } from './openers.ts';
import { render } from './templates.ts';

/** Answered from the shipment, so they get their answer whoever is looking after the chat. */
const FACTS: Topic[] = [
  'who',
  'safe',
  'order',
  'amount',
  'door_pay',
  'change',
  'charges',
  'return_cost',
  'price',
  'window',
  'limits',
  'why',
  'product',
  'receiver',
  'secret',
];
/** About a delivery that will not take place any more, once the order goes back. */
const OF_A_DELIVERY: Topic[] = ['amount', 'door_pay', 'change', 'window', 'limits', 'receiver', 'relative', 'rider', 'link', 'note'];
/** Beside "yes, switch me to online" these need no answer: no cash changes hands, and the read-back names the amount. */
const ABOUT_CASH: Topic[] = ['amount', 'change', 'no_cash'];
/** "Team kab tak batayegi?", "eppo reply varum?" */
/** They take their leave. "Hello! Thanks for writing back" would be the wrong answer. */
const GOOD_NIGHT = /\bgood ?night\b|\bgn\b|\bshubh ra+tri\b|शुभ रात्रि|गुड नाइट|குட் ?நைட்|இரவு வணக்கம்/iu;
const ASKS_THE_TEAM =
  /\b(?:team|reply|jawab|answer)\b[^.?!]{0,30}\b(?:kab|kb|when|how long|eppo|eppa)\b|\b(?:kab|kb|when|how long|eppo|eppa)\b[^.?!]{0,30}\b(?:team|reply|jawab|answer|batay\w*)\b|(?:जवाब|टीम)[^।?!]{0,20}कब|कब[^।?!]{0,20}(?:जवाब|टीम|बता)|(?:பதில்|reply)[^.?!]{0,20}எப்ப|எப்ப[^.?!]{0,20}(?:பதில்|reply|சொல்வ)|எப்போ[^.?!]{0,20}(?:பதில்|சொல்வ)/i;
/** Only a person can take these further. The sentence says that our team has been told, so the chat goes to the desk. */
const FOR_THE_DESK: Topic[] = ['wrong_person', 'received', 'paid'];
/** Answers that have a short form, for beside a request and for the second time. */
const SHORT: Topic[] = ['missed', 'upset', 'not_attempted', 'complaint', 'ill'];
/** These are short only the second time: beside a request the customer still needs the whole answer. */
const SHORT_AGAIN: Topic[] = ['who', 'order', 'charges', 'product'];
/** Beside a request the request is the answer: "maybe tomorrow evening", "I am busy, come on Friday". */
const NOT_BESIDE: Topic[] = ['doubt', 'reason', 'today', 'sure', 'chat'];
/** Nothing is settled by these, so an "ok" to our answer gets the outcome read back once more (engine.ts, `talk_later`). */
const UNDECIDED: Topic[] = ['later', 'ill', 'doubt'];
const NEIGHBOUR = /\bneighbou?r|\bpad+osi|पड़ोसी|पड़ोसी|பக்கத்து/iu;
const WILL_HE_CALL = /\bwill (?:he|they|someone|the \w+(?: \w+)?) (?:call|ring|phone)\b/i;

const agentSaid = (t: Turn, limit: number) =>
  t.ctx.db.all<{ text: string; template_key: string }>(
    "SELECT text, template_key FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT ?",
    t.conv.id,
    limit,
  );

/** "Last time a broken bottle came." */
const BROKEN_BEFORE =
  /\b(?:last|previous) (?:time|order|parcel)\b[^.?!]{0,40}\b(?:broken?|crack\w*|damaged?|leak\w*|smashed)\b|\bpichh?l[ie] (?:baa?r|order|dafa)\b[^.?!]{0,40}\b(?:tut\w*|toot\w*|phoot\w*|kharab|damaged?|broken)\b|पिछल[ीे] (?:बार|दफ़?ा|ऑर्डर)[^।?!]{0,40}(?:टूट|फूट|खराब|ख़राब|डैमेज)|(?:போன|கடந்த) (?:தடவ|முறை|வாட்டி)\S*[^.?!]{0,40}(?:உட[ைஞ]|டேமேஜ்|கெட்ட)|\bpona (?:thadava|vaati|murai)\b[^.?!]{0,40}\b(?:udanj|udainj|damage)/iu;

/** The answer alone, filled from the shipment, and a note on the timeline that it was given. `towards`: the outcome we are talking about. */
export function answerTo(
  t: Turn,
  asked: Topic,
  brief = false,
  towards: string | null | undefined = t.conv.pending?.action ?? t.conv.outcome,
): string {
  const { conv, ship, ctx } = t;
  const lang = conv.language;
  let topic = answered(asked);
  if (towards === 'prepaid' && cashDue(ship) && ABOUT_CASH.includes(topic)) return '';
  if (brief && NOT_BESIDE.includes(topic)) return '';
  if (towards === 'rto' && topic === 'note') return ''; // no courier comes, so there is nothing to tell him
  // "Any charges?" beside a return is about the return: what they pay at the door is no answer to it.
  if (towards === 'rto' && (topic === 'charges' || topic === 'amount')) topic = 'return_cost';
  // They say that they have paid. "You haven't paid anything" would call them a liar: our team is looking.
  const paid = Boolean(cashDue(ship)) && saysPaid(ctx, conv);
  if (paid && ['amount', 'charges', 'return_cost'].includes(topic)) topic = 'paid';
  // "Nobody came" is the customer's word against the courier's. The desk should see it on the timeline.
  addEvent(ctx, conv, topic === 'not_attempted' ? 'attempt_disputed' : topic === 'complaint' ? 'complaint_noted' : 'question_answered', { topic });
  if (topic === 'complaint') conv.flag = 'complaint'; // the sentence says that our team has it
  const again = [...SHORT, ...SHORT_AGAIN].includes(topic) && agentSaid(t, 20).some((m) => m.template_key === `talk_${topic}`);
  const short = again || (brief && SHORT.includes(topic));
  const attempt = attemptLabel(lang, ship.attempted_at, ctx.now());
  return render(short ? (`lead_${topic}` as 'lead_missed') : `talk_${topic}`, lang, {
    brand: ship.brand,
    item: ship.item_name,
    awb4: ship.awb.slice(-4),
    attempt,
    amount: paid ? '' : cashDue(ship),
    // "He asked for 850 instead of 799": what is really due, so that nobody pays more at the next door.
    due: !paid && (HE_ASKED_MORE.test(tidy(t.text ?? '')) || HE_TOOK_MORE.test(tidy(t.text ?? '').toLowerCase())) ? cashDue(ship) : '',
    contact: t.brand.support_contact,
    gone: conv.outcome === 'rto' ? 'yes' : '',
    why: whyFailed(openerKind(ship.reason_code, ship.courier_remark), lang, { amount: ship.cod_amount, attempt }),
    last: lastDay(lang, ctx.now()),
    broken: BROKEN_BEFORE.test(t.text ?? '') ? 'yes' : '',
    // "No link, I will pay the boy by QR": what they have just turned down is not offered again.
    online: conv.state !== 'RESOLVED' && (t.text ?? '').search(NOT_ONLINE) < 0 && t.brand.allowed_actions.includes('prepaid') ? 'yes' : '',
    done: conv.state === 'RESOLVED' ? 'yes' : '',
    switching: towards === 'prepaid' && cashDue(ship) ? 'yes' : '',
    back: towards === 'rto' ? 'yes' : '',
    visit: conv.pending?.action === 'reattempt' && isComplete(conv.pending) ? 'yes' : '',
    neighbour: NEIGHBOUR.test(t.text ?? '') ? 'yes' : '',
    calls: WILL_HE_CALL.test(t.text ?? '') ? 'yes' : '',
    notes: topic === 'note' ? noteWords(lang, notesIn(tidy(t.text ?? ''))) : '',
  });
}

/** Everyday talk while the order is still open: answer from the shipment, then put our own question again. It does not count as a miss. */
export function talk(t: Turn, asked: Topic = 'greeting'): void | Promise<void> {
  const { conv, ctx } = t;
  const topic = answered(asked);
  if (FOR_THE_DESK.includes(topic)) {
    const text = answerTo(t, topic);
    conv.pending = null;
    conv.state = 'WITH_OPS';
    addEvent(ctx, conv, 'handoff_to_ops', { reason: `customer_${topic}` });
    return send(t, `talk_${topic}`, text);
  }
  if (topic === 'today') return reschedule(t, { intent: 'reschedule', day: { kind: 'offset', days: 0 }, lang: null, source: 'rules' });
  // A read-back explains itself. "We want to bring it to you" in front of "shall I send it back?" would only confuse.
  const answer = topic === 'explain' && isComplete(conv.pending) ? '' : answerTo(t, topic);
  const waits = topic === 'later' || topic === 'ill' || topic === 'no_cash'; // no question behind these
  send(
    t,
    UNDECIDED.includes(topic) ? 'talk_later' : `talk_${topic}`,
    [answer, answer && waits ? '' : currentQuestion(t, true)].filter(Boolean).join(' '),
  );
}

/** "Yes. And when will he come?": the answer, for the end of the message that says it is saved. Often that message is the answer. */
export function besideTheYes(t: Turn): string {
  const { conv } = t;
  const topic = t.beside;
  if (t.money) return render('no_promise_short', conv.language);
  if (
    !topic ||
    ['thanks', 'greeting', 'nudge', 'note', 'keep'].includes(topic) ||
    (topic === 'amount' && cashDue(t.ship)) ||
    (topic === 'link' && conv.outcome === 'prepaid')
  )
    return '';
  if ((topic === 'status' || topic === 'window') && conv.outcome === 'reattempt') return hours(t, false);
  return topic === 'status' ? '' : answerTo(t, topic, true);
}

/** When the booked delivery comes, with the hours of its slot. Empty when no delivery is booked. */
function hours(t: Turn, withDay = true): string {
  const saved = savedWrite(t);
  if (saved?.action !== 'reattempt') return '';
  const { date, slot } = JSON.parse(saved.payload) as { date: string; slot: Slot };
  return render('status_hours', t.conv.language, {
    date: withDay ? dateLabel(t.conv.language, date, t.ctx.now()) : '',
    hours: HOURS[t.conv.language][slot],
  });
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
export function tellDesk(t: Turn, intent: string): void {
  if (t.conv.flag !== 'complaint') t.conv.flag = ['note', 'hours'].includes(intent) ? 'note' : 'wrote_again';
  addEvent(t.ctx, t.conv, 'change_requested_after_resolution', { intent });
}

/** Said once. A second message about the same thing is flagged, but the same sentence twice in a row reads like a machine. */
function sayOnce(t: Turn, key: string, text: string): void {
  if (text && agentSaid(t, 1)[0]?.text !== text) send(t, key, text);
}

/** "Did you note it?", "bell wali baat likh li na?", "what did you write for him?" */
const ASKS_THE_NOTE =
  /\b(?:did (?:you|u|he)|have (?:you|u)|you|what (?:did|have) (?:you|u))\b[^.?!]{0,24}\bnoted?\b|\bwhat(?:'s| is) (?:the|in the|your) note\b|\b(?:note|likh) ?(?:kar|kr)?\w* ?(?:li|liya|kiya|kia|kra|diya|hua)\b[^.!]{0,8}(?:\bna\b|\bkya\b|[?])|\bkya note\b|(?:नोट|लिख) ?(?:कर )?(?:लिया|ली|किया|दिया)[^।.!]{0,8}(?:ना|न|क्या|[?])|क्या नोट|(?:நோட்|குறிச்சு|குறிப்பு|note)[^.!]{0,16}(?:ீங்களா|ாச்சா|ிட்டீங்களா|என்ன|[?])/iu;

/** They ask what we wrote down for the courier, or ask for the same thing again: read it to them. */
export function readsTheNote(t: Turn, u: Understanding): boolean {
  const { conv, ctx } = t;
  const text = t.text ?? '';
  const saved = conv.state === 'RESOLVED' ? savedWrite(t) : undefined;
  const booked = saved?.action === 'reattempt' ? (JSON.parse(saved.payload) as { notes?: Note[]; hours?: HourWish }) : undefined;
  const slot = conv.pending?.action === 'reattempt' ? conv.pending.slot : undefined;
  const notes = saved ? (booked?.notes ?? []) : courierNotes(ctx, conv);
  const hours = saved ? booked?.hours : slot && courierHours(ctx, conv, slot);
  const again = Boolean(booked) && u.topic === 'note' && notesIn(tidy(text)).length > 0 && notesIn(tidy(text)).every((n) => notes.includes(n));
  if (!(notes.length || hours) || !(again || ASKS_THE_NOTE.test(text))) return false;
  const words = [hours ? hourWords(conv.language, hours) : '', noteWords(conv.language, notes)].filter(Boolean).join(', ');
  addEvent(ctx, conv, 'question_answered', { topic: 'note' });
  sayOnce(
    t,
    'note_read',
    [render('note_read', conv.language, { notes: words }), conv.state === 'RESOLVED' ? '' : currentQuestion(t, true)].filter(Boolean).join(' '),
  );
  return true;
}

/** "I leave at 11", "after 6 please", once the booking is out without it: a person passes it on. */
export function hourAfterBooking(t: Turn): boolean {
  const saved = savedWrite(t);
  if (saved?.action !== 'reattempt') return false;
  const { slot, hours: known } = JSON.parse(saved.payload) as { slot: Slot; hours?: HourWish };
  const wish = hoursInside(t.text ?? '', slot, t.ctx.now());
  if (!wish || sameHours(wish, known)) return false;
  tellDesk(t, 'hours');
  sayOnce(t, 'talk_note', `${hours(t)} ${render('passed_on', t.conv.language)}`);
  return true;
}

/** A message after the outcome is saved. Nothing is open any more: a question gets its answer, everything else goes to the desk. */
export function afterOutcome(t: Turn, u: Understanding): void {
  const lang = t.conv.language;
  // "No wait, I want it", after a return. "One minute, I am not home tomorrow", after a booking. They change their mind: a person looks.
  const turned =
    (t.conv.outcome === 'rto' && u.intent === 'yes' && !isYes(t.text ?? '')) ||
    (t.conv.outcome === 'reattempt' && u.intent === 'talk' && u.topic === 'later' && ruledOutDays(t.text ?? '', t.ctx.now()).length > 0);
  // Only once we have told them that our team has something from them: the sentence may stand behind another one.
  if (
    ASKS_THE_TEAM.test(t.text ?? '') &&
    agentSaid(t, 4).some((m) => ['already_resolved', 'link_waiting'].includes(m.template_key) || m.text.includes(render('passed_on', lang)))
  )
    return sayOnce(t, 'status_team', render('status_team', lang));
  if (!turned && (u.intent === 'talk' || (u.intent === 'yes' && u.topic === 'keep'))) {
    // "Nobody is at home", "my phone is off": once it is booked, that is news a person has to pass on.
    const topic = u.topic === 'away' ? 'doubt' : answered(u.topic ?? 'greeting');
    if (t.conv.outcome === 'rto' && OF_A_DELIVERY.includes(topic)) return sayOnce(t, `talk_${topic}`, standing(t));
    if (['greeting', 'later'].includes(topic) && GOOD_NIGHT.test(t.text ?? '')) return sayOnce(t, 'talk_thanks', render('talk_thanks', lang));
    switch (topic) {
      case 'later':
      case 'nudge':
      case 'no_cash':
      case 'location':
        return;
      case 'keep':
        break; // "I never cancelled it", after a return: a change
      case 'doubt':
      case 'reason':
      case 'today':
        break; // "I may not be home", once it is booked: a person looks
      case 'greeting':
        return sayOnce(t, 'talk_greeting', `${answerTo(t, topic)} ${standing(t)}`);
      case 'status':
      case 'explain':
      case 'sure':
        addEvent(t.ctx, t.conv, 'question_answered', { topic });
        return sayOnce(t, `talk_${topic}`, standing(t));
      case 'window':
        addEvent(t.ctx, t.conv, 'question_answered', { topic });
        return sayOnce(t, 'talk_window', hours(t) || render('talk_window', lang));
      case 'limits':
        return sayOnce(t, 'talk_limits', answerTo(t, topic));
      case 'link':
        tellDesk(t, topic);
        return agentSaid(t, 1)[0]?.template_key === 'link_waiting' ? say(t, 'passed_on') : say(t, 'link_waiting');
      case 'complaint':
        return sayOnce(t, 'talk_complaint', answerTo(t, topic));
      case 'upset':
      case 'note':
      case 'rider':
      case 'ill': {
        tellDesk(t, topic);
        const answer = topic === 'note' ? '' : answerTo(t, topic, true); // the booking has gone out, so a person passes the note on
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
  if (u.intent === 'yes' && !turned) return;
  // "Sunday possible?": a question about our days, and no change yet.
  const day = u.intent === 'reschedule' && u.asks && u.day ? checkDate(resolveDay(u.day, t.ctx.now()), u.slot, t.ctx.now()) : null;
  if (day === 'sunday' || day === 'too_far') return sayOnce(t, 'talk_limits', answerTo(t, 'limits'));
  if (u.intent === 'promise') return sayOnce(t, 'no_promise_short', render('no_promise_short', lang));
  tellDesk(t, u.intent);
  if (u.intent === 'abuse') return;
  const change = turned || isOutcome(u.intent) || u.intent === 'no' || u.topic === 'keep';
  // One "we cannot change it here", then one "passed on" for what they add. More of the same helps nobody.
  const told = agentSaid(t, 2).map((m) => m.template_key);
  if (told.includes('passed_on')) return;
  if (told.includes('already_resolved')) return say(t, 'passed_on');
  say(t, change ? 'already_resolved' : 'passed_on', { now: standing(t) });
}

/** The desk has the chat, but nobody has taken it over yet. Facts we know are still answered; the rest waits for a person. */
export function whileWaiting(t: Turn, u: Understanding): void {
  const aboutPaid = ['charges', 'return_cost', 'amount'].includes(u.topic ?? '') && saysPaid(t.ctx, t.conv); // "give me my money back": our team has it
  if (u.intent === 'talk' && !aboutPaid && FACTS.includes(answered(u.topic!))) return sayOnce(t, `talk_${answered(u.topic!)}`, answerTo(t, u.topic!));
  if (ASKS_THE_TEAM.test(t.text ?? '')) return sayOnce(t, 'status_team', render('status_team', t.conv.language));
  if (u.intent === 'yes' || u.intent === 'abuse' || (u.intent === 'talk' && ['thanks', 'later', 'missed'].includes(u.topic!))) return;
  if (!agentSaid(t, 6).some((m) => m.template_key === 'team_has_it')) return say(t, 'team_has_it');
  if (u.asks) sayOnce(t, 'status_team', render('status_team', t.conv.language));
}
