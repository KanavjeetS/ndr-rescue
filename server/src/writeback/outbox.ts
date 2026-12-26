// The single path for every TMS write, used by the agent, by ops actions and by the retry job.
//
// The TMS keeps one booking per idempotency key, and every new key adds another run for the courier. So:
//   - the agent writes at most one booking OR return per NDR. A different one, from any chat, goes to the desk.
//     A corrected address and a switch to online payment add no run, so each may stand beside one booking, once.
//   - the desk may replace an outcome. The replaced row is closed, so a late retry cannot bring it back.
//   - writes for one parcel run one after the other, also when it failed twice and has two NDRs and two chats.
//
// Sequence for one write:
//   1. Build the idempotency key from tenant + NDR + action + payload (+ revision, see crypto.ts).
//   2. Save an outbox row with that key BEFORE sending. If the process dies mid-flight,
//      the row is still there and the retry job resumes it with the same key.
//   3. A write of the agent, on every round: look what the TMS holds. Another plan rules out a booking or a return, and a parcel
//      that goes back or is delivered rules out an address and a payment switch as well. A TMS that does not answer the look gets
//      no write either: the row stays `unknown`.
//   4. Send. The client retries 5xx, timeouts and 429 with the same key.
//   5. No answer, a 200 that is not the TMS's own, or a refusal after a lost answer: only the shipment can say whether the
//      write landed, so read it back.
//      If that does not settle it either, the row stays `unknown` and keeps its key. A new key could book a second courier.
//   6. Record the result on the timeline.
import { withLock, type Ctx } from '../app.ts';
import type { Action, Conversation, HourWish, Shipment, Slot } from '../types.ts';
import { canonicalJson, idempotencyKey } from '../crypto.ts';
import { noteToCourier, type BookedBy } from '../agent/courier.ts';
import { addEvent, isOptedOut } from '../agent/store.ts';
import { standInIsGone } from '../tms/standIn.ts';
import { newSince } from './plans.ts';
import { checkDate, LEAD_MIN } from '../nlu/dates.ts';
import type { Note } from '../nlu/notes.ts';
import { CalledOff, mayHaveLanded, TmsUnavailable, type Sends, type TmsResponse } from '../tms/client.ts';
import { RateBudgetError, type Hold, type Priority } from '../tms/rateLimiter.ts';
import { log } from '../log.ts';

export type WritePayload =
  | { action: 'reattempt'; date: string; slot: Slot; notes?: Note[]; hours?: HourWish }
  | { action: 'address'; line1: string; landmark: string; city: string; pincode: string }
  | { action: 'prepaid' }
  | { action: 'rto'; reason: string }
  | { action: 'opt_out' };

export type WriteResult = {
  /**
   * conflict = another outcome is already recorded for this NDR, here or in the TMS, so nothing was sent.
   * opted_out = the customer said STOP before this write went out, so nothing was sent.
   */
  status: 'applied' | 'rejected' | 'unknown' | 'conflict' | 'opted_out';
  httpStatus?: number;
  /** Error code from the TMS on a rejection, e.g. "NOT_SERVICEABLE". SLOT_PASSED is ours: the time was over, so it was not sent. */
  error?: string;
  /** The TMS never confirmed it. We looked at the shipment, and it is there. */
  readBack?: true;
  /** The TMS answered our booking, and its timeline holds more courier runs than we made. */
  extraRuns?: number;
  outboxId: number;
};

/** Actions in the same group replace each other at the TMS: a booking undoes a return and the other way round. */
const GROUP: Record<Action, string> = { reattempt: 'plan', rto: 'plan', address: 'address', prepaid: 'payment', opt_out: 'opt_out' };

/** Has the agent said its last word? One plan, one address, one payment switch; after a return, nothing. */
const rulesOut = (had: Action, wanted: Action): boolean => GROUP[had] === GROUP[wanted] || had === 'rto' || wanted === 'rto';

/** The part of the payload that defines "the same write". Free-text notes are left out on purpose. */
function identity(p: WritePayload): unknown {
  switch (p.action) {
    case 'reattempt':
      return { date: p.date, slot: p.slot };
    case 'address':
      return { line1: p.line1, landmark: p.landmark, city: p.city, pincode: p.pincode };
    default:
      return {};
  }
}

/** What goes on the timeline: enough to audit the write, no address text. */
function safeSummary(p: WritePayload): Record<string, unknown> {
  if (p.action === 'reattempt')
    return { date: p.date, slot: p.slot, ...(p.notes?.length ? { notes: p.notes } : {}), ...(p.hours ? { hours: p.hours } : {}) };
  if (p.action === 'address') return { fields: ['line1', 'landmark', 'city', 'pincode'] };
  if (p.action === 'rto') return { reason: p.reason };
  return {};
}

async function send(
  ctx: Ctx,
  s: Shipment,
  p: WritePayload,
  key: string,
  traceId: string,
  sends: Sends,
  by: BookedBy,
  hold?: Hold,
): Promise<TmsResponse> {
  const tms = ctx.tmsFor(s.tenant_id).holding(hold);
  switch (p.action) {
    case 'reattempt':
      return tms.reattempt(s.awb, { date: p.date, slot: p.slot, note: noteToCourier(by, p) }, key, traceId, sends);
    case 'address':
      return tms.updateAddress(s.awb, { line1: p.line1, landmark: p.landmark, city: p.city, pincode: p.pincode }, key, traceId, sends);
    case 'prepaid':
      return tms.setPrepaid(s.awb, key, traceId, sends);
    case 'rto':
      return tms.requestRto(s.awb, { reason: p.reason }, key, traceId, sends);
    case 'opt_out':
      return tms.optOut(s.awb, key, traceId, sends);
  }
}

/** Does the shipment, as the TMS reports it now, already show this write? Field names as recorded by the probe. */
export function shipmentShows(json: any, p: WritePayload): boolean {
  if (!json || typeof json !== 'object') return false;
  switch (p.action) {
    case 'reattempt':
      // next_attempt survives a later RTO, so the status has to agree.
      return json.status === 'REATTEMPT_SCHEDULED' && json.next_attempt?.date === p.date && json.next_attempt?.slot === p.slot;
    case 'address':
      return json.address?.pincode === p.pincode && json.address?.line1 === p.line1 && (json.address?.landmark ?? '') === p.landmark;
    case 'prepaid':
      return String(json.payment_mode).startsWith('PREPAID'); // PREPAID_PENDING until the link is paid
    case 'rto':
      return json.status === 'RTO_CONFIRMED';
    case 'opt_out':
      return json.opted_out === true;
  }
}

/** How many re-attempts the TMS holds since the last failed delivery. The courier makes a run for each of them. A return ends those before it. */
export function bookingsIn(json: any, now: Date): number {
  const events: any[] = Array.isArray(json?.timeline) ? json.timeline : [];
  // "2026-12-28 morning: ...". A run whose time is over brings no courier any more. One without a time counts: better a needless look.
  const over = (detail: unknown) => {
    const [, date, slot] = /^(\d{4}-\d\d-\d\d) (morning|afternoon|evening)\b/.exec(String(detail)) ?? [];
    return Boolean(date) && timeIsOver({ action: 'reattempt', date, slot: slot as Slot }, now);
  };
  return events
    .slice(events.map((e) => ['DELIVERY_FAILED', 'RTO_CONFIRMED'].includes(e?.event)).lastIndexOf(true) + 1)
    .filter((e) => e?.event === 'REATTEMPT_SCHEDULED' && !over(e.detail)).length;
}

/** Nobody can deliver in this slot any more. */
export function timeIsOver(p: WritePayload, now: Date, leadMin = 0): boolean {
  return p.action === 'reattempt' && ['past', 'slot_passed'].includes(checkDate(p.date, p.slot, now, leadMin) ?? '');
}

/** The shipment as the TMS holds it now, or why we do not know. `refused`: the TMS did answer, with a 4xx. */
type Seen = { json: any } | { reason: 'no_call_budget' | 'no_answer' | 'refused' | 'unknown_parcel' | 'just_seen' };

async function read(ctx: Ctx, s: Pick<Shipment, 'tenant_id' | 'awb'>, priority: Priority, deadlineMs: number, hold?: Hold): Promise<Seen> {
  try {
    const r = await ctx.tmsFor(s.tenant_id).holding(hold).getShipment(s.awb, priority, deadlineMs);
    return r.status === 200 ? { json: r.json } : { reason: r.status === 404 ? 'unknown_parcel' : 'refused' };
  } catch (err) {
    if (err instanceof RateBudgetError) return { reason: 'no_call_budget' };
    if (err instanceof TmsUnavailable) return { reason: err.message === 'HTTP 429' ? 'no_call_budget' : 'no_answer' };
    throw err;
  }
}

/** What somebody has decided about this parcel: a booking, a return, or a status that says it is over. */
export type Plan = { recorded: string; date?: string; slot?: Slot };

/** The plan that the TMS holds for this shipment, whoever made it: the desk by phone, or another system. */
function planIn(json: any, now: Date): Plan | undefined {
  const next = json?.next_attempt;
  if (json?.status === 'REATTEMPT_SCHEDULED') {
    // A run whose time is over is the one that failed. This NDR is about it.
    return next && timeIsOver({ action: 'reattempt', ...next }, now) ? undefined : { recorded: 'reattempt', date: next?.date, slot: next?.slot };
  }
  if (json?.status === 'RTO_CONFIRMED') return { recorded: 'rto' };
  // The sandbox showed us no other status than these and NDR. One that we do not know must not cost the customer a booking.
  return /^(DELIVERED|CLOSED|CANCELLED|LOST|RTO|RETURN)/i.test(json?.status) ? { recorded: String(json.status).slice(0, 40) } : undefined;
}

/** Before the reminder, and before our first message: is there still something to ask? One read as background work, so that it never takes a call from a booking. */
export async function lookBeforeReminder(
  ctx: Ctx,
  s: Pick<Shipment, 'tenant_id' | 'awb'>,
): Promise<{ plan?: Plan; stopped?: boolean; silent?: boolean }> {
  const seen = await read(ctx, s, 'background', 3000);
  if ('reason' in seen) return { silent: seen.reason === 'no_answer' };
  return { plan: planIn(seen.json, ctx.now()), stopped: seen.json?.opted_out === true };
}

/**
 * Before the desk writes: what does the TMS hold that we have not written ourselves? The desk may add to it or replace it, but not without
 * knowing. `json` goes on to `writeOutcome`, so that a plan which is there already is recorded and not sent a second time.
 * Silence is no obstacle: a person decides, and the write itself will show whether the TMS is there.
 */
export async function lookForDesk(ctx: Ctx, s: Shipment): Promise<{ json?: any; plan?: Plan; reason?: string }> {
  const seen = await read(ctx, s, 'interactive', 4000);
  return 'json' in seen ? { json: seen.json, plan: planIn(seen.json, ctx.now()) } : { reason: seen.reason };
}

type WriteRef = Pick<Conversation, 'id' | 'shipment_id' | 'tenant_id' | 'trace_id' | 'source'>;
/** The shipment as the TMS sent it back with its last answer to a write, and in which turn of a chat. One yes may cover an address and a
 *  booking, and then the first answer is the look for the second: no call spent. Every write takes it away when it begins, so
 *  nobody else's write can lie in between. A later turn has a `conv` of its own and looks for itself. */
let answered: { conv: WriteRef; json: any } | undefined;

type PriorRow = {
  id: number;
  actor: string;
  action: Action;
  payload: string;
  idem_key: string;
  status: string;
  last_error: string | null;
  created_at: string;
};

export function writeOutcome(
  ctx: Ctx,
  conv: WriteRef,
  s: Shipment,
  p: WritePayload,
  /** 'agent', 'retry' or 'ops:<name>'. Only the desk may replace an outcome that is already recorded. */
  actor = 'agent',
  /** The shipment as `lookForDesk` has just seen it. */
  seen?: any,
): Promise<WriteResult> {
  // Taken inside the chat's own lock and never the other way round, and nothing in here takes another: so no two can wait for each other.
  return withLock(ctx, `ship:${s.tenant_id}:${s.awb}`, () => writeAlone(ctx, conv, s, p, actor, seen));
}

function addRow(ctx: Ctx, conv: WriteRef, s: Shipment, p: WritePayload, key: string, actor: string): number {
  const now = ctx.now().toISOString();
  return ctx.db.run(
    `INSERT INTO outbox (conversation_id, shipment_id, tenant_id, action, payload, idem_key, status, actor, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    conv.id,
    s.id,
    s.tenant_id,
    p.action,
    JSON.stringify(p),
    key,
    actor,
    now,
    now,
  ).lastInsertRowid;
}

/** For a STOP that has to wait for its turn: the row its write will use. If a restart comes first, the retry job finds it. */
export function keepOptOut(ctx: Ctx, conv: WriteRef, s: Shipment): void {
  if (ctx.db.get("SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action = 'opt_out'", s.id)) return;
  const p: WritePayload = { action: 'opt_out' };
  addRow(ctx, conv, s, p, idempotencyKey(s.tenant_id, s.ndr_id, p.action, identity(p)), 'agent');
}

/** A write that was held back before its first try. It cannot have landed. */
const NEVER_SENT = 'NOT_LOOKED';

/**
 * A burst of tests on one key: this chat read the shipment under a minute ago, and half of the minute's calls are gone. A second look
 * would find the same and make every yes behind it wait for the next minute. Never for a real customer, and never on a retry.
 */
const BUSY = 0.5;
function seenAMomentAgo(ctx: Ctx, conv: WriteRef): boolean {
  if (conv.source !== 'eval' || ctx.limiter.used(conv.tenant_id) < ctx.config.tmsRatePerMin * BUSY) return false;
  const opened = ctx.db.get<{ opened_at: string }>('SELECT opened_at FROM conversations WHERE id = ?', conv.id)?.opened_at;
  return Boolean(opened) && ctx.now().getTime() - Date.parse(opened!) < 60_000;
}

/**
 * Somebody may have booked or returned this parcel in the TMS itself, and every new key adds a courier run. That can also
 * happen while our own write waits for a TMS that is down, so we look again on every round.
 * Returns a result when that is the end of it, nothing when the write may go out.
 */
async function lookFirst(
  ctx: Ctx,
  conv: WriteRef,
  s: Shipment,
  p: WritePayload,
  row: { id: number; key: string; earlier?: PriorRow },
  actor: string,
  shown: any,
  hold?: Hold,
): Promise<WriteResult | undefined> {
  const outboxId = row.id;
  const seen: Seen = shown
    ? { json: shown }
    : !row.earlier && seenAMomentAgo(ctx, conv)
      ? { reason: 'just_seen' }
      : hold === undefined && conv.source !== 'eval'
        ? { reason: 'no_call_budget' } // there was no room for the look and the write together
        : await read(ctx, s, 'interactive', lookTime(ctx), hold);
  // Switched to online payment by somebody else: from here on we speak of no cash, and send no second link.
  if ('json' in seen && String(seen.json?.payment_mode).startsWith('PREPAID') && s.payment_mode === 'COD') {
    s.payment_mode = 'PREPAID';
    ctx.db.run("UPDATE shipments SET payment_mode = 'PREPAID' WHERE id = ?", s.id);
  }
  const plans = GROUP[p.action] === 'plan';
  // Asked again and again, the TMS is silent. A write would most likely get no answer either, and if a booking lands beside one that
  // the desk made by phone, two couriers go out. So nothing is sent: the retry job looks again in 40 seconds and writes then. The
  // customer hears that it is noted, which is true, and not that it is booked.
  // The same when our calls of this minute are used up and the customer is a real one: a minute later it is booked, and never twice.
  if ('reason' in seen && (seen.reason === 'no_answer' || (seen.reason === 'no_call_budget' && plans && conv.source !== 'eval'))) {
    const held: WriteResult = {
      status: 'unknown',
      error: row.earlier && row.earlier.last_error !== NEVER_SENT ? 'LOOK_FAILED' : NEVER_SENT,
      outboxId,
    };
    settleRow(ctx, outboxId, held, 0);
    addEvent(ctx, conv, 'tms_write_held', { action: p.action, idem_key: row.key, actor });
    return held;
  }
  // In the other cases the TMS is well, and we go on. In a burst of tests on one key the calls are used up, and a longer wait
  // would cost bookings, and the answer to this one shows a second run at once (below). Or the TMS refuses to show us the shipment:
  // then it will say itself whether it takes the booking.
  if ('reason' in seen) addEvent(ctx, conv, 'tms_look_skipped', { action: p.action, reason: seen.reason });
  // An address that is there already is written all the same: the customer has confirmed it, and it sends no courier and no link.
  else if ((plans || p.action === 'prepaid') && shipmentShows(seen.json, p)) {
    ctx.stats.duplicatesPrevented++;
    settleRow(ctx, outboxId, { status: 'applied', outboxId }, 0);
    addEvent(ctx, conv, 'tms_write_skipped_duplicate', { action: p.action, idem_key: row.key, actor, found_in: 'tms' });
    return { status: 'applied', outboxId };
  } else {
    const plan = planIn(seen.json, ctx.now());
    // A run that is booked goes to the new address and needs no cash, so it is in nobody's way. After a return or a delivery
    // there is no next run, and "the next delivery will go there" would be wrong.
    // What the desk had been shown before it decided is no news: it may book a second run on purpose.
    const decided = row.earlier?.actor.startsWith('ops:') && !newSince(ctx, s, plan, row.earlier.created_at);
    if (plan && (plans || plan.recorded !== 'reattempt') && !decided) {
      ctx.stats.duplicatesPrevented++;
      closeRow(ctx, outboxId, row.earlier ? 'cancelled' : 'superseded'); // an earlier try of ours may have landed all the same
      addEvent(ctx, conv, 'tms_write_blocked', { action: p.action, reason: 'tms_holds_another_plan', ...plan });
      return { status: 'conflict', outboxId };
    }
  }
  return undefined;
}

/** Who decided on this booking: the courier's note must not say that the customer did, when it was a person at the desk. */
function bookedBy(ctx: Ctx, conv: WriteRef, actor: string): BookedBy {
  if (actor.startsWith('ops:')) return 'desk';
  const last = ctx.db.all<{ type: string }>(
    "SELECT type FROM events WHERE conversation_id = ? AND id <= (SELECT MAX(id) FROM events WHERE conversation_id = ? AND type = 'message_in') ORDER BY id DESC LIMIT 2",
    conv.id,
    conv.id,
  );
  return last[1]?.type === 'voice_key_pressed' ? 'call' : 'chat'; // a key speaks for the customer (agent/call.ts)
}

/**
 * The same parcel failed twice, so it has two chats, and the other one has booked it since the last failure. The TMS shows that, but
 * our look at it is skipped when the minute's calls are used up. Our own table costs no call.
 */
const bookedElsewhere = (ctx: Ctx, s: Shipment) =>
  ctx.db.get<{ action: string }>(
    `SELECT o.action FROM outbox o JOIN shipments x ON x.id = o.shipment_id
      WHERE x.tenant_id = ? AND x.awb = ? AND x.id != ? AND o.action IN ('reattempt', 'rto') AND o.status IN ('applied', 'pending', 'unknown')
        AND o.created_at >= (SELECT MAX(received_at) FROM shipments WHERE tenant_id = x.tenant_id AND awb = x.awb)
      ORDER BY o.id DESC LIMIT 1`,
    s.tenant_id,
    s.awb,
    s.id,
  );

async function writeAlone(ctx: Ctx, conv: WriteRef, s: Shipment, p: WritePayload, actor: string, seen?: any): Promise<WriteResult> {
  const shown = seen ?? (answered?.conv === conv ? answered.json : undefined);
  answered = undefined;
  const prior = ctx.db.all<PriorRow>(
    'SELECT id, actor, action, payload, idem_key, status, last_error, created_at FROM outbox WHERE shipment_id = ? ORDER BY id',
    s.id,
  );
  const same = (r: PriorRow) => r.action === p.action && canonicalJson(identity(JSON.parse(r.payload))) === canonicalJson(identity(p));
  // A cancelled write may have landed too, so it counts: the agent adds nothing to it, and the desk reuses its key.
  const live = prior.filter((r) => ['applied', 'pending', 'unknown', 'cancelled'].includes(r.status));
  /** What the TMS holds, or may hold, for this kind of outcome right now. */
  const current = live.filter((r) => GROUP[r.action] === GROUP[p.action]).at(-1);
  // The desk has just seen that the TMS holds the opposite by now: ours was undone there. To write it again is no repeat, and the old key
  // would only bring the old answer. A run of ours beside a newer one is still a run: that one is not sent twice.
  const undone =
    Boolean(seen) &&
    current?.status === 'applied' &&
    !shipmentShows(seen, p) &&
    (p.action === 'rto' ||
      p.action === 'address' ||
      p.action === 'prepaid' ||
      (p.action === 'reattempt' && (planIn(seen, ctx.now())?.recorded ?? 'reattempt') !== 'reattempt'));
  const repeat = current && same(current) && !undone ? current : undefined;

  // Same write already applied (a repeated "yes", a second conversation, an ops double-click): nothing to send.
  if (repeat?.status === 'applied') {
    ctx.stats.duplicatesPrevented++;
    addEvent(ctx, conv, 'tms_write_skipped_duplicate', { action: p.action, idem_key: repeat.idem_key });
    return { status: 'applied', outboxId: repeat.id };
  }
  // STOP beats every write that has not gone out yet, from the agent, the retry job or the desk.
  const stopped = (rowId = 0): WriteResult | undefined => {
    if (p.action === 'opt_out' || !isOptedOut(ctx, s, conv.source)) return undefined;
    if (rowId) closeRow(ctx, rowId, 'cancelled');
    addEvent(ctx, conv, 'tms_write_blocked', { action: p.action, reason: 'customer_opted_out' });
    return { status: 'opted_out', outboxId: rowId };
  };
  const stop = stopped(repeat?.id);
  if (stop) return stop;
  // The desk replaces a write whose result we never learned. Found on a repeat too: a restart may have cut the first round off.
  const replaced = live.filter((r) => r !== repeat && r.status !== 'applied' && GROUP[r.action] === GROUP[p.action]);
  if (!repeat && p.action !== 'opt_out') {
    const recorded = live.filter((r) => r.action !== 'opt_out' && rulesOut(r.action, p.action)).at(-1);
    const elsewhere = GROUP[p.action] === 'plan' && !actor.startsWith('ops:') && bookedElsewhere(ctx, s);
    if (elsewhere) {
      ctx.stats.duplicatesPrevented++;
      addEvent(ctx, conv, 'tms_write_blocked', { action: p.action, reason: 'outcome_already_recorded', recorded: elsewhere.action });
      return { status: 'conflict', outboxId: 0 };
    }
    if (recorded && !actor.startsWith('ops:')) {
      ctx.stats.duplicatesPrevented++;
      // An open row of this very write: the desk was replacing it when a restart came. It must not come round again for ever.
      // Not `superseded`: if the TMS refuses the desk's write, asking for this one again must still find its key.
      for (const r of live) if (same(r) && r.status !== 'applied') closeRow(ctx, r.id, 'cancelled');
      addEvent(ctx, conv, 'tms_write_blocked', { action: p.action, reason: 'outcome_already_recorded', recorded: recorded.action });
      return { status: 'conflict', outboxId: recorded.id };
    }
  }

  // A new key only when every earlier try of the same write is settled: refused and not in the TMS, or replaced by the desk.
  // Any other row is `live`, so it is found above as `repeat` and its key is used again.
  const key = repeat?.idem_key ?? idempotencyKey(s.tenant_id, s.ndr_id, p.action, identity(p), prior.filter(same).length);
  const outboxId = repeat?.id ?? addRow(ctx, conv, s, p, key, actor);

  // The desk has seen what the TMS holds and knows what it does. Only what is there already is not sent again.
  const there = Boolean(seen) && p.action !== 'address' && p.action !== 'opt_out' && shipmentShows(seen, p);
  // The agent looks first what the TMS holds. For a real customer it looks only when there is room for the
  // booking too: in a rush the first fourteen are booked in this minute and the next in the one after, instead of nobody at all.
  // The retry job looks for the desk as well. It comes minutes after the desk had its look, and somebody may have decided otherwise since.
  const looks = there || (!actor.startsWith('ops:') && p.action !== 'opt_out');
  const go = (hold?: Hold) => lookAndSend(ctx, conv, s, p, { key, outboxId, repeat, replaced, looks, shown, hold, stopped }, actor);
  return looks && !shown && conv.source !== 'eval' ? ctx.limiter.holding(s.tenant_id, 2, lookTime(ctx), go) : go();
}

/** How long the look may take, waiting for its turn included. */
const lookTime = (ctx: Ctx): number => ctx.lookMs ?? ctx.config.tmsDeadlineMs * 0.6;

type OneWrite = {
  key: string;
  outboxId: number;
  /** An earlier row of this very write. */
  repeat?: PriorRow;
  /** Rows of the desk's older decision that this one takes the place of. */
  replaced: PriorRow[];
  looks: boolean;
  /** The shipment as the answer to the write just before this one showed it. */
  shown: any;
  hold?: Hold;
  stopped: (rowId?: number) => WriteResult | undefined;
};

async function lookAndSend(ctx: Ctx, conv: WriteRef, s: Shipment, p: WritePayload, w: OneWrite, actor: string): Promise<WriteResult> {
  const { key, outboxId, repeat, replaced, stopped } = w;
  if (w.looks) {
    const over = (await lookFirst(ctx, conv, s, p, { id: outboxId, key, earlier: repeat }, actor, w.shown, w.hold)) ?? stopped(outboxId); // a STOP may have come meanwhile
    if (over) return over;
  }
  // From here on it may be in the TMS, also if we are cut off in the middle.
  if (repeat?.last_error === NEVER_SENT) ctx.db.run('UPDATE outbox SET last_error = NULL WHERE id = ?', outboxId);

  addEvent(ctx, conv, 'tms_write_requested', { action: p.action, idem_key: key, actor, ...safeSummary(p) });
  // Our turn under the rate limit may be a minute away, and a STOP does not wait for it. It is no write that it could hold up itself.
  const by = bookedBy(ctx, conv, repeat?.actor ?? actor);
  const sends: Sends = { tries: 0, failures: [], calledOff: () => p.action !== 'opt_out' && isOptedOut(ctx, s, conv.source) };
  let result: WriteResult & { runs?: number };
  try {
    result = { ...(await sendAndSettle(ctx, conv, s, p, key, sends, Boolean(repeat), by, w.hold)), outboxId };
  } catch (err) {
    if (err instanceof CalledOff) return stopped(outboxId)!;
    throw err;
  }
  // A STOP that is refused (a key being changed, a wrong 404) is not over: the client promised never to write again and to tell
  // the TMS. So it stays with the retry job, however often it is refused.
  if (p.action === 'opt_out' && result.status === 'rejected' && result.error !== 'OPTED_OUT' && !standInIsGone(ctx, s.tenant_id))
    result.status = 'unknown';
  settleRow(ctx, outboxId, result, sends.tries);
  addEvent(ctx, conv, 'tms_write_result', {
    action: p.action,
    status: result.status,
    http_status: result.httpStatus ?? null,
    error: result.error ?? null,
    idem_key: key,
    tries: sends.tries,
    failures: sends.failures,
    ...(result.readBack ? { read_back: true } : {}),
  });
  // What the desk has replaced is closed, or the retry job would re-send it. Only now, because it may be what the TMS holds:
  // if the replacement is refused, asking for the old one again must reuse its key.
  if (result.status !== 'rejected') for (const r of replaced) closeRow(ctx, r.id, 'superseded');
  countRuns(ctx, conv, p, result);
  if (result.status !== 'applied')
    log('warn', 'tms write not applied', { action: p.action, status: result.status, http: result.httpStatus, error: result.error });
  return result;
}

/**
 * The answer to a booking holds the timeline, and costs no call: with a second run still ahead in it the desk has to call the courier,
 * whoever booked the other one. The TMS cannot cancel, so a new day that the desk books stands beside the old one, and the list says so.
 */
function countRuns(ctx: Ctx, conv: WriteRef, p: WritePayload, result: WriteResult & { runs?: number }): void {
  if (p.action !== 'reattempt' || result.status !== 'applied' || !result.runs) return;
  if (result.runs <= 1) return;
  result.extraRuns = result.runs;
  addEvent(ctx, conv, 'tms_checked', { action: p.action, result: 'differs', why: 'bookings', bookings: result.runs, expected: 1 });
}

/** Sends the write and finds out what became of it. `sentBefore`: an earlier round, with the same key, may have landed. */
async function sendAndSettle(
  ctx: Ctx,
  conv: WriteRef,
  s: Shipment,
  p: WritePayload,
  key: string,
  sends: Sends,
  sentBefore: boolean,
  by: BookedBy,
  hold?: Hold,
): Promise<Omit<WriteResult, 'outboxId'> & { runs?: number }> {
  // A late retry must not send a courier for a slot that is over. Whether an earlier try landed is still worth knowing.
  const late = timeIsOver(p, ctx.now(), sentBefore ? LEAD_MIN : 0);
  let r: TmsResponse | undefined;
  let silence = '';
  try {
    if (!late) r = await send(ctx, s, p, key, conv.trace_id, sends, by, hold);
  } catch (err) {
    if (!(err instanceof TmsUnavailable) && !(err instanceof RateBudgetError)) throw err;
    silence = err.message;
  }
  const answer = r ? { httpStatus: r.status, ...(r.status < 300 ? {} : { error: errorCode(r.json) }) } : { error: late ? 'SLOT_PASSED' : silence };
  // The TMS answers a write with the shipment. A 200 without it may come from anything in between, and proves nothing.
  const ok = Boolean(r && r.status < 300);
  if (ok && r!.json?.awb === s.awb) {
    // The same key gets the first answer again, however old it is. So after a doubtful try this may be the parcel of an hour ago: no look.
    if (!sentBefore && !mayHaveLanded(sends)) answered = { conv, json: r!.json };
    return { status: 'applied', runs: bookingsIn(r!.json, ctx.now()), ...answer };
  }

  if (!r && !late && !sends.tries && !sentBefore) return { status: 'unknown', ...answer }; // nothing went out, so there is nothing to look for

  /** Some try had no answer of the TMS, so this write may be in there whatever the last answer says. */
  const doubt = sentBefore || ok || mayHaveLanded(sends);
  // Without doubt a 4xx is final: nothing was done. (Except 409, which usually means "already done".) After OPTED_OUT
  // nothing is ever sent again, so there is nothing to find out, and the customer must not be told anything.
  if (r && (answer.error === 'OPTED_OUT' || (!doubt && r.status !== 409))) return { status: 'rejected', ...answer };

  const seen = await read(ctx, s, 'interactive', 6000);
  if ('json' in seen && shipmentShows(seen.json, p)) {
    ctx.stats.verifiedByReadBack++;
    return { status: 'applied', readBack: true, ...answer };
  }
  // The shipment does not show it. That settles it if the TMS refused the write for what it asks (400, 422): then no try
  // of it can land. "Not logged in" or "still in progress" speaks for the last try only: we ask again with the same key.
  // A parcel that the TMS does not know, neither for the look nor for the write, or whose slot is over, waits for nothing any more.
  const nowhere = 'reason' in seen && seen.reason === 'unknown_parcel' && (late || r?.status === 404);
  const settled = nowhere || ('json' in seen && (late || (r && (!doubt || [400, 422].includes(r.status)))));
  return { status: settled ? 'rejected' : 'unknown', ...answer };
}

function settleRow(ctx: Ctx, id: number, r: WriteResult, tries: number): void {
  ctx.db.run(
    'UPDATE outbox SET status = ?, attempts = attempts + ?, http_status = ?, last_error = ?, updated_at = ? WHERE id = ?',
    r.status,
    tries,
    r.httpStatus ?? null,
    r.error ?? null,
    ctx.now().toISOString(),
    id,
  );
  // The TMS saves again. What waits for it with this key is due at once, and not only when its half hour is up: a morning may be over by
  // then. A row that got an answer waits for something else.
  if (r.status === 'applied' && r.httpStatus)
    ctx.db.run(
      `UPDATE outbox SET updated_at = created_at WHERE status IN ('pending', 'unknown') AND http_status IS NULL
         AND tenant_id = (SELECT tenant_id FROM outbox WHERE id = ?)`,
      id,
    );
}

/** superseded = another plan stands in its place: the desk's, or one the TMS holds. cancelled = we stopped before we knew whether it
 *  had landed: the customer said no or STOP, or the desk or the TMS turned out to hold another plan. reconcile.ts looks at those once more. */
function closeRow(ctx: Ctx, id: number, status: 'superseded' | 'cancelled'): void {
  ctx.db.run('UPDATE outbox SET status = ?, updated_at = ? WHERE id = ?', status, ctx.now().toISOString(), id);
}

/**
 * The customer takes back a yes whose write is still unanswered. It is not re-sent. It may have landed all the same,
 * so the caller hands the chat to a person instead of claiming that nothing changed. False when there is nothing to doubt: they ask
 * for something else (`wish`), and the first write was held back before its first try. Then the new wish is free to go.
 */
export function cancelUnanswered(ctx: Ctx, conv: WriteRef, wish: boolean): boolean {
  const free = (r: { last_error: string | null }) => wish && r.last_error === NEVER_SENT;
  const rows = ctx.db.all<{ id: number; action: Action; last_error: string | null }>(
    "SELECT id, action, last_error FROM outbox WHERE shipment_id = ? AND action != 'opt_out' AND status IN ('pending', 'unknown')",
    conv.shipment_id,
  );
  for (const r of rows) {
    closeRow(ctx, r.id, free(r) ? 'superseded' : 'cancelled');
    addEvent(ctx, conv, 'tms_write_cancelled', { action: r.action });
  }
  return rows.some((r) => !free(r));
}

/** The TMS answers {error: {code, message}}. Only the code is kept: a message could quote the address back. */
function errorCode(json: any): string {
  // A code goes into the log and the timeline, so it has to look like one. Free text could hold anything.
  const code = String(json?.error?.code ?? '');
  return /^[A-Za-z][A-Za-z0-9_.-]{1,39}$/.test(code) ? code : 'UNKNOWN_ERROR';
}

export type OutboxRow = {
  tenant_id: string;
  id: number;
  actor: string;
  conversation_id: string | null;
  shipment_id: number;
  action: Action;
  payload: string;
  status: string;
  attempts: number;
  created_at: string;
};

/** The last try of this write got no answer: the TMS is down, or slower than we wait. */
export const isSilent = (ctx: Ctx, id: number): boolean =>
  Boolean(ctx.db.get("SELECT 1 AS x FROM outbox WHERE id = ? AND status IN ('unknown', 'pending') AND http_status IS NULL", id));

export function stillUnanswered(ctx: Ctx, id: number): boolean {
  return Boolean(ctx.db.get("SELECT 1 AS x FROM outbox WHERE id = ? AND status IN ('unknown', 'pending')", id));
}

/**
 * Rows whose fate we do not know yet. The retry job re-sends them with their original key. It waits as long again as the
 * row was old at the last try, so the waits double: 40 s, 40 s, 80 s, 160 s ... up to 30 minutes. There is no last try,
 * because an opt-out must get through. Our own tenant first: a tester's key that hangs must not hold up a real customer.
 */
export function unknownWrites(ctx: Ctx): OutboxRow[] {
  const due = (r: { created_at: string; updated_at: string }) => {
    const last = Date.parse(r.updated_at);
    return ctx.now().getTime() - last >= Math.min(30 * 60_000, Math.max(40_000, last - Date.parse(r.created_at)));
  };
  return ctx.db
    .all<OutboxRow & { created_at: string; updated_at: string }>(
      `SELECT o.* FROM outbox o JOIN tenants t ON t.id = o.tenant_id WHERE o.status IN ('unknown', 'pending')
       ORDER BY t.is_own DESC, o.action = 'opt_out' DESC, o.id`,
    )
    .filter(due);
}
