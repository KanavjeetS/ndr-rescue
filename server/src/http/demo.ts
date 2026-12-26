// What makes the pilot easy to try: a customer chat in one click from the landing page, test NDRs from the console,
// simulated customers, and a way to skip the two-hour wait before the reminder. None of it touches real customers.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLock, type Ctx } from '../app.ts';
import { sendReminder } from '../agent/contact.ts';
import { handleInbound } from '../agent/engine.ts';
import { handoffSilent } from '../agent/turn.ts';
import { DEFAULT_OPS_PASSWORD } from '../config.ts';
import { ingestNdr, kvGet, kvSet, ownTenantId } from '../ingest.ts';
import { log } from '../log.ts';
import { normaliseNdr, TmsUnavailable } from '../tms/client.ts';
import { standInFor } from '../tms/standIn.ts';
import { opsGuards } from './ops.ts';
import { caller, throttle } from './throttle.ts';

const SAMPLES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'fixtures', 'sample_conversations.jsonl');
const REASONS = ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'COD_NOT_READY', 'CUSTOMER_REFUSED', 'FUTURE_DELIVERY_REQUESTED'];

/** Calls a minute that simulated customers leave to real visitors: a new chat and its booking, twice. */
const KEEP_FREE = 8;

type Sample = { reason_code: string; language: string; customer_turns: string[]; stand_in?: boolean };
/** The second one of a group, so that the desk has something to do. */
const NEEDS_THE_DESK: Sample = {
  reason_code: 'COD_NOT_READY',
  language: 'en',
  customer_turns: ['I paid online already but he asked for cash. I want to talk to a person'],
};
type NewNdr =
  { ok: true; awb: string; conversation_id: string; chat_token: string } | { ok: false; code: number; error: string; failing_since?: string };

/** Creates a test NDR in our own sandbox tenant, or in the stand-in, and opens its chat at once. */
async function createDemoNdr(ctx: Ctx, body: unknown, tenantId = ownTenantId(ctx)): Promise<NewNdr> {
  if (!tenantId) return { ok: false, code: 409, error: 'TMS_API_KEY is not configured' };
  const b = (body ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : undefined);
  const reason = REASONS.includes(String(b.reason_code)) ? String(b.reason_code) : REASONS[0];
  // The webhook for this NDR arrives at once and waits on the same lock, so it cannot get in first.
  return withLock(ctx, 'test-ndr:' + tenantId, async () => {
    const r = await ctx.tmsFor(tenantId).createTestNdr({ reason_code: reason, language: text(b.language), customer_name: text(b.customer_name) });
    if (r.status >= 300 || !r.json) return { ok: false, code: 502, error: 'the TMS refused the test NDR' };
    // The sandbox reuses one phone number for every test NDR. Each demo customer gets their own, so that
    // one visitor's STOP does not silence the demo for everybody after them.
    const ndr = { ...normaliseNdr(r.json), customer_phone: '9' + String(randomInt(1e9)).padStart(9, '0') };
    ingestNdr(ctx, tenantId, ndr, 'demo');
    const conv = ctx.db.get<{ id: string; chat_token: string }>(
      'SELECT c.id, c.chat_token FROM conversations c JOIN shipments s ON s.id = c.shipment_id WHERE s.tenant_id = ? AND s.awb = ? ORDER BY c.opened_at DESC LIMIT 1',
      tenantId,
      ndr.awb,
    )!;
    return { ok: true, awb: ndr.awb, conversation_id: conv.id, chat_token: conv.chat_token };
  });
}

export function registerDemoRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { guard, locked } = opsGuards(ctx);

  /** Since when the TMS has given us no new parcel. The next one that it gives us clears it, so nobody is told of an outage that is over.
   *  Stored, or the first visitor after every restart would run into it. */
  const failingSince = () => kvGet(ctx, 'no_parcel_since') || undefined;
  let lastTry = 0;
  const standIn = standInFor(ctx);
  app.addHook('onClose', () => standIn.close());
  const create = async (body: unknown): Promise<NewNdr> => {
    // Only while the sandbox fails, and only when the visitor asks for it. The real one is never replaced in silence, and it is
    // asked again once a minute: whoever comes after it is back gets the real one.
    const wantsStandIn = failingSince() && (body as { stand_in?: unknown } | null)?.stand_in === true;
    if (wantsStandIn) {
      // A dead sandbox takes half a minute to say nothing, and no visitor waits for that. One that is back answers at once.
      if (ctx.now().getTime() - lastTry >= 60_000) {
        const real = await Promise.race([askSandbox(body).catch(() => null), new Promise<null>((r) => setTimeout(r, 3000, null).unref())]);
        if (real && (real.ok || real.code < 500)) return real;
      }
      return createDemoNdr(ctx, body, await standIn.tenant());
    }
    return askSandbox(body);
  };
  async function askSandbox(body: unknown): Promise<NewNdr> {
    lastTry = ctx.now().getTime();
    const r = await createDemoNdr(ctx, body).catch((err): NewNdr => {
      if (!(err instanceof TmsUnavailable)) throw err; // a full minute of ours is no fault of the TMS
      return { ok: false, code: 503, error: 'the TMS does not answer right now, please try again in a few minutes' };
    });
    if (r.ok) kvSet(ctx, 'no_parcel_since', '');
    else if (r.code >= 500) {
      if (!failingSince()) kvSet(ctx, 'no_parcel_since', ctx.now().toISOString());
      r.failing_since = failingSince();
    }
    return r;
  }

  // Whether the desk opens with a yes or with a password. A pilot sets its own OPS_PASSWORD, and then it is the password.
  app.get('/api/demo', async () => ({
    can_create: Boolean(ownTenantId(ctx)),
    failing_since: failingSince(),
    open_console: ctx.config.opsPassword === DEFAULT_OPS_PASSWORD,
  }));

  // Open to anyone, so it is limited twice: per caller, and in total to protect the TMS budget of 30 calls a minute.
  const perCaller = throttle(ctx, 4);
  const inTotal = throttle(ctx, 10);
  const newChat = async (req: FastifyRequest): Promise<NewNdr> => {
    const who = caller(ctx, req);
    if (!perCaller.allowed(who) || !inTotal.allowed('all')) return { ok: false, code: 429, error: 'too many new chats, please wait a minute' };
    perCaller.hit(who);
    inTotal.hit('all');
    return create(req.body);
  };
  const no = (reply: FastifyReply, r: NewNdr & { ok: false }) =>
    ([429, 503].includes(r.code) ? reply.header('Retry-After', '60') : reply).code(r.code).send({ error: r.error, failing_since: r.failing_since });
  app.post('/api/demo/chat', async (req, reply) => {
    const r = await newChat(req);
    return r.ok ? { chat_token: r.chat_token } : no(reply, r);
  });

  app.post(
    '/api/ops/test-ndr',
    guard(async (req, reply) => {
      const r = await newChat(req);
      if (!r.ok) return no(reply, r);
      return { awb: r.awb, conversation_id: r.conversation_id, chat_token: r.chat_token };
    }),
  );

  /** Demo chats only: does now what the scheduler would do after the wait. First the reminder, then the desk. */
  app.post(
    '/api/ops/conversations/:id/skip-wait',
    locked((conv, _req, reply) => {
      if (conv.source !== 'demo') return reply.code(409).send({ error: 'only a test chat can skip the wait' });
      if (conv.human || !['AWAITING_REPLY', 'COLLECTING', 'AWAITING_CONFIRM'].includes(conv.state))
        return reply.code(409).send({ error: 'this chat is not waiting for the customer' });
      if (conv.reminder_count === 0) {
        sendReminder(ctx, conv);
        return { did: 'reminder' };
      }
      handoffSilent(ctx, conv, 'no_reply');
      return { did: 'handoff' };
    }),
  );

  // Those who still wait for a free call. One queue for everybody: twelve presses at once may not take the calls of a real visitor.
  const waiting: Sample[] = [];
  let typing = 0;
  let closed = false;
  app.addHook('onClose', () => void (closed = true));
  /** Each one costs about three calls: one for the parcel, two for its booking. Those who are typing now have two of them still to come. */
  const roomFor = (tenantId: string) => ctx.config.tmsRatePerMin - ctx.limiter.used(tenantId) - 2 * typing - KEEP_FREE >= 3;
  /** Whose calls the next one will cost. Asked anew each time: the sandbox may come back in the middle. */
  const paidBy = async (stand_in?: boolean) => (stand_in && failingSince() ? standIn.tenant() : ownTenantId(ctx));
  async function sendTheRest(): Promise<void> {
    while (waiting.length && !closed) {
      if (!roomFor((await paidBy(waiting[0].stand_in)) ?? '')) await new Promise((r) => setTimeout(r, 2000).unref());
      else {
        const sample = waiting[0];
        const made = await create(sample).catch((): NewNdr => ({ ok: false, code: 503, error: '' }));
        if (!made.ok)
          waiting.length = 0; // the TMS is down, or full: nobody keeps knocking
        else void play(sample, made);
        waiting.shift();
      }
    }
  }

  // Makes test customers and lets them write, so the console has live movement. It speaks only for the ones it made:
  // a chat that a real person has opened is never answered in their name.
  app.post(
    '/api/ops/simulate',
    guard(async (req, reply) => {
      const body = req.body as { count?: unknown; stand_in?: unknown } | null;
      const stand_in = body?.stand_in === true;
      const asked = Math.floor(Number(body?.count)) || 10;
      const own = await paidBy(stand_in);
      if (own && (waiting.length || typing || !roomFor(own))) return { started: 0, busy: true };
      const count = Math.min(40, Math.max(1, asked));
      const samples = readFileSync(SAMPLES, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as Sample)
        .filter((s) => s.customer_turns.length > 0);
      // The first one is made before we answer. "12 customers are typing" during an outage would leave the desk waiting for nobody.
      const [first, ...others] = Array.from({ length: count }, () => ({ ...samples[randomInt(samples.length)], stand_in }));
      if (others.length) others[0] = { ...NEEDS_THE_DESK, stand_in };
      waiting.push(...others);
      const made = await create(first).catch((err) => {
        waiting.length = 0;
        throw err;
      });
      if (!made.ok) {
        waiting.length = 0;
        return no(reply, made);
      }
      void play(first, made);
      void sendTheRest();
      return { started: count };
    }),
  );

  /** One simulated customer, typing at a human pace. Not awaited by the request that starts it. */
  async function play(sample: Sample, made: NewNdr & { ok: true }): Promise<void> {
    typing++;
    try {
      for (const turn of sample.customer_turns) {
        await new Promise((r) => setTimeout(r, 800 + Math.random() * 2500));
        await handleInbound(ctx, made.conversation_id, turn);
      }
    } catch (err) {
      log('warn', 'simulated customer stopped', { error: err instanceof Error ? err.name : 'unknown' });
    } finally {
      typing--;
    }
  }
}
