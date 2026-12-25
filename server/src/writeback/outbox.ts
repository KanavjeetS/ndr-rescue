// The single path for every TMS write, used by the agent, by ops actions and by the retry job.
//
// The TMS keeps one booking per idempotency key, and every new key adds another run for the courier. So:
//   - the agent writes at most one booking OR return per NDR. A different one, from any chat, goes to the desk.
//     A corrected address and a switch to online payment add no run, so each may stand beside one booking, once.
//   - the desk may replace an outcome. The replaced row is closed, so a late retry cannot bring it back.
//   - writes for one shipment run one after the other.
//
// Sequence for one write:
//   1. Build the idempotency key from tenant + NDR + action + payload (+ revision, see crypto.ts).
//   2. Save an outbox row with that key BEFORE sending. If the process dies mid-flight,
//      the row is still there and the retry job resumes it with the same key.
//   3. Send. The client retries 5xx, timeouts and 429 with the same key.
//   4. If we still have no answer, read the shipment back and check whether the write landed.
//   5. Record the result on the timeline.
import { withLock, type Ctx } from '../app.ts';
import type { Action, Conversation, Shipment, Slot } from '../types.ts';
import { canonicalJson, idempotencyKey } from '../crypto.ts';
import { addEvent, isOptedOut } from '../agent/store.ts';
import { TmsUnavailable, type TmsResponse } from '../tms/client.ts';
import { RateBudgetError } from '../tms/rateLimiter.ts';
import { log } from '../log.ts';

export type WritePayload =
  | { action: 'reattempt'; date: string; slot: Slot; callFirst?: boolean }
  | { action: 'address'; line1: string; landmark: string; city: string; pincode: string }
  | { action: 'prepaid' }
  | { action: 'rto'; reason: string }
  | { action: 'opt_out' };

export type WriteResult = {
  /**
   * conflict = another outcome is already recorded for this NDR, so nothing was sent.
   * opted_out = the customer said STOP before this write went out, so nothing was sent.
   */
  status: 'applied' | 'rejected' | 'unknown' | 'conflict' | 'opted_out';
  httpStatus?: number;
  /** Error code from the TMS on a rejection, e.g. "NOT_SERVICEABLE". */
  error?: string;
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
  if (p.action === 'reattempt') return { date: p.date, slot: p.slot, ...(p.callFirst ? { call_first: true } : {}) };
  if (p.action === 'address') return { fields: ['line1', 'landmark', 'city', 'pincode'] };
  if (p.action === 'rto') return { reason: p.reason };
  return {};
}

async function send(ctx: Ctx, s: Shipment, p: WritePayload, key: string, traceId: string): Promise<TmsResponse> {
  const tms = ctx.tmsFor(s.tenant_id);
  switch (p.action) {
    case 'reattempt':
      return tms.reattempt(s.awb, { date: p.date, slot: p.slot, note: p.callFirst ? 'Customer confirmed on chat. Asks for a call before arrival.' : 'Customer confirmed on chat' }, key, traceId);
    case 'address':
      return tms.updateAddress(s.awb, { line1: p.line1, landmark: p.landmark, city: p.city, pincode: p.pincode }, key, traceId);
    case 'prepaid':
      return tms.setPrepaid(s.awb, key, traceId);
    case 'rto':
      return tms.requestRto(s.awb, { reason: p.reason }, key, traceId);
    case 'opt_out':
      return tms.optOut(s.awb, key, traceId);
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

/** How many re-attempts the TMS holds for this shipment. The courier makes a run for each of them. */
export function bookingsIn(json: any): number {
  return Array.isArray(json?.timeline) ? json.timeline.filter((e: any) => e?.event === 'REATTEMPT_SCHEDULED').length : 0;
}

async function readBack(ctx: Ctx, s: Shipment, p: WritePayload): Promise<boolean> {
  try {
    const r = await ctx.tmsFor(s.tenant_id).call('GET', `/v1/shipments/${encodeURIComponent(s.awb)}`, { deadlineMs: 6000 });
    return r.status === 200 && shipmentShows(r.json, p);
  } catch {
    return false;
  }
}

type WriteRef = Pick<Conversation, 'id' | 'shipment_id' | 'tenant_id' | 'trace_id' | 'source'>;
type PriorRow = { id: number; action: Action; payload: string; idem_key: string; status: string };

export function writeOutcome(
  ctx: Ctx,
  conv: WriteRef,
  s: Shipment,
  p: WritePayload,
  /** 'agent', 'retry' or 'ops:<name>'. Only the desk may replace an outcome that is already recorded. */
  actor = 'agent',
): Promise<WriteResult> {
  return withLock(ctx, 'ship:' + s.id, () => writeAlone(ctx, conv, s, p, actor));
}

async function writeAlone(
  ctx: Ctx,
  conv: WriteRef,
  s: Shipment,
  p: WritePayload,
  actor: string,
): Promise<WriteResult> {
  const now = ctx.now().toISOString();
  const prior = ctx.db.all<PriorRow>('SELECT id, action, payload, idem_key, status FROM outbox WHERE shipment_id = ? ORDER BY id', s.id);
  const same = (r: PriorRow) => r.action === p.action && canonicalJson(identity(JSON.parse(r.payload))) === canonicalJson(identity(p));
  // A cancelled write may have landed too, so it counts: the agent adds nothing to it, and the desk reuses its key.
  const live = prior.filter((r) => ['applied', 'pending', 'unknown', 'cancelled'].includes(r.status));
  /** What the TMS holds, or may hold, for this kind of outcome right now. */
  const current = live.filter((r) => GROUP[r.action] === GROUP[p.action]).at(-1);
  const repeat = current && same(current) ? current : undefined;

  // Same write already applied (a repeated "yes", a second conversation, an ops double-click): nothing to send.
  if (repeat?.status === 'applied') {
    ctx.stats.duplicatesPrevented++;
    addEvent(ctx, conv, 'tms_write_skipped_duplicate', { action: p.action, idem_key: repeat.idem_key });
    return { status: 'applied', outboxId: repeat.id };
  }
  // STOP beats every write that has not gone out yet, from the agent, the retry job or the desk.
  if (p.action !== 'opt_out' && isOptedOut(ctx, s, conv.source)) {
    if (repeat) closeRow(ctx, repeat.id, 'cancelled');
    addEvent(ctx, conv, 'tms_write_blocked', { action: p.action, reason: 'customer_opted_out' });
    return { status: 'opted_out', outboxId: repeat?.id ?? 0 };
  }
  let replaced: PriorRow | undefined;
  if (!repeat && p.action !== 'opt_out') {
    const recorded = live.filter((r) => r.action !== 'opt_out' && rulesOut(r.action, p.action)).at(-1);
    if (recorded && !actor.startsWith('ops:')) {
      ctx.stats.duplicatesPrevented++;
      addEvent(ctx, conv, 'tms_write_blocked', { action: p.action, reason: 'outcome_already_recorded', recorded: recorded.action });
      return { status: 'conflict', outboxId: recorded.id };
    }
    if (current && current.status !== 'applied') replaced = current;
  }

  const key = repeat?.idem_key ?? idempotencyKey(s.tenant_id, s.ndr_id, p.action, identity(p), prior.filter(same).length);
  const outboxId =
    repeat?.id ??
    ctx.db.run(
      `INSERT INTO outbox (conversation_id, shipment_id, tenant_id, action, payload, idem_key, status, actor, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      conv.id, s.id, s.tenant_id, p.action, JSON.stringify(p), key, actor, now, now,
    ).lastInsertRowid;
  addEvent(ctx, conv, 'tms_write_requested', { action: p.action, idem_key: key, actor, ...safeSummary(p) });

  let result: WriteResult;
  try {
    const r = await send(ctx, s, p, key, conv.trace_id);
    if (r.status >= 200 && r.status < 300) {
      result = { status: 'applied', httpStatus: r.status, outboxId };
    } else if (r.status === 409) {
      // "Conflict" on a retried key usually means "already done". Trust the shipment, not the status code.
      const landed = await readBack(ctx, s, p);
      if (landed) ctx.stats.verifiedByReadBack++;
      result = { status: landed ? 'applied' : 'rejected', httpStatus: 409, error: errorCode(r.json), outboxId };
    } else {
      result = { status: 'rejected', httpStatus: r.status, error: errorCode(r.json), outboxId };
    }
  } catch (err) {
    if (!(err instanceof TmsUnavailable) && !(err instanceof RateBudgetError)) throw err;
    // No answer after all retries. The write may or may not have landed: look.
    const landed = await readBack(ctx, s, p);
    if (landed) ctx.stats.verifiedByReadBack++;
    result = { status: landed ? 'applied' : 'unknown', error: err.message, outboxId };
  }

  ctx.db.run(
    'UPDATE outbox SET status = ?, attempts = attempts + 1, http_status = ?, last_error = ?, updated_at = ? WHERE id = ?',
    result.status, result.httpStatus ?? null, result.error ?? null, ctx.now().toISOString(), outboxId,
  );
  addEvent(ctx, conv, 'tms_write_result', { action: p.action, status: result.status, http_status: result.httpStatus ?? null, error: result.error ?? null, idem_key: key });
  // The desk has replaced a write whose result we never learned: close it, or the retry job would re-send it. Only now,
  // because it may be what the TMS holds: if the replacement is refused, asking for the old one again must reuse its key.
  if (replaced && result.status !== 'rejected') closeRow(ctx, replaced.id, 'superseded');
  if (result.status !== 'applied') log('warn', 'tms write not applied', { action: p.action, status: result.status, http: result.httpStatus, error: result.error });
  return result;
}

/** superseded = the desk replaced it. cancelled = the customer said no or STOP before we knew that it landed. */
function closeRow(ctx: Ctx, id: number, status: 'superseded' | 'cancelled'): void {
  ctx.db.run('UPDATE outbox SET status = ?, updated_at = ? WHERE id = ?', status, ctx.now().toISOString(), id);
}

/**
 * The customer takes back a yes whose write is still unanswered. It is not re-sent. It may have landed all the same,
 * so the caller hands the chat to a person instead of claiming that nothing changed.
 */
export function cancelUnanswered(ctx: Ctx, conv: WriteRef): boolean {
  const rows = ctx.db.all<{ id: number; action: Action }>(
    "SELECT id, action FROM outbox WHERE shipment_id = ? AND action != 'opt_out' AND status IN ('pending', 'unknown')", conv.shipment_id);
  for (const r of rows) {
    closeRow(ctx, r.id, 'cancelled');
    addEvent(ctx, conv, 'tms_write_cancelled', { action: r.action });
  }
  return rows.length > 0;
}

/** The TMS answers {error: {code, message}}. Only the code is kept: a message could quote the address back. */
function errorCode(json: any): string {
  return String(json?.error?.code ?? 'UNKNOWN_ERROR').slice(0, 40);
}

export type OutboxRow = { tenant_id: string; id: number; conversation_id: string | null; shipment_id: number; action: Action; payload: string; status: string; attempts: number };

export function stillUnanswered(ctx: Ctx, id: number): boolean {
  return Boolean(ctx.db.get("SELECT 1 AS x FROM outbox WHERE id = ? AND status IN ('unknown', 'pending')", id));
}

/**
 * Rows whose fate we do not know yet. The retry job re-sends them with their original key, waiting twice as long
 * each time: 20 s, 40 s, 80 s ... up to 30 minutes. There is no last try, because an opt-out must get through.
 */
export function unknownWrites(ctx: Ctx, limit = 20): OutboxRow[] {
  const age = (r: { updated_at: string }) => ctx.now().getTime() - Date.parse(r.updated_at);
  return ctx.db
    .all<OutboxRow & { updated_at: string }>("SELECT * FROM outbox WHERE status IN ('unknown', 'pending') ORDER BY action = 'opt_out' DESC, id")
    .filter((r) => age(r) >= Math.min(30 * 60_000, 20_000 * 2 ** r.attempts))
    .slice(0, limit);
}
