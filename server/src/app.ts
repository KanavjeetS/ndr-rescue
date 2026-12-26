// The application context: everything a request handler or background job needs, built once at start.
// Passing it explicitly (instead of importing globals) is what lets tests swap the clock, the TMS and the LLM.
import { EventEmitter } from 'node:events';
import type { Config } from './config.ts';
import { openDb, type Db } from './db.ts';
import { RateLimiter } from './tms/rateLimiter.ts';
import { TmsClient } from './tms/client.ts';
import { goneStandIn } from './tms/standIn.ts';
import { decrypt } from './crypto.ts';
import { GroqIntentModel, type IntentModel } from './nlu/llm.ts';
import { throttle, type Throttle } from './http/throttle.ts';
import { Latency } from './http/latency.ts';

export type Ctx = {
  config: Config;
  db: Db;
  limiter: RateLimiter;
  llm: IntentModel | null;
  now: () => Date;
  /** Fan-out to the ops console and customer chats (server-sent events). */
  bus: EventEmitter;
  /** Where the stand-in TMS of this process answers, once a visitor has asked for it (tms/standIn.ts). */
  standInUrl?: string;
  /** A TMS client bound to one tenant's key. */
  tmsFor(tenantId: string): TmsClient;
  /** A key that the TMS does not know: nothing of it stays, unless there are parcels of that tenant. */
  forgetTenant(tenantId: string): void;
  /** The part of the shared time that the look before a write may take. The rest is left for the write. */
  lookMs?: number;
  pincodeCache: Map<string, { ok: boolean; at: number }>;
  /** Per conversation. */
  pincodeChecks: Throttle;
  locks: Map<string, Promise<unknown>>;
  /** Open live streams, by caller. */
  streams: Map<string, number>;
  /** By lock: how to end a retry early when a customer or the desk comes and waits behind it. */
  hurry: Map<string, AbortController>;
  /** How long our own answers take. */
  latency: Latency;
  /** Counters for the reliability panel that are not TMS call counts. */
  stats: {
    duplicatesPrevented: number;
    verifiedByReadBack: number;
    llmCalls: number;
    llmFallbacks: number;
    alertsSent: number;
    alertsFailed: number;
    alertsHeldBack: number;
  };
};

export function createCtx(
  config: Config,
  overrides: Partial<Pick<Ctx, 'llm' | 'now'>> & { fetchImpl?: typeof fetch; db?: Db; sleep?: (ms: number) => Promise<void> } = {},
): Ctx {
  const db = overrides.db ?? openDb(config.dbPath);
  const limiter = new RateLimiter(config.tmsRatePerMin, config.tmsBackgroundPerMin);
  const clients = new Map<string, { key: string; client: TmsClient }>();
  const llm =
    overrides.llm !== undefined
      ? overrides.llm
      : config.llmApiKey
        ? new GroqIntentModel(config.llmApiKey, config.llmModel, config.llmTimeoutMs)
        : null;
  const now = overrides.now ?? (() => new Date());
  const bus = new EventEmitter();
  bus.setMaxListeners(500);
  return {
    config,
    db,
    limiter,
    standInUrl: undefined,
    llm,
    now,
    bus,
    pincodeCache: new Map(),
    pincodeChecks: throttle({ now }, 5),
    locks: new Map(),
    streams: new Map(),
    hurry: new Map(),
    latency: new Latency(),
    stats: { duplicatesPrevented: 0, verifiedByReadBack: 0, llmCalls: 0, llmFallbacks: 0, alertsSent: 0, alertsFailed: 0, alertsHeldBack: 0 },
    tmsFor(tenantId) {
      const row = db.get<{ api_key_enc: string; is_own: number; stand_in_url: string | null }>(
        'SELECT api_key_enc, is_own, stand_in_url FROM tenants WHERE id = ?',
        tenantId,
      );
      if (!row) throw new Error('unknown tenant');
      const known = clients.get(tenantId);
      let c = known?.key === row.api_key_enc ? known.client : undefined; // our own key may be replaced in place
      if (!c) {
        c = new TmsClient({
          baseUrl: row.stand_in_url ?? config.tmsBaseUrl,
          apiKey: decrypt(row.api_key_enc, config.appSecret),
          limiter,
          limiterKey: tenantId,
          requestTimeoutMs: config.tmsRequestTimeoutMs,
          // A customer on our own chat should hear back within seconds. The organisers' tests spend the same
          // 30 calls a minute as we do on their key, so there we wait for the next minute instead of failing.
          deadlineMs: row.is_own ? config.tmsDeadlineMs : config.tmsTesterDeadlineMs,
          fetchImpl: !row.stand_in_url ? overrides.fetchImpl : row.stand_in_url === this.standInUrl ? undefined : goneStandIn,
          sleep: overrides.sleep, // tests pass a no-wait sleep so retries run instantly
        });
        if (clients.size >= 1000) clients.delete(clients.keys().next().value!); // holds no state: it is made anew when needed
        clients.set(tenantId, { key: row.api_key_enc, client: c });
      }
      return c;
    },
    forgetTenant(tenantId) {
      const { changes } = db.run(
        'DELETE FROM tenants WHERE id = ? AND is_own = 0 AND NOT EXISTS (SELECT 1 FROM shipments WHERE tenant_id = tenants.id)',
        tenantId,
      );
      if (!changes) return;
      clients.delete(tenantId);
      limiter.forget(tenantId);
    },
  };
}

/**
 * The context for one customer message: all its TMS calls share `ms`, so the answer comes in a bounded time even when the
 * TMS hangs. With a deadline of its own for every call, four calls in one message added up to two minutes.
 */
export function withDeadline(ctx: Ctx, ms: number, calm = false, hurry?: AbortSignal): Ctx {
  const patience = { startedAt: Date.now(), ms, waited: 0, hurry };
  return { ...ctx, lookMs: ms * 0.6, tmsFor: (tenantId) => ctx.tmsFor(tenantId).sharing(patience, calm) };
}

/** Waits until the messages and writes we are in the middle of are done, or the time is up. For a restart. */
export async function drain(ctx: Ctx, ms: number): Promise<void> {
  for (const end = Date.now() + ms; ctx.locks.size && Date.now() < end;)
    await Promise.race([Promise.allSettled([...ctx.locks.values()]), new Promise((r) => setTimeout(r, end - Date.now()).unref())]);
}

/** Runs fn alone for this key. Two messages for the same conversation are handled one after the other. */
export async function withLock<T>(ctx: Ctx, key: string, fn: () => Promise<T>): Promise<T> {
  ctx.hurry.get(key)?.abort();
  const prev = ctx.locks.get(key) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  ctx.locks.set(key, run);
  try {
    return await run;
  } finally {
    if (ctx.locks.get(key) === run) ctx.locks.delete(key);
  }
}
