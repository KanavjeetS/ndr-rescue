// The numbers on the ops console. Every figure is a plain SQL count over conversations, events
// and the outbox, so any of them can be checked by hand against the database.
import type { Ctx } from './app.ts';
import { tmsStats } from './tms/client.ts';
import { ownTenantId } from './ingest.ts';

type N = { n: number };

/** Chats waiting for somebody at the desk. The tile and the "Needs a person" filter use this same condition. */
export const NEEDS_PERSON = "(c.state = 'WITH_OPS' OR c.flag != '' OR (c.human = 1 AND c.state NOT IN ('RESOLVED', 'OPTED_OUT', 'CLOSED')))";

/** Where a chat stands, in five groups that together hold every chat. The desk's status bar and its filter share them. */
export const STAGE: Record<string, string> = {
  open: "c.state IN ('AWAITING_REPLY', 'COLLECTING', 'AWAITING_CONFIRM')",
  desk: "c.state = 'WITH_OPS'",
  rescued: "c.state = 'RESOLVED' AND c.outcome IN ('reattempt', 'address', 'prepaid')",
  returning: "c.state = 'RESOLVED' AND c.outcome = 'rto'",
  stopped: "c.state IN ('OPTED_OUT', 'CLOSED')",
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** `scope` limits the figures to live and demo traffic (default) or to eval conversations. */
export function computeMetrics(ctx: Ctx, scope: 'live' | 'eval' | 'all' = 'live') {
  const where = scope === 'all' ? '1 = 1' : scope === 'eval' ? "c.source = 'eval'" : "c.source != 'eval'";
  const count = (extra: string) => ctx.db.get<N>(`SELECT COUNT(*) AS n FROM conversations c WHERE ${where} AND ${extra}`)!.n;

  const contacted = count('c.last_agent_at IS NOT NULL');
  const replied = count('c.last_customer_at IS NOT NULL');
  const resolved = count("c.state = 'RESOLVED'");
  // Rescued = the delivery is back on track. An RTO confirmation is resolved, but it is not a rescue.
  const rescued = count("c.state = 'RESOLVED' AND c.outcome IN ('reattempt', 'address', 'prepaid')");
  const rtoConfirmed = count("c.state = 'RESOLVED' AND c.outcome = 'rto'");

  const durations = ctx.db
    .all<{ opened_at: string; resolved_at: string }>(`SELECT c.opened_at, c.resolved_at FROM conversations c WHERE ${where} AND c.state = 'RESOLVED' AND c.resolved_at IS NOT NULL`)
    .map((r) => (Date.parse(r.resolved_at) - Date.parse(r.opened_at)) / 60000);

  const within30 = ctx.db.get<N>(
    `SELECT COUNT(*) AS n FROM conversations c JOIN shipments s ON s.id = c.shipment_id
     WHERE ${where} AND c.last_agent_at IS NOT NULL AND (julianday(c.opened_at) - julianday(s.attempted_at)) * 1440 <= 30`)!.n;

  // Cost: LLM tokens at list price, plus one paid template per business-initiated message (opener, reminder).
  const usage = ctx.db.get<{ i: number | null; o: number | null; calls: number }>(
    `SELECT SUM(u.input_tokens) AS i, SUM(u.output_tokens) AS o, COUNT(*) AS calls FROM llm_usage u JOIN conversations c ON c.id = u.conversation_id WHERE ${where}`)!;
  const llmInr = (((usage.i ?? 0) * ctx.config.llmInputUsdPerMTok + (usage.o ?? 0) * ctx.config.llmOutputUsdPerMTok) / 1_000_000) * ctx.config.usdToInr;
  const paidMessages = ctx.db.get<N>(
    `SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE ${where} AND m.sender = 'agent' AND (m.template_key LIKE 'opener_%' OR m.template_key = 'reminder')`)!.n;
  const channelInr = paidMessages * ctx.config.channelCostInr;
  const totalInr = llmInr + channelInr;

  const codRescued = ctx.db.get<{ v: number | null }>(
    `SELECT SUM(s.cod_amount) AS v FROM conversations c JOIN shipments s ON s.id = c.shipment_id
     WHERE ${where} AND c.state = 'RESOLVED' AND c.outcome IN ('reattempt', 'address', 'prepaid')`)!.v ?? 0;

  const breakdown = (column: string) =>
    ctx.db.all<{ key: string; contacted: number; resolved: number; rescued: number }>(
      `SELECT ${column} AS key, COUNT(*) AS contacted,
              SUM(CASE WHEN c.state = 'RESOLVED' THEN 1 ELSE 0 END) AS resolved,
              SUM(CASE WHEN c.state = 'RESOLVED' AND c.outcome IN ('reattempt', 'address', 'prepaid') THEN 1 ELSE 0 END) AS rescued
       FROM conversations c JOIN shipments s ON s.id = c.shipment_id WHERE ${where} GROUP BY ${column} ORDER BY contacted DESC`);

  const byOutcome = Object.fromEntries(ctx.db.all<{ outcome: string; n: number }>(
    `SELECT c.outcome, COUNT(*) AS n FROM conversations c WHERE ${where} AND c.state = 'RESOLVED' AND c.outcome IS NOT NULL GROUP BY c.outcome`).map((r) => [r.outcome, r.n]));
  // Everyday questions the agent answered itself, and chats where the customer says the courier never came.
  const events = (what: string, type: string) => ctx.db.get<N>(
    `SELECT COUNT(${what}) AS n FROM events e JOIN conversations c ON c.id = e.conversation_id WHERE ${where} AND e.type = ?`, type)!.n;

  const outbox = Object.fromEntries(ctx.db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM outbox GROUP BY status').map((r) => [r.status, r.n]));
  const own = ownTenantId(ctx);

  return {
    scope,
    contacted,
    replied,
    resolved,
    rescued,
    rescued_pct: contacted ? Math.round((rescued / contacted) * 1000) / 10 : 0,
    reply_rate_pct: contacted ? Math.round((replied / contacted) * 1000) / 10 : 0,
    rto_confirmed: rtoConfirmed,
    opted_out: count("c.state = 'OPTED_OUT'"),
    closed_politely: count("c.state = 'CLOSED'"),
    with_ops: count("c.state = 'WITH_OPS'"),
    needs_person: count(NEEDS_PERSON),
    human_controlled: count('c.human = 1'),
    waiting: count(STAGE.open),
    stages: Object.fromEntries(Object.entries(STAGE).map(([name, sql]) => [name, count(sql)])),
    by_outcome: byOutcome,
    talk: { questions_answered: events('*', 'question_answered'), attempts_disputed: events('DISTINCT e.conversation_id', 'attempt_disputed') },
    median_minutes_to_resolve: median(durations) === null ? null : Math.round(median(durations)! * 10) / 10,
    first_contact_within_30m_pct: contacted ? Math.round((within30 / contacted) * 1000) / 10 : 0,
    cost: {
      llm_calls: usage.calls,
      llm_inr: Math.round(llmInr * 1000) / 1000,
      paid_messages: paidMessages,
      channel_inr: Math.round(channelInr * 100) / 100,
      total_inr: Math.round(totalInr * 100) / 100,
      per_rescue_inr: rescued ? Math.round((totalInr / rescued) * 100) / 100 : null,
      target_inr: 10,
    },
    value: {
      cod_value_rescued_inr: codRescued,
      rto_cost_avoided_inr: rescued * ctx.config.rtoCostInr,
    },
    by_reason: breakdown('s.reason_code'),
    by_language: breakdown('c.language'),
    by_brand: breakdown('s.brand'),
    reliability: {
      tms_calls: tmsStats.calls,
      tms_retries: tmsStats.retries,
      tms_5xx: tmsStats.http5xx,
      tms_429: tmsStats.http429,
      tms_timeouts: tmsStats.timeouts,
      recovered_after_retry: tmsStats.recovered,
      gave_up: tmsStats.gaveUp,
      duplicate_writes_prevented: ctx.stats.duplicatesPrevented,
      verified_by_read_back: ctx.stats.verifiedByReadBack,
      writes_by_status: outbox,
      writes_checked: ctx.db.get<N>('SELECT COUNT(*) AS n FROM outbox WHERE checked IS NOT NULL')!.n,
      writes_that_differ: ctx.db.get<N>("SELECT COUNT(*) AS n FROM outbox WHERE checked = 'differs'")!.n,
      rate_budget_used_last_minute: own ? ctx.limiter.used(own) : 0,
      rate_budget_per_minute: ctx.config.tmsRatePerMin,
      llm_calls: ctx.stats.llmCalls,
      llm_fallbacks_to_rules: ctx.stats.llmFallbacks,
      desk_alerts: ctx.config.deskAlertUrl ? { sent: ctx.stats.alertsSent, failed: ctx.stats.alertsFailed, held_back: ctx.stats.alertsHeldBack } : null,
    },
  };
}
