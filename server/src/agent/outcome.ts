// From the customer's yes to the TMS and back: the write, what we say about it, and what happens when the TMS says no or nothing.
// The write itself, with its key and its retries, is writeback/outbox.ts.
import { checkDate } from '../nlu/dates.ts';
import { writeOutcome, type WritePayload } from '../writeback/outbox.ts';
import { courierNotes, forTheCourier, gaveAnotherNumber, hourWords, saysPaid } from './courier.ts';
import { inCity } from '../nlu/addressWords.ts';
import { newCity, pincodeOk } from './addressStep.ts';
import { ask } from './engine.ts';
import { daysFor, proposeReattempt, reschedule } from './visit.ts';
import { proposePrepaid, stillToSwitch } from './payment.ts';
import { besideTheYes } from './smallTalk.ts';
import { closeOptedOut } from './stop.ts';
import { addEvent, recordOptOut } from './store.ts';
import { noteWords } from './answers.ts';
import { dateLabel, slotLabel } from './labels.ts';
import { render } from './templates.ts';
import { cashDue, handoffSilent, say, seeTakeover, send, type Turn } from './turn.ts';

export async function execute(t: Turn): Promise<void> {
  const { conv, ship, ctx } = t;
  const p = conv.pending!;
  let payload: WritePayload;

  if (p.action === 'reattempt') {
    if (!p.date || !p.slot) return ask(t);
    // The yes may arrive hours after the echo. Check the date again before booking.
    if (checkDate(p.date, p.slot, ctx.now())) return proposeReattempt(t, p.date, p.slot);
    payload = { action: 'reattempt', date: p.date, slot: p.slot, ...forTheCourier(ctx, conv, p.slot) };
  } else if (p.action === 'address') {
    if (!p.line1 || !p.pincode) return ask(t);
    if (!p.pinChecked && (await pincodeOk(ctx, conv.id, ship.tenant_id, p.pincode)) === false) {
      conv.pending = { ...p, pincode: undefined, awaiting: 'pincode' };
      conv.state = 'COLLECTING';
      addEvent(ctx, conv, 'pincode_rejected', { reason: 'not_serviceable' });
      return say(t, 'pincode_unserviceable', { pin: p.pincode });
    }
    payload = { action: 'address', line1: p.line1, landmark: p.landmark ?? '', city: newCity(ship, p.pincode)?.en ?? ship.city, pincode: p.pincode };
  } else if (p.action === 'prepaid') {
    payload = { action: 'prepaid' };
  } else {
    payload = { action: 'rto', reason: p.notOrdered || /not ordered/i.test(ship.courier_remark) ? 'customer_says_not_ordered' : 'customer_refused' };
  }

  addEvent(ctx, conv, 'customer_confirmed', { action: p.action });
  const r = await writeOutcome(ctx, conv, ship, payload);
  seeTakeover(t);

  if (r.status === 'applied') {
    await settle(t, payload);
    if (r.extraRuns) conv.flag = 'tms_differs';
    return;
  }

  if (r.status === 'opted_out') return closeOptedOut(t);

  if (r.status === 'conflict') {
    // Another chat or the desk has already recorded an outcome for this NDR, here or in the TMS. A second one could send two couriers.
    conv.pending = null;
    conv.state = 'WITH_OPS';
    addEvent(ctx, conv, 'handoff_to_ops', { reason: 'outcome_already_recorded' });
    return say(t, 'already_resolved');
  }

  if (r.status === 'rejected') return refused(t, payload, r.error);

  // Unknown: the TMS never answered and the read-back does not show the write. Tell the truth,
  // keep the pending outcome, and let the retry job finish it with the same idempotency key.
  conv.state = 'WITH_OPS';
  addEvent(ctx, conv, 'handoff_to_ops', { reason: 'write_unconfirmed' });
  say(t, 'write_pending');
}

/** The write is not in the TMS and will not get there: ask for what the TMS did not accept, or get a person. Also called by the retry job. */
export function refused(t: Turn, payload: WritePayload, error = ''): void {
  const { conv, ship, ctx } = t;
  if (error === 'OPTED_OUT') {
    // The customer opted out through another channel. Honour it here too, without another message.
    recordOptOut(ctx, ship, conv.source);
    conv.pending = null;
    conv.state = 'OPTED_OUT';
    addEvent(ctx, conv, 'opted_out', { source: 'tms' });
    return;
  }
  const reason = error === 'SLOT_PASSED' ? 'slot_passed_before_write' : 'write_rejected';
  if (t.quiet) return handoffSilent(ctx, conv, reason);
  if (payload.action === 'reattempt' && ['SUNDAY', 'BAD_DATE', 'BAD_SLOT'].includes(error)) {
    conv.pending = { action: 'reattempt', slot: payload.slot };
    conv.state = 'COLLECTING';
    return say(t, 'ask_day', daysFor(t, payload.slot));
  }
  if (payload.action === 'address' && error === 'NOT_SERVICEABLE') {
    const also = conv.pending?.action === 'address' ? conv.pending.also : undefined; // the day they named still stands
    conv.pending = { action: 'address', line1: payload.line1, landmark: payload.landmark, awaiting: 'pincode', also };
    conv.state = 'COLLECTING';
    return say(t, 'pincode_unserviceable', { pin: payload.pincode });
  }
  conv.state = 'WITH_OPS';
  addEvent(ctx, conv, 'handoff_to_ops', { reason });
  say(t, 'write_failed');
}

/** The write is in the TMS: tell the customer, then go on with the delivery time they named beside it. */
export async function settle(t: Turn, payload: WritePayload): Promise<void> {
  const p = t.conv.pending;
  const visit = (p?.action === 'address' || p?.action === 'prepaid') && p.action === payload.action ? p.also : undefined;
  // A time that was read back is confirmed, so it is never dropped here, also when a booking exists: the outbox knows whether
  // that is the same one, one that is still on its way, or another one for the desk to decide.
  const more = Boolean(visit?.read);
  // The city was read back and saved with its pincode where we know it. Of the others we know the region: the first digit. If that
  // changes and the city stays, one of the two is wrong. The customer said yes to the pincode, so it is saved as they said it, and a
  // person looks at the city before the next run.
  const moved = payload.action === 'address' && Boolean(t.ship.pincode) && !inCity(payload.pincode, payload.city, t.ship.pincode);
  const look = moved || t.conv.flag === 'pincode_region'; // also after the booking that the same yes covers
  finalize(t, payload, !visit && !stillToSwitch(t), more);
  if (moved) addEvent(t.ctx, t.conv, 'handoff_to_ops', { reason: 'pincode_other_region' });
  if (look && t.conv.flag !== 'complaint') t.conv.flag = 'pincode_region';
  if (t.quiet) return handoffSilent(t.ctx, t.conv, visit ? 'saved_but_time_not_booked' : 'saved_but_customer_not_told');
  // "Yes, and I will pay online": this one is saved, so now the switch is read back.
  if (!visit || !(more || mayStillBook(t))) return stillToSwitch(t) ? proposePrepaid(t) : undefined;
  t.conv.pending = { action: 'reattempt', date: visit.date, slot: visit.slot };
  // Read back together with the first outcome: that yes covers it. Named only with the yes: it gets a read-back of its own.
  if (visit.read) return execute(t);
  reschedule(t, { intent: 'reschedule', lang: null, source: 'rules' });
}

const savedToo = (t: Turn, first: 'address' | 'prepaid'): string => render(first === 'address' ? 'saved_address' : 'done_prepaid', t.conv.language);

/** For the retry job after a restart. The booking of a double yes is on its way, but the chat still holds the first outcome: so that
 *  one is in the TMS, and the customer has not heard about it. Not for a booking of the desk: that one says nothing about an address. */
export function resumeTurn(t: Turn, payload: WritePayload): Turn {
  const p = t.conv.pending;
  if (payload.action === 'reattempt' && (p?.action === 'address' || p?.action === 'prepaid') && p.also?.read) t.saved = savedToo(t, p.action);
  return t;
}

/** An address or a payment switch is saved and no run is planned yet: the agent may still book one. */
export function mayStillBook(t: Turn): boolean {
  if (!t.brand.allowed_actions.includes('reattempt')) return false;
  return !t.ctx.db.get(
    "SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action IN ('reattempt', 'rto') AND status IN ('applied', 'pending', 'unknown', 'cancelled')",
    t.ship.id,
  );
}

/** The write is in the TMS. Close the conversation and tell the customer. `invite`: they may still name a delivery time.
 *  `more`: the booking that the same yes covered comes next, so both go into one message. */
export function finalize(t: Turn, payload: WritePayload, invite = false, more = false): void {
  const { conv, ship, ctx } = t;
  const lang = conv.language;
  // Were they still agreeing something else with us? This ends that, so the desk has to see it. (Not if they had said yes: then
  // the write is saved already, or on its way.)
  const other = t.saved || conv.pending?.action === payload.action ? undefined : conv.pending?.action;
  const lost =
    other && !ctx.db.get("SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action = ? AND status IN ('pending', 'unknown')", ship.id, other);
  if (payload.action === 'address') {
    ctx.db.run(
      'UPDATE shipments SET line1 = ?, landmark = ?, city = ?, pincode = ? WHERE id = ?',
      payload.line1,
      payload.landmark,
      payload.city,
      payload.pincode,
      ship.id,
    );
  } else if (payload.action === 'prepaid') {
    ctx.db.run("UPDATE shipments SET payment_mode = 'PREPAID' WHERE id = ?", ship.id);
    ship.payment_mode = 'PREPAID'; // a delivery booked in the same turn must not ask for cash
  }
  conv.pending = null;
  // A note for the courier travels with a booking. Without one the desk gets it. A complaint stays with them until a person has read it.
  const notes = [
    payload.action === 'reattempt' && payload.hours ? hourWords(lang, payload.hours) : '',
    noteWords(
      lang,
      payload.action === 'reattempt'
        ? (payload.notes ?? [])
        : payload.action === 'rto' || more || conv.outcome === 'reattempt'
          ? []
          : courierNotes(ctx, conv),
    ),
  ]
    .filter(Boolean)
    .join(', ');
  // So does a change we passed on: "our team will reply here" stays true when something else is saved after it.
  if (!['complaint', 'wrote_again', 'paid'].includes(conv.flag)) conv.flag = notes && payload.action !== 'reattempt' ? 'note' : '';
  conv.state = 'RESOLVED';
  // A payment switch after the booking changes how they pay, and the chat still ended in a booking.
  if (conv.outcome !== 'reattempt' || payload.action === 'rto') {
    conv.outcome = payload.action;
    conv.resolved_at = ctx.now().toISOString();
  }
  conv.unclear_count = 0;
  addEvent(ctx, conv, 'resolved', { outcome: payload.action });
  // "I paid on your website already", and then a day: booked, and a person looks at the payment before the courier asks for cash.
  const saidPaid = payload.action === 'reattempt' && Boolean(cashDue(ship)) && saysPaid(ctx, conv);
  if (saidPaid && conv.flag !== 'complaint') conv.flag = 'paid';
  const answer = more ? '' : besideTheYes(t);
  if (payload.action === 'reattempt')
    say(t, 'done_reattempt', {
      date: dateLabel(lang, payload.date, ctx.now()),
      slot: slotLabel(lang, payload.slot),
      amount: stillToSwitch(t) ? undefined : cashDue(ship),
      also: t.saved ? 'yes' : '',
      notes,
      noCall: payload.notes?.includes('no_call') ? 'yes' : '',
      leave: payload.notes?.includes('receiver') ? 'yes' : '',
      paid: saidPaid ? 'yes' : '',
      other: gaveAnotherNumber(ctx, conv) ? 'yes' : '',
      more: answer,
    });
  else if (payload.action === 'address' || payload.action === 'prepaid') {
    if (more) t.saved = savedToo(t, payload.action);
    else
      send(
        t,
        `done_${payload.action}`,
        [
          render(`done_${payload.action}`, lang),
          notes && render('note_to_team', lang, { notes }),
          answer,
          invite && mayStillBook(t) ? render('offer_visit', lang) : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
  } else if (payload.action === 'rto') say(t, 'done_rto', { brand: ship.brand, more: answer });
  // The TMS refused the plan, the desk was told, and then an address came in: saving that one does not settle the plan.
  const refused =
    ['address', 'prepaid'].includes(payload.action) &&
    ctx.db.get(
      "SELECT 1 AS x FROM outbox WHERE conversation_id = ? AND action IN ('reattempt', 'rto') AND status = 'rejected' AND id > (SELECT IFNULL(MAX(id), 0) FROM outbox WHERE shipment_id = ? AND action IN ('reattempt', 'rto') AND status = 'applied')",
      conv.id,
      ship.id,
    );
  if (lost || refused) {
    if (conv.flag !== 'complaint') conv.flag = 'wrote_again';
    // An address they had begun to change is not saved with this. The desk has to know that; the customer has not written again.
    addEvent(ctx, conv, 'change_requested_after_resolution', { intent: other === 'address' ? 'address_open' : (other ?? 'reschedule') });
  }
}
