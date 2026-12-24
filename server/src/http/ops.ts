// The ops console API: live list, conversation view, human takeover, manual actions, metrics, brand settings.
// Customer PII is masked in every response unless the ops user asks to reveal it, and each reveal is logged.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLock, type Ctx } from '../app.ts';
import type { Slot } from '../types.ts';
import { sameText, signToken, verifyToken } from '../crypto.ts';
import { maskDigits } from '../log.ts';
import { maskAddress, maskName, maskPhone } from '../nlu/mask.ts';
import { checkDate } from '../nlu/dates.ts';
import { finalize, handleInbound, turnFor } from '../agent/engine.ts';
import { addEvent, addMessage, DEFAULT_BRAND, getBrandConfig, getConversation, getShipment, isOptedOut, recordOptOut, saveConversation, setBrandConfig, setHuman } from '../agent/store.ts';
import { writeOutcome, type WritePayload } from '../writeback/outbox.ts';
import { computeMetrics } from '../metrics.ts';
import { ingestNdr, ownTenantId } from '../ingest.ts';
import { normaliseNdr } from '../tms/client.ts';
import { sse } from './chat.ts';
import { throttle } from './throttle.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

function authed(ctx: Ctx, req: FastifyRequest): string | null {
  const header = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const token = header || String((req.query as Record<string, string>)?.token ?? '');
  const payload = token ? verifyToken(token, ctx.config.appSecret) : null;
  if (!payload) return null;
  const [user, expires] = payload.split('|');
  return Number(expires) > Date.now() ? user : null;
}

export function registerOpsRoutes(app: FastifyInstance, ctx: Ctx): void {
  /** Wraps a handler so it runs only for a logged-in ops user. */
  const guard = <T>(fn: (req: FastifyRequest, reply: FastifyReply, user: string) => T) => (req: FastifyRequest, reply: FastifyReply) => {
    const user = authed(ctx, req);
    if (!user) return reply.code(401).send({ error: 'login required' });
    return fn(req, reply, user);
  };

  /** Changes to a conversation wait for a customer message that is being handled, so neither overwrites the other. */
  const locked = <T>(fn: (req: FastifyRequest, reply: FastifyReply, user: string) => T | Promise<T>) =>
    guard((req, reply, user) => withLock(ctx, 'conv:' + (req.params as { id: string }).id, async () => fn(req, reply, user)));

  // Ten wrong passwords in a minute lock that caller out for the rest of it.
  const wrongLogins = throttle(ctx, 10);
  app.post('/api/ops/login', async (req, reply) => {
    if (!wrongLogins.allowed(req.ip)) return reply.code(429).header('Retry-After', '60').send({ error: 'too many attempts, wait a minute' });
    const b = (req.body ?? {}) as { name?: string; password?: string };
    if (!sameText(String(b.password ?? ''), ctx.config.opsPassword)) {
      wrongLogins.hit(req.ip);
      return reply.code(401).send({ error: 'wrong password' });
    }
    const user = String(b.name ?? 'ops').replace(/[^\w .-]/g, '').slice(0, 30) || 'ops';
    return { token: signToken(`${user}|${Date.now() + 12 * 3600_000}`, ctx.config.appSecret), user };
  });

  // ---- live list -------------------------------------------------------------------------------
  app.get('/api/ops/conversations', guard((req) => {
    const q = req.query as Record<string, string>;
    const where: string[] = [];
    const params: unknown[] = [];
    const eq = (col: string, v?: string) => { if (v) { where.push(`${col} = ?`); params.push(v); } };
    eq('c.state', q.state);
    eq('s.reason_code', q.reason);
    eq('s.brand', q.brand);
    eq('c.language', q.language);
    eq('s.city', q.city);
    eq('c.source', q.source);
    if (!q.source) where.push("c.source != 'eval'"); // eval traffic is hidden unless asked for
    if (q.needs_ops === '1') where.push("(c.state = 'WITH_OPS' OR c.human = 1)");
    if (q.q) { where.push('s.awb LIKE ?'); params.push('%' + q.q.replace(/[%_]/g, '') + '%'); }
    // "Rupees at risk": the costliest open shipments first, second failures weighted up.
    const order = q.sort === 'risk'
      ? "CASE WHEN c.state IN ('RESOLVED', 'OPTED_OUT') THEN 0 ELSE s.cod_amount * (CASE WHEN s.attempt_no >= 2 THEN 1.5 ELSE 1 END) END DESC"
      : 'COALESCE(c.last_customer_at, c.last_agent_at, c.opened_at) DESC';
    const rows = ctx.db.all(
      `SELECT c.id, c.state, c.outcome, c.language, c.human, c.source, c.opened_at, c.last_customer_at, c.last_agent_at, c.reminder_count,
              s.awb, s.brand, s.reason_code, s.courier_remark, s.city, s.cod_amount, s.attempt_no, s.customer_name
       FROM conversations c JOIN shipments s ON s.id = c.shipment_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT 300`, ...params) as Array<Record<string, unknown>>;
    const total = ctx.db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM conversations c JOIN shipments s ON s.id = c.shipment_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`, ...params)!.n;
    return { total, conversations: rows.map((r) => ({ ...r, customer_name: maskName(String(r.customer_name ?? '')) })) };
  }));

  app.get('/api/ops/facets', guard(() => ({
    brands: ctx.db.all<{ v: string }>('SELECT DISTINCT brand AS v FROM shipments ORDER BY 1').map((r) => r.v),
    cities: ctx.db.all<{ v: string }>('SELECT DISTINCT city AS v FROM shipments ORDER BY 1').map((r) => r.v),
    reasons: ctx.db.all<{ v: string }>('SELECT DISTINCT reason_code AS v FROM shipments ORDER BY 1').map((r) => r.v),
  })));

  // ---- one conversation: chat, timeline, writes, evidence -----------------------------------------
  app.get('/api/ops/conversations/:id', guard((req, reply, user) => {
    const conv = getConversation(ctx, (req.params as { id: string }).id);
    if (!conv) return reply.code(404).send({ error: 'not found' });
    const s = getShipment(ctx, conv.shipment_id)!;
    const reveal = (req.query as Record<string, string>).reveal === '1';
    if (reveal) addEvent(ctx, conv, 'pii_revealed', { by: user });
    const messages = ctx.db.all<{ id: number; sender: string; text: string; template_key: string | null; created_at: string }>(
      'SELECT id, sender, text, template_key, created_at FROM messages WHERE conversation_id = ? ORDER BY id', conv.id);
    const events = ctx.db.all<{ id: number; type: string; data: string; created_at: string }>(
      'SELECT id, type, data, created_at FROM events WHERE conversation_id = ? ORDER BY id', conv.id).map((e) => ({ ...e, data: JSON.parse(e.data) }));
    const writes = ctx.db.all<{ id: number; action: string; payload: string; idem_key: string; status: string; attempts: number; http_status: number | null; last_error: string | null; actor: string; created_at: string; updated_at: string }>(
      'SELECT id, action, payload, idem_key, status, attempts, http_status, last_error, actor, created_at, updated_at FROM outbox WHERE conversation_id = ? ORDER BY id', conv.id)
      .map((w) => ({ ...w, payload: reveal ? JSON.parse(w.payload) : JSON.parse(maskDigits(w.payload).replace(/"line1":"[^"]*"/, '"line1":"•••"').replace(/"landmark":"[^"]*"/, '"landmark":"•••"')) }));

    // Evidence for the outcome: what the customer asked, what the agent echoed, the yes, and the write.
    const echoIdx = messages.map((m) => m.template_key ?? '').reduce((last, k, i) => (/^(confirm_|propose_)/.test(k) ? i : last), -1);
    const evidence = echoIdx >= 0 ? {
      customer_request: [...messages.slice(0, echoIdx)].reverse().find((m) => m.sender === 'customer')?.text ?? null,
      agent_echo: messages[echoIdx].text,
      customer_confirmation: messages.slice(echoIdx + 1).find((m) => m.sender === 'customer')?.text ?? null,
      write: writes.find((w) => w.action !== 'opt_out') ?? null,
    } : null;
    const show = (t: string) => (reveal ? t : maskDigits(t));
    return {
      conversation: { ...conv, chat_token: conv.chat_token },
      shipment: {
        awb: s.awb, ndr_id: s.ndr_id, brand: s.brand, reason_code: s.reason_code, courier_remark: s.courier_remark, attempt_no: s.attempt_no,
        attempted_at: s.attempted_at, payment_mode: s.payment_mode, cod_amount: s.cod_amount, city: s.city, item_name: s.item_name,
        customer_name: reveal ? s.customer_name : maskName(s.customer_name),
        customer_phone: reveal ? s.customer_phone : maskPhone(s.customer_phone),
        line1: reveal ? s.line1 : maskAddress(s.line1),
        landmark: reveal ? s.landmark : maskAddress(s.landmark ?? ''),
        pincode: reveal ? s.pincode : maskDigits(s.pincode),
      },
      revealed: reveal,
      messages: messages.map((m) => ({ ...m, text: m.sender === 'customer' ? show(m.text) : m.template_key?.startsWith('confirm_address') ? show(m.text) : m.text })),
      events,
      writes,
      evidence: evidence && { ...evidence, customer_request: evidence.customer_request && show(evidence.customer_request), agent_echo: show(evidence.agent_echo) },
    };
  }));

  // ---- human takeover --------------------------------------------------------------------------------
  app.post('/api/ops/conversations/:id/takeover', guard((req, reply, user) => {
    const conv = getConversation(ctx, (req.params as { id: string }).id);
    if (!conv) return reply.code(404).send({ error: 'not found' });
    // Not locked: it must take effect at once, even while the agent is waiting for the TMS.
    setHuman(ctx, conv, true);
    addEvent(ctx, conv, 'human_takeover', { by: user });
    return { ok: true };
  }));

  app.post('/api/ops/conversations/:id/handback', locked((req, reply, user) => {
    const conv = getConversation(ctx, (req.params as { id: string }).id);
    if (!conv) return reply.code(404).send({ error: 'not found' });
    setHuman(ctx, conv, false);
    if (conv.state === 'WITH_OPS') conv.state = 'AWAITING_REPLY';
    addEvent(ctx, conv, 'handed_back_to_agent', { by: user });
    saveConversation(ctx, conv);
    return { ok: true };
  }));

  app.post('/api/ops/conversations/:id/messages', locked((req, reply, user) => {
    const conv = getConversation(ctx, (req.params as { id: string }).id);
    if (!conv) return reply.code(404).send({ error: 'not found' });
    const s = getShipment(ctx, conv.shipment_id)!;
    const text = String((req.body as { text?: unknown } | null)?.text ?? '').trim();
    if (!text) return reply.code(400).send({ error: 'text is required' });
    // The opt-out binds people too, not only the agent.
    if (conv.state === 'OPTED_OUT' || isOptedOut(ctx, s, conv.source)) return reply.code(409).send({ error: 'customer has opted out and cannot be messaged' });
    if (!conv.human) { setHuman(ctx, conv, true); addEvent(ctx, conv, 'human_takeover', { by: user }); }
    addMessage(ctx, conv, 'ops', text.slice(0, 1000));
    saveConversation(ctx, conv);
    return { ok: true };
  }));

  // A manual outcome from the desk. It goes through the same outbox, so it is idempotent too.
  app.post('/api/ops/conversations/:id/actions', locked(async (req, reply, user) => {
    const conv = getConversation(ctx, (req.params as { id: string }).id);
    if (!conv) return reply.code(404).send({ error: 'not found' });
    const s = getShipment(ctx, conv.shipment_id)!;
    const b = (req.body ?? {}) as Record<string, string>;
    let payload: WritePayload;
    if (b.action === 'reattempt') {
      const problem = /^\d{4}-\d{2}-\d{2}$/.test(b.date ?? '') ? checkDate(b.date, b.slot as Slot, ctx.now()) : 'past';
      if (problem || !['morning', 'afternoon', 'evening'].includes(b.slot)) return reply.code(400).send({ error: `date or slot not bookable (${problem ?? 'slot'})` });
      payload = { action: 'reattempt', date: b.date, slot: b.slot as Slot };
    } else if (b.action === 'address') {
      if (!b.line1 || !/^[1-9]\d{5}$/.test(b.pincode ?? '')) return reply.code(400).send({ error: 'line1 and a 6-digit pincode are required' });
      payload = { action: 'address', line1: b.line1, landmark: b.landmark ?? '', city: s.city, pincode: b.pincode };
    } else if (b.action === 'prepaid') payload = { action: 'prepaid' };
    else if (b.action === 'rto') payload = { action: 'rto', reason: 'confirmed_by_ops' };
    else if (b.action === 'opt_out') payload = { action: 'opt_out' };
    else return reply.code(400).send({ error: 'unknown action' });

    const supersedes = conv.state === 'RESOLVED' ? conv.outcome : null;
    addEvent(ctx, conv, 'ops_action', { by: user, action: payload.action, supersedes });
    const r = await writeOutcome(ctx, conv, s, payload, 'ops:' + user);
    if (r.status === 'applied') {
      if (payload.action === 'opt_out') {
        recordOptOut(ctx, s, conv.source);
        conv.state = 'OPTED_OUT';
        conv.pending = null;
        addEvent(ctx, conv, 'opted_out', { by: user });
      } else {
        finalize(turnFor(ctx, conv), payload); // also tells the customer, in their language
      }
      saveConversation(ctx, conv);
    }
    return reply.code(r.status === 'applied' ? 200 : 502).send(r);
  }));

  // ---- metrics, brand settings, demo helpers -------------------------------------------------------------
  app.get('/api/ops/metrics', guard((req) => computeMetrics(ctx, ((req.query as Record<string, string>).scope as 'live' | 'eval' | 'all') ?? 'live')));

  app.get('/api/ops/brands', guard(() => {
    const brands = ctx.db.all<{ v: string }>('SELECT DISTINCT brand AS v FROM shipments ORDER BY 1').map((r) => r.v);
    return { defaults: DEFAULT_BRAND, brands: brands.map((b) => ({ brand: b, config: getBrandConfig(ctx, b) })) };
  }));

  app.put('/api/ops/brands/:brand', guard((req) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    if (b.tone === 'friendly' || b.tone === 'formal') clean.tone = b.tone;
    if (Array.isArray(b.allowed_actions)) clean.allowed_actions = b.allowed_actions.filter((a) => ['reattempt', 'address', 'prepaid', 'rto'].includes(String(a)));
    if (Array.isArray(b.languages)) {
      const langs = b.languages.filter((l) => ['en', 'hinglish', 'hi', 'ta'].includes(String(l)));
      if (langs.length) clean.languages = langs;
    }
    if (typeof b.hinglish_openers === 'boolean') clean.hinglish_openers = b.hinglish_openers;
    if (typeof b.support_contact === 'string' && b.support_contact.trim()) clean.support_contact = b.support_contact.trim().slice(0, 80);
    return setBrandConfig(ctx, (req.params as { brand: string }).brand, clean);
  }));

  // Creates a test NDR in our own sandbox tenant and ingests it at once.
  app.post('/api/ops/test-ndr', guard(async (req, reply) => {
    const tenantId = ownTenantId(ctx);
    if (!tenantId) return reply.code(409).send({ error: 'TMS_API_KEY is not configured' });
    const b = (req.body ?? {}) as Record<string, string>;
    // The webhook for this NDR arrives at once and waits on the same lock, so it cannot get in first.
    const { status, ndr, created } = await withLock(ctx, 'test-ndr', async () => {
      const r = await ctx.tmsFor(tenantId).createTestNdr({ reason_code: b.reason_code || 'CUSTOMER_NOT_REACHABLE', language: b.language || undefined, customer_name: b.customer_name || undefined });
      if (r.status >= 300 || !r.json) return { status: r.status, ndr: null, created: false };
      // The sandbox reuses one phone number for every test NDR. Each demo customer gets their own, so that
      // one visitor's STOP does not silence the demo for everybody after them.
      const ndr = { ...normaliseNdr(r.json), customer_phone: '9' + String(randomInt(1e9)).padStart(9, '0') };
      return { status: r.status, ndr, created: ingestNdr(ctx, tenantId, ndr, 'demo') };
    });
    if (!ndr) return reply.code(502).send({ error: 'TMS refused the test NDR', status });
    const conv = ctx.db.get<{ id: string; chat_token: string }>(
      'SELECT c.id, c.chat_token FROM conversations c JOIN shipments s ON s.id = c.shipment_id WHERE s.tenant_id = ? AND s.awb = ? ORDER BY c.opened_at DESC LIMIT 1', tenantId, ndr.awb);
    return { created, awb: ndr.awb, conversation_id: conv?.id ?? null, chat_token: conv?.chat_token ?? null };
  }));

  // Demo: plays sample customer conversations into waiting chats, so the console has live movement.
  app.post('/api/ops/simulate', guard(async (req) => {
    const count = Math.min(40, Math.max(1, Number((req.body as { count?: number } | null)?.count ?? 10)));
    const samples = readFileSync(join(HERE, '..', '..', '..', 'fixtures', 'sample_conversations.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { reason_code: string; language: string; customer_turns: string[] });
    const waiting = ctx.db.all<{ id: string; reason_code: string; language: string }>(
      `SELECT c.id, s.reason_code, c.language FROM conversations c JOIN shipments s ON s.id = c.shipment_id
       WHERE c.state = 'AWAITING_REPLY' AND c.source != 'eval' AND c.last_customer_at IS NULL ORDER BY RANDOM() LIMIT ?`, count);
    let started = 0;
    for (const w of waiting) {
      const pool = samples.filter((x) => x.reason_code === w.reason_code && x.customer_turns.length > 0);
      const sameLang = pool.filter((x) => x.language === w.language);
      const pick = (sameLang.length ? sameLang : pool)[Math.floor(Math.random() * (sameLang.length || pool.length))];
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

  app.get('/api/ops/stream', (req, reply) => {
    if (!authed(ctx, req)) return reply.code(401).send({ error: 'login required' });
    sse(ctx, req, reply, () => true);
  });
}
