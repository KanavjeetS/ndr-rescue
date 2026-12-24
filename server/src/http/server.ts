// Builds the HTTP server: health check, eval hooks, customer chat, ops console API, TMS webhook, static web app.
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Ctx } from '../app.ts';
import { registerEvalRoutes } from './eval.ts';
import { registerChatRoutes } from './chat.ts';
import { registerOpsRoutes } from './ops.ts';
import { registerDemoRoutes } from './demo.ts';
import { handleWebhook } from '../ingest.ts';
import { log } from '../log.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

export async function buildServer(ctx: Ctx): Promise<FastifyInstance> {
  // Fastify's own request logging is off: it would print URLs and bodies. We log through log.ts only.
  // The host's proxy is the one hop in front of us; its last X-Forwarded-For entry is the real caller.
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: (_addr, hop) => hop < 1 });

  app.setErrorHandler((err: unknown, _req, reply) => {
    const e = err as { message?: string; statusCode?: number };
    const clientError = typeof e.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 500;
    log('error', 'request failed', { error: e.message ?? 'unknown' });
    reply.code(clientError ? e.statusCode! : 500).send({ error: clientError ? e.message : 'internal error' });
  });

  app.get('/health', async () => ({ ok: true, eval_hooks: ctx.config.evalHooksEnabled, llm: ctx.llm ? 'on' : 'off', time: ctx.now().toISOString() }));

  registerEvalRoutes(app, ctx);
  registerChatRoutes(app, ctx);
  registerOpsRoutes(app, ctx);
  registerDemoRoutes(app, ctx);

  // ndr.created from the TMS. Always 200 quickly: the poller is the safety net, not a retry storm.
  app.post('/api/tms/webhook', async (req) => {
    try {
      return { ok: true, created: await handleWebhook(ctx, req.body) };
    } catch (err) {
      log('warn', 'webhook handling failed', { error: err instanceof Error ? err.message : String(err) });
      return { ok: true, created: false };
    }
  });

  // The built React app, if present. Unknown non-API paths fall through to index.html (client-side routes).
  const webDir = join(HERE, '..', '..', '..', 'web', 'dist');
  if (existsSync(join(webDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: webDir });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not found' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}
