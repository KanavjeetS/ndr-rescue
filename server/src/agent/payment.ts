// The switch from cash to online payment: when it is possible, and how it stands beside a booking or an address.
import type { Understanding, Visit } from '../types.ts';
import { isComplete } from '../nlu/confirm.ts';
import { ask } from './engine.ts';
import { readBeside, visitIn } from './visit.ts';
import { addEvent } from './store.ts';
import { render } from './templates.ts';
import { rupees } from './labels.ts';
import { say, type Turn } from './turn.ts';

/** The payment may still be switched: also after a booking or a new address, never on the way back to the brand. */
export function maySwitch(t: Turn): boolean {
  if (!t.brand.allowed_actions.includes('prepaid') || String(t.ship.payment_mode).toUpperCase() !== 'COD' || !(t.ship.cod_amount > 0)) return false;
  return !t.ctx.db.get(
    "SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action IN ('prepaid', 'rto') AND status IN ('applied', 'pending', 'unknown')",
    t.ship.id,
  );
}

/** "Yes, and I will pay online": they asked for it beside something else, and we have not read it back yet. */
export function stillToSwitch(t: Turn): boolean {
  const last = t.ctx.db.get<{ type: string }>(
    "SELECT type FROM events WHERE conversation_id = ? AND type IN ('online_payment_asked', 'online_payment_read_back') ORDER BY id DESC LIMIT 1",
    t.conv.id,
  );
  return last?.type === 'online_payment_asked' && maySwitch(t);
}

/** "No, I will pay cash", once we have switched the order to online payment. The API cannot switch it back, so a person has to. */
export function wantsCashAgain(t: Turn): boolean {
  const text = t.text ?? '';
  return (
    t.conv.state === 'RESOLVED' &&
    PAYS_CASH.test(text) &&
    !/[?？]\s*$/.test(text) &&
    Boolean(t.ctx.db.get("SELECT 1 AS x FROM outbox WHERE shipment_id = ? AND action = 'prepaid' AND status = 'applied'", t.ship.id))
  );
}
const PAYS_CASH =
  /\b(?:pay(?:ing)?|give|by|in|only|want|prefer)\b[^.?!]{0,12}\b(?:cash|cod)\b|\b(?:cash|cod)\b[^.?!]{0,12}\b(?:only|hi|du?ng[ai]|denge|dena|de du\w*|pay|dhaa?n|than|kudu\w*|kodu\w*|tharen|instead|please|better)\b|(?:नकद|नगद|कैश)[^।?!]{0,12}(?:ही|दूँग|दूंग|देंगे|देना)|(?:ரொக்க|கேஷ்|பணமா)\S*[^.?!]{0,12}(?:தான்|தர|கொடு|குடு)/iu;

/** What was open goes, and the timeline says so. */
export function dropOpen(t: Turn): void {
  if (isComplete(t.conv.pending)) addEvent(t.ctx, t.conv, 'read_back_dropped', { action: t.conv.pending!.action });
  t.conv.pending = null;
}

export function proposePrepaid(t: Turn, u?: Understanding): void {
  const { conv } = t;
  conv.unclear_count = 0;
  // An open address comes first: both are written, one after the other. "Forget it, send me the link" drops it.
  if (conv.pending?.action === 'address' && !u?.instead && maySwitch(t)) {
    if (!stillToSwitch(t)) addEvent(t.ctx, conv, 'online_payment_asked');
    if (u) conv.pending.also = visitIn(t, u, conv.pending.also);
    t.lead = render('lead_pay_next', conv.language);
    return ask(t, true);
  }
  // A time that was agreed or named stays beside it, and the same yes covers both.
  const open = conv.pending;
  const before: Visit | undefined =
    open?.action === 'prepaid'
      ? u?.instead
        ? undefined
        : open.also
      : open?.action === 'reattempt' && !u?.instead && (open.date || open.slot)
        ? { date: open.date, slot: open.slot }
        : undefined;
  if (!t.brand.allowed_actions.includes('prepaid') || String(t.ship.payment_mode).toUpperCase() !== 'COD' || !(t.ship.cod_amount > 0)) {
    const key = String(t.ship.payment_mode).toUpperCase() === 'PREPAID' ? 'prepaid_already' : 'prepaid_unavailable';
    // Half an address or a day they have named is not lost by a question about the payment.
    if (open && open.action !== 'prepaid' && !u?.instead) {
      t.lead = render(key, conv.language, { open: 'yes' });
      return ask(t, true);
    }
    t.conv.pending = null;
    t.conv.state = 'AWAITING_REPLY';
    return say(t, key);
  }
  const also = u ? visitIn(t, u, before) : before;
  if (open?.action === 'reattempt' && u?.instead) dropOpen(t);
  if (stillToSwitch(t)) addEvent(t.ctx, conv, 'online_payment_read_back');
  conv.pending = { action: 'prepaid', also };
  // Once something is saved the chat stays resolved: silence, a no or a hand-over must not undo that.
  if (conv.state !== 'RESOLVED') conv.state = 'AWAITING_CONFIRM';
  say(t, 'confirm_prepaid', { amount: rupees(t.ship.cod_amount), ...readBeside(t, also) });
}
