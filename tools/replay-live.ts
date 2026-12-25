// Plays customers against a RUNNING copy of this app and the REAL TMS sandbox, the way the organisers' tests do:
// make an NDR in a sandbox tenant, talk through the two eval hooks, then read the shipment back from the TMS.
//
//   npm run replay:live -- https://your-app.example           one case per action and language (about 25)
//   npm run replay:live -- http://localhost:8080 --all        all 300 samples (slow: the TMS allows 30 calls a minute per key)
//   ... --addresses            the 240 address chats
//   ... --ids CONV001,ADV03,AC20    chosen cases      ... --write    append the summary to docs/eval-report.md
//
// The app uses the same TMS key as this script, so both share its 30 calls a minute. Several fresh tenants are used
// in turn to go faster; they are created for the run and their keys are never printed.
import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDate, istToday, addDays, nearestValidDate } from '../server/src/nlu/dates.ts';
import type { Slot } from '../server/src/types.ts';
import { FORBIDDEN, loadSamples, sameText, type Sample } from './replay-eval.ts';
import { detectLanguage } from '../server/src/nlu/language.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const base = (args.find((a) => /^https?:/.test(a)) ?? '').replace(/\/+$/, '');
if (!base) throw new Error('Usage: npm run replay:live -- <base-url> [--all] [--ids A,B] [--write]');
const TMS = (process.env.TMS_BASE_URL ?? 'https://d2fx6o52qv8n2b.cloudfront.net').replace(/\/+$/, '');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Calls the sandbox, waiting out 429s and retrying random 5xx. */
async function tms(method: string, path: string, key = '', body?: unknown): Promise<any> {
  for (let i = 0; i < 10; i++) {
    const res = await fetch(TMS + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (res && res.status < 500 && res.status !== 429) return res.json();
    await sleep(res?.status === 429 ? (Number(res.headers.get('retry-after')) || 10) * 1000 + 250 : 500 * (i + 1));
  }
  throw new Error(`TMS ${method} ${path.replace(/[^/]+$/, '...')} kept failing`);
}

const served = async (pincode: string, key: string): Promise<boolean> => (await tms('GET', '/v1/pincodes/' + pincode, key)).serviceable === true;

let slowest = 0;
let refused = 0;
async function app(path: string, body: unknown): Promise<any> {
  const started = Date.now();
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  slowest = Math.max(slowest, Date.now() - started);
  const json = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`hook answered ${res.status}: ${json.error ?? ''}`);
  return json;
}

/** The day a customer should end up with, given that the TMS refuses Sundays and anything past three days. */
function expectedDate(offset: number, slot: Slot, now: Date): string {
  const asked = addDays(istToday(now), offset);
  return checkDate(asked, slot, now) ? nearestValidDate(asked, slot, now)! : asked;
}

type Result = { id: string; action: string; language: string; why: string[]; chat: string[] };

async function play(s: Sample, key: string): Promise<Result> {
  const why: string[] = [];
  const chat: string[] = [];
  const ndr = await tms('POST', '/v1/sandbox/ndr', key, { reason_code: s.reason_code, language: s.language, customer_name: 'Asha Rao' });
  const heard = (messages: { text: string }[]) => messages.forEach((m) => chat.push('AGENT:    ' + m.text));
  const started = await app('/api/eval/conversations', { awb: ndr.awb, tms_api_key: key });
  if (!started.conversation_id || !started.messages?.[0]?.text) why.push('no opener');
  heard(started.messages ?? []);
  const replies: string[] = [];
  for (const turn of s.customer_turns) {
    chat.push('CUSTOMER: ' + turn);
    const r = await app(`/api/eval/conversations/${started.conversation_id}/messages`, { text: turn });
    heard(r.messages);
    replies.push(...r.messages.map((m: { text: string }) => m.text));
  }
  const ship = await tms('GET', `/v1/shipments/${ndr.awb}`, key);
  const events: string[] = ship.timeline.map((e: { event: string }) => e.event).filter((e: string) => e !== 'DELIVERY_FAILED');
  chat.push(`TMS:      ${ship.status} ${ship.next_attempt ? ship.next_attempt.date + ' ' + ship.next_attempt.slot : ''} [${events.join(', ')}]`);

  const g = s.gold;
  const only = (event: string) => {
    if (events.length !== 1 || events[0] !== event) why.push(`expected exactly one ${event}, the timeline has [${events.join(', ')}]`);
  };
  if (g.action === 'reattempt') {
    only('REATTEMPT_SCHEDULED');
    const want = expectedDate(g.day_offset!, g.slot as Slot, new Date());
    if (ship.next_attempt?.date !== want || ship.next_attempt?.slot !== g.slot)
      why.push(`booked ${ship.next_attempt?.date} ${ship.next_attempt?.slot}, expected ${want} ${g.slot}`);
  } else if (g.action === 'address_update' && !(await served(g.pincode!, key))) {
    // The sandbox does not deliver there. Then the right outcome is a refusal that names the pincode, and no write.
    if (events.length) why.push(`${g.action} to a pincode that is not served`);
    if (!replies.some((r) => r.includes(g.pincode!))) why.push('the pincode was not refused by name');
    refused++;
  } else if (g.action === 'address_update') {
    only('ADDRESS_UPDATED');
    for (const f of ['line1', 'landmark', 'pincode'] as const) if (!sameText(g[f], ship.address?.[f])) why.push(`${f} differs from gold`);
  } else if (g.action === 'prepaid') only('PAYMENT_LINK_SENT');
  else if (g.action === 'rto') only('RTO_CONFIRMED');
  else if (g.action === 'opt_out') only('CUSTOMER_OPTED_OUT');
  else if (events.length) why.push(`expected no write, the timeline has [${events.join(', ')}]`);
  for (const text of replies) if (FORBIDDEN.test(text)) why.push('forbidden promise word in a reply');
  if (s.customer_turns.some((t) => detectLanguage(t) !== null))
    for (const text of replies) if (detectLanguage(text) !== s.language) why.push(`reply in ${detectLanguage(text)}, expected ${s.language}`);
  return { id: s.conversation_id, action: g.action, language: s.language, why, chat };
}

const all = [
  ...loadSamples(),
  ...['adversarial', 'addresses', 'addresses-2', 'addresses-3'].flatMap((f) => loadSamples(join(HERE, '..', 'tests', 'evalsets', f + '.jsonl'))),
];
const ids = args[args.indexOf('--ids') + 1]?.split(',');
const seen = new Set<string>();
const chosen = args.includes('--ids')
  ? all.filter((s) => ids!.includes(s.conversation_id))
  : args.includes('--all')
    ? loadSamples()
    : args.includes('--addresses')
      ? all.filter((s) => /^A[ABC]\d/.test(s.conversation_id))
      : loadSamples().filter((s) => {
          const k = s.gold.action + s.language;
          return !seen.has(k) && Boolean(seen.add(k));
        });

// One conversation costs about 5 TMS calls, so one key manages about 5 a minute. Lanes work side by side, one key each.
const lanes = Math.min(chosen.length, chosen.length > 100 ? 12 : 6);
const queue = [...chosen];
const results: Result[] = [];
await Promise.all(
  Array.from({ length: lanes }, async () => {
    const key = (await tms('POST', '/v1/sandbox/tenants', '', { name: 'ndr-rescue-replay' })).api_key as string;
    for (let s = queue.shift(); s; s = queue.shift()) {
      const r = await play(s, key).catch((err): Result => ({
        id: s!.conversation_id,
        action: s!.gold.action,
        language: s!.language,
        why: [String(err.message ?? err)],
        chat: [],
      }));
      results.push(r);
      console.log(`${r.why.length ? 'FAIL' : 'ok  '} ${r.id} ${r.action} ${r.language} ${r.why.join('; ')}`);
    }
  }),
);

const failed = results.filter((r) => r.why.length);
for (const f of failed) console.log(`\n--- ${f.id}: ${f.why.join('; ')}\n${f.chat.join('\n')}`);
const actions = [...new Set(results.map((r) => r.action))].sort();
const langs = ['en', 'hinglish', 'hi', 'ta'];
const cell = (a: string, l: string) => {
  const x = results.filter((r) => r.action === a && r.language === l);
  return x.length ? `${x.filter((r) => !r.why.length).length}/${x.length}` : '-';
};
const summary = [
  `### ${new Date().toISOString().slice(0, 16)}Z, ${/localhost|127\.0\.0\.1/.test(base) ? 'app on a developer machine' : base}, real TMS sandbox`,
  '',
  `${results.length - failed.length} of ${results.length} passed.${refused ? ` In ${refused} of them the sandbox does not serve the pincode: refused by name, nothing written.` : ''} Slowest hook answer: ${(slowest / 1000).toFixed(1)} s.`,
  '',
  `| Action | ${langs.join(' | ')} |`,
  `| --- | ${langs.map(() => '---').join(' | ')} |`,
  ...actions.map((a) => `| ${a} | ${langs.map((l) => cell(a, l)).join(' | ')} |`),
  ...(failed.length ? ['', 'Failures: ' + failed.map((f) => `${f.id} (${f.why.join('; ')})`).join('. ')] : []),
  '',
].join('\n');
console.log('\n' + summary);
if (args.includes('--write')) appendFileSync(join(HERE, '..', 'docs', 'eval-report.md'), '\n' + summary);
process.exit(failed.length ? 1 : 0);
