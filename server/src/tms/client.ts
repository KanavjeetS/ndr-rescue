// The only place that talks HTTP to the TMS.
// It adds four things on top of fetch: the rate limit, retries with backoff,
// pagination, and the Idempotency-Key header on every write.
import type { Ndr, Slot } from '../types.ts';
import { RateLimiter, type Priority } from './rateLimiter.ts';

export class TmsUnavailable extends Error {
  constructor(message: string) {
    super(message);
  }
}

export type TmsResponse = { status: number; json: any };

/** Counters shown on the reliability panel. Shared by every client in the process. */
export const tmsStats = {
  calls: 0,
  retries: 0,
  http5xx: 0,
  http429: 0,
  timeouts: 0,
  recovered: 0, // operations that failed at least once and then succeeded
  gaveUp: 0,
};

export type TmsOptions = {
  baseUrl: string;
  apiKey: string;
  limiter: RateLimiter;
  /** Key the limiter uses. We pass the tenant id so the raw API key never becomes a map key in logs. */
  limiterKey: string;
  requestTimeoutMs: number;
  deadlineMs: number;
  maxAttempts?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

type CallOpts = { body?: unknown; idemKey?: string; priority?: Priority; traceId?: string; deadlineMs?: number };

export class TmsClient {
  private fetchImpl: typeof fetch;
  private now: () => number;
  private sleep: (ms: number) => Promise<void>;
  private maxAttempts: number;

  constructor(private o: TmsOptions) {
    this.fetchImpl = o.fetchImpl ?? fetch;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxAttempts = o.maxAttempts ?? 6;
  }

  /**
   * One logical operation against the TMS.
   * Retries on 5xx, 429 and network errors, always with the same Idempotency-Key, so a write
   * that succeeded but whose response was lost is recognised by the TMS and not applied twice.
   * A 4xx other than 429 is a real answer ("that pincode is not served") and is returned, not retried.
   */
  async call(method: 'GET' | 'POST', path: string, opts: CallOpts = {}): Promise<TmsResponse> {
    const deadlineAt = this.now() + (opts.deadlineMs ?? this.o.deadlineMs);
    const priority = opts.priority ?? 'interactive';
    let lastError = 'no attempt made';
    let failedOnce = false;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      await this.o.limiter.acquire(this.o.limiterKey, priority, deadlineAt);
      tmsStats.calls++;
      if (attempt > 1) tmsStats.retries++;
      try {
        const headers: Record<string, string> = { Authorization: `Bearer ${this.o.apiKey}`, Accept: 'application/json' };
        if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
        if (opts.idemKey) headers['Idempotency-Key'] = opts.idemKey;
        if (opts.traceId) headers['X-Request-Id'] = opts.traceId;
        const timeLeft = Math.max(500, Math.min(this.o.requestTimeoutMs, deadlineAt - this.now()));
        const res = await this.fetchImpl(this.o.baseUrl + path, {
          method,
          headers,
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
          signal: AbortSignal.timeout(timeLeft),
        });
        const text = await res.text();
        let json: any = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = { raw: text.slice(0, 200) };
        }
        if (res.status === 429) {
          tmsStats.http429++;
          const retryAfter = Number(res.headers.get('retry-after'));
          const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000;
          this.o.limiter.block(this.o.limiterKey, waitMs);
          lastError = 'HTTP 429';
          failedOnce = true;
          if (this.now() + waitMs > deadlineAt) break;
          attempt--; // nothing was processed, so it does not count as a try; the deadline still ends the loop
          continue; // the limiter now makes us wait out Retry-After
        }
        if (res.status >= 500) {
          tmsStats.http5xx++;
          lastError = `HTTP ${res.status}`;
          failedOnce = true;
        } else {
          if (failedOnce) tmsStats.recovered++;
          return { status: res.status, json };
        }
      } catch (err) {
        tmsStats.timeouts++;
        lastError = err instanceof Error ? err.name + ': ' + err.message : 'network error';
        failedOnce = true;
      }
      // Exponential backoff with full jitter: 0.3s, 0.6s, 1.2s, 2.4s ... capped at 4s.
      const backoff = Math.min(4000, 300 * 2 ** (attempt - 1));
      const waitMs = Math.round(backoff / 2 + Math.random() * (backoff / 2));
      if (this.now() + waitMs > deadlineAt) break;
      await this.sleep(waitMs);
    }
    tmsStats.gaveUp++;
    throw new TmsUnavailable(lastError);
  }

  // ---- reads ---------------------------------------------------------------

  async getNdrByAwb(awb: string, priority: Priority = 'interactive'): Promise<Ndr | null> {
    const r = await this.call('GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`, { priority });
    if (r.status === 404) return null;
    if (r.status >= 400) throw new TmsUnavailable(`NDR read failed with HTTP ${r.status}`);
    const rows = extractList(r.json);
    const hit = rows.find((x) => x && x.awb === awb) ?? rows[0];
    return hit ? normaliseNdr(hit) : null;
  }

  /** One page of the NDR feed. The caller follows next_page until it is null. */
  async listNdrPage(status: 'open' | 'closed', page: number, priority: Priority = 'background'): Promise<{ items: Ndr[]; nextPage: number | null }> {
    const r = await this.call('GET', `/v1/ndr?status=${status}&page=${page}&per_page=50`, { priority });
    if (r.status >= 400) throw new TmsUnavailable(`NDR list failed with HTTP ${r.status}`);
    const items = extractList(r.json).map(normaliseNdr);
    const next = r.json && typeof r.json === 'object' ? r.json.next_page : null;
    return { items, nextPage: typeof next === 'number' ? next : next ? Number(next) || null : null };
  }

  async getShipment(awb: string, priority: Priority = 'interactive'): Promise<TmsResponse> {
    return this.call('GET', `/v1/shipments/${encodeURIComponent(awb)}`, { priority });
  }

  /** true = the TMS delivers there. A 404 or an explicit false means it does not. */
  async isPincodeServiceable(pincode: string): Promise<boolean> {
    const r = await this.call('GET', `/v1/pincodes/${encodeURIComponent(pincode)}`);
    if (r.status === 404 || r.status === 400 || r.status === 422) return false;
    if (r.status >= 400) throw new TmsUnavailable(`Pincode check failed with HTTP ${r.status}`);
    const j = r.json ?? {};
    for (const k of ['serviceable', 'is_serviceable', 'serviceability', 'served', 'deliverable']) {
      if (k in j) return j[k] === true || j[k] === 'yes' || j[k] === 'serviceable';
    }
    if (typeof j.status === 'string') return !/^(un|not|non)/i.test(j.status);
    return true;
  }

  // ---- writes: every one of them carries an idempotency key ------------------

  reattempt(awb: string, p: { date: string; slot: Slot; note: string }, idemKey: string, traceId?: string) {
    return this.call('POST', `/v1/shipments/${encodeURIComponent(awb)}/reattempt`, { body: p, idemKey, traceId });
  }
  updateAddress(awb: string, p: { line1: string; landmark: string; city: string; pincode: string }, idemKey: string, traceId?: string) {
    return this.call('POST', `/v1/shipments/${encodeURIComponent(awb)}/address`, { body: p, idemKey, traceId });
  }
  setPrepaid(awb: string, idemKey: string, traceId?: string) {
    return this.call('POST', `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`, { body: { mode: 'prepaid' }, idemKey, traceId });
  }
  requestRto(awb: string, p: { reason: string }, idemKey: string, traceId?: string) {
    return this.call('POST', `/v1/shipments/${encodeURIComponent(awb)}/rto`, { body: p, idemKey, traceId });
  }
  optOut(awb: string, idemKey: string, traceId?: string) {
    return this.call('POST', `/v1/shipments/${encodeURIComponent(awb)}/opt-out`, { body: {}, idemKey, traceId });
  }
  registerWebhook(url: string) {
    return this.call('POST', '/v1/webhooks', { body: { url }, priority: 'background' });
  }
  createTestNdr(p: { reason_code: string; language?: string; customer_name?: string }) {
    return this.call('POST', '/v1/sandbox/ndr', { body: p });
  }
}

/** The docs show no response shapes, so accept the common envelopes: a bare array, or one under a known key. */
export function extractList(json: any): any[] {
  if (Array.isArray(json)) return json;
  if (json && typeof json === 'object') {
    for (const k of ['data', 'items', 'results', 'ndrs', 'events', 'ndr']) {
      if (Array.isArray(json[k])) return json[k];
    }
    if (json.awb) return [json];
  }
  return [];
}

/** Flatten the nested NDR (customer{}, address{}, items[]) into one row. Missing fields become safe defaults. */
export function normaliseNdr(raw: any): Ndr {
  const c = raw.customer ?? {};
  const a = raw.address ?? {};
  const item = Array.isArray(raw.items) && raw.items[0] ? raw.items[0] : {};
  return {
    ndr_id: String(raw.ndr_id ?? raw.id ?? raw.awb ?? ''),
    awb: String(raw.awb ?? ''),
    brand: String(raw.brand ?? ''),
    reason_code: String(raw.reason_code ?? raw.reason ?? ''),
    courier_remark: String(raw.courier_remark ?? raw.remark ?? ''),
    attempt_no: Number(raw.attempt_no ?? 1),
    attempted_at: String(raw.attempted_at ?? ''),
    payment_mode: String(raw.payment_mode ?? 'COD'),
    cod_amount: Number(raw.cod_amount ?? 0),
    customer_name: String(c.name ?? raw.customer_name ?? ''),
    customer_phone: String(c.phone ?? raw.customer_phone ?? ''),
    preferred_language: c.preferred_language ?? raw.preferred_language ?? raw.language ?? null,
    line1: String(a.line1 ?? raw.line1 ?? ''),
    city: String(a.city ?? raw.city ?? ''),
    pincode: String(a.pincode ?? raw.pincode ?? ''),
    item_name: String(item.name ?? ''),
  };
}
