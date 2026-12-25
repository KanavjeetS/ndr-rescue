// A local stand-in for the Dellivery TMS sandbox, used by tests and local development.
// It follows the sandbox docs (endpoints, 30 calls a minute, idempotency header, date rules)
// and can misbehave on purpose: random 500s, and "lost responses" where a write is applied
// but the caller gets a 500 (which is what the official tests do) or a broken connection.
// It can also refuse the retry of a write with a 4xx, whether the first try was applied or not.
//
// Shapes, status names and error codes were copied from the real sandbox on 24 Dec 2026 with
// tools/probe-tms.ts. Random failures are ours: the probe saw none in about 100 calls.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));

export type Chaos = {
  /** A 500 before anything is done. */
  errorRate: number;
  /** The write is applied, or was already, and the caller gets a 500. */
  lostResponseRate: number;
  /** The same, but the connection breaks and there is no answer at all. */
  resetRate: number;
  /** A write sent again under its key gets a 4xx that says nothing about the first try. The codes take turns. */
  lateRefusalRate: number;
  latencyMs: number;
};
export const CALM: Chaos = { errorRate: 0, lostResponseRate: 0, resetRate: 0, lateRefusalRate: 0, latencyMs: 0 };
const LATE_REFUSALS: [number, string][] = [
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
  [408, 'REQUEST_TIMEOUT'],
  [409, 'IN_PROGRESS'],
];

type ShipmentState = {
  reattempt: { date: string; slot: string; note: string } | null;
  address: { line1: string; landmark: string; city: string; pincode: string } | null;
  payment_mode: string;
  rto: { reason: string } | null;
  opted_out: boolean;
  /** Set by a test: the parcel has moved on, for example "DELIVERED". */
  final?: string;
  timeline: { at: string; event: string; detail?: unknown }[];
};

type Tenant = {
  key: string;
  prefix: string;
  ndrs: Map<string, any>; // awb -> NDR as the API returns it
  order: string[]; // awbs in feed order
  state: Map<string, ShipmentState>;
  idem: Map<string, { status: number; body: unknown }>;
  /** Every key we were ever sent, also when the write failed. */
  seenKeys: Set<string>;
  /** Every write that was actually applied. Tests count these to prove there are no duplicates. */
  applied: { awb: string; action: string; body: any; idemKey: string | null }[];
  calls: number[];
  webhooks: string[];
};

export type FakeTms = {
  url: string;
  tenants: Map<string, Tenant>;
  chaos: Chaos;
  createTenant(name?: string, seedCount?: number): string;
  tenant(key: string): Tenant;
  close(): Promise<void>;
  requests: number;
};

/** Repeatable "random" numbers. Tests use this so injected failures are the same on every run. */
export function seededRandom(seed = 1): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
/** The sandbox wraps every error as {error: {code, message}}. */
const fail = (status: number, code: string, message = code) => ({ status, body: { error: { code, message } } });

export function istDate(nowMs: number, addDays = 0): string {
  return new Date(nowMs + IST_OFFSET_MS + addDays * 86400000).toISOString().slice(0, 10);
}
export function weekdayOf(isoDate: string): number {
  return new Date(isoDate + 'T00:00:00Z').getUTCDay();
}

/** In the fake, a pincode is served if it has six digits and does not end in 99. */
export function fakeServiceable(pin: string): boolean {
  return /^\d{6}$/.test(pin) && !pin.endsWith('99');
}

export async function startFakeTms(
  opts: {
    port?: number;
    now?: () => number;
    chaos?: Partial<Chaos>;
    ratePerMin?: number;
    seedFile?: string;
    random?: () => number;
  } = {},
): Promise<FakeTms> {
  const now = opts.now ?? Date.now;
  const random = opts.random ?? Math.random;
  const ratePerMin = opts.ratePerMin ?? 30;
  const chaos: Chaos = { ...CALM, ...opts.chaos };
  const tenants = new Map<string, Tenant>();
  const seedFile = opts.seedFile ?? join(HERE, '..', 'fixtures', 'ndr_events.jsonl');
  let seedRows: any[] | null = null;
  let counter = 0;
  let refusals = 0;

  function createTenant(_name = 'test', seedCount = 0): string {
    const key = 'sk_test_' + randomBytes(12).toString('hex');
    const prefix = 'T' + randomBytes(2).toString('hex').toUpperCase();
    const t: Tenant = {
      key,
      prefix,
      ndrs: new Map(),
      order: [],
      state: new Map(),
      idem: new Map(),
      seenKeys: new Set(),
      applied: [],
      calls: [],
      webhooks: [],
    };
    if (seedCount > 0) {
      if (!seedRows)
        seedRows = readFileSync(seedFile, 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l));
      for (const row of seedRows.slice(0, seedCount)) {
        const ndr = structuredClone(row);
        ndr.ndr_id = String(row.ndr_id).replace('SAMPLE', prefix);
        ndr.awb = String(row.awb).replace('SAMPLE', prefix);
        ndr.attempted_at = new Date(now() - Math.floor(random() * 3600_000)).toISOString();
        addNdr(t, ndr);
      }
    }
    tenants.set(key, t);
    return key;
  }

  function addNdr(t: Tenant, ndr: any): void {
    t.ndrs.set(ndr.awb, ndr);
    t.order.push(ndr.awb);
    t.state.set(ndr.awb, {
      reattempt: null,
      address: null,
      payment_mode: ndr.payment_mode ?? 'COD',
      rto: null,
      opted_out: false,
      timeline: [{ at: ndr.attempted_at, event: 'DELIVERY_FAILED', detail: ndr.reason_code }],
    });
  }

  function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  }

  async function readBody(req: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      return {};
    }
  }

  /** Applies one write to shipment state. Returns the HTTP status and body the TMS would give. */
  function applyWrite(t: Tenant, awb: string, action: string, body: any): { status: number; body: unknown } {
    const st = t.state.get(awb);
    if (!st) return fail(404, 'NOT_FOUND');
    // Once a customer has opted out, the TMS refuses every other write on that shipment.
    if (st.opted_out && action !== 'opt-out') return fail(409, 'OPTED_OUT', 'Customer opted out of messages');
    const at = new Date(now()).toISOString();
    if (action === 'reattempt') {
      const { date, slot } = body ?? {};
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return fail(422, 'BAD_DATE');
      if (!['morning', 'afternoon', 'evening'].includes(slot)) return fail(422, 'BAD_SLOT', 'slot must be morning, afternoon or evening');
      if (date < istDate(now()) || date > istDate(now(), 3)) return fail(422, 'BAD_DATE', 'date must be between today and 3 days ahead');
      if (weekdayOf(date) === 0) return fail(422, 'SUNDAY', 'No deliveries on Sunday');
      st.reattempt = { date, slot, note: String(body.note ?? '') };
      st.rto = null; // a later booking replaces a return, as on the real sandbox
      st.timeline.push({ at, event: 'REATTEMPT_SCHEDULED', detail: `${date} ${slot}: ${st.reattempt.note}` });
    } else if (action === 'address') {
      const { line1, landmark, city, pincode } = body ?? {};
      if (!line1 || !pincode) return fail(422, 'BAD_ADDRESS');
      if (!fakeServiceable(String(pincode))) return fail(422, 'NOT_SERVICEABLE', 'We do not deliver to this pincode');
      st.address = { line1, landmark: landmark ?? '', city: city ?? '', pincode: String(pincode) };
      st.timeline.push({ at, event: 'ADDRESS_UPDATED', detail: `${line1}, ${pincode}` });
    } else if (action === 'payment-mode') {
      if (body?.mode !== 'prepaid') return fail(422, 'BAD_MODE');
      st.payment_mode = 'PREPAID_PENDING'; // paid only once the customer uses the link
      st.timeline.push({ at, event: 'PAYMENT_LINK_SENT', detail: 'https://pay.dellivery.example/' + awb });
    } else if (action === 'rto') {
      st.rto = { reason: String(body?.reason ?? '') };
      st.timeline.push({ at, event: 'RTO_CONFIRMED', detail: st.rto.reason });
    } else if (action === 'opt-out') {
      st.opted_out = true;
      st.timeline.push({ at, event: 'CUSTOMER_OPTED_OUT', detail: '' });
    } else {
      return fail(404, 'NOT_FOUND');
    }
    return { status: 200, body: shipmentView(t, awb) };
  }

  function shipmentView(t: Tenant, awb: string): unknown {
    const ndr = t.ndrs.get(awb);
    const st = t.state.get(awb)!;
    return {
      awb,
      brand: ndr.brand,
      status: st.final ? st.final : st.rto ? 'RTO_CONFIRMED' : st.reattempt ? 'REATTEMPT_SCHEDULED' : 'NDR',
      payment_mode: st.payment_mode,
      cod_amount: ndr.cod_amount,
      address: st.address ?? ndr.address,
      // Stays filled in after an RTO: the status, not this field, says whether a run is planned.
      next_attempt: st.reattempt && { date: st.reattempt.date, slot: st.reattempt.slot },
      opted_out: st.opted_out,
      timeline: st.timeline,
    };
  }

  const fake: FakeTms = {
    url: '',
    tenants,
    chaos,
    createTenant,
    tenant: (key) => tenants.get(key)!,
    // Idle keep-alive connections would hold close() open, and with it the test process.
    close: () =>
      new Promise((r) => {
        server.close(() => r());
        server.closeAllConnections();
      }),
    requests: 0,
  };

  const server = createServer(async (req, res) => {
    fake.requests++;
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;
    const body = req.method === 'POST' ? await readBody(req) : {};
    if (chaos.latencyMs > 0) await new Promise((r) => setTimeout(r, chaos.latencyMs));

    if (req.method === 'GET' && path === '/') return send(res, 200, { name: 'fake Dellivery TMS', docs: 'see tools/fake-tms.ts' });
    if (req.method === 'POST' && path === '/v1/sandbox/tenants') {
      const key = createTenant(body.name, Number(body.seed_count ?? 0));
      return send(res, 201, { api_key: key, name: body.name ?? 'tenant' });
    }

    const auth = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const t = tenants.get(auth);
    if (!t) return send(res, 401, fail(401, 'UNAUTHORIZED').body);

    // 30 calls a minute per key, sliding window.
    const nowMs = now();
    t.calls = t.calls.filter((x) => nowMs - x < 60_000);
    if (t.calls.length >= ratePerMin) {
      const retryAfter = Math.max(1, Math.ceil((t.calls[0] + 60_000 - nowMs) / 1000));
      return send(res, 429, fail(429, 'RATE_LIMITED').body, { 'Retry-After': String(retryAfter) });
    }
    t.calls.push(nowMs);

    const idemKey = (req.headers['idempotency-key'] as string | undefined) ?? null;
    const sentAgain = idemKey !== null && t.seenKeys.has(idemKey);
    if (idemKey) t.seenKeys.add(idemKey);
    if (sentAgain && random() < chaos.lateRefusalRate) {
      const [status, code] = LATE_REFUSALS[refusals++ % LATE_REFUSALS.length];
      return send(res, status, fail(status, code).body);
    }

    // Random failure before anything is done.
    if (random() < chaos.errorRate) return send(res, 500, fail(500, 'INTERNAL').body);

    if (req.method === 'GET' && path === '/v1/ndr') {
      const awb = url.searchParams.get('awb');
      if (awb) {
        const ndr = t.ndrs.get(awb);
        return send(res, 200, { data: ndr ? [ndr] : [], next_page: null });
      }
      const status = url.searchParams.get('status') ?? 'open';
      const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
      const perPage = Math.min(50, Math.max(1, Number(url.searchParams.get('per_page') ?? 50)));
      const isClosed = (a: string) => {
        const st = t.state.get(a)!;
        return Boolean(st.rto || st.reattempt);
      };
      const all = t.order.filter((a) => (status === 'closed' ? isClosed(a) : !isClosed(a)));
      const slice = all.slice((page - 1) * perPage, page * perPage).map((a) => t.ndrs.get(a));
      return send(res, 200, { data: slice, page, next_page: page * perPage < all.length ? page + 1 : null });
    }

    const pin = path.match(/^\/v1\/pincodes\/([^/]+)$/);
    if (req.method === 'GET' && pin) {
      const p = decodeURIComponent(pin[1]);
      return send(res, 200, { pincode: p, valid: /^\d{6}$/.test(p), serviceable: fakeServiceable(p) });
    }

    const ship = path.match(/^\/v1\/shipments\/([^/]+)(?:\/([a-z-]+))?$/);
    if (ship) {
      const awb = decodeURIComponent(ship[1]);
      const action = ship[2];
      if (!t.ndrs.has(awb)) return send(res, 404, fail(404, 'NOT_FOUND').body);
      if (req.method === 'GET' && !action) return send(res, 200, shipmentView(t, awb));
      if (req.method === 'POST' && action) {
        // Same key as a write that was applied: answer from memory, apply nothing.
        const saved = idemKey ? t.idem.get(idemKey) : undefined;
        const result = saved ?? applyWrite(t, awb, action, body);
        if (!saved && result.status === 200) t.applied.push({ awb, action, body, idemKey });
        if (idemKey && result.status === 200) t.idem.set(idemKey, result);
        // The nasty cases: the write is in, and the caller is told it failed, or is told nothing. Replays get lost as well.
        if (result.status === 200 && random() < chaos.lostResponseRate) return send(res, 500, fail(500, 'INTERNAL').body);
        if (result.status === 200 && random() < chaos.resetRate) return void req.socket.destroy();
        return send(res, result.status, result.body, saved ? { 'Idempotent-Replay': 'true' } : {});
      }
    }

    if (req.method === 'POST' && path === '/v1/webhooks') {
      if (typeof body.url === 'string') t.webhooks.push(body.url);
      return send(res, 201, { ok: true, url: body.url, events: ['ndr.created'] });
    }

    if (req.method === 'POST' && path === '/v1/sandbox/ndr') {
      counter++;
      const n = String(counter).padStart(5, '0');
      const city = body.city ?? 'Mumbai';
      const ndr = {
        ndr_id: `NDR${t.prefix}X${n}`,
        awb: `DLV${t.prefix}X${n}`,
        brand: body.brand ?? 'Bewakoof',
        reason_code: body.reason_code ?? 'CUSTOMER_NOT_REACHABLE',
        courier_remark: body.courier_remark ?? defaultRemark(body.reason_code),
        attempt_no: 1,
        attempted_at: new Date(now()).toISOString(),
        payment_mode: 'COD',
        cod_amount: body.cod_amount ?? 799,
        customer: {
          name: body.customer_name ?? 'Test Customer',
          phone: body.customer_phone ?? '9000000001' /* the real sandbox also gives every test NDR one and the same number */,
          preferred_language: body.language ?? null,
        },
        address: { line1: '12, Old Street', city, pincode: body.pincode ?? '400021' },
        items: [{ sku: 'SKU0001', name: 'Cotton T-shirt', qty: 1 }],
      };
      addNdr(t, ndr);
      for (const hook of t.webhooks) {
        fetch(hook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'ndr.created', data: ndr }),
        }).catch(() => {});
      }
      return send(res, 201, ndr);
    }

    return send(res, 404, fail(404, 'NOT_FOUND').body);
  });

  await new Promise<void>((r) => server.listen(opts.port ?? 0, '127.0.0.1', () => r()));
  const addr = server.address();
  fake.url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : opts.port}`;
  return fake;
}

function defaultRemark(reason?: string): string {
  switch (reason) {
    case 'ADDRESS_ISSUE':
      return 'Pincode mismatch';
    case 'FUTURE_DELIVERY_REQUESTED':
      return 'Customer asked to come later';
    case 'CUSTOMER_REFUSED':
      return 'Refused at door';
    case 'COD_NOT_READY':
      return 'Customer did not have cash';
    default:
      return 'Phone switched off, no answer at door';
  }
}

// Run directly: `npm run fake-tms` starts it on port 4010 with one seeded tenant.
// relative() compares paths the way the OS does (Windows ignores case in drive letters).
if (process.argv[1] && relative(fileURLToPath(import.meta.url), process.argv[1]) === '') {
  const fake = await startFakeTms({
    port: Number(process.env.FAKE_TMS_PORT ?? 4010),
    chaos: { errorRate: Number(process.env.FAKE_ERROR_RATE ?? 0.1), lostResponseRate: Number(process.env.FAKE_LOST_RATE ?? 0.1) },
  });
  const key = fake.createTenant('local', Number(process.env.FAKE_SEED ?? 200));
  console.log(`fake TMS on ${fake.url}`);
  console.log(`TMS_BASE_URL=${fake.url} TMS_API_KEY=${key}`);
}
