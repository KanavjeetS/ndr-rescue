// A second look at our own writes. "The TMS answered 200" is what it said; this asks what it holds.
// It would catch the two things the client fears most: a booking that is not there, and a courier run that is not ours.
// A second run that the desk booked on purpose is no surprise: they were warned before it, and the chat keeps showing both.
// Only for our own tenant: on a tester's key every call we make is one that their test cannot make.
import { withLock, type Ctx } from './app.ts';
import type { Action } from './types.ts';
import { kvGet, kvSet, ownTenantId } from './ingest.ts';
import { addEvent, getConversation, getShipment, saveConversation } from './agent/store.ts';
import { bookingsIn, shipmentShows, type WritePayload } from './writeback/outbox.ts';
import { TmsUnavailable } from './tms/client.ts';
import { RateBudgetError } from './tms/rateLimiter.ts';
import { log } from './log.ts';

type Row = { id: number; conversation_id: string; shipment_id: number; action: Action; payload: string; status: string };

/**
 * Each finished write is looked at once, two minutes after it. Not after an hour: by then the courier may have moved the
 * shipment on, and that is no mistake. A write the customer took back is looked at too, because it may have landed.
 */
export async function reconcileOnce(ctx: Ctx, limit = 5): Promise<{ checked: number; differ: number }> {
  const own = ownTenantId(ctx);
  const ago = (min: number) => new Date(ctx.now().getTime() - min * 60_000).toISOString();
  // Only the newest write of its kind: an older one may rightly have been replaced. A booking and a return are one kind, they
  // undo each other; an address stands beside them. One that was never in the TMS does not count.
  // One that cannot be read stays on the list. So we go on after the last one we asked for, and begin again at the end.
  const rows = own
    ? ctx.db.all<Row>(
        `SELECT id, conversation_id, shipment_id, action, payload, status FROM outbox o
     WHERE tenant_id = ? AND checked IS NULL AND status IN ('applied', 'cancelled') AND updated_at BETWEEN ? AND ?
       AND id = (SELECT MAX(id) FROM outbox WHERE shipment_id = o.shipment_id AND status NOT IN ('rejected', 'superseded')
         AND (action = o.action OR (action IN ('reattempt', 'rto') AND o.action IN ('reattempt', 'rto'))))
     ORDER BY id <= ?, id LIMIT ?`,
        own,
        ago(60),
        ago(2),
        Number(kvGet(ctx, 'reconcile_last') ?? 0),
        limit,
      )
    : [];
  let differ = 0;
  for (const row of rows) {
    kvSet(ctx, 'reconcile_last', String(row.id));
    const ship = getShipment(ctx, row.shipment_id)!;
    let tms: any;
    try {
      const r = await ctx.tmsFor(ship.tenant_id).getShipment(ship.awb, 'background');
      if (r.status !== 200) continue;
      tms = r.json;
    } catch (err) {
      if (err instanceof TmsUnavailable || err instanceof RateBudgetError) break; // next minute is soon enough
      throw err;
    }
    const shown = shipmentShows(tms, JSON.parse(row.payload) as WritePayload);
    // An address and a plan each have a row. The runs are counted once, with the newer of the two.
    const newest =
      ctx.db.get<{ id: number }>(
        "SELECT MAX(id) AS id FROM outbox WHERE shipment_id = ? AND status NOT IN ('rejected', 'superseded')",
        row.shipment_id,
      )!.id === row.id;
    const bookings = newest ? bookingsIn(tms, ctx.now()) : 0;
    const expected = Math.max(
      1,
      ctx.db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM outbox WHERE shipment_id = ? AND action = 'reattempt' AND status = 'applied'",
        row.shipment_id,
      )!.n,
    );
    // One run is never one too many: somebody may have booked it by phone while we only corrected the address. Too many runs
    // is looked at first, because the other answer ("record the right outcome") would make the desk add one more.
    const why = bookings > expected ? 'bookings' : shown !== (row.status === 'applied') ? 'write' : null;
    ctx.db.run('UPDATE outbox SET checked = ? WHERE id = ?', why ? 'differs' : 'ok', row.id);
    if (why) differ++;
    if (why) log('warn', 'the TMS differs from what we wrote', { action: row.action, why, bookings, expected });
    await withLock(ctx, 'conv:' + row.conversation_id, async () => {
      const conv = getConversation(ctx, row.conversation_id);
      if (!conv) return;
      addEvent(ctx, conv, 'tms_checked', { action: row.action, result: why ? 'differs' : 'ok', ...(why ? { why, bookings, expected } : {}) });
      if (why) conv.flag = 'tms_differs';
      saveConversation(ctx, conv);
    });
  }
  settle(ctx);
  return { checked: rows.length, differ };
}

/**
 * "The TMS differs" is over once a newer write of the same kind has been checked and is there: during a failure of the TMS the first look may
 * find nothing, and the retry lands later. The last write must have been checked too: one that still waits for its look may be the reason of
 * the alarm. Without this the desk would go on seeing an alarm about a parcel that is right.
 */
function settle(ctx: Ctx): void {
  const over = ctx.db.all<{ id: string }>(
    `SELECT c.id FROM conversations c WHERE c.flag = 'tms_differs'
       AND 'ok' = (SELECT checked FROM outbox WHERE shipment_id = c.shipment_id AND status NOT IN ('rejected', 'superseded') ORDER BY id DESC LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.shipment_id = c.shipment_id AND o.checked = 'differs'
         AND NOT EXISTS (SELECT 1 FROM outbox n WHERE n.shipment_id = o.shipment_id AND n.id > o.id AND n.checked = 'ok'
           AND (n.action = o.action OR (n.action IN ('reattempt', 'rto') AND o.action IN ('reattempt', 'rto')))))`,
  );
  for (const { id } of over) ctx.db.run("UPDATE conversations SET flag = '' WHERE id = ? AND flag = 'tms_differs'", id);
}
