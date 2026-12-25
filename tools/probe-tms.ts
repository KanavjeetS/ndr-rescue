// Probe the REAL TMS sandbox and write down how it actually answers.
// The sandbox docs list endpoints but no response shapes, so this is the first thing to run.
//
//   TMS_API_KEY=<your key> npm run probe          use an existing key
//   npm run probe                                 create a new sandbox tenant first (the key is printed once; put it in .env)
//
// It makes about 30 calls (and waits out a 429), creates ONE test NDR and writes only to that NDR.
// Output: docs/tms-probe.md, with phone numbers and names masked. Compare it with tools/fake-tms.ts
// and with normaliseNdr / isPincodeServiceable / shipmentShows in the server, and fix any mismatch.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

try {
  process.loadEnvFile();
} catch {
  /* no .env file: fine */
}

const BASE = (process.env.TMS_BASE_URL ?? 'https://d2fx6o52qv8n2b.cloudfront.net').replace(/\/+$/, '');
const HERE = dirname(fileURLToPath(import.meta.url));
const IST = 5.5 * 3600 * 1000;
const day = (add: number) => new Date(Date.now() + IST + add * 86400000).toISOString().slice(0, 10);
const weekday = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay();

let key = process.env.TMS_API_KEY ?? '';
const out: string[] = ['# TMS sandbox probe', '', `Run at ${new Date().toISOString()} against ${BASE}`, ''];

/** Hide anything that could be personal data before it is written to the report. */
function mask(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(/\d{6,}/g, (m) => '#'.repeat(m.length));
  if (Array.isArray(value))
    return value
      .slice(0, 2)
      .map(mask)
      .concat(value.length > 2 ? [`... ${value.length - 2} more`] : []);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        /name|phone|line1|api_key|key|token/i.test(k) && typeof v === 'string' ? `<${k}>` : mask(v),
      ]),
    );
  }
  return value;
}

async function call(title: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const started = Date.now();
  let status = 0;
  let json: any = null;
  let resHeaders: Record<string, string> = {};
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    status = res.status;
    resHeaders = Object.fromEntries([...res.headers.entries()].filter(([k]) => /retry|rate|idempot|request-id/i.test(k)));
    const text = await res.text();
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text.slice(0, 300) };
    }
  } catch (err) {
    json = { network_error: err instanceof Error ? err.message : String(err) };
  }
  out.push(`## ${title}`, '', `\`${method} ${path}\` -> **${status}** in ${Date.now() - started} ms`, '');
  if (Object.keys(headers).length) out.push('Request headers: `' + JSON.stringify(headers) + '`', '');
  if (body !== undefined) out.push('Request body: `' + JSON.stringify(mask(body)) + '`', '');
  if (Object.keys(resHeaders).length) out.push('Response headers of interest: `' + JSON.stringify(resHeaders) + '`', '');
  out.push('```json', JSON.stringify(mask(json), null, 2).slice(0, 2500), '```', '');
  console.log(`${String(status).padStart(3)}  ${method} ${path}  (${title})`);
  return { status, json };
}

/** 5xx are random in the sandbox. For steps that later steps depend on, try a few times. */
async function sure(title: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  for (let i = 0; i < 5; i++) {
    const r = await call(i === 0 ? title : `${title} (retry ${i})`, method, path, body, headers);
    if (r.status > 0 && r.status < 500 && r.status !== 429) return r;
    // A 429 needs the rest of the minute; a random 5xx only a moment.
    await new Promise((done) => setTimeout(done, r.status === 429 ? 61_000 : 800 * (i + 1)));
  }
  throw new Error(`${title}: the sandbox kept failing`);
}

if (!key) {
  const r = await sure('Create tenant', 'POST', '/v1/sandbox/tenants', { name: 'ndr-rescue-probe' });
  key = r.json?.api_key ?? r.json?.key ?? r.json?.token ?? r.json?.data?.api_key ?? '';
  if (!key) throw new Error('Could not find the API key in the tenant response; read docs/tms-probe.md');
  console.log('\nNew sandbox key (shown once, save it as TMS_API_KEY in .env):\n' + key + '\n');
}

// 1. The feed: envelope, page size, ordering, filters.
const page1 = await sure('NDR feed, page 1', 'GET', '/v1/ndr?status=open&page=1&per_page=50');
await sure('NDR feed, page 2', 'GET', '/v1/ndr?status=open&page=2&per_page=50');
await sure('NDR feed, per_page=200 (is 50 the cap?)', 'GET', '/v1/ndr?status=open&page=1&per_page=200');
await sure('NDR feed, closed', 'GET', '/v1/ndr?status=closed&page=1&per_page=5');

// 2. One test NDR that all the writes below will touch.
const made = await sure('Create test NDR', 'POST', '/v1/sandbox/ndr', {
  reason_code: 'CUSTOMER_NOT_REACHABLE',
  language: 'hinglish',
  customer_name: 'Probe Customer',
});
const awb: string = made.json?.awb ?? made.json?.data?.awb ?? made.json?.ndr?.awb ?? '';
if (!awb) throw new Error('Could not find the awb of the test NDR; read docs/tms-probe.md');
await sure('NDR by awb', 'GET', `/v1/ndr?awb=${awb}`);
await sure('Shipment before any write', 'GET', `/v1/shipments/${awb}`);

// 3. Pincodes: valid, malformed, probably unserved.
const anyPin = String((page1.json?.data ?? page1.json?.items ?? page1.json ?? [])[0]?.address?.pincode ?? '400021');
await sure('Pincode: a real one from the feed', 'GET', `/v1/pincodes/${anyPin}`);
await sure('Pincode: five digits', 'GET', '/v1/pincodes/40002');
await sure('Pincode: probably not served', 'GET', '/v1/pincodes/999999');

// 4. Re-attempt rules and error bodies.
const valid = [1, 2, 3, 0].map(day).find((d) => weekday(d) !== 0)!;
const sunday = [0, 1, 2, 3, 4, 5, 6].map(day).find((d) => weekday(d) === 0)!;
await sure(
  'Re-attempt on a Sunday (expect a rejection)',
  'POST',
  `/v1/shipments/${awb}/reattempt`,
  { date: sunday, slot: 'morning', note: 'probe' },
  { 'Idempotency-Key': 'probe-sunday-' + Date.now() },
);
await sure(
  'Re-attempt 5 days ahead (expect a rejection)',
  'POST',
  `/v1/shipments/${awb}/reattempt`,
  { date: day(5), slot: 'morning', note: 'probe' },
  { 'Idempotency-Key': 'probe-far-' + Date.now() },
);
await sure(
  'Re-attempt with a bad slot',
  'POST',
  `/v1/shipments/${awb}/reattempt`,
  { date: valid, slot: 'night', note: 'probe' },
  { 'Idempotency-Key': 'probe-slot-' + Date.now() },
);

// 5. Idempotency: the same key twice, then the same key with a different body.
const idem = 'probe-idem-' + Date.now();
await sure(
  'Re-attempt, first send',
  'POST',
  `/v1/shipments/${awb}/reattempt`,
  { date: valid, slot: 'evening', note: 'probe' },
  { 'Idempotency-Key': idem },
);
await sure(
  'Re-attempt, SAME key and body (replay)',
  'POST',
  `/v1/shipments/${awb}/reattempt`,
  { date: valid, slot: 'evening', note: 'probe' },
  { 'Idempotency-Key': idem },
);
await sure(
  'Re-attempt, SAME key, DIFFERENT body',
  'POST',
  `/v1/shipments/${awb}/reattempt`,
  { date: valid, slot: 'morning', note: 'probe' },
  { 'Idempotency-Key': idem },
);
await sure('Shipment after one key was used three times (expect one booking)', 'GET', `/v1/shipments/${awb}`);

// 5b. A second booking under a NEW key, then back to the first slot under a third key: does the TMS replace or add?
const other = [1, 2, 3].map(day).filter((d) => weekday(d) !== 0)[1];
await sure(
  'Re-attempt, NEW key, different slot',
  'POST',
  `/v1/shipments/${awb}/reattempt`,
  { date: other, slot: 'morning', note: 'probe' },
  { 'Idempotency-Key': 'probe-second-' + Date.now() },
);
await sure(
  'Re-attempt, THIRD key, back to the first slot',
  'POST',
  `/v1/shipments/${awb}/reattempt`,
  { date: valid, slot: 'evening', note: 'probe' },
  { 'Idempotency-Key': 'probe-third-' + Date.now() },
);
await sure('Shipment after re-attempts under three keys (replaced or added?)', 'GET', `/v1/shipments/${awb}`);

// 6. The other writes, each once.
await sure(
  'Address with an unserved pincode',
  'POST',
  `/v1/shipments/${awb}/address`,
  { line1: 'Flat 1, Probe Street', landmark: 'Probe Park', city: 'Mumbai', pincode: '999999' },
  { 'Idempotency-Key': 'probe-addr-bad-' + Date.now() },
);
await sure(
  'Address, valid',
  'POST',
  `/v1/shipments/${awb}/address`,
  { line1: 'Flat 1, Probe Street', landmark: 'Probe Park', city: 'Mumbai', pincode: anyPin },
  { 'Idempotency-Key': 'probe-addr-' + Date.now() },
);
await sure(
  'Payment mode prepaid',
  'POST',
  `/v1/shipments/${awb}/payment-mode`,
  { mode: 'prepaid' },
  { 'Idempotency-Key': 'probe-pay-' + Date.now() },
);
await sure('Opt-out', 'POST', `/v1/shipments/${awb}/opt-out`, {}, { 'Idempotency-Key': 'probe-opt-' + Date.now() });
await sure('RTO', 'POST', `/v1/shipments/${awb}/rto`, { reason: 'customer_refused' }, { 'Idempotency-Key': 'probe-rto-' + Date.now() });
await sure('Shipment after all writes (what would a read-back check see?)', 'GET', `/v1/shipments/${awb}`);
await sure('Unknown awb', 'GET', '/v1/shipments/DOES-NOT-EXIST');

out.push(
  '## Questions this report must answer',
  '',
  '- [ ] Feed envelope: which key holds the list, and is `next_page` a number or null?',
  '- [ ] Does the NDR match `normaliseNdr` in server/src/tms/client.ts (nested `customer` and `address`)?',
  '- [ ] Pincode endpoint: which field says serviceable, and what does an unknown pincode return?',
  '- [ ] Sunday and out-of-window re-attempts: which status and error code? (engine.ts matches /sunday|window|date|slot/)',
  '- [ ] Replayed Idempotency-Key: same 200 as the first time, or something else? One booking or two?',
  '- [ ] Same key with a different body: accepted, rejected, or ignored?',
  '- [ ] A second re-attempt under a new key: does it replace the first booking or add another?',
  '- [ ] Shipment read: does it show re-attempt date and slot, address, payment mode, RTO and opt-out? (`shipmentShows` in outbox.ts)',
  '- [ ] Unserved pincode on the address write: status and error code? (engine.ts matches /pincode|serviceab/)',
  '',
);
const file = join(HERE, '..', 'docs', 'tms-probe.md');
writeFileSync(file, out.join('\n'));
console.log('\nWrote ' + file);
