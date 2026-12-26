// STOP means stop (rule 4). nlu/optout.ts decides what counts as one; this file says what happens then.
import type { Ctx } from '../app.ts';
import { startsWithYes } from '../nlu/confirm.ts';
import { isOptOut, stillWantsUs } from '../nlu/optout.ts';
import { ruleUnderstand } from '../nlu/rules.ts';
import { kept, tidy } from '../nlu/tidy.ts';
import { isOutcome, type Conversation, type Shipment } from '../types.ts';
import { keepOptOut, writeOutcome } from '../writeback/outbox.ts';
import { addEvent, getConversation, getShipment, isGuessedOptOut, isOptedOut, openChatsOf, recordOptOut, saveConversation } from './store.ts';
import { say, type Turn } from './turn.ts';

/**
 * Called for every message the moment it arrives. The messages of one chat take turns, and the one before may wait 20 seconds
 * for a TMS that hangs. A STOP cannot wait that long: from here on no new write, message or reminder goes out, and a restart
 * does not lose it. It counts as not final yet (`guessed`), so that its turn still does the rest: one reply, one write to the TMS.
 * A write that is under way is left to finish. The customer had said yes to it, it goes on with its one key, and cutting it
 * off would only leave us not knowing whether it landed. They do not hear of it any more, but the chat keeps its outcome.
 */
export function hearStop(ctx: Ctx, convId: string, text: string): void {
  if (!ctx.locks.has('conv:' + convId) || !isOptOut(kept(text))) return; // nobody before it: its turn comes at once
  const conv = getConversation(ctx, convId);
  const ship = conv && getShipment(ctx, conv.shipment_id);
  if (!conv || !ship || (isOptedOut(ctx, ship, conv.source) && !isGuessedOptOut(ctx, ship, conv.source))) return;
  recordOptOut(ctx, ship, conv.source, true);
  keepOptOut(ctx, conv, ship);
}

export async function optOut(t: Turn): Promise<void> {
  const { conv, ship, ctx } = t;
  // "Yes. And no more messages now": STOP wins, so the yes books nothing. They must hear that, or they wait for a parcel.
  const unbooked = conv.pending && startsWithYes(t.text ?? '') ? t.brand.support_contact : undefined;
  // Local suppression first: it holds even if the TMS is down right now.
  recordOptOut(ctx, ship, conv.source);
  conv.pending = null;
  conv.flag = '';
  conv.state = 'OPTED_OUT';
  // Without words: the retry job finishes a STOP that a restart cut off. The last message we have is then not the proof of it.
  addEvent(ctx, conv, 'opted_out', t.text === undefined ? { source: 'restart' } : {});
  // One confirmation, then silence. Saved before the TMS call, which may take a while or be cut off by a restart.
  say(t, 'optout_done', { unbooked });
  // "Cancel it and don't message me again": we may not ask "shall I return it?" any more, so a person has to see what they wanted.
  noteWish({ ...t, text: besideTheStop(t.text) });
  saveConversation(ctx, conv);
  stopTheOthers(ctx, conv, ship);
  await writeOutcome(ctx, conv, ship, { action: 'opt_out' });
}

/**
 * The same customer may have other parcels open. Our chats about them are silent from now on, so the TMS has to learn of the STOP for
 * each of them. The rows are saved here and the retry job sends them, so this customer does not wait for it. The chat closes when its
 * turn comes (closeOptedOut). Not in eval chats: every test parcel has the same phone number there.
 */
export function stopTheOthers(ctx: Ctx, conv: Conversation, ship: Shipment): void {
  if (conv.source === 'eval') return;
  for (const other of openChatsOf(ctx, ship)) keepOptOut(ctx, other, getShipment(ctx, other.shipment_id)!);
}

/** The customer said STOP to somebody else: the TMS has just told us. It binds us from here on, in every chat, without a word. */
export function stoppedInTms(ctx: Ctx, conv: Conversation, ship: Shipment): void {
  recordOptOut(ctx, ship, conv.source);
  conv.pending = null;
  conv.state = 'OPTED_OUT';
  addEvent(ctx, conv, 'opted_out', { source: 'tms' });
  // They may have said yes a moment ago, and hear nothing now. A person has to decide what happens to the parcel.
  if (!conv.outcome && conv.source !== 'eval') conv.flag = 'stopped_elsewhere';
  stopTheOthers(ctx, conv, ship);
}

/**
 * Only the model heard an opt-out. We say that we stop, so we stop, on every shipment of this customer. But a model can be
 * wrong and the TMS never takes an opt-out back, so it is not told yet. The desk is: "Stop all messages" makes it final,
 * take over and hand back lifts it.
 */
export function guessOptOut(t: Turn): void {
  const { conv, ship, ctx } = t;
  conv.pending = null;
  say(t, 'close_abuse', { contact: t.brand.support_contact });
  recordOptOut(ctx, ship, conv.source, true);
  leaveToDesk(conv);
  addEvent(ctx, conv, 'handoff_to_ops', { reason: 'stop_heard_by_the_model_only' });
}

/** On the desk's list, without a word to the customer. A finished chat keeps its outcome. */
function leaveToDesk(conv: Conversation): void {
  if (conv.state === 'RESOLVED') conv.flag = 'wrote_again';
  else conv.state = 'WITH_OPS';
}

/** The customer said STOP, here or somewhere else. The chat ends without a word, and what they write after it gets no answer. */
export function closeOptedOut(t: Turn): void {
  if (t.conv.state === 'OPTED_OUT') return noteWish(t);
  t.conv.pending = null;
  // If only the model heard it, a person may still lift it, so the chat must stay where a person sees it.
  if (isGuessedOptOut(t.ctx, t.ship, t.conv.source)) return leaveToDesk(t.conv);
  t.conv.flag = '';
  t.conv.state = 'OPTED_OUT';
  addEvent(t.ctx, t.conv, 'suppressed_opted_out');
  noteWish(t);
  // We may not write, and this parcel still needs a decision. Only a person can make it now.
  if (!t.conv.flag && !t.conv.outcome && t.conv.source !== 'eval') t.conv.flag = 'stopped_elsewhere';
}

/** What else stands in the message, without the clause that says STOP. */
const besideTheStop = (text = ''): string =>
  text
    .split(/[.,;!?।\n]+|\s(?:and|aur|or|n|और|मगर|மேலும்)\s/iu)
    .filter((x) => x.trim() && !isOptOut(x))
    .join('. ');

/** "Ok, please deliver tomorrow morning", after a STOP: we stay silent, but a person at the desk can phone. */
function noteWish({ ctx, conv, text = '' }: Turn): void {
  if (conv.flag || !text || isOptOut(text)) return;
  const { intent } = ruleUnderstand(text, { state: 'AWAITING_REPLY', pending: null, reason: 'CUSTOMER_NOT_REACHABLE', now: ctx.now() }).u;
  if (!isOutcome(intent) && intent !== 'person' && !stillWantsUs(tidy(text))) return;
  conv.flag = 'wish_after_stop';
  addEvent(ctx, conv, 'wish_after_stop', { intent });
}
