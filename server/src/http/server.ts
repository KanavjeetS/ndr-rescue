// Builds the HTTP server: health check, eval hooks, customer chat, ops console API, TMS webhook, static web app.
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Ctx } from '../app.ts';
import { registerEvalRoutes } from './eval.ts';
import { registerChatRoutes } from './chat.ts';
import { registerOpsRoutes } from './ops.ts';
import { registerDemoRoutes } from './demo.ts';
import { handleWebhook, isNews, lastPoll } from '../ingest.ts';
import { throttle } from './throttle.ts';
import { compressAnswers } from './compress.ts';
import { timeAnswers } from './latency.ts';
import { TmsUnavailable } from '../tms/client.ts';
import { RateBudgetError } from '../tms/rateLimiter.ts';
import { log } from '../log.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Scripts, styles, fonts and calls come from us alone. Should somebody ever get a script into a page, the browser will not run it.
 *  vercel.json holds the same line for the second address. */
export const ONLY_OURS = "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";

export async function buildServer(ctx: Ctx): Promise<FastifyInstance> {
  // Fastify's own request logging is off: it would print URLs and bodies. We log through log.ts only.
  // The host's proxy is the one hop in front of us; its last X-Forwarded-For entry is the real caller.
  const app = Fastify({
    logger: false,
    bodyLimit: 256 * 1024,
    requestTimeout: 30_000, // to send us the request. Our answer may take longer
    trustProxy: (_addr, hop) => hop < 1,
    forceCloseConnections: true,
    genReqId: () => randomUUID(),
  }); // open live streams must not hold up a restart
  timeAnswers(app, ctx.latency);

  app.setErrorHandler((err: unknown, req, reply) => {
    const e = err as { name?: string; message?: string; statusCode?: number; stack?: string };
    // All our calls of this minute are used up: nothing is broken, and in a minute it works again.
    if (err instanceof RateBudgetError)
      return reply.code(503).header('Retry-After', '60').send({ error: 'The delivery system is busy. Please try again in a minute.' });
    // The TMS keeps failing. Ours works, so say whose fault it is and what to do.
    if (err instanceof TmsUnavailable)
      return reply.code(503).header('Retry-After', '60').send({ error: 'the TMS does not answer right now, please try again in a few minutes' });
    // {"toString": 1} where a text belongs: their request is odd, and our server is fine.
    if (e.name === 'TypeError' && /convert object to primitive/.test(e.message ?? ''))
      return reply.code(400).send({ error: 'every field must be plain text' });
    const clientError = typeof e.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 500;
    // Not the message: it can quote what was sent to us, a key included. The name and the place in the code are enough.
    log('error', 'request failed', {
      error: e.name ?? 'unknown',
      status: e.statusCode ?? 500,
      route: req.routeOptions.url,
      request: req.id,
      at: (e.stack ?? '')
        .split('\n')
        .filter((l) => /^\s+at /.test(l))
        .slice(0, 3)
        .map((l) => l.trim()),
    });
    reply.code(clientError ? e.statusCode! : 500).send({ error: clientError ? e.message : 'internal error' });
  });

  // Chats and desk figures are private and change by the second. No proxy or browser on the way may keep a copy:
  // a second front door (a CDN that passes /api on to us) caches what the origin does not mark.
  // The other three tell the browser: take a file for what we say it is, do not tell other sites which chat somebody came from
  // (its link is the only key to it), and do not show our pages inside a page of somebody else.
  app.addHook('onSend', async (req, reply) => {
    // The id stands in our log beside what went wrong with this request.
    reply.headers({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'SAMEORIGIN', 'x-request-id': req.id });
    reply.header('content-security-policy', ONLY_OURS);
    if (ctx.config.onRailway) reply.header('strict-transport-security', 'max-age=31536000');
    if (req.url.startsWith('/api/') || req.url === '/health') reply.header('cache-control', 'no-store');
  });

  compressAnswers(app);

  app.get('/health', async () => ({
    ok: true,
    version: ctx.config.version,
    eval_hooks: ctx.config.evalHooksEnabled,
    llm: ctx.llm ? 'on' : 'off',
    desk_alerts: ctx.config.deskAlertUrl ? 'on' : 'off',
    ndr_feed_read: lastPoll(ctx),
    time: ctx.now().toISOString(),
  }));

  registerEvalRoutes(app, ctx);
  registerChatRoutes(app, ctx);
  registerOpsRoutes(app, ctx);
  registerDemoRoutes(app, ctx);

  // ndr.created from the TMS. Always 200, and before we ask the TMS anything: it may be slow, and a sender that waits sends again.
  // What fails after the answer, or is cut off by a restart, comes with the poller, which reads the whole feed.
  // Anyone can post here and each new event costs one TMS call, so only a few a minute are followed up.
  const lookups = throttle(ctx, 6);
  const ingest = async (body: unknown) => {
    if (!lookups.allowed('all') || !isNews(ctx, body)) return;
    lookups.hit('all');
    await handleWebhook(ctx, body);
  };
  app.post('/api/tms/webhook', async (req) => {
    ingest(req.body).catch((err) => log('warn', 'webhook handling failed', { error: err instanceof Error ? err.message : String(err) }));
    return { ok: true };
  });

  // The built React app, if present. Unknown non-API paths fall through to index.html (client-side routes).
  const webDir = join(HERE, '..', '..', '..', 'web', 'dist');
  if (existsSync(join(webDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: webDir,
      preCompressed: true, // the .br files that the build puts beside the others
      // Their names change with their content, so a browser may keep them for good. The page that names them is asked for each time.
      setHeaders: (reply, path) => {
        if (/[\\/]assets[\\/]/.test(path)) reply.header('cache-control', 'public, max-age=31536000, immutable');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      // A script of an older version is gone, and a page in its place would only confuse the browser.
      if (/^\/(api|assets)\//.test(req.url)) return reply.code(404).send({ error: 'not found' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}
