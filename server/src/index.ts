// Entry point: load config, open the database, start the HTTP server and the background jobs.
import { DEFAULT_OPS_PASSWORD, loadConfig } from './config.ts';
import { createCtx } from './app.ts';
import { buildServer } from './http/server.ts';
import { startScheduler } from './scheduler.ts';
import { ownTenantId, pollOnce, registerWebhook } from './ingest.ts';
import { reconcileOnce } from './reconcile.ts';
import { startDeskAlerts } from './alerts.ts';
import { log } from './log.ts';
import { ruleUnderstand } from './nlu/rules.ts';

// Local development keeps its settings in .env. Hosts set real variables, which win over the file.
try {
  process.loadEnvFile();
} catch {
  /* no .env file: fine */
}

const config = loadConfig();
const ctx = createCtx(config);
startDeskAlerts(ctx);
const app = await buildServer(ctx);

// The first message in each script pays for compiling the word lists, a second or two. We pay it here, before anybody writes.
for (const text of ['hello, flat 12, tomorrow evening', 'कल शाम को आ जाओ', 'நாளை மாலை வாங்க', 'kal ghar pe nahi hu', 'yes and call me first'])
  for (const pending of [null, { action: 'rto' as const }])
    ruleUnderstand(text, { state: pending ? 'AWAITING_CONFIRM' : 'AWAITING_REPLY', pending, reason: 'ADDRESS_ISSUE', now: new Date() });

await app.listen({ port: config.port, host: '0.0.0.0' });
log('info', 'server started', {
  port: config.port,
  eval_hooks: config.evalHooksEnabled,
  llm: config.llmApiKey ? config.llmModel : 'none',
  own_tenant: Boolean(config.ownTmsKey),
  desk_alerts: Boolean(config.deskAlertUrl),
});

if (config.opsPassword === DEFAULT_OPS_PASSWORD) log('warn', 'the desk is open to everybody: set OPS_PASSWORD before real customers come in');

// Live ingestion runs only when we have our own TMS key. The eval hooks work without one.
const extraJobs = ownTenantId(ctx)
  ? [
      { everySec: config.pollIntervalSec, name: 'poll-ndr', run: () => pollOnce(ctx) },
      { everySec: 60, name: 'reconcile', run: () => reconcileOnce(ctx) },
    ]
  : [];
const stopScheduler = startScheduler(ctx, extraJobs);
if (extraJobs.length) {
  void registerWebhook(ctx);
  void pollOnce(ctx).catch((err) => log('warn', 'first poll failed', { error: err instanceof Error ? err.message : String(err) }));
}

// Finish in-flight requests on deploy or restart. Unfinished TMS writes stay in the outbox and are resumed.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, async () => {
    log('info', 'shutting down', { signal });
    stopScheduler();
    await app.close();
    ctx.db.close();
    process.exit(0);
  });
}
