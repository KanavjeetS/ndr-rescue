// The customer side of the WhatsApp-style chat. A customer reaches their conversation through an
// unguessable token in the link, the way a WhatsApp thread is tied to their number.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Ctx } from '../app.ts';
import type { Conversation, Lang, Shipment } from '../types.ts';
import { askForPerson, handleInbound } from '../agent/engine.ts';
import { addEvent, getConversationByToken, getShipment, isOptedOut } from '../agent/store.ts';
import { questionKind, render } from '../agent/templates.ts';
import { throttle } from './throttle.ts';

type Msg = { id: number; sender: string; text: string; created_at: string };

const QUICK: Record<string, Record<Lang, string[]>> = {
  when: {
    en: ['Tomorrow morning', 'Tomorrow afternoon', 'Tomorrow evening'],
    hinglish: ['Kal subah', 'Kal dopahar', 'Kal shaam'],
    hi: ['कल सुबह', 'कल दोपहर', 'कल शाम'],
    ta: ['நாளை காலை', 'நாளை மதியம்', 'நாளை மாலை'],
  },
  cod: {
    en: ['Pay online', 'Tomorrow evening'],
    hinglish: ['Online pay karna hai', 'Kal shaam'],
    hi: ['ऑनलाइन भुगतान करना है', 'कल शाम'],
    ta: ['ஆன்லைனில் செலுத்துகிறேன்', 'நாளை மாலை'],
  },
  refused: {
    en: ['Tomorrow evening', 'Return it'],
    hinglish: ['Kal shaam', 'Wapas le jao'],
    hi: ['कल शाम', 'वापस ले जाइए'],
    ta: ['நாளை மாலை', 'திருப்பி அனுப்புங்கள்'],
  },
  confirm: {
    en: ['Yes, correct', 'No'],
    hinglish: ['Haan sahi hai', 'Nahi'],
    hi: ['हाँ, सही है', 'नहीं'],
    ta: ['ஆம், சரி', 'இல்லை'],
  },
};

/** Tappable replies. They send ordinary text, so the agent treats a tap exactly like typing. */
export function quickReplies(conv: Conversation, ship: Shipment): string[] {
  if (conv.human || ['RESOLVED', 'OPTED_OUT', 'CLOSED'].includes(conv.state)) return [];
  if (conv.state === 'AWAITING_CONFIRM') return QUICK.confirm[conv.language];
  if (conv.state === 'COLLECTING' && conv.pending?.action === 'reattempt' && conv.pending.date && !conv.pending.slot) {
    return { en: ['Morning', 'Afternoon', 'Evening'], hinglish: ['Subah', 'Dopahar', 'Shaam'], hi: ['सुबह', 'दोपहर', 'शाम'], ta: ['காலை', 'மதியம்', 'மாலை'] }[conv.language];
  }
  const kind = questionKind(ship.reason_code, ['prepaid', 'rto']);
  return kind === 'address' || kind === 'refused_desk' ? [] : QUICK[kind][conv.language];
}

/** Server-sent events: one long-lived response that gets a line whenever something changes. */
export function sse(ctx: Ctx, req: FastifyRequest, reply: FastifyReply, wants: (e: { conversationId: string }) => boolean): void {
  reply.hijack();
  reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  reply.raw.write('retry: 3000\n\n');
  const onUpdate = (e: { conversationId: string; kind: string }) => {
    if (wants(e)) reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
  };
  // A comment line every 25 s keeps proxies from closing an idle stream.
  const heartbeat = setInterval(() => reply.raw.write(': ping\n\n'), 25_000);
  ctx.bus.on('update', onUpdate);
  req.raw.on('close', () => {
    clearInterval(heartbeat);
    ctx.bus.off('update', onUpdate);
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
    const voice = ctx.db.get("SELECT 1 AS x FROM events WHERE conversation_id = ? AND type = 'voice_call_offered'", conv.id);
    return {
      brand: ship.brand,
      item: ship.item_name,
      state: conv.state,
      language: conv.language,
      human: conv.human,
      messages,
      quick_replies: isOptedOut(ctx, ship, conv.source) ? [] : quickReplies(conv, ship),
      // The simulated voice call rings once, after the reminder went unanswered. This is what it says.
      voice_call: conv.reminder_count >= 1 && !conv.last_customer_at && !conv.human && !voice && conv.state !== 'OPTED_OUT' && !isOptedOut(ctx, ship, conv.source)
        ? render('voice_call', conv.language, { brand: ship.brand }) : null,
    };
  });

  app.post('/api/chat/:token/messages', async (req, reply) => {
    const conv = getConversationByToken(ctx, (req.params as { token: string }).token);
    if (!conv) return reply.code(404).send({ error: 'chat not found' });
    const text = (req.body as { text?: unknown } | null)?.text;
    if (typeof text !== 'string' || !text.trim()) return reply.code(400).send({ error: 'text is required' });
    if (!perChat.allowed(conv.id)) return reply.code(429).header('Retry-After', '60').send({ error: 'too many messages, please wait a minute' });
    perChat.hit(conv.id);
    const messages = await handleInbound(ctx, conv.id, text);
    return { messages: messages.map((t) => ({ text: t })) };
  });

  // Bonus: the customer answers the simulated voice call with a key press. 1 = deliver tomorrow, 2 = cancel, 3 = talk to the team.
  // A key press becomes an ordinary message, so it goes through the same engine, the same echo and the same confirmation.
  app.post('/api/chat/:token/voice', async (req, reply) => {
    const conv = getConversationByToken(ctx, (req.params as { token: string }).token);
    if (!conv) return reply.code(404).send({ error: 'chat not found' });
    const digit = String((req.body as { digit?: unknown } | null)?.digit ?? '');
    if (!['', '1', '2', '3'].includes(digit)) return reply.code(400).send({ error: 'digit must be 1, 2 or 3, or empty when nobody answered' });
    if (!perChat.allowed(conv.id)) return reply.code(429).header('Retry-After', '60').send({ error: 'too many calls, please wait a minute' });
    perChat.hit(conv.id);
    addEvent(ctx, conv, 'voice_call_offered', { answered: digit !== '', digit: digit || null });
    const phrase: Record<string, Record<Lang, string>> = {
      '1': { en: 'Deliver tomorrow evening', hinglish: 'Kal shaam ko bhej do', hi: 'कल शाम को भेज दीजिए', ta: 'நாளை மாலை அனுப்புங்கள்' },
      '2': { en: 'Cancel it, return the order', hinglish: 'Cancel kar do, wapas le jao', hi: 'रद्द कीजिए, वापस ले जाइए', ta: 'ரத்து செய்யுங்கள், திருப்பி அனுப்புங்கள்' },
    };
    if (digit === '3') return { messages: (await askForPerson(ctx, conv.id)).map((t) => ({ text: t })) };
    const text = phrase[digit]?.[conv.language];
    if (!text) return { messages: [] };
    const messages = await handleInbound(ctx, conv.id, text);
    return { messages: messages.map((t) => ({ text: t })) };
  });

  app.get('/api/chat/:token/stream', (req, reply) => {
    const conv = getConversationByToken(ctx, (req.params as { token: string }).token);
    if (!conv) return reply.code(404).send({ error: 'chat not found' });
    sse(ctx, req, reply, (e) => e.conversationId === conv.id);
  });
}
