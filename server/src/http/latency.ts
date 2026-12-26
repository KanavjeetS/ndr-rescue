// How long our own answers take. The average hides the slow ones: "95 of 100 were faster than this" (p95) shows them.
// Once the desk's figures took 12 seconds on the live link and no counter said so.
import type { FastifyInstance } from 'fastify';
import { log } from '../log.ts';

/** What we time, by route. The hooks of the organisers' tests stand apart: they wait for the TMS on purpose. */
const GROUPS: [name: 'customer' | 'desk' | 'test_hooks', RegExp][] = [
  ['customer', /^\/api\/(chat|demo)/],
  ['desk', /^\/api\/ops/],
  ['test_hooks', /^\/api\/eval/],
];
/** The latest of each group. Enough for a p95, and little to sort. */
const KEEP = 500;
const SLOW_MS = 5_000;

export class Latency {
  private times = new Map<string, number[]>();
  add(group: string, ms: number): void {
    const list = this.times.get(group) ?? [];
    list.push(ms);
    if (list.length > KEEP) list.shift();
    this.times.set(group, list);
  }
  /** The time that `pct` of 100 answers stayed under, in ms. */
  report(): Record<string, { answers: number; p50: number; p95: number }> {
    return Object.fromEntries(
      [...this.times].map(([group, list]) => {
        const sorted = [...list].sort((a, b) => a - b);
        const at = (pct: number) => Math.round(sorted[Math.ceil((sorted.length * pct) / 100) - 1]);
        return [group, { answers: list.length, p50: at(50), p95: at(95) }];
      }),
    );
  }
}

/** Live streams are not timed: they are open for as long as somebody looks. They leave by `hijack`, which skips this hook's answer time. */
export function timeAnswers(app: FastifyInstance, latency: Latency): void {
  app.addHook('onResponse', async (req, reply) => {
    const route = req.routeOptions.url ?? '';
    const group = GROUPS.find(([, re]) => re.test(route))?.[0];
    if (!group || route.endsWith('/stream')) return;
    latency.add(group, reply.elapsedTime);
    // The route as it is written in the code: the address itself may hold the only key to a chat.
    if (reply.elapsedTime > SLOW_MS && group !== 'test_hooks')
      log('warn', 'slow answer', { route, ms: Math.round(reply.elapsedTime), status: reply.statusCode, request: req.id });
  });
}
