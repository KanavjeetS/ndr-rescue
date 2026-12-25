// The address step: put the pieces together, ask for what is missing, check the pincode, read the whole back.
import type { Ctx } from '../app.ts';
import type { AddressPart, Pending, Understanding, Visit } from '../types.ts';
import { OLD_ADDRESS } from '../nlu/addressWords.ts';
import { checkDate, resolveDay } from '../nlu/dates.ts';
import { goesElsewhere } from '../nlu/rules.ts';
import { TmsUnavailable } from '../tms/client.ts';
import { RateBudgetError } from '../tms/rateLimiter.ts';
import { readBeside, visitIn } from './engine.ts';
import { answerTo } from './smallTalk.ts';
import { addEvent } from './store.ts';
import { openerKind } from './templates.ts';
import { handoff, say, type Turn } from './turn.ts';

/** true = served, false = not served, null = the TMS did not answer (we check again before writing). */
export async function pincodeOk(ctx: Ctx, convId: string, tenantId: string, pincode: string): Promise<boolean | null> {
  const key = tenantId + ':' + pincode;
  const hit = ctx.pincodeCache.get(key);
  if (hit && ctx.now().getTime() - hit.at < 10 * 60_000) return hit.ok;
  // One chat trying pincode after pincode must not use up the calls that other customers' bookings need.
  if (!ctx.pincodeChecks.allowed(convId)) return null;
  ctx.pincodeChecks.hit(convId);
  try {
    const ok = await ctx.tmsFor(tenantId).isPincodeServiceable(pincode);
    ctx.pincodeCache.set(key, { ok, at: ctx.now().getTime() });
    return ok;
  } catch (err) {
    if (err instanceof TmsUnavailable || err instanceof RateBudgetError) return null;
    throw err;
  }
}

export async function address(t: Turn, u: Understanding): Promise<void> {
  const { conv, ship, ctx } = t;
  if (!t.brand.allowed_actions.includes('address')) return handoff(t, 'action_not_allowed');
  conv.unclear_count = 0;
  // `instead`: "that was no address". What we had put together goes.
  const had = conv.pending?.action === 'address' && !u.instead ? conv.pending : undefined;
  // "Send it to my office instead", "that was my old address", said of the one we read back: none of it is of use.
  const text = t.text ?? '';
  const another = conv.state === 'AWAITING_CONFIRM' && Boolean(u.address?.moved) && (goesElsewhere(text) || OLD_ADDRESS.test(text));
  const prev: Extract<Pending, { action: 'address' }> = had && !another ? had : { action: 'address', also: had?.also };
  // The time we were about to book is not lost. We come back to it once the address is saved, or dropped.
  const visit: Visit | undefined = conv.pending?.action === 'reattempt' && conv.pending.date ? { date: conv.pending.date, slot: conv.pending.slot, waits: true } : prev.also;
  const a = u.address ?? {};
  // Once the customer has called a part wrong, the value on the order is never used for it again.
  const wrong = new Set(prev.wrong);
  if (a.wrong) wrong.add(a.wrong);
  if (a.noLandmark) wrong.add('landmark');
  if (a.moved) for (const part of ['line1', 'landmark', 'pincode'] as const) wrong.add(part);
  const next: Extract<Pending, { action: 'address' }> = {
    action: 'address',
    line1: a.line1 ?? (a.wrong === 'line1' ? undefined : prev.line1),
    landmark: a.landmark ?? (a.wrong === 'landmark' || a.noLandmark ? undefined : prev.landmark),
    pincode: a.pincode ?? (a.wrong === 'pincode' ? undefined : prev.pincode),
    pinChecked: a.pincode ? false : prev.pinChecked,
    wrong: [...wrong],
    noLandmark: a.noLandmark ?? (a.landmark ? undefined : prev.noLandmark),
    also: u.day || u.slot || u.anySlot ? visitIn(t, u, visit) : visit,
    lone: a.landmark ? a.lone : prev.lone,
    oldLine: a.line1 || a.moved ? undefined : a.wrong === 'line1' ? prev.line1 : prev.oldLine,
  };
  conv.pending = next;
  conv.state = 'COLLECTING';
  t.gotPiece = Boolean(a.line1 && a.line1 !== prev.line1);

  // A malformed pincode is rejected in the turn it arrives. Whatever else was given is kept.
  if (a.pincodeCandidate && !a.pincode) {
    next.pincode = undefined;
    next.awaiting = 'pincode';
    next.wrong = [...wrong.add('pincode')];
    addEvent(ctx, conv, 'pincode_rejected', { reason: 'format' });
    return say(t, 'pincode_invalid', { pin: a.pincodeCandidate });
  }
  const nothing = !next.line1 && !next.landmark && !next.pincode;
  // "We moved", "send it to my office": nothing on the order is of use, so ask for all of it at once.
  if (a.moved && nothing) next.awaiting = 'line1';
  if (nothing && (a.moved || !wrong.size)) {
    // "Only after Sunday, and at my sister's": the day is too far, wherever it goes. They should know before they type an address.
    if (u.day && checkDate(resolveDay(u.day, ctx.now()), undefined, ctx.now()) === 'too_far') t.lead = [t.lead, answerTo(t, 'limits')].filter(Boolean).join(' ');
    return say(t, 'ask_address', { there: a.moved && goesElsewhere(t.text ?? '') ? 'yes' : '' });
  }

  // The courier's remark may name the wrong part too; that part must come from the customer.
  const kind = openerKind(ship.reason_code, ship.courier_remark);
  if (kind === 'addr_house') wrong.add('line1');
  if (kind === 'addr_pincode') wrong.add('pincode');
  if (a.rest && kind !== 'addr_landmark') next.noLandmark = true;
  const onOrder = (part: AddressPart) => (wrong.has(part) ? undefined : ship[part] || undefined);
  const line1 = next.line1 ?? onOrder('line1');
  const landmark = next.landmark ?? onOrder('landmark');
  const pincode = next.pincode ?? onOrder('pincode');
  if (!line1 || !(landmark || next.noLandmark) || !pincode) {
    // "The pincode is wrong" is followed by a question about the pincode, whatever else is missing.
    const has = { line1, landmark: landmark || next.noLandmark, pincode };
    next.awaiting = a.wrong && !has[a.wrong] ? a.wrong : !line1 ? 'line1' : !has.landmark ? 'landmark' : 'pincode';
    return say(t, `ask_${next.awaiting}`, { got: a.line1 || a.landmark || a.pincode ? 'yes' : '' });
  }

  // Check the pincode with the TMS before echoing, so a bad one never reaches the write.
  if (!next.pinChecked) {
    const ok = await pincodeOk(ctx, conv.id, ship.tenant_id, pincode);
    if (ok === false) {
      next.pincode = undefined;
      next.awaiting = 'pincode';
      next.wrong = [...wrong.add('pincode')];
      addEvent(ctx, conv, 'pincode_rejected', { reason: 'not_serviceable' });
      return say(t, 'pincode_unserviceable', { pin: pincode });
    }
    addEvent(ctx, conv, 'pincode_checked', { result: ok === null ? 'no_answer' : 'served' });
    next.pinChecked = ok === true;
  }
  conv.pending = { action: 'address', line1, landmark, pincode, pinChecked: next.pinChecked, wrong: next.wrong, noLandmark: next.noLandmark, lone: next.lone, also: next.also };
  conv.state = 'AWAITING_CONFIRM';
  say(t, 'confirm_address', { line1, landmark, pincode, ...readBeside(t, next.also) });
}
