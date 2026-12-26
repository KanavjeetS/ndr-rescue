// The two test hooks from the brief. Paths and JSON shapes are fixed by the organisers:
//   POST /api/eval/conversations                 {awb, tms_api_key} -> {conversation_id, messages: [{text}]}
//   POST /api/eval/conversations/:id/messages    {text}             -> {messages: [{text}]}
// The second one answers only after the agent has finished acting, TMS write-back included.
import type { FastifyInstance } from 'fastify';
import { withDeadline, type Ctx } from '../app.ts';
import { startConversation } from '../agent/contact.ts';
import { handleInbound, NotFound } from '../agent/engine.ts';
import { getConversation, upsertShipment, upsertTenant } from '../agent/store.ts';
import { hookId, sameText } from '../crypto.ts';
import { TmsUnavailable } from '../tms/client.ts';
import { RateBudgetError } from '../tms/rateLimiter.ts';
import { log } from '../log.ts';
import { caller, throttle } from './throttle.ts';

export function registerEvalRoutes(app: FastifyInstance, ctx: Ctx): void {
  // Off unless EVAL_HOOKS_ENABLED=true. A disabled hook looks like it does not exist.
  if (!ctx.config.evalHooksEnabled) return;

  // Generous on purpose: it stops a runaway script, never a test run (replaying all 300 samples at once is about 900 calls).
  const perCaller = throttle(ctx, 3000);
  const tooMany = (ip: string) => {
    if (!perCaller.allowed(ip)) return true;
    perCaller.hit(ip);
    return false;
  };

  /** Keys that the TMS did not know. Each one costs a call to the TMS from our address, so nobody may try them by the thousand. */
  const wrongKeys = throttle(ctx, 60);

  app.post('/api/eval/conversations', async (req, reply) => {
    const who = caller(ctx, req);
    if (tooMany(who) || !wrongKeys.allowed(who)) return reply.code(429).header('Retry-After', '60').send({ error: 'too many requests' });
    const body = (req.body ?? {}) as { awb?: unknown; tms_api_key?: unknown };
    const awb = typeof body.awb === 'string' ? body.awb.trim() : '';
    const key = typeof body.tms_api_key === 'string' ? body.tms_api_key.trim() : '';
    // Nobody has such a key. Each one would be kept with the tenants, and enough of them fill the memory.
    if (awb.length > 100 || key.length > 300) return reply.code(400).send({ error: 'awb or tms_api_key is too long' });
    if (!awb || !key) return reply.code(400).send({ error: 'awb and tms_api_key are required' });
    // Half a character cannot go into a URL, and a key with a line break in it cannot go into a header.
    if (/\p{Surrogate}/u.test(awb) || !/^[\x21-\x7e]+$/.test(key))
      return reply.code(400).send({ error: 'awb or tms_api_key has characters that are not allowed' });

    // The shipment lives in the caller's tenant, so it is read with the caller's key.
    const tenantId = upsertTenant(ctx, key);
    try {
      // A silent TMS gets as long as it gets for a message. Waiting for our turn under the rate limit is not counted.
      const ndr = await withDeadline(ctx, ctx.config.tmsDeadlineMs).tmsFor(tenantId).getNdrByAwb(awb);
      if (!ndr) return reply.code(404).send({ error: 'no NDR found for this awb' });
      const { shipment } = upsertShipment(ctx, tenantId, ndr);
      const { conv, messages } = startConversation(ctx, shipment, 'eval');
      return reply.code(200).send({ conversation_id: hookId(conv.id, ctx.config.appSecret), messages: messages.map((text) => ({ text })) });
    } catch (err) {
      if (err instanceof TmsUnavailable || err instanceof RateBudgetError) {
        // The TMS did answer: it does not know this key. Trying again would not help, so say what is wrong.
        if (/HTTP 40[13]$/.test(err.message)) {
          wrongKeys.hit(who);
          ctx.forgetTenant(tenantId);
          return reply.code(401).send({ error: 'the TMS does not accept this tms_api_key' });
        }
        log('warn', 'eval start: TMS unavailable', { error: err.message });
        return reply.code(502).send({ error: 'TMS did not answer in time' });
      }
      throw err;
    }
  });

  app.post('/api/eval/conversations/:id/messages', async (req, reply) => {
    if (tooMany(caller(ctx, req))) return reply.code(429).header('Retry-After', '60').send({ error: 'too many requests' });
    // Only the chats this hook has opened, and only with the id it gave out: not a real customer's, and not from a look at the desk.
    const given = (req.params as { id: string }).id;
    const id = given.slice(0, given.lastIndexOf('-'));
    if (!sameText(given, hookId(id, ctx.config.appSecret)) || getConversation(ctx, id)?.source !== 'eval')
      return reply.code(404).send({ error: 'conversation not found' });
    const body = (req.body ?? {}) as { text?: unknown };
    if (typeof body.text !== 'string') return reply.code(400).send({ error: 'text is required' });
    try {
      const messages = await handleInbound(ctx, id, body.text);
      return reply.code(200).send({ messages: messages.map((text) => ({ text })) });
    } catch (err) {
      if (err instanceof NotFound) return reply.code(404).send({ error: 'conversation not found' });
      throw err;
    }
  });
}
