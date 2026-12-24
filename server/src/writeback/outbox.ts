// The single path for every TMS write, used by the agent, by ops actions and by the retry job.
//
// Sequence for one write:
//   1. Build the idempotency key from tenant + NDR + action + payload.
//   2. Save an outbox row with that key BEFORE sending. If the process dies mid-flight,
//      the row is still there and the retry job resumes it with the same key.
//   3. Send. The client retries 5xx, timeouts and 429 with the same key.
//   4. If we still have no answer, read the shipment back and check whether the write landed.
//   5. Record the result on the timeline.
import type { Ctx } from '../app.ts';
import type { Action, Conversation, Shipment, Slot } from '../types.ts';
import { idempotencyKey } from '../crypto.ts';
import { addEvent } from '../agent/store.ts';
import { TmsUnavailable, type TmsResponse } from '../tms/client.ts';
import { RateBudgetError } from '../tms/rateLimiter.ts';
import { log } from '../log.ts';

export type WritePayload =
  | { action: 'reattempt'; date: string; slot: Slot }
  | { action: 'address'; line1: string; landmark: string; city: string; pincode: string }
  | { action: 'prepaid' }
  | { action: 'rto'; reason: string }
  | { action: 'opt_out' };

export type WriteResult = {
  status: 'applied' | 'rejected' | 'unknown';
  httpStatus?: number;
  /** Error code from the TMS on a rejection, e.g. "pincode_not_serviceable". */
  error?: string;
  outboxId: number;
};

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
  if (p.action === 'reattempt') return { date: p.date, slot: p.slot };
  if (p.action === 'address') return { fields: ['line1', 'landmark', 'city', 'pincode'] };
  if (p.action === 'rto') return { reason: p.reason };
  return {};
}

async function send(ctx: Ctx, s: Shipment, p: WritePayload, key: string, traceId: string): Promise<TmsResponse> {
  const tms = ctx.tmsFor(s.tenant_id);
  switch (p.action) {
    case 'reattempt':
      return tms.reattempt(s.awb, { date: p.date, slot: p.slot, note: 'Customer confirmed on chat' }, key, traceId);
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

/**
 * Does the shipment, as the TMS reports it now, already show this write?
 * The sandbox docs give no response schema, so this checks the fields the write would set
 * wherever they appear in the JSON.
 */
export function shipmentShows(json: any, p: WritePayload): boolean {
  if (!json || typeof json !== 'object') return false;
  const flat = JSON.stringify(json).toLowerCase();
  switch (p.action) {
    case 'reattempt': {
      const r = json.reattempt ?? json.next_attempt ?? json.reattempt_slot;
      if (r && typeof r === 'object') return r.date === p.date && r.slot === p.slot;
      return flat.includes(p.date) && flat.includes(`"${p.slot}"`) && flat.includes('reattempt');
    }
    case 'address': {
      const a = json.address;
      if (a && typeof a === 'object') return String(a.pincode) === p.pincode && String(a.line1 ?? '').toLowerCase() === p.line1.toLowerCase();
      return flat.includes(p.pincode) && flat.includes(p.line1.toLowerCase());
    }
    case 'prepaid':
      return String(json.payment_mode ?? '').toLowerCase() === 'prepaid' || /payment_mode[^,}]*prepaid/.test(flat);
    case 'rto':
      return Boolean(json.rto) || /rto/.test(String(json.status ?? '').toLowerCase());
    case 'opt_out':
      return json.opted_out === true || json.opt_out === true || /"opted?_out":true/.test(flat);
  }
}

async function readBack(ctx: Ctx, s: Shipment, p: WritePayload): Promise<boolean> {
  try {
    const r = await ctx.tmsFor(s.tenant_id).call('GET', `/v1/shipments/${encodeURIComponent(s.awb)}`, { deadlineMs: 6000 });
    return r.status === 200 && shipmentShows(r.json, p);
  } catch {
    return false;
  }
}

export async function writeOutcome(
  ctx: Ctx,
  conv: Pick<Conversation, 'id' | 'shipment_id' | 'tenant_id' | 'trace_id'>,
  s: Shipment,
  p: WritePayload,
  actor = 'agent',
): Promise<WriteResult> {
  const key = idempotencyKey(s.tenant_id, s.ndr_id, p.action, identity(p));
  const now = ctx.now().toISOString();

  // Same write already applied (a repeated "yes", a second conversation, an ops double-click): nothing to send.
  const prior = ctx.db.get<{ id: number; status: string }>('SELECT id, status FROM outbox WHERE idem_key = ?', key);
  if (prior?.status === 'applied') {
    ctx.stats.duplicatesPrevented++;
    addEvent(ctx, conv, 'tms_write_skipped_duplicate', { action: p.action, idem_key: key });
    return { status: 'applied', outboxId: prior.id };
  }
  const outboxId =
    prior?.id ??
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
  if (result.status !== 'applied') log('warn', 'tms write not applied', { action: p.action, status: result.status, http: result.httpStatus, error: result.error });
  return result;
}

function errorCode(json: any): string {
  if (!json || typeof json !== 'object') return 'unknown_error';
  return String(json.error ?? json.code ?? json.message ?? 'unknown_error').slice(0, 80);
}

export type OutboxRow = { id: number; conversation_id: string | null; shipment_id: number; action: Action; payload: string; status: string; attempts: number };

/** Rows whose fate we do not know yet. The retry job re-sends them with their original key. */
export function unknownWrites(ctx: Ctx, limit = 20): OutboxRow[] {
  return ctx.db.all<OutboxRow>("SELECT * FROM outbox WHERE status IN ('unknown', 'pending') AND attempts < 12 AND updated_at < ? ORDER BY id LIMIT ?",
    new Date(ctx.now().getTime() - 20_000).toISOString(), limit);
}
