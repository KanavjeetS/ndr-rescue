// The address step: put the pieces together, ask for what is missing, check the pincode, read the whole back.
import type { Ctx } from '../app.ts';
import type { AddressPart, Lang, ParsedAddress, Pending, Shipment, Understanding, Visit } from '../types.ts';
import { parseAddress } from '../nlu/address.ts';
import { houseOf, NO_HOUSE_NUMBER, NO_PINCODE, PIN_WAS_WRONG, SWAPS_NUMBER } from '../nlu/addressFix.ts';
import { hasDoor, isBare, joinLines, otherStreet } from '../nlu/addressLine.ts';
import { cityNamed, cityOf, inCity, OLD_ADDRESS, REST_SAME, VILLAGE, type City } from '../nlu/addressWords.ts';
import { checkDate, resolveDay } from '../nlu/dates.ts';
import { goesElsewhere } from '../nlu/addressReply.ts';
import { THE_ORDERS_ADDRESS, WHICH_ADDRESS } from '../nlu/secondThoughts.ts';
import { TmsUnavailable } from '../tms/client.ts';
import { RateBudgetError } from '../tms/rateLimiter.ts';
import { readBeside, visitIn } from './visit.ts';
import { answerTo } from './smallTalk.ts';
import { addEvent } from './store.ts';
import { openerKind } from './openers.ts';
import { render } from './templates.ts';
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

/** The city of a new pincode, when it is not the one on the order. The read-back names it, and the yes covers it. */
export const newCity = (ship: Shipment, pincode: string): City | undefined =>
  pincode === ship.pincode || inCity(pincode, ship.city) ? undefined : cityOf(pincode);
export const inWords = (c: City | undefined, lang: Lang): string => (!c ? '' : lang === 'hi' ? c.hi : lang === 'ta' ? c.ta : c.en);

/** What the rules made of the message, and what it says besides. The house on the order must never stand in for one they have given. */
function pieces(said: ParsedAddress, text: string, prev: { line1?: string; oldLine?: string }): ParsedAddress {
  const a = { ...said };
  if (a.landmark && !a.line1 && !prev.line1) {
    const house = parseAddress(text).line1;
    if (house && (hasDoor(house) || VILLAGE.test(house)) && !a.landmark.includes(house)) a.line1 = house; // "வீட்டு நம்பர் 7, ரயில்வே ஸ்டேஷன் பக்கம்"
  }
  if (a.line1 && !hasDoor(a.line1)) {
    // "Sharma ji ka makan, Boring Road": without a number, whose house it is must not get lost.
    // "Ask anybody for Ramesh Yadav's house" is a direction, and the village stands in the line already.
    const whose = ASK_THE_WAY.test(text) ? undefined : houseOf(text);
    if (whose && !a.line1.includes(whose) && !prev.line1) a.line1 = `${whose}, ${a.line1}`;
    if (a.wrong === 'line1' && prev.line1 && hasDoor(prev.line1) && STREET.test(text)) a.line1 = otherStreet(prev.line1, a.line1);
    // "House of Ramesh Yadav", after "there is no house number": the village they gave before stays.
    else if (!a.wrong && prev.oldLine && !hasDoor(prev.oldLine) && !a.line1.includes(prev.oldLine)) a.line1 += `, ${prev.oldLine}`;
  }
  // "Lakshmi Nagar", and then "B-42, third floor": the area was the first half of the answer.
  else if (a.line1 && !a.wrong && !a.moved && prev.oldLine && !hasDoor(prev.oldLine) && !a.line1.toLowerCase().includes(prev.oldLine.toLowerCase()))
    a.line1 = joinLines(prev.oldLine, a.line1);
  return a;
}
const ASK_THE_WAY = /\b(?:pu+ch+h?|poo+ch+h?|ask)\b|पूछ|கேளு|கேட்டு/iu;
const STREET = /\b(?:street|road|area|gali|colony|theru|salai)\b|गली|सड़क|रोड|कॉलोनी|मोहल्ला|தெரு|ரோடு|சாலை|ஏரியா/iu;

export async function address(t: Turn, u: Understanding): Promise<void> {
  const { conv, ship, ctx } = t;
  if (!t.brand.allowed_actions.includes('address')) return handoff(t, 'action_not_allowed');
  conv.unclear_count = 0;
  // `instead`: "that was no address". What we had put together goes.
  const had = conv.pending?.action === 'address' && !u.instead ? conv.pending : undefined;
  // "Send it to my office instead", "that was my old address", said of the one we read back: none of it is of use.
  const text = t.text ?? '';
  const readBack = conv.state === 'AWAITING_CONFIRM' && t.asked === 'confirm_address';
  const another = conv.state === 'AWAITING_CONFIRM' && Boolean(u.address?.moved) && (goesElsewhere(text) || OLD_ADDRESS.test(text));
  const given = had && !another ? had : undefined;
  // After a "no" to the read-back: one piece, or a word of what is wrong, changes what we had read. A whole new address starts afresh.
  const old = given?.dropped;
  const said = u.address ?? {};
  const onePiece =
    old && !said.moved && !said.area && !(said.line1 && !isBare(said.line1)) && (said.wrong || said.line1 || said.landmark || said.pincode);
  const prev: Extract<Pending, { action: 'address' }> =
    old && onePiece ? { action: 'address', ...old } : given && !old ? given : { action: 'address', also: had?.also };
  if (old && onePiece && said.line1 && !said.wrong) said.line1 = joinLines(old.line1!, said.line1);
  // The time we were about to book is not lost. We come back to it once the address is saved, or dropped.
  const visit: Visit | undefined =
    conv.pending?.action === 'reattempt' && conv.pending.date ? { date: conv.pending.date, slot: conv.pending.slot, waits: true } : prev.also;
  const a = pieces(said, text, prev);
  // "House number is 45, not 54": the number is wrong, and the street on the order is right. Read back, it is theirs to correct.
  if (a.line1 && !prev.line1 && !a.moved && !a.pincode && isBare(a.line1) && SWAPS_NUMBER.test(text) && hasDoor(ship.line1 ?? '')) {
    a.line1 = joinLines(ship.line1!, a.line1);
    if (REST_SAME.test(text)) a.rest = true;
  }
  // Once the customer has called a part wrong, the value on the order is never used for it again.
  const wrong = new Set(prev.wrong);
  if (a.wrong) wrong.add(a.wrong);
  if (a.noLandmark) wrong.add('landmark');
  if (a.area) wrong.add('line1');
  if (a.moved) for (const part of ['line1', 'landmark', 'pincode'] as const) wrong.add(part);
  // "H no 45, Laxmi Nagar Delhi", on an order for Pune: its pincode is of no use either.
  const named = a.line1 && !a.pincode && !prev.pincode ? (cityNamed(text) ?? cityNamed(a.line1)) : undefined;
  if (named && !inCity(named.pins[0], ship.city)) wrong.add('pincode');
  const next: Extract<Pending, { action: 'address' }> = {
    action: 'address',
    line1: a.line1 ?? (a.wrong === 'line1' ? undefined : prev.line1),
    landmark: a.landmark ?? (a.wrong === 'landmark' || a.noLandmark ? undefined : prev.landmark),
    pincode: a.pincode ?? (a.wrong === 'pincode' ? undefined : prev.pincode),
    pinChecked: a.pincode ? false : prev.pinChecked,
    wrong: [...wrong],
    noLandmark: a.noLandmark ?? (a.landmark ? undefined : prev.noLandmark),
    also: u.day || u.slot || u.anySlot ? visitIn(t, u, visit) : visit,
    rest: (a.rest ?? (a.moved || a.wrong === 'line1' ? undefined : prev.rest)) || undefined,
    lone: a.landmark ? a.lone : prev.lone,
    oldLine: a.area ?? (a.line1 || a.moved ? undefined : a.wrong === 'line1' ? prev.line1 : prev.oldLine),
  };
  conv.pending = next;
  conv.state = 'COLLECTING';
  t.gotPiece = (['line1', 'landmark', 'pincode'] as const).some((part) => a[part] && a[part] !== prev[part]);

  if (NO_PINCODE.test(text) && a.wrong === 'pincode') {
    if (t.asked === 'ask_pincode' && prev.wrong?.includes('pincode') && prev.awaiting === 'pincode') return handoff(t, 'pincode_unknown');
    next.awaiting = 'pincode';
    return say(t, 'ask_pincode', { unknown: 'yes' });
  }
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
    if (u.day && checkDate(resolveDay(u.day, ctx.now()), undefined, ctx.now()) === 'too_far')
      t.lead = [t.lead, answerTo(t, 'limits')].filter(Boolean).join(' ');
    if (WHICH_ADDRESS.test(text) || THE_ORDERS_ADDRESS.test(text))
      t.lead = [
        t.lead,
        render('lead_order_address', conv.language, { city: inWords(cityOf(ship.pincode), conv.language) || ship.city, pin: ship.pincode }),
      ]
        .filter(Boolean)
        .join(' ');
    return say(t, 'ask_address', { there: a.moved && goesElsewhere(t.text ?? '') ? 'yes' : '' });
  }

  const rest = next.rest;
  if (rest) for (const part of ['line1', 'landmark'] as const) wrong.delete(part);

  // The courier's remark may name the wrong part too; that part must come from the customer.
  const kind = openerKind(ship.reason_code, ship.courier_remark);
  if (kind === 'addr_house') wrong.add('line1');
  if (kind === 'addr_pincode') wrong.add('pincode');
  // A pincode of another city makes another address of it: the old house is not in Bengaluru. Unless they say that all the rest is right.
  const far = Boolean(next.pincode && next.pincode !== ship.pincode && !rest && !inCity(next.pincode, ship.city, ship.pincode));
  if (far) for (const part of ['line1', 'landmark'] as const) wrong.add(part);
  if (far && a.pincode && next.line1 === ship.line1) next.line1 = undefined;
  if ((rest || (a.pincode && !a.line1 && !a.landmark && !far && PIN_WAS_WRONG.test(text))) && kind !== 'addr_landmark') next.noLandmark = true;
  const onOrder = (part: AddressPart) => (wrong.has(part) ? undefined : ship[part] || undefined);
  const line1 = next.line1 ?? onOrder('line1');
  const landmark = next.landmark ?? onOrder('landmark');
  const pincode = next.pincode ?? onOrder('pincode');
  if (!line1 || !(landmark || next.noLandmark) || !pincode) {
    // "The pincode is wrong" is followed by a question about the pincode, whatever else is missing.
    const has = { line1, landmark: landmark || next.noLandmark, pincode };
    next.awaiting = a.wrong && !has[a.wrong] ? a.wrong : !line1 ? 'line1' : !has.landmark ? 'landmark' : 'pincode';
    const city = next.pincode && far && a.pincode ? inWords(newCity(ship, next.pincode), conv.language) : '';
    return say(t, `ask_${next.awaiting}`, {
      got: a.line1 || a.landmark || a.pincode || a.area ? 'yes' : '',
      city,
      pin: next.pincode,
      whose: NO_HOUSE_NUMBER.test(text) ? 'yes' : '',
      why: kind === 'addr_pincode' && a.wrong !== 'pincode' && !prev.pincode && prev.awaiting !== 'pincode' ? 'yes' : '',
    });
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
  conv.pending = {
    action: 'address',
    line1,
    landmark,
    pincode,
    pinChecked: next.pinChecked,
    wrong: next.wrong,
    noLandmark: next.noLandmark,
    rest: next.rest,
    lone: next.lone,
    also: next.also,
  };
  conv.state = 'AWAITING_CONFIRM';
  // "There is no house number", or the same address typed again: nothing new, and the read-back stands right above.
  if (readBack && !t.gotPiece && !a.wrong && !next.also) return say(t, 'recap_address');
  say(t, 'confirm_address', { line1, landmark, pincode, city: inWords(newCity(ship, pincode), conv.language), ...readBeside(t, next.also) });
}
