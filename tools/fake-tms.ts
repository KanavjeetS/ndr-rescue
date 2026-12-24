// A local stand-in for the Dellivery TMS sandbox, used by tests and local development.
// It follows the sandbox docs (endpoints, 30 calls a minute, idempotency header, date rules)
// and can misbehave on purpose: random 500s, and "lost responses" where a write is applied
// but the caller gets a 500. That last mode is what the official tests do.
//
// It is our best reading of the docs, not a copy of the real server. tools/probe-tms.ts
// records how the real sandbox answers so the two can be compared.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));

export type Chaos = { errorRate: number; lostResponseRate: number; latencyMs: number };

type ShipmentState = {
  reattempt: { date: string; slot: string; note: string } | null;
  address: { line1: string; landmark: string; city: string; pincode: string } | null;
  payment_mode: string;
  rto: { reason: string } | null;
  opted_out: boolean;
  timeline: { at: string; event: string; detail?: unknown }[];
};

type Tenant = {
  key: string;
  prefix: string;
  ndrs: Map<string, any>; // awb -> NDR as the API returns it
  order: string[]; // awbs in feed order
  state: Map<string, ShipmentState>;
  idem: Map<string, { status: number; body: unknown }>;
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

export async function startFakeTms(opts: {
  port?: number;
  now?: () => number;
  chaos?: Partial<Chaos>;
  ratePerMin?: number;
  seedFile?: string;
  random?: () => number;
} = {}): Promise<FakeTms> {
  const now = opts.now ?? Date.now;
  const random = opts.random ?? Math.random;
  const ratePerMin = opts.ratePerMin ?? 30;
  const chaos: Chaos = { errorRate: 0, lostResponseRate: 0, latencyMs: 0, ...opts.chaos };
  const tenants = new Map<string, Tenant>();
  const seedFile = opts.seedFile ?? join(HERE, '..', 'fixtures', 'ndr_events.jsonl');
  let seedRows: any[] | null = null;
  let counter = 0;

  function createTenant(_name = 'test', seedCount = 0): string {
    const key = 'sk_test_' + randomBytes(12).toString('hex');
    const prefix = 'T' + randomBytes(2).toString('hex').toUpperCase();
    const t: Tenant = { key, prefix, ndrs: new Map(), order: [], state: new Map(), idem: new Map(), applied: [], calls: [], webhooks: [] };
    if (seedCount > 0) {
      if (!seedRows) seedRows = readFileSync(seedFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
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
      timeline: [{ at: ndr.attempted_at, event: 'ndr.created', detail: ndr.reason_code }],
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
    if (!st) return { status: 404, body: { error: 'shipment_not_found' } };
    const at = new Date(now()).toISOString();
    if (action === 'reattempt') {
      const { date, slot } = body ?? {};
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return { status: 422, body: { error: 'invalid_date' } };
      if (!['morning', 'afternoon', 'evening'].includes(slot)) return { status: 422, body: { error: 'invalid_slot' } };
      if (date < istDate(now()) || date > istDate(now(), 3)) return { status: 422, body: { error: 'date_out_of_window' } };
      if (weekdayOf(date) === 0) return { status: 422, body: { error: 'no_sunday_delivery' } };
      st.reattempt = { date, slot, note: String(body.note ?? '') };
      st.timeline.push({ at, event: 'reattempt.scheduled', detail: { date, slot } });
    } else if (action === 'address') {
      const { line1, landmark, city, pincode } = body ?? {};
      if (!line1 || !pincode) return { status: 422, body: { error: 'address_incomplete' } };
      if (!fakeServiceable(String(pincode))) return { status: 422, body: { error: 'pincode_not_serviceable' } };
      st.address = { line1, landmark: landmark ?? '', city: city ?? '', pincode: String(pincode) };
      st.timeline.push({ at, event: 'address.updated' });
    } else if (action === 'payment-mode') {
      if (body?.mode !== 'prepaid') return { status: 422, body: { error: 'invalid_mode' } };
      st.payment_mode = 'PREPAID';
      st.timeline.push({ at, event: 'payment_mode.prepaid' });
    } else if (action === 'rto') {
      st.rto = { reason: String(body?.reason ?? '') };
      st.timeline.push({ at, event: 'rto.requested' });
    } else if (action === 'opt-out') {
      st.opted_out = true;
      st.timeline.push({ at, event: 'customer.opted_out' });
    } else {
      return { status: 404, body: { error: 'unknown_action' } };
    }
    return { status: 200, body: { ok: true, awb, action, shipment: shipmentView(t, awb) } };
  }

  function shipmentView(t: Tenant, awb: string): unknown {
    const ndr = t.ndrs.get(awb);
    const st = t.state.get(awb)!;
    return {
      awb,
      status: st.rto ? 'rto_requested' : st.reattempt ? 'reattempt_scheduled' : 'ndr_open',
      payment_mode: st.payment_mode,
      reattempt: st.reattempt,
      address: st.address ?? ndr.address,
      rto: st.rto,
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
    close: () => new Promise((r) => {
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
    if (!t) return send(res, 401, { error: 'unauthorized' });

    // 30 calls a minute per key, sliding window.
    const nowMs = now();
    t.calls = t.calls.filter((x) => nowMs - x < 60_000);
    if (t.calls.length >= ratePerMin) {
      const retryAfter = Math.max(1, Math.ceil((t.calls[0] + 60_000 - nowMs) / 1000));
      return send(res, 429, { error: 'rate_limited' }, { 'Retry-After': String(retryAfter) });
    }
    t.calls.push(nowMs);

    // Random failure before anything is done.
    if (random() < chaos.errorRate) return send(res, 500, { error: 'internal_error' });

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
      if (!/^\d{6}$/.test(p)) return send(res, 404, { error: 'unknown_pincode' });
      return send(res, 200, { pincode: p, serviceable: fakeServiceable(p) });
    }

    const ship = path.match(/^\/v1\/shipments\/([^/]+)(?:\/([a-z-]+))?$/);
    if (ship) {
      const awb = decodeURIComponent(ship[1]);
      const action = ship[2];
      if (!t.ndrs.has(awb)) return send(res, 404, { error: 'shipment_not_found' });
      if (req.method === 'GET' && !action) return send(res, 200, shipmentView(t, awb));
      if (req.method === 'POST' && action) {
        const idemKey = (req.headers['idempotency-key'] as string | undefined) ?? null;
        // Same key seen before: answer from memory, apply nothing.
        if (idemKey && t.idem.has(idemKey)) {
          const saved = t.idem.get(idemKey)!;
          return send(res, saved.status, saved.body, { 'Idempotent-Replay': 'true' });
        }
        const result = applyWrite(t, awb, action, body);
        if (result.status === 200) t.applied.push({ awb, action, body, idemKey });
        if (idemKey && result.status === 200) t.idem.set(idemKey, result);
        // The nasty case: the write happened, the caller is told it failed.
        if (result.status === 200 && random() < chaos.lostResponseRate) return send(res, 500, { error: 'internal_error' });
        return send(res, result.status, result.body);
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
        customer: { name: body.customer_name ?? 'Test Customer', phone: body.customer_phone ?? '9' + String(100000000 + counter * 7919).slice(0, 9), preferred_language: body.language ?? null },
        address: { line1: '12, Old Street', city, pincode: body.pincode ?? '400021' },
        items: [{ sku: 'SKU0001', name: 'Cotton T-shirt', qty: 1 }],
      };
      addNdr(t, ndr);
      for (const hook of t.webhooks) {
        fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'ndr.created', data: ndr }) }).catch(() => {});
      }
      return send(res, 201, ndr);
    }

    return send(res, 404, { error: 'not_found' });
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
