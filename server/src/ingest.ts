// How NDR events reach us from our own TMS tenant: a webhook for speed, a poller for certainty.
// The TMS engineer's warning was that the webhook drops events, so the poller sweeps the whole
// open feed continuously. Both paths end in ingestNdr(), which is idempotent on the NDR id.
import { withLock, type Ctx } from './app.ts';
import type { Ndr } from './types.ts';
import { startConversation } from './agent/contact.ts';
import { recordOptOut, upsertShipment, upsertTenant } from './agent/store.ts';
import { tenantIdFor } from './crypto.ts';
import { TmsUnavailable } from './tms/client.ts';
import { RateBudgetError } from './tms/rateLimiter.ts';
import { log } from './log.ts';
import { lookBeforeReminder } from './writeback/outbox.ts';

/** Our own tenant, or null when no key is configured (the app then only serves the eval hooks and demo). */
export function ownTenantId(ctx: Ctx): string | null {
  return ctx.config.ownTmsKey ? upsertTenant(ctx, ctx.config.ownTmsKey, true) : null;
}

/** Stores the NDR and opens the conversation, once. Returns true when it was new. */
export function ingestNdr(ctx: Ctx, tenantId: string, ndr: Ndr, source: 'live' | 'demo' = 'live', stopped = false): boolean {
  if (!ndr.awb || !ndr.ndr_id) return false;
  // Both or none: a parcel that is stored without its chat is not new to the next sweep, and nobody would ever write to that customer.
  return ctx.db.atomic(() => {
    const { shipment, created } = upsertShipment(ctx, tenantId, ndr);
    if (created && stopped) recordOptOut(ctx, shipment, source);
    if (created) startConversation(ctx, shipment, source);
    return created;
  });
}

/**
 * They may have said STOP to somebody else, and only the TMS knows. One look before our first message, while there is room for it:
 * when hundreds of failures come in at once, waiting for a look at each would take hours. Then the TMS tells us with the first write.
 */
async function stoppedAlready(ctx: Ctx, tenantId: string, ndr: Ndr): Promise<{ stopped?: boolean; silent?: boolean }> {
  if (ctx.db.get('SELECT 1 AS x FROM shipments WHERE awb = ? AND ndr_id = ?', ndr.awb, ndr.ndr_id) || !ctx.limiter.hasRoom(tenantId, 1)) return {};
  return lookBeforeReminder(ctx, { tenant_id: tenantId, awb: ndr.awb });
}

export function kvGet(ctx: Ctx, key: string): string | undefined {
  return ctx.db.get<{ value: string }>('SELECT value FROM kv WHERE key = ?', key)?.value;
}
export function kvSet(ctx: Ctx, key: string, value: string): void {
  ctx.db.run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

/** When our own feed of failed deliveries was last read. */
export const lastPoll = (ctx: Ctx): string | null => kvGet(ctx, 'poll_read_at') ?? null;

/**
 * One polling pass: read up to `maxPages` pages of the open-NDR feed, starting where the last pass stopped.
 * The page cursor is stored, so a restart resumes the sweep. At the end of the feed it wraps to page 1.
 * Polling is background work with four calls a minute of its own (rateLimiter.ts): it cannot starve the bookings, nor they the feed.
 */
export async function pollOnce(ctx: Ctx, maxPages = 4): Promise<{ pages: number; created: number }> {
  const tenantId = ownTenantId(ctx);
  if (!tenantId) return { pages: 0, created: 0 };
  const tms = ctx.tmsFor(tenantId);
  let page = Number(kvGet(ctx, 'poll_page') ?? 1) || 1;
  let pages = 0;
  let created = 0;
  let empty = 0;
  while (pages < maxPages) {
    let items: Ndr[];
    let nextPage: number | null;
    try {
      ({ items, nextPage } = await tms.listNdrPage('open', page, 'feed'));
    } catch (err) {
      if (!(err instanceof RateBudgetError) && !(err instanceof TmsUnavailable)) throw err;
      // No rate budget left for background work, or the TMS is down: stop here and resume from the same page next tick.
      // Refused with a 4xx: the page may be gone, because the feed got shorter. Asking for it again would stop us for good.
      if (err instanceof TmsUnavailable && err.status) page = 1;
      // A key that no longer works looks like a quiet day. /health and the numbers page show since when, and the log says it.
      if (err instanceof TmsUnavailable) log('warn', 'NDR feed not read', { http: err.status ?? null, last_read: lastPoll(ctx) });
      break;
    }
    pages++;
    kvSet(ctx, 'poll_read_at', ctx.now().toISOString());
    // Not while a visitor's test parcel is being made: the feed may show it before the demo has stored it as a test.
    await withLock(ctx, 'test-ndr:' + tenantId, async () => {
      let silent = false; // the TMS does not answer a look: do not wait for it at every parcel
      for (const ndr of items) {
        try {
          const seen: { stopped?: boolean; silent?: boolean } = silent ? {} : await stoppedAlready(ctx, tenantId, ndr);
          silent ||= seen.silent === true;
          if (ingestNdr(ctx, tenantId, ndr, 'live', seen.stopped)) created++;
        } catch (err) {
          // The page number is saved after the loop. Without this, one record that we cannot read would stop the feed for good.
          log('error', 'NDR skipped', { ndr_id: ndr.ndr_id, error: err instanceof Error ? err.name : 'unknown' });
        }
      }
    });
    // One empty page with more behind it is a gap. Two in a row, and we are past the end.
    empty = items.length ? 0 : empty + 1;
    if (nextPage === null || empty > 1) {
      page = 1;
      kvSet(ctx, 'poll_sweeps', String(Number(kvGet(ctx, 'poll_sweeps') ?? 0) + 1));
      break;
    }
    page = nextPage;
  }
  kvSet(ctx, 'poll_page', String(page));
  if (created > 0) log('info', 'poll ingested NDRs', { pages, created });
  return { pages, created };
}

/** The payload shape of ndr.created is undocumented, so accept the common ones. */
function named(body: any): { awb: string; ndrId: string } {
  const raw = body?.data ?? body?.ndr ?? body?.payload ?? body;
  return { awb: String(raw?.awb ?? body?.awb ?? ''), ndrId: String(raw?.ndr_id ?? '') };
}

/** An event for an NDR that we do not have yet. */
export function isNews(ctx: Ctx, body: unknown): boolean {
  const { awb, ndrId } = named(body);
  return Boolean(awb) && !(ndrId && ctx.db.get('SELECT 1 AS x FROM shipments WHERE awb = ? AND ndr_id = ?', awb, ndrId));
}

/** The TMS calls this for ndr.created. */
export async function handleWebhook(ctx: Ctx, body: unknown): Promise<boolean> {
  const tenantId = ownTenantId(ctx);
  const { awb } = named(body);
  if (!tenantId || !awb) return false;
  // Never trust the webhook body for customer data: anyone can post here. Read the NDR from the TMS with our own key.
  // Background: whoever posts junk here must not use up the calls that the feed has for itself. What we miss, the feed brings.
  const ndr = await ctx.tmsFor(tenantId).getNdrByAwb(awb, 'background');
  // A test NDR made from our own console is being ingested by that request; let it finish first.
  return ndr
    ? withLock(ctx, 'test-ndr:' + tenantId, async () => ingestNdr(ctx, tenantId, ndr, 'live', (await stoppedAlready(ctx, tenantId, ndr)).stopped))
    : false;
}

/** Tells the TMS where to send ndr.created events. Done once per key and public URL: nobody has told the TMS for a new key. */
export async function registerWebhook(ctx: Ctx): Promise<void> {
  const tenantId = ownTenantId(ctx);
  if (!tenantId || !ctx.config.publicUrl) return;
  const url = ctx.config.publicUrl + '/api/tms/webhook';
  const done = `${tenantIdFor(ctx.config.ownTmsKey!)} ${url}`; // a hash of the key, never the key itself
  if (kvGet(ctx, 'webhook_url') === done) return;
  try {
    const r = await ctx.tmsFor(tenantId).registerWebhook(url);
    if (r.status < 300) kvSet(ctx, 'webhook_url', done);
    log('info', 'webhook registration', { status: r.status });
  } catch (err) {
    log('warn', 'webhook registration failed; polling still covers ingestion', { error: err instanceof Error ? err.message : String(err) });
  }
}
