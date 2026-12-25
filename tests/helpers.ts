// Shared test rig: a fake TMS, an in-memory app wired to it, and a clock the test controls.
import { loadConfig, type Config } from '../server/src/config.ts';
import { createCtx } from '../server/src/app.ts';
import { buildServer } from '../server/src/http/server.ts';
import { setLogSink } from '../server/src/log.ts';
import { hookId } from '../server/src/crypto.ts';
import { handleInbound } from '../server/src/agent/engine.ts';
import { startConversation } from '../server/src/agent/contact.ts';
import { upsertShipment, upsertTenant } from '../server/src/agent/store.ts';
import type { IntentModel, LlmInput, LlmOutput } from '../server/src/nlu/llm.ts';
import { seededRandom, startFakeTms, type Chaos } from '../tools/fake-tms.ts';

export const MONDAY = '2026-12-28T04:30:00Z'; // 10:00 IST
export const FRIDAY = '2026-12-25T04:30:00Z';
export const SATURDAY = '2026-12-26T04:30:00Z';

/** For work that goes on after an answer. Waits for what it does, not for a time that we guess. */
export async function until(done: () => boolean): Promise<void> {
  for (const end = Date.now() + 10_000; !done();) {
    if (Date.now() > end) throw new Error('still not done after 10 s');
    await new Promise((r) => setTimeout(r, 2));
  }
}

/** A stand-in LLM that records exactly what it was shown. */
export class FakeLlm implements IntentModel {
  seen: LlmInput[] = [];
  constructor(private answer: (input: LlmInput) => Partial<LlmOutput> | null) {}
  async extract(input: LlmInput) {
    this.seen.push(input);
    const a = this.answer(input);
    if (!a) return null;
    return {
      output: { intent: 'unclear', topic: 'none', day: 'none', slot: 'none', language: 'en', ...a } as LlmOutput,
      usage: { model: 'fake', inputTokens: 900, outputTokens: 40, latencyMs: 5 },
    };
  }
}

export async function rig(
  opts: {
    startAt?: string;
    chaos?: Partial<Chaos>;
    llm?: IntentModel | null;
    config?: Partial<Config>;
    ownTenantSeed?: number;
    fetchImpl?: typeof fetch;
  } = {},
) {
  const clock = { t: Date.parse(opts.startAt ?? MONDAY) };
  const logs: string[] = [];
  setLogSink((l) => logs.push(l));
  const fake = await startFakeTms({ now: () => clock.t, random: seededRandom(), chaos: opts.chaos, ratePerMin: 1_000_000 });
  const key = fake.createTenant('test', opts.ownTenantSeed ?? 0);
  const config: Config = {
    ...loadConfig({}),
    tmsBaseUrl: fake.url,
    evalHooksEnabled: true,
    dbPath: ':memory:',
    tmsRatePerMin: 1_000_000,
    tmsBackgroundPerMin: 1_000_000,
    opsPassword: 'a-password-of-our-own',
    tmsDeadlineMs: 120_000,
    reminderAfterSec: 3600,
    handoffAfterSec: 3600,
    ownTmsKey: opts.ownTenantSeed ? key : '',
    ...opts.config,
  };
  const ctx = createCtx(config, { now: () => new Date(clock.t), llm: opts.llm ?? null, sleep: async () => undefined, fetchImpl: opts.fetchImpl });
  const app = await buildServer(ctx);
  const call = async (method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, token?: string) => {
    const r = await app.inject({ method, url, payload: body as object, headers: token ? { authorization: 'Bearer ' + token } : {} });
    return { status: r.statusCode, json: (r.body ? r.json() : null) as any };
  };
  return {
    clock,
    logs,
    fake,
    key,
    ctx,
    app,
    call,
    tenant: () => fake.tenant(key),
    /** Creates an NDR in the fake TMS, the way the organisers' tests create one in theirs. */
    async newNdr(body: Record<string, unknown> = {}): Promise<string> {
      const saved = { ...fake.chaos };
      Object.assign(fake.chaos, { errorRate: 0, lostResponseRate: 0 });
      const r = await fetch(fake.url + '/v1/sandbox/ndr', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: 'en', city: 'Pune', ...body }),
      });
      Object.assign(fake.chaos, saved);
      return ((await r.json()) as { awb: string }).awb;
    },
    async start(awb: string): Promise<{ id: string; messages: string[] }> {
      const r = await call('POST', '/api/eval/conversations', { awb, tms_api_key: key });
      return { id: r.json.conversation_id?.replace(/-[^-]*$/, ''), messages: (r.json.messages ?? []).map((m: { text: string }) => m.text) };
    },
    /** Opens the chat as real traffic, the way the poller does, instead of through the eval hook. */
    async live(awb: string): Promise<{ id: string; token: string }> {
      const tenant = upsertTenant(ctx, key);
      const ndr = (await ctx.tmsFor(tenant).getNdrByAwb(awb))!;
      const { conv } = startConversation(ctx, upsertShipment(ctx, tenant, ndr).shipment, 'live');
      return { id: conv.id, token: conv.chat_token };
    },
    async say(id: string, text: string): Promise<string[]> {
      // The hook speaks only for the chats it opened. For all others we are the customer's own page.
      if (ctx.db.get<{ source: string }>('SELECT source FROM conversations WHERE id = ?', id)?.source !== 'eval') return handleInbound(ctx, id, text);
      const r = await call('POST', `/api/eval/conversations/${hookId(id, config.appSecret)}/messages`, { text });
      return (r.json.messages ?? []).map((m: { text: string }) => m.text);
    },
    applied: (awb: string) => fake.tenant(key).applied.filter((w) => w.awb === awb),
    state: (id: string) =>
      ctx.db.get<{ state: string; outcome: string | null; language: string; flag: string }>(
        'SELECT state, outcome, language, flag FROM conversations WHERE id = ?',
        id,
      )!,
    async close() {
      await app.close();
      await fake.close();
      setLogSink((l) => process.stdout.write(l + '\n'));
    },
  };
}
