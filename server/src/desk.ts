// What the desk reads: the queue, and one shipment with everything that happened to it.
// Names, phones, addresses and pincodes are masked unless the caller asks to see them; ops.ts logs who did.
import type { Ctx } from './app.ts';
import { isOutcome, type Conversation, type Lang, type Pending, type Shipment, type Slot } from './types.ts';
import { questionAfterDesk } from './agent/contact.ts';
import { dateLabel, lastDay, slotLabel } from './agent/labels.ts';
import { getShipment } from './agent/store.ts';
import { render } from './agent/templates.ts';
import { maskDigits } from './log.ts';
import { isComplete, isYes } from './nlu/confirm.ts';
import { maskAddress, maskChat, maskName, maskPhone } from './nlu/mask.ts';
import { bookable, istToday, resolveDay } from './nlu/dates.ts';
import { ruleUnderstand } from './nlu/rules.ts';
import { tidy } from './nlu/tidy.ts';
import { onStandIn } from './tms/standIn.ts';
import type { Plan } from './writeback/outbox.ts';
import { CHATS, chosen, NEEDS_PERSON, STAGE, type Filter } from './metrics.ts';

// ---- the queue ----------------------------------------------------------------------------------

/** Why the agent passed the chat on. Only while it is still with the desk for that reason. */
const HANDOFF = `CASE WHEN c.state = 'WITH_OPS' THEN (
  SELECT json_extract(e.data, '$.reason') FROM events e WHERE e.conversation_id = c.id AND e.type IN ('handoff_to_ops', 'closed_by_desk', 'settled_in_tms', 'closed_politely') ORDER BY e.id DESC LIMIT 1) END`;
/**
 * Since when the desk owes this chat something: the call for a person that nobody has dealt with yet, or the first customer
 * message that the person who has the chat has not answered. NULL when that person spoke last.
 */
const CALLED = `COALESCE(
  (SELECT CASE WHEN c.state = 'WITH_OPS' THEN MAX(e.created_at) ELSE MIN(e.created_at) END FROM events e
    WHERE e.conversation_id = c.id AND (e.type IN ('handoff_to_ops', 'change_requested_after_resolution') OR (e.type = 'tms_checked' AND json_extract(e.data, '$.result') = 'differs'))
      AND e.id > COALESCE((SELECT MAX(d.id) FROM events d WHERE d.conversation_id = c.id AND d.type IN ('ops_message', 'resolved', 'handed_back_to_agent', 'closed_by_desk', 'settled_in_tms')), 0)),
  (SELECT MIN(m.created_at) FROM messages m WHERE c.human = 1 AND m.conversation_id = c.id AND m.sender = 'customer'
      AND m.id > COALESCE((SELECT MAX(a.id) FROM messages a WHERE a.conversation_id = c.id AND a.sender != 'customer'), 0)),
  CASE WHEN c.human = 0 THEN COALESCE(c.last_customer_at, c.opened_at) END)`;

/** How many courier runs the TMS check found, when too many of them is what it found. */
const RUNS = `CASE WHEN c.flag = 'tms_differs' THEN (
  SELECT CASE WHEN json_extract(e.data, '$.why') = 'bookings' THEN json_extract(e.data, '$.bookings') END FROM events e WHERE e.conversation_id = c.id AND e.type = 'tms_checked' ORDER BY e.id DESC LIMIT 1) END`;

/** What a customer asked for after the outcome was saved, or why the agent called for a person then. Not what the desk has answered since. */
const ASKED = `CASE WHEN c.flag = 'wrote_again' THEN (
  SELECT COALESCE(json_extract(e.data, '$.intent'), json_extract(e.data, '$.reason')) FROM events e WHERE e.conversation_id = c.id AND e.type IN ('change_requested_after_resolution', 'handoff_to_ops')
     AND e.id > COALESCE((SELECT MAX(d.id) FROM events d WHERE d.conversation_id = c.id AND d.type IN ('ops_message', 'closed_by_desk')), 0) ORDER BY e.id DESC LIMIT 1) END`;

type Row = Record<string, unknown> & {
  needs: number;
  handoff: string | null;
  runs: number | null;
  /** An intent, a topic or a reason: what is still open after the outcome was saved. */
  asked: string | null;
  /** Since when somebody waits for the desk. */
  since: string | null;
  /** 0 a customer waits for the desk, 1 the customer went silent, 2 the desk has answered and waits for the customer, 3 no person needed. */
  turn: 0 | 1 | 2 | 3;
};

/** Chats with their place in the desk's queue. The costly columns are worked out only for chats that need a person. */
function rows(ctx: Ctx, where: string, params: unknown[], order: string, limit: number): Row[] {
  return ctx.db.all<Row>(
    `SELECT *, CASE WHEN handoff = 'no_reply' AND last_customer_at > called THEN last_customer_at ELSE called END AS since,
       CASE WHEN NOT needs THEN 3 WHEN called IS NULL THEN 2 WHEN handoff = 'no_reply' AND COALESCE(last_customer_at, '') < called THEN 1 ELSE 0 END AS turn
     FROM (
       SELECT c.id, c.state, c.outcome, c.language, c.human, EXISTS (SELECT 1 FROM tenants x WHERE x.id = c.tenant_id AND x.stand_in_url IS NOT NULL) AS stand_in, c.owner, c.flag, c.source, c.opened_at, c.last_customer_at, c.last_agent_at, c.reminder_count,
              s.awb, s.brand, s.reason_code, s.courier_remark, s.city, s.cod_amount, s.payment_mode, s.attempt_no, s.customer_name,
              ${NEEDS_PERSON} AS needs, ${HANDOFF} AS handoff, ${RUNS} AS runs, ${ASKED} AS asked, CASE WHEN ${NEEDS_PERSON} THEN ${CALLED} END AS called
       FROM ${CHATS} WHERE ${where}
     ) ORDER BY ${order} LIMIT ?`,
    ...params,
    limit,
  );
}

/** What the rules read in one message, worked out when a screen shows it. Nothing is stored, sent or written, and no model is asked. */
const byRules = (text: string, reason: string, at: Date) => ruleUnderstand(text, { state: 'AWAITING_REPLY', pending: null, reason, now: at }).u;

/** While a person has the chat the agent notes nothing, so there the customer's last message says itself what it asks for. */
function askedFor(ctx: Ctx, r: Row): string | null {
  if (r.flag !== 'wrote_again' || !r.human || r.asked === 'address_open') return r.asked;
  const last = ctx.db.get<Message>(
    "SELECT text, created_at FROM messages WHERE conversation_id = ? AND sender = 'customer' ORDER BY id DESC LIMIT 1",
    r.id,
  );
  const intent = last && byRules(last.text, String(r.reason_code), new Date(last.created_at)).intent;
  return intent && (isOutcome(intent) || intent === 'person') ? intent : r.asked;
}

/**
 * The customer's last words, as the chat view masks them. That needs our question before it: "SBI ATM" is a place only as the
 * answer to "which landmark?". A key pressed on the call stands for words that nobody said, so it is named as a key.
 */
function lastSaid(ctx: Ctx, id: string, name: string, reason: string): { text: string; pressed?: { key: string; means: string } } | null {
  const line = (where: string) =>
    ctx.db.get<Message>(`SELECT id, sender, text, template_key FROM messages WHERE conversation_id = ? AND ${where} ORDER BY id DESC LIMIT 1`, id);
  const last = line("sender = 'customer'");
  if (!last) return null;
  const before = line(`sender = 'agent' AND id < ${last.id}`);
  const text = [...maskChat(before ? [before, last] : [last], name, reason).at(-1)!.text];
  const events = ctx.db.all<Event>(
    "SELECT type, data FROM events WHERE conversation_id = ? AND id <= (SELECT MAX(id) FROM events WHERE conversation_id = ? AND type = 'message_in') ORDER BY id DESC LIMIT 2",
    id,
    id,
  );
  const key = events[1]?.type === 'voice_key_pressed' ? JSON.parse(events[1].data) : undefined;
  return {
    text: text.length > 140 ? text.slice(0, 140).join('') + '…' : text.join(''),
    pressed: key && SPEAKS.includes(key.means) ? key : undefined,
  };
}

const PAGE = 100;

/** `me`: who is asking, for "mine". `find`: what the desk typed to find one customer: a part of the AWB, the last four digits of the phone, or all of it. It never travels in a URL. */
export function listChats(ctx: Ctx, q: Filter & Record<string, string | undefined>, find = '', me = '') {
  const base = chosen(ctx, q);
  const parts = [base.where];
  const params = [...base.params];
  // "Needs a person" is the same list as the figure of that name: a chat with an outcome may still wait for somebody.
  if (q.state === 'WITH_OPS') parts.push(NEEDS_PERSON);
  else if (q.state) {
    parts.push('c.state = ?');
    params.push(q.state);
  }
  if (q.needs_ops === '1') parts.push(NEEDS_PERSON);
  if (q.owner === 'mine') {
    parts.push('c.human = 1 AND c.owner = ?');
    params.push(me);
  } else if (q.owner === 'nobody') parts.push('c.human = 0');
  if (q.stage && Object.hasOwn(STAGE, q.stage)) parts.push(`(${STAGE[q.stage]})`);
  if (q.q) {
    parts.push('s.awb LIKE ?');
    params.push('%' + q.q.replace(/[%_]/g, '') + '%');
  }
  if (find) {
    // "+91 98765 43210", or the four digits the caller remembers. The TMS may hold the number with or without the 91. Nothing in
    // between: with five, six, seven digits anybody could find out the whole number one by one, and no look would be on the timeline.
    const typed = /^[+\d\s()-]+$/.test(find) ? find.replace(/\D/g, '') : '';
    const phone = /^(?:(?:91|0)?(\d{10})|(\d{4}))$/.exec(typed);
    parts.push(phone ? "(s.awb LIKE ? OR REPLACE(REPLACE(s.customer_phone, ' ', ''), '-', '') LIKE ?)" : 's.awb LIKE ?');
    params.push('%' + find.replace(/[%_]/g, '') + '%', ...(phone ? ['%' + (phone[1] ?? phone[2])] : []));
  }
  const where = parts.join(' AND ');
  // "Rupees at risk": the costliest open shipments first, second failures weighted up.
  // Otherwise the queue: the longest wait for a person on top, then everybody else, the last to speak first.
  const order =
    q.sort === 'risk'
      ? "CASE WHEN state IN ('RESOLVED', 'OPTED_OUT', 'CLOSED') THEN 0 ELSE cod_amount * (CASE WHEN attempt_no >= 2 THEN 1.5 ELSE 1 END) END DESC"
      : 'turn, since, COALESCE(last_customer_at, last_agent_at, opened_at) DESC';
  const limit = Math.min(5000, Math.max(1, Math.floor(Number(q.limit)) || PAGE));
  return {
    total: ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${CHATS} WHERE ${where}`, ...params)!.n,
    conversations: rows(ctx, where, params, order, limit).map((r) => {
      const name = String(r.customer_name ?? '');
      return { ...r, asked: askedFor(ctx, r), customer_name: maskName(name), said: lastSaid(ctx, String(r.id), name, String(r.reason_code ?? '')) };
    }),
  };
}

/** The number in the browser tab: chats of this kind of traffic that need a person. */
const needPerson = (ctx: Ctx, source: string): number =>
  ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM conversations c WHERE c.source = ? AND ${NEEDS_PERSON}`, source)!.n;

// ---- one shipment ---------------------------------------------------------------------------------

type Message = { id: number; sender: string; author: string | null; text: string; template_key: string | null; created_at: string };
type Event = { id: number; conversation_id: string; type: string; data: any; created_at: string };
type Write = {
  id: number;
  conversation_id: string | null;
  action: string;
  payload: string;
  idem_key: string;
  status: string;
  http_status: number | null;
  last_error: string | null;
  actor: string;
  created_at: string;
  updated_at: string;
};

const SAME_PARCEL = 'shipment_id IN (SELECT id FROM shipments WHERE tenant_id = ? AND awb = ?)';

/** `sure`: the TMS has confirmed it. `newest`: asking for this very day and time again adds no run, the outbox knows it. */
export type Booking = { date: string; slot: string; sure: boolean; newest: boolean };

/**
 * The runs the courier still has to make for this parcel, as far as we know, from every chat about it, and the one that somebody booked in
 * the TMS itself, once a look has shown it to us. The TMS keeps each booking, so the desk must see them before it adds one.
 * A return ends them, and a day that is over needs no warning.
 */
export function bookingsOf(ctx: Ctx, s: Shipment): Booking[] {
  const found = ctx.db.all<{ shipment_id: number; payload: string; status: string }>(
    `SELECT shipment_id, payload, status FROM outbox WHERE action = 'reattempt' AND status IN ('applied', 'pending', 'unknown') AND ${SAME_PARCEL}
       AND id > COALESCE((SELECT MAX(id) FROM outbox WHERE action = 'rto' AND status = 'applied' AND ${SAME_PARCEL}), 0) ORDER BY id`,
    s.tenant_id,
    s.awb,
    s.tenant_id,
    s.awb,
  );
  const ours: Booking[] = found.map((w, i) => {
    const { date, slot } = JSON.parse(w.payload) as { date: string; slot: string };
    return { date, slot, sure: w.status === 'applied', newest: i === found.length - 1 && w.shipment_id === s.id };
  });
  const elsewhere = ctx.db.get<{ data: string }>(
    `SELECT data FROM events WHERE conversation_id IN (SELECT id FROM conversations WHERE ${SAME_PARCEL}) AND type = 'tms_write_blocked'
       AND json_extract(data, '$.reason') = 'tms_holds_another_plan' AND json_extract(data, '$.recorded') = 'reattempt' ORDER BY id DESC LIMIT 1`,
    s.tenant_id,
    s.awb,
  );
  const { date, slot } = elsewhere ? (JSON.parse(elsewhere.data) as { date?: string; slot?: string }) : {};
  if (date && slot && !ours.some((x) => x.date === date && x.slot === slot)) ours.unshift({ date, slot, sure: true, newest: false });
  return ours.filter((x) => x.date >= istToday(ctx.now()));
}

/** A plan the TMS shows and we did not make. A run without a day is nothing the desk could be shown. */
export function unknownToUs(ctx: Ctx, s: Shipment, plan: Plan): boolean {
  if (plan.recorded === 'reattempt')
    return Boolean(plan.date && plan.slot) && !bookingsOf(ctx, s).some((x) => x.date === plan.date && x.slot === plan.slot);
  return !(
    plan.recorded === 'rto' &&
    ctx.db.get(`SELECT 1 AS x FROM outbox WHERE action = 'rto' AND status IN ('applied', 'unknown') AND ${SAME_PARCEL}`, s.tenant_id, s.awb)
  );
}

/** A write whose fate we do not know yet: the retry job still works on it. */
export function writeOpen(ctx: Ctx, conv: Conversation): boolean {
  return Boolean(
    ctx.db.get("SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action != 'opt_out' AND status IN ('pending', 'unknown')", conv.shipment_id),
  );
}

/** The chat, and the timeline and the writes of the whole shipment: a parcel that failed twice has two chats and one history. */
export function shipmentView(ctx: Ctx, conv: Conversation, reveal: boolean) {
  const s = getShipment(ctx, conv.shipment_id)!;
  const [q] = rows(ctx, 'c.id = ?', [conv.id], 'id', 1);
  const stored = ctx.db.all<Message>(
    'SELECT id, sender, author, text, template_key, created_at FROM messages WHERE conversation_id = ? ORDER BY id',
    conv.id,
  );
  const chats = ctx.db.all<{ id: string; opened_at: string; state: string; outcome: string | null; source: string }>(
    `SELECT c.id, c.opened_at, c.state, c.outcome, c.source FROM ${CHATS} WHERE s.tenant_id = ? AND s.awb = ? ORDER BY c.opened_at, c.rowid`,
    s.tenant_id,
    s.awb,
  );
  const events: Event[] = chats
    .flatMap((c) => ctx.db.all<Event>('SELECT id, conversation_id, type, data, created_at FROM events WHERE conversation_id = ?', c.id))
    .sort((a, b) => a.id - b.id)
    .map((e) => ({ ...e, data: JSON.parse(e.data) }));
  const own = events.filter((e) => e.conversation_id === conv.id);
  const pressed = pressedOnCall(stored, own);
  const read = readingsOf(stored, own, s.reason_code);
  const writes = ctx.db
    .all<Write>(
      `SELECT id, conversation_id, action, payload, idem_key, status, http_status, last_error, actor, created_at, updated_at FROM outbox
     WHERE ${SAME_PARCEL} ORDER BY id`,
      s.tenant_id,
      s.awb,
    )
    .map((w) => {
      const p = JSON.parse(w.payload) as Record<string, string>;
      if (!reveal && w.action === 'address') Object.assign(p, { line1: '•••', landmark: p.landmark ? '•••' : '', pincode: maskDigits(p.pincode) });
      return { ...w, payload: p };
    });
  return {
    // A pending address is personal data: `open` below holds what a screen may show of it. Nor does anybody need the
    // customer's own link, which shows the chat unmasked: only test chats carry it, for the button "Open as the customer".
    conversation: { ...conv, pending: undefined, chat_token: conv.source === 'demo' ? conv.chat_token : undefined },
    queue: { needs: q.needs, handoff: q.handoff, since: q.since, turn: q.turn, runs: q.runs, asked: askedFor(ctx, q) },
    ready: readyReplies(ctx, conv, s),
    after_handback: conv.human ? questionAfterDesk(ctx, conv) : null,
    needs_person: needPerson(ctx, conv.source),
    stand_in: onStandIn(ctx, s.tenant_id),
    shipment: {
      awb: s.awb,
      ndr_id: s.ndr_id,
      brand: s.brand,
      reason_code: s.reason_code,
      courier_remark: s.courier_remark,
      attempt_no: s.attempt_no,
      attempted_at: s.attempted_at,
      payment_mode: s.payment_mode,
      cod_amount: s.cod_amount,
      city: s.city,
      item_name: s.item_name,
      customer_name: reveal ? s.customer_name : maskName(s.customer_name),
      customer_phone: reveal ? s.customer_phone : maskPhone(s.customer_phone),
      line1: reveal ? s.line1 : maskAddress(s.line1),
      landmark: reveal ? s.landmark : maskAddress(s.landmark ?? ''),
      pincode: reveal ? s.pincode : maskDigits(s.pincode),
    },
    revealed: reveal,
    open: openOutcome(conv.pending, reveal),
    heard: reveal && conv.pending?.action === 'address' ? partsOf(conv.pending) : null,
    next: q.turn === 0 ? null : nextWaiting(ctx, conv),
    bookable: bookable(ctx.now()),
    bookings: bookingsOf(ctx, s),
    messages: (reveal ? stored : maskChat(stored, s.customer_name, s.reason_code)).map((m) => ({
      ...m,
      pressed: pressed.get(m.id),
      read: read.get(m.id),
    })),
    chats,
    events,
    writes,
    proofs: proofsOf(stored, own),
  };
}

/**
 * Sentences for the reply field, in the customer's language: a desk agent may not write Tamil. They are the agent's own (rule 3),
 * filled only with what we know already. A person reads each one and presses Send. `en`: what it says, for that person.
 */
function readyReplies(ctx: Ctx, conv: Conversation, s: Shipment): { key: string; text: string; en: string }[] {
  const now = ctx.now();
  const inBoth = (key: string, say: (lang: Lang) => string) => ({ key, text: say(conv.language), en: say('en') });
  const run = bookingsOf(ctx, s)
    .filter((b) => b.sure)
    .at(-1);
  return [
    inBoth('sorry', (lang) => render('talk_upset', lang)),
    // Once a run or a return is saved, "which day suits you?" would ask for a second outcome. Then we offer to say where things stand.
    run
      ? inBoth('booked', (lang) => render('status_booked', lang, { date: dateLabel(lang, run.date, now), slot: slotLabel(lang, run.slot as Slot) }))
      : conv.outcome === 'rto'
        ? inBoth('returning', (lang) => render('status_returning', lang, { brand: s.brand }))
        : inBoth('day', (lang) => render('ask_day_slot', lang)),
    inBoth('hours', (lang) => render('talk_window', lang)),
    inBoth('limits', (lang) => render('talk_limits', lang, { last: lastDay(lang, now) })),
    inBoth('address', (lang) => render('ask_address', lang)),
  ];
}

/** What was read back and has no yes that counts, as a start for the desk's own form. The parts of an address only with the details shown. */
function openOutcome(p: Pending | null, reveal: boolean): Record<string, string | undefined> | null {
  if (!isComplete(p)) return null;
  if (p.action === 'reattempt') return { action: p.action, date: p.date, slot: p.slot };
  return p.action === 'address' && reveal ? partsOf(p) : { action: p.action };
}

/** Also an address that is not complete: the desk types the pincode that we do not serve anew, and not the street again. */
const partsOf = (p: Pending & { action: 'address' }) => ({ action: p.action, line1: p.line1, landmark: p.landmark, pincode: p.pincode });

/** Where to go when this customer waits for nobody: to whoever has waited longest, unless a person has just answered them. */
function nextWaiting(ctx: Ctx, c: Conversation): string | null {
  const first = rows(ctx, `c.source = ? AND c.id != ? AND ${NEEDS_PERSON}`, [c.source, c.id], 'turn, since', 1)[0];
  return first && first.turn < 2 ? String(first.id) : null;
}

// ---- the proof behind an outcome --------------------------------------------------------------------

/** Numbers are message ids, `keys` are the idempotency keys of the writes it covers. */
export type Proof = {
  /** The desk agent who recorded it. Null when the customer agreed it with the agent. */
  by: string | null;
  asked?: number;
  read_back?: number;
  answer?: number;
  /** A yes that came after the desk took the chat over. It books nothing, but a person may go by it. */
  late?: number;
  /** The customer's answer was a yes to this very read-back, as the engine judged it. */
  yes: boolean;
  keys: string[];
};

/** Every message has exactly one event of these, in the same order, so the n-th such event is the n-th message. */
const MESSAGE = ['message_in', 'message_out', 'ops_message'];
/** The keys that speak for the customer (agent/call.ts, SAID). The others only move the call. */
const SPEAKS = ['return', 'day', 'slot', 'yes', 'no', 'stop'];

/** Customer messages that nobody typed or said: a key on the call stands for each. The proof must not quote them as words. */
function pressedOnCall(messages: Pick<Message, 'id'>[], events: Pick<Event, 'type' | 'data'>[]): Map<number, { key: string; means: string }> {
  const found = new Map<number, { key: string; means: string }>();
  let n = 0;
  events.forEach(({ type }, i) => {
    if (!MESSAGE.includes(type)) return;
    const message = messages[n++];
    const before = events[i - 1];
    if (type === 'message_in' && before?.type === 'voice_key_pressed' && SPEAKS.includes(before.data.means)) found.set(message.id, before.data);
  });
  return found;
}

/** What a customer's message says, in codes: the screen turns them into a few English words under it. */
type Read = { intent: string; topic?: string; slot?: Slot; date?: string };

/** As the agent understood it, where the agent did: that is what it acted on. What came in while a person had the chat is read by the rules. */
function readingsOf(messages: Message[], events: Event[], reason: string): Map<number, Read> {
  const found = new Map<number, Read>();
  let n = 0;
  let m: Message | undefined; // the last thing that was said
  let said: Message | undefined; // the customer's last message
  for (const { type, data } of events) {
    if (MESSAGE.includes(type)) m = messages[n++];
    if (type === 'message_in') said = m;
    if (!said) continue;
    if (type === 'understood')
      found.set(said.id, {
        intent: data.intent,
        slot: data.slot ?? undefined,
        date: data.day ? resolveDay(data.day, new Date(said.created_at)) : undefined,
      });
    const read = found.get(said.id);
    if (['question_answered', 'complaint_noted', 'attempt_disputed'].includes(type) && read) read.topic = data.topic;
  }
  for (const { id, sender, text, created_at } of messages) {
    if (sender !== 'customer' || found.has(id)) continue;
    const at = new Date(created_at);
    const { intent, topic, slot, day } = byRules(text, reason, at);
    found.set(id, { intent, topic, slot, date: day && resolveDay(day, at) });
  }
  return found;
}

/** After one of these, a read-back that nobody has answered is void. */
const VOIDS = [
  'handed_back_to_agent',
  'closed_by_desk',
  'settled_in_tms',
  'closed_politely',
  'promise_request_declined',
  'resolved',
  'opted_out',
  'suppressed_opted_out',
];

/**
 * For each outcome: what we read back, the customer's yes to it, and every write that yes covered (an address and a delivery
 * time can share one). All of it comes from the timeline, where the engine notes each yes as an event of its own. The first
 * message after a read-back would be the wrong thing to show: it may be a question, or an answer to a person at the desk.
 */
export function proofsOf(messages: (Pick<Message, 'id' | 'template_key'> & { text?: string })[], events: Pick<Event, 'type' | 'data'>[]): Proof[] {
  const proofs: Proof[] = [];
  const add = (p: Proof): Proof => {
    proofs.push(p);
    return p;
  };
  let readBack: Proof | undefined; // the last one, answered or not
  let current: Proof | undefined; // the one that the next write belongs to
  let said: number | undefined; // the customer's last message
  let toPay: number | undefined; // where they asked to pay online, while something else was still open
  let asked: number | undefined; // the same, for the read-back that comes next
  let taken = false; // a person has the chat and has not written yet, so a yes still answers our read-back
  let n = 0;
  for (const { type, data } of events) {
    if (MESSAGE.includes(type)) {
      const m = messages[n++];
      if (type === 'message_in') {
        said = m?.id;
        if (readBack && !readBack.yes) readBack.late = taken && isYes(tidy(m?.text ?? '')) ? m.id : undefined; // the last word counts
      } else if (type === 'ops_message') taken = false;
      else if (/^(confirm_|propose_)/.test(m?.template_key ?? '')) {
        readBack = { by: null, asked: asked ?? said, read_back: m.id, yes: false, keys: [] };
        asked = undefined;
      }
    } else if (type === 'online_payment_asked') {
      toPay = said;
    } else if (type === 'online_payment_read_back') {
      asked = toPay;
    } else if (type === 'human_takeover') {
      taken ||= !data.from;
    } else if (type === 'customer_confirmed' && readBack) {
      // Confirmed again without a new read-back: the second write of the same yes, or the retry job finishing it.
      if (!readBack.yes) add(Object.assign(readBack, { yes: true, answer: said }));
      current = readBack;
    } else if (type === 'customer_declined_echo' && readBack && !readBack.yes) {
      readBack.answer = said;
    } else if (type === 'ops_action') {
      current = add({ by: String(data.by), yes: false, keys: [] });
    } else if (type === 'opted_out' && !data.by && !data.source) {
      current = add({ by: null, answer: said, yes: true, keys: [] }); // STOP needs no read-back
    } else if (type === 'tms_write_skipped_duplicate' && current?.by && proofs.some((p) => p !== current && p.keys.includes(data.idem_key))) {
      proofs.splice(proofs.indexOf(current), 1); // the desk recorded what was saved already: its proof stands, this is no second one
      current = undefined;
    } else if (
      ['tms_write_requested', 'tms_write_held', 'tms_write_skipped_duplicate'].includes(type) &&
      current &&
      !(data.actor === 'retry' && proofs.some((p) => p.keys.includes(data.idem_key)))
    ) {
      if (!current.keys.includes(data.idem_key)) current.keys.push(data.idem_key);
    }
    if (VOIDS.includes(type) && !readBack?.yes) readBack = undefined;
  }
  if (readBack && !readBack.yes) add(readBack);
  return proofs;
}
