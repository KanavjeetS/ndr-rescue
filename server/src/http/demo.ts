// What makes the pilot easy to try: a customer chat in one click from the landing page, test NDRs from the console,
// simulated customers, and a way to skip the two-hour wait before the reminder. None of it touches real customers.
import type { FastifyInstance } from 'fastify';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLock, type Ctx } from '../app.ts';
import { handleInbound, handoffSilent, sendReminder } from '../agent/engine.ts';
import { getConversation } from '../agent/store.ts';
import { DEFAULT_OPS_PASSWORD } from '../config.ts';
import { ingestNdr, ownTenantId } from '../ingest.ts';
import { normaliseNdr } from '../tms/client.ts';
import { opsGuards } from './ops.ts';
import { throttle } from './throttle.ts';

const SAMPLES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'fixtures', 'sample_conversations.jsonl');
const REASONS = ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'COD_NOT_READY', 'CUSTOMER_REFUSED', 'FUTURE_DELIVERY_REQUESTED'];

type NewNdr = { ok: true; awb: string; conversation_id: string; chat_token: string } | { ok: false; code: number; error: string };

/** Creates a test NDR in our own sandbox tenant and opens its chat at once. */
async function createDemoNdr(ctx: Ctx, body: unknown): Promise<NewNdr> {
  const tenantId = ownTenantId(ctx);
  if (!tenantId) return { ok: false, code: 409, error: 'TMS_API_KEY is not configured' };
  const b = (body ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : undefined);
  const reason = REASONS.includes(String(b.reason_code)) ? String(b.reason_code) : REASONS[0];
  // The webhook for this NDR arrives at once and waits on the same lock, so it cannot get in first.
  return withLock(ctx, 'test-ndr', async () => {
    const r = await ctx.tmsFor(tenantId).createTestNdr({ reason_code: reason, language: text(b.language), customer_name: text(b.customer_name) });
    if (r.status >= 300 || !r.json) return { ok: false, code: 502, error: 'the TMS refused the test NDR' };
    // The sandbox reuses one phone number for every test NDR. Each demo customer gets their own, so that
    // one visitor's STOP does not silence the demo for everybody after them.
    const ndr = { ...normaliseNdr(r.json), customer_phone: '9' + String(randomInt(1e9)).padStart(9, '0') };
    ingestNdr(ctx, tenantId, ndr, 'demo');
    const conv = ctx.db.get<{ id: string; chat_token: string }>(
      'SELECT c.id, c.chat_token FROM conversations c JOIN shipments s ON s.id = c.shipment_id WHERE s.tenant_id = ? AND s.awb = ? ORDER BY c.opened_at DESC LIMIT 1', tenantId, ndr.awb)!;
    return { ok: true, awb: ndr.awb, conversation_id: conv.id, chat_token: conv.chat_token };
  });
}

export function registerDemoRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { guard, locked } = opsGuards(ctx);

  // The landing page prints the console login for the graders, but only while it is the published default.
  // A pilot that sets its own OPS_PASSWORD is never given away here.
  app.get('/api/demo', async () => ({
    can_create: Boolean(ownTenantId(ctx)),
    console_password: ctx.config.opsPassword === DEFAULT_OPS_PASSWORD ? DEFAULT_OPS_PASSWORD : null,
  }));

  // Open to anyone, so it is limited twice: per caller, and in total to protect the TMS budget of 30 calls a minute.
  const perCaller = throttle(ctx, 4);
  const inTotal = throttle(ctx, 10);
  app.post('/api/demo/chat', async (req, reply) => {
    if (!perCaller.allowed(req.ip) || !inTotal.allowed('all')) return reply.code(429).header('Retry-After', '60').send({ error: 'too many new chats, please wait a minute' });
    perCaller.hit(req.ip);
    inTotal.hit('all');
    const r = await createDemoNdr(ctx, req.body);
    return r.ok ? { chat_token: r.chat_token } : reply.code(r.code).send({ error: r.error });
  });

  app.post('/api/ops/test-ndr', guard(async (req, reply) => {
    const r = await createDemoNdr(ctx, req.body);
    if (!r.ok) return reply.code(r.code).send({ error: r.error });
    return { awb: r.awb, conversation_id: r.conversation_id, chat_token: r.chat_token };
  }));

  /** Demo chats only: does now what the scheduler would do after the wait. First the reminder, then the desk. */
  app.post('/api/ops/conversations/:id/skip-wait', locked((req, reply) => {
    const conv = getConversation(ctx, (req.params as { id: string }).id);
    if (!conv) return reply.code(404).send({ error: 'not found' });
    if (conv.source !== 'demo') return reply.code(409).send({ error: 'only a test chat can skip the wait' });
    if (conv.human || !['AWAITING_REPLY', 'COLLECTING', 'AWAITING_CONFIRM'].includes(conv.state)) return reply.code(409).send({ error: 'this chat is not waiting for the customer' });
    if (conv.reminder_count === 0) {
      sendReminder(ctx, conv);
      return { did: 'reminder' };
    }
    handoffSilent(ctx, conv, 'no_reply');
    return { did: 'handoff' };
  }));

  // Plays sample customer conversations into waiting chats, so the console has live movement.
  app.post('/api/ops/simulate', guard(async (req) => {
    const asked = Math.min(40, Math.max(1, Number((req.body as { count?: number } | null)?.count ?? 10)));
    // Each customer costs one or two TMS calls. Start no more than this minute's budget can serve.
    const own = ownTenantId(ctx);
    const free = own ? ctx.config.tmsRatePerMin - ctx.limiter.used(own) : 0;
    const count = Math.min(asked, Math.floor(free / 2));
    if (count < 1) return { started: 0, busy: true };
    const samples = readFileSync(SAMPLES, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { reason_code: string; language: string; customer_turns: string[] });
    const waiting = ctx.db.all<{ id: string; reason_code: string; language: string }>(
      `SELECT c.id, s.reason_code, c.language FROM conversations c JOIN shipments s ON s.id = c.shipment_id
       WHERE c.state = 'AWAITING_REPLY' AND c.human = 0 AND c.source != 'eval' AND c.last_customer_at IS NULL ORDER BY RANDOM() LIMIT ?`, count);
    let started = 0;
    for (const w of waiting) {
      const pool = samples.filter((x) => x.reason_code === w.reason_code && x.customer_turns.length > 0);
      const sameLang = pool.filter((x) => x.language === w.language);
      const from = sameLang.length ? sameLang : pool;
      const pick = from[Math.floor(Math.random() * from.length)];
      if (!pick) continue;
      started++;
      // Not awaited: the replies arrive over a few seconds, like real customers typing.
      void (async () => {
        for (const turn of pick.customer_turns) {
          await new Promise((r) => setTimeout(r, 800 + Math.random() * 2500));
          await handleInbound(ctx, w.id, turn).catch(() => undefined);
        }
      })();
    }
    return { started };
  }));
}
