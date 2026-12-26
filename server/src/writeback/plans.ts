// What is planned for a parcel, as far as we know: the runs and returns we wrote, and those of others that a look at the TMS has shown us.
// The desk sees them before it adds one, and a write of the desk that had to wait is checked against them before it goes out.
import type { Ctx } from '../app.ts';
import type { Shipment } from '../types.ts';
import { istToday } from '../nlu/dates.ts';
import type { Plan } from './outbox.ts';

export const SAME_PARCEL = 'shipment_id IN (SELECT id FROM shipments WHERE tenant_id = ? AND awb = ?)';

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
  // Runs made by hand in the TMS. A return ends these too: ours, or one that a later look has shown us.
  const returned = ctx.db.get<{ at: string | null }>(
    `SELECT MAX(updated_at) AS at FROM outbox WHERE action = 'rto' AND status = 'applied' AND ${SAME_PARCEL}`,
    s.tenant_id,
    s.awb,
  )?.at;
  const seen = plansSeen(ctx, s);
  const since = seen.map((x) => x.recorded !== 'reattempt').lastIndexOf(true) + 1;
  for (const { date, slot, at } of seen.slice(since).reverse())
    if (date && slot && !(returned && at <= returned) && !ours.some((x) => x.date === date && x.slot === slot))
      ours.unshift({ date, slot, sure: true, newest: false });
  return ours.filter((x) => x.date >= istToday(ctx.now()));
}

/** A plan the TMS shows and we did not make. A run without a day is nothing the desk could be shown. */
export function unknownToUs(ctx: Ctx, s: Shipment, plan: Plan): boolean {
  if (plan.recorded === 'reattempt')
    return Boolean(plan.date && plan.slot) && !bookingsOf(ctx, s).some((x) => x.date === plan.date && x.slot === plan.slot);
  // An old return of ours says nothing about this one, if we have booked a run since.
  const last = ctx.db.get<{ action: string }>(
    `SELECT action FROM outbox WHERE action IN ('reattempt', 'rto') AND status IN ('applied', 'unknown') AND ${SAME_PARCEL} ORDER BY id DESC LIMIT 1`,
    s.tenant_id,
    s.awb,
  );
  return !(plan.recorded === 'rto' && last?.action === 'rto');
}

/** The plans of others that a look at the TMS has shown us, oldest first. */
const plansSeen = (ctx: Ctx, s: Shipment): Array<Plan & { at: string }> =>
  ctx.db
    .all<{ data: string; created_at: string }>(
      `SELECT data, created_at FROM events WHERE conversation_id IN (SELECT id FROM conversations WHERE ${SAME_PARCEL}) AND type = 'tms_write_blocked'
         AND json_extract(data, '$.reason') = 'tms_holds_another_plan' ORDER BY id`,
      s.tenant_id,
      s.awb,
    )
    .map((e) => ({ ...(JSON.parse(e.data) as Plan), at: e.created_at }));

/** Has this plan come into the TMS after the desk decided? Then a write of theirs that is still waiting must not go out on its own. */
export function newSince(ctx: Ctx, s: Shipment, plan: Plan | undefined, decidedAt: string): boolean {
  if (!plan || !unknownToUs(ctx, s, plan)) return false;
  const last = plansSeen(ctx, s)
    .filter((x) => x.at <= decidedAt)
    .at(-1);
  return !(last && last.recorded === plan.recorded && last.date === plan.date && last.slot === plan.slot);
}
