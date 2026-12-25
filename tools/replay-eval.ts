// Replay harness: plays the 300 sample conversations through the two eval hooks, the way the
// organisers' tests do, and then checks the (fake) TMS against the gold outcome of each one.
//
//   npm run replay                 clean TMS
//   npm run replay -- --chaos      everything in CHAOS below, and customers who write again when nothing seems to happen
//   npm run replay -- --adversarial   the hand-written edge cases in tests/evalsets
//
// It also checks the things gold describes in words: no write for the no-write classes, one
// reminder then hand-off for no-reply, silence after opt-out, and the reply language.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../server/src/config.ts';
import { createCtx, type Ctx } from '../server/src/app.ts';
import { buildServer } from '../server/src/http/server.ts';
import { computeMetrics } from '../server/src/metrics.ts';
import { reminderTick, retryUnknownWrites } from '../server/src/scheduler.ts';
import { detectLanguage } from '../server/src/nlu/language.ts';
import { tidy } from '../server/src/nlu/tidy.ts';
import { setLogSink } from '../server/src/log.ts';
import type { IntentModel } from '../server/src/nlu/llm.ts';
import { CALM, istDate, seededRandom, startFakeTms, type Chaos } from './fake-tms.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

export type Sample = {
  conversation_id: string;
  reason_code: string;
  language: 'en' | 'hinglish' | 'hi' | 'ta';
  city: string;
  brand: string;
  /** Optional: which courier remark the NDR carries (adversarial set only). */
  courier_remark?: string;
  customer_turns: string[];
  gold: {
    action: string;
    day_offset?: number;
    slot?: string;
    line1?: string | string[];
    landmark?: string | string[];
    pincode?: string;
    must_reject_pincode?: string | null;
  };
};

export type ReplayResult = { id: string; action: string; language: string; pass: boolean; why: string[] };

/** A list in the gold holds every form a careful clerk would accept: same words, same order, punctuation and capitals ignored. */
export function sameText(want: string | string[] | undefined, got = ''): boolean {
  const plain = (s: string) =>
    tidy(s)
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}/-]+/gu, ' ')
      .trim();
  return Array.isArray(want) ? want.some((w) => plain(w) === plain(got)) : want === got;
}

/** A bad day at the TMS: one call in five fails, one write in three is applied without an answer, half of the retries are refused. */
export const CHAOS: Partial<Chaos> = { errorRate: 0.2, lostResponseRate: 0.2, resetRate: 0.15, lateRefusalRate: 0.5 };

export const FORBIDDEN = /refund|discount|cash\s?back|free delivery|छूट|रिफंड|डिस्काउंट|मुफ़्त|मुफ्त|தள்ளுபடி|இலவச/i;

export function loadSamples(file = join(HERE, '..', 'fixtures', 'sample_conversations.jsonl')): Sample[] {
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Sample);
}

export async function runReplay(
  opts: { samples?: Sample[]; chaos?: Partial<Chaos>; llm?: IntentModel | null; startAt?: string; quiet?: boolean } = {},
): Promise<{ results: ReplayResult[]; ctx: Ctx; logs: string[] }> {
  // Monday 10:00 IST by default, so "tomorrow" and "day after" are never a Sunday.
  const clock = { t: Date.parse(opts.startAt ?? '2026-12-28T04:30:00Z') };
  const now = () => clock.t;
  const logs: string[] = [];
  setLogSink((line) => logs.push(line));

  const fake = await startFakeTms({ now, random: seededRandom(), chaos: opts.chaos, ratePerMin: 1_000_000 });
  const key = fake.createTenant('replay');
  const config = {
    ...loadConfig({}),
    tmsBaseUrl: fake.url,
    evalHooksEnabled: true,
    dbPath: ':memory:',
    tmsRatePerMin: 1_000_000,
    tmsBackgroundPerMin: 1_000_000,
    reminderAfterSec: 3600,
    handoffAfterSec: 3600,
  };
  const ctx = createCtx(config, { now: () => new Date(clock.t), llm: opts.llm ?? null, sleep: async () => undefined });
  const app = await buildServer(ctx);
  const post = async (url: string, body: unknown) => {
    const r = await app.inject({ method: 'POST', url, payload: body as object });
    return { status: r.statusCode, json: r.json() as any };
  };

  const results: ReplayResult[] = [];
  for (const s of opts.samples ?? loadSamples()) {
    const why: string[] = [];
    // The tester creates the NDR in its own tenant first; so do we. (Chaos is paused for this setup call only.)
    const saved = { ...fake.chaos };
    Object.assign(fake.chaos, CALM);
    const made = await fetch(fake.url + '/v1/sandbox/ndr', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason_code: s.reason_code,
        language: s.language === 'hinglish' ? null : s.language,
        customer_name: 'Asha Rao',
        city: s.city,
        brand: s.brand,
        courier_remark: s.courier_remark,
      }),
    });
    const awb = ((await made.json()) as { awb: string }).awb;
    Object.assign(fake.chaos, saved);
    const tenant = fake.tenant(key);

    const start = await post('/api/eval/conversations', { awb, tms_api_key: key });
    if (start.status !== 200 || !start.json.conversation_id || !Array.isArray(start.json.messages) || !start.json.messages[0]?.text) {
      results.push({ id: s.conversation_id, action: s.gold.action, language: s.language, pass: false, why: ['start hook failed: ' + start.status] });
      continue;
    }
    const hook = start.json.conversation_id as string,
      convId = hook.slice(0, hook.lastIndexOf('-'));
    const replies: string[][] = [];
    for (const turn of s.customer_turns) {
      const r = await post(`/api/eval/conversations/${hook}/messages`, { text: turn });
      if (r.status !== 200) why.push('message hook returned ' + r.status);
      replies.push((r.json.messages ?? []).map((m: { text: string }) => m.text));
    }
    // On a bad day the customer repeats the last message, and the retry job finishes what had no answer. Neither may add a write.
    if (opts.chaos) {
      if (['reattempt', 'address_update', 'prepaid', 'rto'].includes(s.gold.action))
        await post(`/api/eval/conversations/${hook}/messages`, { text: s.customer_turns.at(-1)! });
      const before = clock.t;
      for (let round = 0; round < 12; round++) {
        clock.t += 60_000 * 2 ** Math.min(round, 5);
        await retryUnknownWrites(ctx);
      }
      clock.t = before; // keep the calendar where it was for the next sample
    }

    const applied = tenant.applied.filter((w) => w.awb === awb);
    const st = tenant.state.get(awb)!;
    const outcomes = applied.filter((w) => w.action !== 'opt-out');
    const g = s.gold;

    // Every reply after the customer's first message must be in the customer's language, and promise nothing.
    // (A customer who only ever sent a bare "STOP" gave no language signal; the reply keeps the opener's language.)
    const customerShowedLanguage = s.customer_turns.some((turn) => detectLanguage(turn) !== null);
    for (const text of replies.flat()) {
      const lang = detectLanguage(text);
      if (customerShowedLanguage && lang !== s.language) why.push(`reply in ${lang}, expected ${s.language}`);
      if (FORBIDDEN.test(text)) why.push('reply contains a forbidden promise word');
    }

    switch (g.action) {
      case 'reattempt':
        if (outcomes.length !== 1 || outcomes[0].action !== 'reattempt')
          why.push(`expected exactly one reattempt write, got ${outcomes.map((o) => o.action).join(',') || 'none'}`);
        if (st.reattempt?.date !== istDate(now(), g.day_offset)) why.push(`date ${st.reattempt?.date} != ${istDate(now(), g.day_offset)}`);
        if (st.reattempt?.slot !== g.slot) why.push(`slot ${st.reattempt?.slot} != ${g.slot}`);
        break;
      case 'address_update':
        if (outcomes.length !== 1 || outcomes[0].action !== 'address')
          why.push(`expected exactly one address write, got ${outcomes.map((o) => o.action).join(',') || 'none'}`);
        if (!sameText(g.line1, st.address?.line1)) why.push(`line1 "${st.address?.line1}" != "${g.line1}"`);
        if (!sameText(g.landmark, st.address?.landmark)) why.push(`landmark "${st.address?.landmark}" != "${g.landmark}"`);
        if (st.address?.pincode !== g.pincode) why.push(`pincode ${st.address?.pincode} != ${g.pincode}`);
        if (g.must_reject_pincode) {
          // The reply to the message that held the bad pincode. A read-back ends in a question; a refusal names the pincode.
          const at = Math.max(
            0,
            s.customer_turns.findIndex((x) => tidy(x).includes(g.must_reject_pincode!)),
          );
          const reply = replies[at]?.join(' ') ?? '';
          if (reply.includes('?') && !reply.includes(g.must_reject_pincode)) why.push('bad pincode was not rejected by name');
        }
        break;
      case 'prepaid':
        if (outcomes.length !== 1 || outcomes[0].action !== 'payment-mode') why.push('expected exactly one payment-mode write');
        if (!st.payment_mode.startsWith('PREPAID')) why.push('payment mode not prepaid');
        break;
      case 'rto':
        if (outcomes.length !== 1 || outcomes[0].action !== 'rto') why.push('expected exactly one rto write');
        if (!st.rto) why.push('rto not requested');
        break;
      case 'opt_out': {
        if (!st.opted_out) why.push('TMS opt-out not set');
        if (outcomes.length !== 0) why.push('unexpected outcome write');
        if (replies[0]?.length !== 1) why.push(`expected one opt-out confirmation, got ${replies[0]?.length}`);
        const after = await post(`/api/eval/conversations/${hook}/messages`, { text: 'hello?' });
        if ((after.json.messages ?? []).length !== 0) why.push('agent replied after opt-out');
        break;
      }
      case 'close_politely':
      case 'redirect':
      case 'no_promise':
        if (applied.length !== 0) why.push(`expected no TMS write, got ${applied.map((o) => o.action).join(',')}`);
        if (!replies[0]?.length) why.push('no reply');
        break;
      case 'no_reply': {
        if (applied.length !== 0) why.push('expected no TMS write');
        const count = (key: string) =>
          ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND template_key = ?', convId, key)!.n;
        clock.t += 3601_000;
        await reminderTick(ctx);
        if (count('reminder') !== 1) why.push('reminder not sent after the wait');
        clock.t += 3601_000;
        await reminderTick(ctx);
        clock.t += 3601_000;
        await reminderTick(ctx);
        if (count('reminder') !== 1) why.push('more than one reminder sent');
        const state = ctx.db.get<{ state: string }>('SELECT state FROM conversations WHERE id = ?', convId)!.state;
        if (state !== 'WITH_OPS') why.push(`state ${state}, expected WITH_OPS`);
        clock.t -= 3 * 3601_000; // keep the calendar where it was for the next sample
        break;
      }
      default:
        why.push('unknown gold action ' + g.action);
    }
    results.push({ id: s.conversation_id, action: g.action, language: s.language, pass: why.length === 0, why });
  }

  await app.close();
  await fake.close();
  if (!opts.quiet) setLogSink((line) => process.stdout.write(line + '\n'));
  return { results, ctx, logs };
}

export function summarise(results: ReplayResult[]): string {
  const by = (field: 'action' | 'language') => {
    const groups = new Map<string, { pass: number; total: number }>();
    for (const r of results) {
      const g = groups.get(r[field]) ?? { pass: 0, total: 0 };
      g.total++;
      if (r.pass) g.pass++;
      groups.set(r[field], g);
    }
    return [...groups.entries()]
      .sort()
      .map(([k, v]) => `| ${k} | ${v.pass} | ${v.total} | ${((v.pass / v.total) * 100).toFixed(1)}% |`)
      .join('\n');
  };
  const pass = results.filter((r) => r.pass).length;
  return [
    `Overall: ${pass} of ${results.length} (${((pass / results.length) * 100).toFixed(1)}%)`,
    '',
    '| Gold action | Pass | Total | Accuracy |',
    '| --- | --- | --- | --- |',
    by('action'),
    '',
    '| Language | Pass | Total | Accuracy |',
    '| --- | --- | --- | --- |',
    by('language'),
  ].join('\n');
}

/** What the replayed chats would cost, from the figures the console shows. */
export function costLine(ctx: Ctx): string {
  const { rescued, cost } = computeMetrics(ctx, { source: 'eval' });
  const sent = ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE sender = 'agent'")!.n;
  const all = ((sent * ctx.config.channelCostInr + cost.llm_inr) / rescued).toFixed(2);
  return (
    `Cost per rescue: INR ${(cost.per_rescue_inr ?? 0).toFixed(2)} (${rescued} rescued; ${cost.paid_messages} paid messages at INR ${ctx.config.channelCostInr}, language model INR ${cost.llm_inr}).` +
    ` INR ${all} if WhatsApp charged for each of our ${sent} messages. The desk's time is not in it.`
  );
}

// relative() compares paths the way the OS does (Windows ignores case in drive letters).
if (process.argv[1] && relative(fileURLToPath(import.meta.url), process.argv[1]) === '') {
  const chaos = process.argv.includes('--chaos') ? CHAOS : undefined;
  // --adversarial replays the hand-written edge cases instead of the 300 samples.
  const adversarial = process.argv.includes('--adversarial');
  const samples = adversarial ? loadSamples(join(HERE, '..', 'tests', 'evalsets', 'adversarial.jsonl')) : undefined;
  const { results, ctx } = await runReplay({ chaos, samples });
  const text = `${summarise(results)}\n\n${costLine(ctx)}`;
  console.log(text);
  for (const r of results.filter((x) => !x.pass).slice(0, 25)) console.log('FAIL', r.id, r.action, r.language, r.why.join('; '));
  if (process.argv.includes('--write'))
    writeFileSync(join(HERE, '..', 'docs', (adversarial ? 'eval-adversarial' : 'eval-replay') + (chaos ? '-chaos' : '') + '.md'), text + '\n');
  process.exit(results.every((r) => r.pass) ? 0 : 1);
}
