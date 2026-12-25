// STOP means stop (rule 4). nlu/optout.ts decides what counts as one; this file says what happens then.
import { startsWithYes } from '../nlu/confirm.ts';
import { isOptOut, stillWantsUs } from '../nlu/optout.ts';
import { ruleUnderstand } from '../nlu/rules.ts';
import { tidy } from '../nlu/tidy.ts';
import { isOutcome, type Conversation } from '../types.ts';
import { writeOutcome } from '../writeback/outbox.ts';
import { addEvent, isGuessedOptOut, recordOptOut, saveConversation } from './store.ts';
import { say, type Turn } from './turn.ts';

export async function optOut(t: Turn): Promise<void> {
  const { conv, ship, ctx } = t;
  // "Yes. And no more messages now": STOP wins, so the yes books nothing. They must hear that, or they wait for a parcel.
  const unbooked = conv.pending && startsWithYes(t.text ?? '') ? t.brand.support_contact : undefined;
  // Local suppression first: it holds even if the TMS is down right now.
  recordOptOut(ctx, ship, conv.source);
  conv.pending = null;
  conv.flag = '';
  conv.state = 'OPTED_OUT';
  addEvent(ctx, conv, 'opted_out');
  // One confirmation, then silence. Saved before the TMS call, which may take a while or be cut off by a restart.
  say(t, 'optout_done', { unbooked });
  saveConversation(ctx, conv);
  await writeOutcome(ctx, conv, ship, { action: 'opt_out' });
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
}

/** "Ok, please deliver tomorrow morning", after a STOP: we stay silent, but a person at the desk can phone. */
function noteWish({ ctx, conv, text = '' }: Turn): void {
  if (conv.flag || !text || isOptOut(text)) return;
  const { intent } = ruleUnderstand(text, { state: 'AWAITING_REPLY', pending: null, reason: 'CUSTOMER_NOT_REACHABLE', now: ctx.now() }).u;
  if (!isOutcome(intent) && intent !== 'person' && !stillWantsUs(tidy(text))) return;
  conv.flag = 'wish_after_stop';
  addEvent(ctx, conv, 'wish_after_stop', { intent });
}
