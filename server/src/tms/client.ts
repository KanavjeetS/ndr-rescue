// The only place that talks HTTP to the TMS.
// It adds four things on top of fetch: the rate limit, retries with backoff,
// pagination, and the Idempotency-Key header on every write.
import type { Ndr, Slot } from '../types.ts';
import { RateLimiter, type Hold, type Priority } from './rateLimiter.ts';

export class TmsUnavailable extends Error {
  /** `status`: the TMS did answer, but it refused a read. Asking the same again will not help. */
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export type TmsResponse = { status: number; json: any };

/** What one operation took: the calls sent, and what went wrong with those that failed. Filled in as it goes, so it survives an error.
 *  `calledOff` is asked when a call gets its turn under the rate limit: a STOP may have come during that wait. */
export type Sends = { tries: number; failures: string[]; calledOff?: () => boolean };
/** `calledOff` said yes when the turn of this call came, and nothing had been done yet: it was not sent. */
export class CalledOff extends Error {}

/** The one failure after which we know that nothing was done. After a 5xx, a timeout or a lost connection the write may have landed. */
const TOO_MANY = 'HTTP 429';

/** Retry-After in milliseconds: seconds, or the date form of HTTP. Undefined when it says nothing that we can use. */
export function pauseIn(header: string | null, now: number): number | undefined {
  const ms = Number(header) ? Number(header) * 1000 : Date.parse(header ?? '') - now;
  return ms > 0 ? ms : undefined;
}
export const mayHaveLanded = (s: Sends): boolean => s.failures.some((f) => f !== TOO_MANY);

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

/**
 * Time that all TMS calls for one customer message share, so that their deadlines do not add up. `ms` is our patience with
 * a silent TMS. Waiting for our turn under the rate limit is counted apart, in `waited`: then the TMS is well, only the
 * minute is used up, and it pays to wait. Both together never exceed the client's `deadlineMs`.
 */
export type Patience = { startedAt: number; ms: number; waited: number; /** Somebody waits behind this work: end it now. */ hurry?: AbortSignal };

export type TmsOptions = {
  baseUrl: string;
  apiKey: string;
  limiter: RateLimiter;
  /** Key the limiter uses. We pass the tenant id so the raw API key never becomes a map key in logs. */
  limiterKey: string;
  /** For the first try. Each further one waits that much longer: a TMS that is slow, not down, gets through on the second. */
  requestTimeoutMs: number;
  /** The longest that one operation may take, retries and waiting for our turn included. */
  deadlineMs: number;
  patience?: Patience;
  /** Calls that are kept for this client: its look and its booking belong together. */
  hold?: Hold;
  maxAttempts?: number;
  /** For the retry job: two tries and not six, from the calls that are left for background work. */
  calm?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

type CallOpts = {
  body?: unknown;
  idemKey?: string;
  priority?: Priority;
  traceId?: string;
  sends?: Sends;
  /** A limit for this call alone, on top of the shared one. */
  deadlineMs?: number;
  /** The part of the shared time (0 to 1) that is left for whatever comes after this call. */
  leave?: number;
};

export class TmsClient {
  private fetchImpl: typeof fetch;
  private now: () => number;
  private sleep: (ms: number) => Promise<void>;
  private maxAttempts: number;

  constructor(private o: TmsOptions) {
    this.fetchImpl = o.fetchImpl ?? fetch;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxAttempts = o.maxAttempts ?? (o.calm ? 2 : 6);
  }

  /** The same client, on time that it shares with the other calls for one customer message. */
  sharing(patience: Patience, calm = false): TmsClient {
    return new TmsClient({ ...this.o, patience, calm });
  }
  holding(hold: Hold | undefined): TmsClient {
    return hold ? new TmsClient({ ...this.o, hold }) : this;
  }

  /**
   * One logical operation against the TMS.
   * Retries on 5xx, 429 and network errors, always with the same Idempotency-Key, so a write
   * that succeeded but whose response was lost is recognised by the TMS and not applied twice.
   * A 4xx other than 429 is an answer ("that pincode is not served") and is returned, not retried. After a lost answer
   * it speaks for its own call only: `sends` tells the outbox that an earlier one may have landed.
   */
  async call(method: 'GET' | 'POST', path: string, opts: CallOpts = {}): Promise<TmsResponse> {
    const startedAt = this.now();
    const time = this.o.patience ?? { startedAt, ms: this.o.deadlineMs, waited: 0 };
    const sends = opts.sends ?? { tries: 0, failures: [] };
    const priority = this.o.calm ? 'background' : (opts.priority ?? 'interactive');
    const ownEnd = opts.deadlineMs === undefined ? Infinity : startedAt + opts.deadlineMs;
    const spare = time.ms * (opts.leave ?? 0);
    // Our turn under the rate limit must come by `lastTurn`, the answer by `deadline`.
    // A retry has no more time for its turn than for the rest: it holds the chat, and the other writes wait behind it.
    const lastTurn = Math.min(ownEnd, time.startedAt + (time.hurry ? time.ms : this.o.deadlineMs) - spare);
    const deadline = () => (time.hurry?.aborted ? 0 : Math.min(lastTurn, time.startedAt + time.ms + time.waited - spare));

    let tooMany = 0;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      const asked = this.now();
      if (asked >= deadline()) break;
      await this.o.limiter.acquire(this.o.limiterKey, priority, lastTurn, this.o.hold, time.hurry);
      time.waited += this.now() - asked;
      // Once a try may have landed, we go on: breaking off would only leave us not knowing.
      if (!mayHaveLanded(sends) && sends.calledOff?.()) throw new CalledOff();
      tmsStats.calls++;
      if (sends.tries++ > 0) tmsStats.retries++;
      try {
        const headers: Record<string, string> = { Authorization: `Bearer ${this.o.apiKey}`, Accept: 'application/json' };
        if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
        if (opts.idemKey) headers['Idempotency-Key'] = opts.idemKey;
        if (opts.traceId) headers['X-Request-Id'] = opts.traceId;
        const timeLeft = Math.max(500, Math.min(this.o.requestTimeoutMs * attempt, deadline() - this.now()));
        const res = await this.fetchImpl(this.o.baseUrl + path, {
          method,
          headers,
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
          signal: time.hurry ? AbortSignal.any([time.hurry, AbortSignal.timeout(timeLeft)]) : AbortSignal.timeout(timeLeft),
        });
        const text = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          // An empty body or a page of HTML: json stays null.
        }
        if (res.status === 429) {
          tmsStats.http429++;
          sends.failures.push(TOO_MANY);
          tooMany++;
          // The limit counts calls per minute, so no honest pause is longer. A wrong one must not lock the key for an hour.
          // Without a pause that we can read, ours doubles: 2, 4, 8 seconds ...
          const waitMs = Math.min(60_000, pauseIn(res.headers.get('retry-after'), this.now()) ?? 1000 * 2 ** tooMany);
          this.o.limiter.block(this.o.limiterKey, waitMs);
          if (this.now() + waitMs > lastTurn) break;
          attempt--; // nothing was processed, so it does not use up a try; the deadline still ends the loop
          continue; // the limiter now makes us wait out Retry-After
        }
        // A read that gets a 200 without JSON was answered by something in between, not by the TMS. "No NDR found" or "that
        // pincode is fine" would be a guess, so we ask again. For a write the outbox decides: it can look at the shipment.
        const noAnswer = method === 'GET' && res.ok && json === null;
        if (res.status < 500 && !noAnswer) {
          if (sends.failures.length) tmsStats.recovered++;
          return { status: res.status, json };
        }
        if (!noAnswer) tmsStats.http5xx++;
        sends.failures.push(noAnswer ? 'no JSON' : `HTTP ${res.status}`);
      } catch (err) {
        tmsStats.timeouts++;
        sends.failures.push(err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'connection lost');
      }
      // Exponential backoff with full jitter: 0.3s, 0.6s, 1.2s, 2.4s ... capped at 4s.
      const backoff = Math.min(4000, 300 * 2 ** (attempt - 1));
      const waitMs = Math.round(backoff / 2 + Math.random() * (backoff / 2));
      if (attempt === this.maxAttempts || this.now() + waitMs > deadline()) break;
      await this.sleep(waitMs);
    }
    tmsStats.gaveUp++;
    throw new TmsUnavailable(sends.failures.at(-1) ?? 'no time left for a call');
  }

  // ---- reads ---------------------------------------------------------------

  async getNdrByAwb(awb: string, priority: Priority = 'interactive'): Promise<Ndr | null> {
    const r = await this.call('GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`, { priority });
    if (r.status === 404) return null;
    if (r.status >= 400) throw new TmsUnavailable(`NDR read failed with HTTP ${r.status}`, r.status);
    const rows = extractList(r.json).map(normaliseNdr);
    const mine = rows.filter((n) => n.awb === awb);
    // A parcel can fail twice. The chat is about the latest failure, wherever it stands in the list.
    mine.sort((a, b) => b.attempted_at.localeCompare(a.attempted_at) || b.attempt_no - a.attempt_no);
    return mine[0] ?? null; // never another parcel, whatever the TMS lists
  }

  /** One page of the NDR feed. The caller follows next_page until it is null. */
  async listNdrPage(status: 'open' | 'closed', page: number, priority: Priority = 'background'): Promise<{ items: Ndr[]; nextPage: number | null }> {
    const r = await this.call('GET', `/v1/ndr?status=${status}&page=${page}&per_page=50`, { priority });
    if (r.status >= 400) throw new TmsUnavailable(`NDR list failed with HTTP ${r.status}`, r.status);
    const items = extractList(r.json).map(normaliseNdr);
    const next = r.json && typeof r.json === 'object' ? r.json.next_page : null;
    return { items, nextPage: typeof next === 'number' ? next : next ? Number(next) || null : null };
  }

  async getShipment(awb: string, priority: Priority = 'interactive', deadlineMs?: number): Promise<TmsResponse> {
    return this.call('GET', `/v1/shipments/${encodeURIComponent(awb)}`, { priority, deadlineMs });
  }

  /** true = the TMS delivers there. A 404 or an explicit false means it does not. */
  async isPincodeServiceable(pincode: string): Promise<boolean> {
    // Half of the time stays for the write that may follow: the TMS checks the pincode there as well.
    const r = await this.call('GET', `/v1/pincodes/${encodeURIComponent(pincode)}`, { leave: 0.5 });
    if (r.status === 404 || r.status === 400 || r.status === 422) return false;
    if (r.status >= 400) throw new TmsUnavailable(`Pincode check failed with HTTP ${r.status}`, r.status);
    const j = r.json ?? {};
    for (const k of ['serviceable', 'is_serviceable', 'serviceability', 'served', 'deliverable']) {
      if (k in j) return j[k] === true || j[k] === 'yes' || j[k] === 'serviceable';
    }
    if (typeof j.status === 'string') return !/^(un|not|non)/i.test(j.status);
    return true;
  }

  // ---- writes: every one of them carries an idempotency key ------------------

  /** Leaves some of the time for the read-back, the only thing that can settle a lost answer. */
  private write(awb: string, what: string, body: unknown, idemKey: string, traceId?: string, sends?: Sends) {
    return this.call('POST', `/v1/shipments/${encodeURIComponent(awb)}/${what}`, { body, idemKey, traceId, sends, leave: 0.15 });
  }
  reattempt(awb: string, p: { date: string; slot: Slot; note: string }, idemKey: string, traceId?: string, sends?: Sends) {
    return this.write(awb, 'reattempt', p, idemKey, traceId, sends);
  }
  updateAddress(
    awb: string,
    p: { line1: string; landmark: string; city: string; pincode: string },
    idemKey: string,
    traceId?: string,
    sends?: Sends,
  ) {
    return this.write(awb, 'address', p, idemKey, traceId, sends);
  }
  setPrepaid(awb: string, idemKey: string, traceId?: string, sends?: Sends) {
    return this.write(awb, 'payment-mode', { mode: 'prepaid' }, idemKey, traceId, sends);
  }
  requestRto(awb: string, p: { reason: string }, idemKey: string, traceId?: string, sends?: Sends) {
    return this.write(awb, 'rto', p, idemKey, traceId, sends);
  }
  optOut(awb: string, idemKey: string, traceId?: string, sends?: Sends) {
    return this.write(awb, 'opt-out', {}, idemKey, traceId, sends);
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
  // One empty record must not stop the feed for all that come after it.
  const records = (list: any[]) => list.filter((x) => x && typeof x === 'object');
  if (Array.isArray(json)) return records(json);
  if (json && typeof json === 'object') {
    for (const k of ['data', 'items', 'results', 'ndrs', 'events', 'ndr']) {
      if (Array.isArray(json[k])) return records(json[k]);
    }
    if (json.awb) return [json];
  }
  return [];
}

/** Text or a number, as text. Anything else in a field is no value, and must not stop the feed. */
const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** Flatten the nested NDR (customer{}, address{}, items[]) into one row. Missing fields become safe defaults. */
export function normaliseNdr(raw: any): Ndr {
  const c = raw.customer ?? {};
  const a = raw.address ?? {};
  const item = Array.isArray(raw.items) && raw.items[0] ? raw.items[0] : {};
  return {
    ndr_id: str(raw.ndr_id ?? raw.id ?? raw.awb),
    awb: str(raw.awb),
    brand: str(raw.brand),
    reason_code: str(raw.reason_code ?? raw.reason),
    courier_remark: str(raw.courier_remark ?? raw.remark),
    attempt_no: Number(str(raw.attempt_no)) || 1,
    attempted_at: str(raw.attempted_at),
    payment_mode: str(raw.payment_mode) || 'COD',
    cod_amount: Number(str(raw.cod_amount)) || 0,
    customer_name: str(c.name ?? raw.customer_name),
    customer_phone: str(c.phone ?? raw.customer_phone),
    preferred_language: str(c.preferred_language ?? raw.preferred_language ?? raw.language) || null,
    line1: str(a.line1 ?? raw.line1),
    city: str(a.city ?? raw.city),
    pincode: str(a.pincode ?? raw.pincode),
    item_name: str(item.name),
  };
}
