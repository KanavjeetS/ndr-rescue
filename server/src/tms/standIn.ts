// A TMS of our own for visitors of the public demo, for the hours in which the organisers' sandbox gives no test parcels.
// It is the fake TMS that our tests use, started inside this process the first time somebody asks for it. It is never
// chosen for anybody: the start page offers it while the sandbox fails, and the chat and the desk say so on the screen.
// Real parcels, the poller, the webhook and the organisers' tests cannot reach it.
import { upsertTenant } from '../agent/store.ts';
import type { Ctx } from '../app.ts';

/** The tenant of the stand-in. A new one per process, because what the stand-in holds ends with the process. */
export function standInFor(ctx: Ctx): { tenant(): Promise<string>; close(): Promise<void> } {
  let started: Promise<{ tenantId: string; close(): Promise<void> }> | undefined;
  const start = async () => {
    const { startFakeTms } = await import('../../../tools/fake-tms.ts');
    const fake = await startFakeTms({ now: () => ctx.now().getTime() });
    const tenantId = upsertTenant(ctx, fake.createTenant('stand-in'), true);
    ctx.db.run('UPDATE tenants SET stand_in_url = ? WHERE id = ?', fake.url, tenantId);
    ctx.standInUrl = fake.url;
    return { tenantId, close: () => fake.close() };
  };
  return {
    tenant: async () => (await (started ??= start())).tenantId,
    close: async () => (await started)?.close(),
  };
}

export const onStandIn = (ctx: Ctx, tenantId: string): boolean =>
  Boolean(ctx.db.get('SELECT 1 AS x FROM tenants WHERE id = ? AND stand_in_url IS NOT NULL', tenantId));

/** Its process has ended, and with it all that it held. Nothing that waits for it will ever land. */
export const standInIsGone = (ctx: Ctx, tenantId: string): boolean => {
  const url = ctx.db.get<{ u: string | null }>('SELECT stand_in_url AS u FROM tenants WHERE id = ?', tenantId)?.u;
  return Boolean(url) && url !== ctx.standInUrl;
};

/** The stand-in of a process that has ended: it knows no parcel any more. A clear answer, so that nothing is sent to it again and again. */
export const goneStandIn: typeof fetch = async () =>
  Response.json({ error: { code: 'NOT_FOUND', message: 'the stand-in TMS was restarted' } }, { status: 404 });
