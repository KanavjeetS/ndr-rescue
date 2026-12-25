// A second look at our own writes. "The TMS answered 200" is what it said; this asks what it holds.
// It would catch the two things the client fears most: a booking that is not there, and one that is there twice. A second
// booking is a second courier run, whoever made it. The TMS cannot take one back, so also when the desk has rebooked on
// purpose the job is only done when somebody has phoned the courier. That is why it is flagged, once for each new write.
// Only for our own tenant: on a tester's key every call we make is one that their test cannot make.
import { withLock, type Ctx } from './app.ts';
import type { Action } from './types.ts';
import { ownTenantId } from './ingest.ts';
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
  const rows = own ? ctx.db.all<Row>(
    `SELECT id, conversation_id, shipment_id, action, payload, status FROM outbox o
     WHERE tenant_id = ? AND checked IS NULL AND status IN ('applied', 'cancelled') AND updated_at BETWEEN ? AND ?
       AND id = (SELECT MAX(id) FROM outbox WHERE shipment_id = o.shipment_id AND status NOT IN ('rejected', 'superseded')
         AND (action = o.action OR (action IN ('reattempt', 'rto') AND o.action IN ('reattempt', 'rto')))) LIMIT ?`, own, ago(60), ago(2), limit) : [];
  let differ = 0;
  for (const row of rows) {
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
    const bookings = bookingsIn(tms);
    const expected = 1;
    const why = shown !== (row.status === 'applied') ? 'write' : bookings > expected ? 'bookings' : null;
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
  return { checked: rows.length, differ };
}
