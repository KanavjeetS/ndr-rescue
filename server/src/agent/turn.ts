// One turn of the agent: what a step may look at, and the only ways to speak to the customer or to pass the chat to the desk.
import type { Ctx } from '../app.ts';
import type { Conversation, Shipment, Topic } from '../types.ts';
import { addEvent, addMessage, brandFor, getConversation, getShipment, isOptedOut, saveConversation, type BrandConfig } from './store.ts';
import { courierNotes } from './courier.ts';
import { closeOptedOut } from './stop.ts';
import { render, type TemplateKey } from './templates.ts';
import { rupees } from './labels.ts';

export type Turn = {
  ctx: Ctx;
  conv: Conversation;
  ship: Shipment;
  brand: BrandConfig;
  out: string[];
  /** Template of the last thing we said: what the customer is answering. */
  asked?: string;
  /** The answer to a question that came with a request. It goes in front of the next question or read-back. */
  lead?: string;
  /** "Your address is updated.": one yes covered two outcomes, and the second is still being written. Goes in front of whatever we say about that one. */
  saved?: string;
  /** "Yes. And when will he come?": answered in the message that says it is saved. */
  beside?: Topic;
  /** ... or a wish for a discount, which we decline once the outcome is saved. */
  money?: true;
  /** What the customer just wrote. */
  text?: string;
  /** The message added a piece of the address. Asking the next question in the same words is then no circle. */
  gotPiece?: boolean;
  /** Record what happens, but do not speak: a person at the desk does the talking. */
  quiet?: boolean;
};

export function say(t: Turn, key: TemplateKey, params: Record<string, string | number | undefined> = {}): void {
  send(t, key, render(key, t.conv.language, params));
}

/** Every agent message goes out here. A question that did not work twice will not work a third time: get a person. */
export function send(t: Turn, key: string, text: string): void {
  // STOP may have arrived in the customer's other chat while this one was waiting for the TMS.
  if (key !== 'optout_done' && isOptedOut(t.ctx, t.ship, t.conv.source)) return closeOptedOut(t);
  if (t.quiet) return;
  if (t.lead && /^(ask_|confirm_|propose_|pincode_|question)/.test(key)) text = `${t.lead} ${text}`;
  t.lead = undefined;
  if (t.saved) text = `${t.saved} ${text}`;
  t.saved = undefined;
  if (!t.gotPiece && /^(ask_|confirm_|propose_|pincode_|question|talk_)/.test(key) && t.conv.state !== 'RESOLVED' && t.conv.state !== 'WITH_OPS') {
    const last = t.ctx.db.all<{ text: string; template_key: string }>(
      "SELECT text, template_key FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 2",
      t.conv.id,
    );
    // An answer ends with a question that changes its wording each time, so there the topic is what repeats.
    if (last.length === 2 && last.every((m) => (key.startsWith('talk_') ? m.template_key === key : m.text.endsWith(text))))
      return handoff(t, 'going_in_circles');
  }
  t.out.push(text);
  addMessage(t.ctx, t.conv, 'agent', text, key);
}

export function turnFor(ctx: Ctx, conv: Conversation): Turn {
  const ship = getShipment(ctx, conv.shipment_id)!;
  return { ctx, conv, ship, brand: brandFor(ctx, ship, conv.source), out: [] };
}

/** After a wait for the TMS: somebody at the desk may have taken the chat over meanwhile. From then on the agent is silent. */
export function seeTakeover(t: Turn): void {
  t.conv.human = getConversation(t.ctx, t.conv.id)!.human;
  t.quiet = t.conv.human;
}

/** The chat goes to the desk, and the customer is told. */
export function handoff(t: Turn, reason: string, key: 'handoff' | 'handoff_later_day' = 'handoff'): void {
  t.conv.state = 'WITH_OPS';
  addEvent(t.ctx, t.conv, 'handoff_to_ops', { reason });
  say(t, key);
}

/** The chat goes to the desk without a word to the customer. A finished chat keeps its outcome and comes back on the desk's list. */
export function handoffSilent(ctx: Ctx, conv: Conversation, reason: string): void {
  // The address or the payment is saved and only the time stayed open. The order can go out, so there is nothing for the desk to do.
  // Unless they asked something of the courier: that note travels with a booking, and there is none.
  if (conv.outcome && reason === 'no_reply' && !courierNotes(ctx, conv).length) {
    conv.pending = null;
    conv.state = 'RESOLVED';
    addEvent(ctx, conv, 'time_left_open');
    return saveConversation(ctx, conv);
  }
  if (conv.state === 'RESOLVED') conv.flag = 'wrote_again';
  else conv.state = 'WITH_OPS';
  addEvent(ctx, conv, 'handoff_to_ops', { reason });
  saveConversation(ctx, conv);
}

/** What is still to pay at the door, for a sentence. Nothing once the order is on online payment. */
export const cashDue = (s: Shipment): string | undefined =>
  String(s.payment_mode).toUpperCase() === 'COD' && s.cod_amount > 0 ? rupees(s.cod_amount) : undefined;
