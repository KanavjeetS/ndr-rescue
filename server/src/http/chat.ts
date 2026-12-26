// The customer side of the WhatsApp-style chat. A customer reaches their conversation through an
// unguessable token in the link, the way a WhatsApp thread is tied to their number.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Ctx } from '../app.ts';
import type { Action, Conversation, Lang, Shipment } from '../types.ts';
import { answerCall, notTaken, placeCall, pressKey, ringsByItself } from '../agent/call.ts';
import { handleInbound } from '../agent/engine.ts';
import { brandFor, getConversationByToken, getShipment, isOptedOut } from '../agent/store.ts';
import { questionKind, type QuestionKind } from '../agent/openers.ts';
import { render } from '../agent/templates.ts';
import { slotsLeft } from '../agent/labels.ts';
import { addDays, istToday, weekdayOf } from '../nlu/dates.ts';
import { isOptOut } from '../nlu/optout.ts';
import { kept } from '../nlu/tidy.ts';
import { onStandIn } from '../tms/standIn.ts';
import { caller, throttle } from './throttle.ts';

type Msg = { id: number; sender: string; text: string; created_at: string };

const QUICK = {
  morning: { en: 'morning', hinglish: 'subah', hi: 'सुबह', ta: 'காலை' },
  afternoon: { en: 'afternoon', hinglish: 'dopahar', hi: 'दोपहर', ta: 'மதியம்' },
  evening: { en: 'evening', hinglish: 'shaam', hi: 'शाम', ta: 'மாலை' },
  online: { en: 'Pay online', hinglish: 'Online pay karna hai', hi: 'ऑनलाइन पेमेंट करना है', ta: 'ஆன்லைனில் செலுத்துகிறேன்' },
  return: { en: 'Return it', hinglish: 'Wapas le jao', hi: 'वापस ले जाइए', ta: 'திருப்பி அனுப்புங்கள்' },
} satisfies Record<string, Record<Lang, string>>;
const TOMORROW: Record<Lang, string> = { en: 'Tomorrow', hinglish: 'Kal', hi: 'कल', ta: 'நாளை' };
const MONDAY: Record<Lang, string> = { en: 'Monday', hinglish: 'Monday', hi: 'सोमवार', ta: 'திங்கட்கிழமை' };
/** "Tomorrow evening". On a Saturday "Monday evening", because nobody delivers on a Sunday. */
function quick(word: keyof typeof QUICK, lang: Lang, now: Date): string {
  if (word === 'online' || word === 'return') return QUICK[word][lang];
  const sunday = weekdayOf(addDays(istToday(now), 1)) === 0;
  return `${(sunday ? MONDAY : TOMORROW)[lang]} ${QUICK[word][lang]}`;
}
/** The buttons for each kind of question, and the outcome each one asks for. An address has to be typed. */
const OFFERS: Record<QuestionKind, [keyof typeof QUICK, Action][]> = {
  when: [
    ['morning', 'reattempt'],
    ['afternoon', 'reattempt'],
    ['evening', 'reattempt'],
  ],
  cod: [
    ['online', 'prepaid'],
    ['evening', 'reattempt'],
  ],
  refused: [
    ['evening', 'reattempt'],
    ['return', 'rto'],
  ],
  refused_desk: [['evening', 'reattempt']],
  address: [],
};
const YES_NO: Record<Lang, string[]> = {
  en: ['Yes, correct', 'No'],
  hinglish: ['Haan sahi hai', 'Nahi'],
  hi: ['हाँ, सही है', 'नहीं'],
  ta: ['ஆம், சரி', 'இல்லை'],
};

/** Tappable replies. They send ordinary text, so the agent treats a tap exactly like typing. `allowed` is the brand's setting:
 *  a button for something the brand does not do would only earn the customer a no. None while the desk has the chat: one tap
 *  would take it out of their queue, with the reason why it is there. */
export function quickReplies(conv: Conversation, ship: Shipment, allowed: string[], now: Date): string[] {
  if (conv.human || ['WITH_OPS', 'RESOLVED', 'OPTED_OUT', 'CLOSED'].includes(conv.state)) return [];
  if (conv.state === 'AWAITING_CONFIRM') return YES_NO[conv.language];
  const p = conv.state === 'COLLECTING' && conv.pending?.action === 'reattempt' ? conv.pending : null;
  if (p?.date && !p.slot) {
    const words = {
      en: ['Morning', 'Afternoon', 'Evening'],
      hinglish: ['Subah', 'Dopahar', 'Shaam'],
      hi: ['सुबह', 'दोपहर', 'शाम'],
      ta: ['காலை', 'மதியம்', 'மாலை'],
    }[conv.language];
    return slotsLeft(p.date, now, p.notSlots).map((s) => words[['morning', 'afternoon', 'evening'].indexOf(s)]);
  }
  if (p?.slot && !p.date) return [quick(p.slot, conv.language, now)];
  // They have said that they want it, whatever the delivery failed on: only the day is open.
  const kind = p ? 'when' : questionKind(ship.reason_code, allowed);
  return OFFERS[kind].filter(([, action]) => allowed.includes(action)).map(([word]) => quick(word, conv.language, now));
}

/** Server-sent events: one long-lived response that gets a line whenever something changes. */
export function sse(ctx: Ctx, req: FastifyRequest, reply: FastifyReply, wants: (e: { conversationId: string }) => boolean): unknown {
  // Everybody who comes through the second address shares its few callers, so one caller may well be several people.
  const who = caller(ctx, req);
  const open = ctx.streams.get(who) ?? 0;
  if (open >= 40 || [...ctx.streams.values()].reduce((sum, n) => sum + n, 0) >= 400)
    return reply.code(429).header('Retry-After', '60').send({ error: 'too many live connections' });
  ctx.streams.set(who, open + 1);
  reply.hijack();
  reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  reply.raw.write('retry: 3000\n\n');
  const onUpdate = (e: { conversationId: string; kind: string }) => {
    if (!wants(e)) return;
    reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
    // It does not read. What waits for it would grow in our memory; a browser comes back by itself.
    if (reply.raw.writableLength > 64 * 1024) reply.raw.destroy();
  };
  // A comment line every 25 s keeps proxies from closing an idle stream.
  const heartbeat = setInterval(() => reply.raw.write(': ping\n\n'), 25_000);
  ctx.bus.on('update', onUpdate);
  req.raw.on('close', () => {
    clearInterval(heartbeat);
    ctx.bus.off('update', onUpdate);
    const left = (ctx.streams.get(who) ?? 1) - 1;
    if (left > 0) ctx.streams.set(who, left);
    else ctx.streams.delete(who);
  });
}

export function registerChatRoutes(app: FastifyInstance, ctx: Ctx): void {
  // One chat cannot run up our LLM bill or flood the desk.
  const perChat = throttle(ctx, 30);
  app.get('/api/chat/:token', async (req, reply) => {
    const conv = getConversationByToken(ctx, (req.params as { token: string }).token);
    if (!conv) return reply.code(404).send({ error: 'chat not found' });
    const ship = getShipment(ctx, conv.shipment_id)!;
    const messages = ctx.db.all<Msg>('SELECT id, sender, text, created_at FROM messages WHERE conversation_id = ? ORDER BY id', conv.id);
    return {
      brand: ship.brand,
      item: ship.item_name,
      stand_in: onStandIn(ctx, ship.tenant_id),
      state: conv.state,
      language: conv.language,
      human: conv.human,
      messages,
      quick_replies: isOptedOut(ctx, ship, conv.source) ? [] : quickReplies(conv, ship, brandFor(ctx, ship, conv.source).allowed_actions, ctx.now()),
      // The first words of the simulated call, while it should ring over the open chat.
      voice_call: ringsByItself(ctx, conv) ? render('voice_open', conv.language, { brand: ship.brand }) : null,
    };
  });

  app.post('/api/chat/:token/messages', async (req, reply) => {
    const conv = getConversationByToken(ctx, (req.params as { token: string }).token);
    if (!conv) return reply.code(404).send({ error: 'chat not found' });
    const text = (req.body as { text?: unknown } | null)?.text;
    if (typeof text !== 'string' || !text.trim()) return reply.code(400).send({ error: 'text is required' });
    // A STOP is heard also as the thirty-first message of a minute.
    if (!perChat.allowed(conv.id) && !isOptOut(kept(text)))
      return reply.code(429).header('Retry-After', '60').send({ error: 'too many messages, please wait a minute' });
    perChat.hit(conv.id);
    const id = (req.body as { id?: unknown }).id;
    const messages = await handleInbound(ctx, conv.id, text, typeof id === 'string' && id ? id.slice(0, 60) : undefined);
    return { messages: messages.map((t) => ({ text: t })) };
  });

  // Bonus: the simulated phone call, on its own page (/call/<token>) or over the open chat. See agent/call.ts.
  // {event: 'ring'} -> {rings}, {event: 'declined' | 'no_answer'} -> {}, {event: 'answer'} and {event: 'key', digit, at} -> what to read out next.
  app.post('/api/chat/:token/voice', async (req, reply) => {
    const conv = getConversationByToken(ctx, (req.params as { token: string }).token);
    if (!conv) return reply.code(404).send({ error: 'chat not found' });
    const { event, digit, at } = (req.body ?? {}) as { event?: unknown; digit?: unknown; at?: unknown };
    if (!perChat.allowed(conv.id)) return reply.code(429).header('Retry-After', '60').send({ error: 'too many calls, please wait a minute' });
    perChat.hit(conv.id);
    if (event === 'ring') return { rings: placeCall(ctx, conv), stand_in: onStandIn(ctx, conv.tenant_id) };
    if (event === 'answer') return answerCall(ctx, conv);
    if (event === 'declined' || event === 'no_answer') {
      notTaken(ctx, conv, event);
      return {};
    }
    if (event === 'key' && typeof digit === 'string' && /^[0-9]$/.test(digit) && typeof at === 'string') return pressKey(ctx, conv, digit, at);
    return reply.code(400).send({ error: 'event must be ring, answer, declined, no_answer, or key with a digit and at' });
  });

  app.get('/api/chat/:token/stream', (req, reply) => {
    const conv = getConversationByToken(ctx, (req.params as { token: string }).token);
    if (!conv) return reply.code(404).send({ error: 'chat not found' });
    return sse(ctx, req, reply, (e) => e.conversationId === conv.id);
  });
}
