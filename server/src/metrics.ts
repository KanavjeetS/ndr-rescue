// The numbers on the ops console. Every figure is a plain SQL count over conversations, events
// and the outbox, so any of them can be checked by hand against the database.
import type { Ctx } from './app.ts';
import type { Db } from './db.ts';
import { tmsStats } from './tms/client.ts';
import { KEPT_FOR_DESK } from './agent/contact.ts';
import { lastBackup } from './backup.ts';
import { lastPoll, ownTenantId } from './ingest.ts';
import { addDays, istToday } from './nlu/dates.ts';

type N = { n: number };

/** Chats waiting for somebody at the desk. The tile and the "Needs a person" filter use this same condition. */
export const NEEDS_PERSON = "(c.state = 'WITH_OPS' OR c.flag != '' OR (c.human = 1 AND c.state NOT IN ('RESOLVED', 'OPTED_OUT', 'CLOSED')))";

/** A parcel that went to the desk without a word from the agent (contact.ts), so that the pilot can compare the two. */
const KEPT = `EXISTS (SELECT 1 FROM events e WHERE e.conversation_id = c.id AND e.type = 'handoff_to_ops' AND json_extract(e.data, '$.reason') = '${KEPT_FOR_DESK}')`;

const OPEN = "c.state IN ('AWAITING_REPLY', 'COLLECTING', 'AWAITING_CONFIRM')";
/** An outcome is saved in the TMS and nothing is open any more. A STOP after a booking ends the messages, not the booking: the
 *  courier still comes. So a stopped or closed chat with an outcome counts by its outcome, and only one without counts as stopped. */
const SETTLED = "(c.state = 'RESOLVED' OR (c.state IN ('OPTED_OUT', 'CLOSED') AND c.outcome IS NOT NULL))";
/** The delivery is back on track. A return is an outcome too, but it is no rescue. */
const RESCUED = `(${SETTLED} AND c.outcome IN ('reattempt', 'address', 'prepaid'))`;
const RETURNING = `(${SETTLED} AND c.outcome = 'rto')`;
/** Where a chat stands, in five groups that together hold every chat. The desk's status bar and its filter share them. */
export const STAGE: Record<string, string> = {
  open: `(${OPEN} AND c.human = 0)`,
  desk: `(c.state = 'WITH_OPS' OR (${OPEN} AND c.human = 1))`,
  rescued: RESCUED,
  returning: RETURNING,
  stopped: "(c.state IN ('OPTED_OUT', 'CLOSED') AND c.outcome IS NULL)",
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** What the desk is looking at, as it stands in the address bar. Every value comes from outside. */
export type Filter = Partial<Record<'source' | 'period' | 'reason' | 'brand' | 'language' | 'city', string>>;

/**
 * Which chats a screen is about: whose traffic, opened since when, and the list's filters. The list and the figures above it
 * both use this, so they cannot disagree. Only chats that came from the TMS count unless somebody asks for the others:
 * a test chat is not a rescue.
 */
export function chosen(ctx: Ctx, q: Filter): { where: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    where.push(sql);
    params.push(v);
  };
  if (q.source !== 'all') add('c.source = ?', ['demo', 'eval'].includes(q.source ?? '') ? q.source : 'live');
  // Whole days in India: "7 days" is today and the six before it.
  const today = istToday(ctx.now());
  const since = q.period === 'today' ? today : q.period === '7d' ? addDays(today, -6) : null;
  if (since) add('c.opened_at >= ?', new Date(since + 'T00:00:00+05:30').toISOString());
  for (const [column, v] of [
    ['s.reason_code', q.reason],
    ['s.brand', q.brand],
    ['c.language', q.language],
    ['s.city', q.city],
  ] as const)
    if (v) add(`${column} = ?`, v);
  return { where: where.join(' AND ') || '1 = 1', params };
}

/** Every chat with its shipment. The figures and the list start from here. */
export const CHATS = 'conversations c JOIN shipments s ON s.id = c.shipment_id';

/** Rescued, and the outcome that stands was recorded by a person: every write keeps who made it. */
const BY_DESK = `(SELECT o.actor FROM outbox o WHERE o.shipment_id = c.shipment_id AND o.action = c.outcome AND o.status = 'applied' ORDER BY o.id DESC LIMIT 1) LIKE 'ops:%'`;

/** Customers who have written and wait for a person, in one kind of traffic and the same days. Without the silent ones: nobody waits there. */
function needIn(ctx: Ctx, source: string, period?: string): number {
  const { where, params } = chosen(ctx, { source, period });
  return ctx.db.get<N>(
    `SELECT COUNT(*) AS n FROM ${CHATS} WHERE ${where} AND ${NEEDS_PERSON} AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'customer')`,
    ...params,
  )!.n;
}

/** Two groups of failed deliveries that differ only in who took them on. Every failure counts, reached or not: that is what makes them comparable. */
function sides(ctx: Ctx, where: string, params: unknown[]) {
  const rows = ctx.db.all<{ kept: number; settled: number; rescued: number; minutes: number | null }>(
    `SELECT ${KEPT} AS kept, ${SETTLED} AS settled, ${RESCUED} AS rescued,
            (julianday(c.resolved_at) - julianday(COALESCE(NULLIF(s.attempted_at, ''), c.opened_at))) * 1440 AS minutes FROM ${CHATS} WHERE ${where}`,
    ...params,
  );
  const side = (kept: number) => {
    const own = rows.filter((r) => r.kept === kept);
    const done = own.filter((r) => r.settled);
    const middle = median(done.flatMap((r) => (r.minutes === null ? [] : [r.minutes])));
    return {
      failed: own.length,
      resolved: done.length,
      rescued: own.filter((r) => r.rescued).length,
      median_minutes: middle === null ? null : Math.round(middle * 10) / 10,
    };
  };
  return rows.some((r) => r.kept) ? { agent: side(0), desk: side(1) } : null;
}

/**
 * Every change makes every open desk ask for the figures again. The first one has them worked out, the others get the same answer.
 * It holds until the next write to the database, not for a time, so nobody is ever shown an old figure. In our own memory and not
 * in Redis: there is one process, and a second service would add a network call and one more thing that can fail.
 */
const worked = new WeakMap<Db, { version: number; answers: Map<string, ReturnType<typeof figures>> }>();

export function computeMetrics(ctx: Ctx, filter: Filter = {}) {
  let kept = worked.get(ctx.db);
  if (!kept || kept.version !== ctx.db.version) worked.set(ctx.db, (kept = { version: ctx.db.version, answers: new Map() }));
  // "Today" ends at midnight without a write. `chosen` knows both: the filters and the days they mean.
  const key = JSON.stringify([chosen(ctx, filter), chosen(ctx, { source: 'live', period: filter.period })]);
  let answer = kept.answers.get(key);
  if (!answer) kept.answers.set(key, (answer = figures(ctx, filter)));
  return { ...answer, reliability: reliability(ctx) };
}

function figures(ctx: Ctx, filter: Filter) {
  const { where: chats, params } = chosen(ctx, filter);
  // The results are the agent's. The parcels that the desk got untouched, for the comparison, are counted beside them (sides).
  const where = `${chats} AND NOT ${KEPT}`;
  const count = (extra: string) => ctx.db.get<N>(`SELECT COUNT(*) AS n FROM ${CHATS} WHERE ${where} AND ${extra}`, ...params)!.n;

  const countAll = (extra: string) => ctx.db.get<N>(`SELECT COUNT(*) AS n FROM ${CHATS} WHERE ${chats} AND ${extra}`, ...params)!.n;

  const contacted = count('c.last_agent_at IS NOT NULL');
  const replied = count('c.last_customer_at IS NOT NULL');
  const resolved = count(SETTLED);
  const rescued = count(RESCUED);
  const rtoConfirmed = count(RETURNING);

  // From the failed attempt, not from our first message: an NDR that reaches us late has kept the customer waiting too.
  const durations = ctx.db
    .all<{ failed_at: string; resolved_at: string }>(
      `SELECT COALESCE(NULLIF(s.attempted_at, ''), c.opened_at) AS failed_at, c.resolved_at FROM ${CHATS} WHERE ${where} AND ${SETTLED} AND c.resolved_at IS NOT NULL`,
      ...params,
    )
    .map((r) => (Date.parse(r.resolved_at) - Date.parse(r.failed_at)) / 60000);

  const within30 = count('c.last_agent_at IS NOT NULL AND (julianday(c.opened_at) - julianday(s.attempted_at)) * 1440 < 30.001');

  // Cost: LLM tokens at list price, plus one paid template per business-initiated message (opener, reminder).
  const usage = ctx.db.get<{ i: number | null; o: number | null; calls: number }>(
    `SELECT SUM(u.input_tokens) AS i, SUM(u.output_tokens) AS o, COUNT(*) AS calls FROM ${CHATS} JOIN llm_usage u ON u.conversation_id = c.id WHERE ${where}`,
    ...params,
  )!;
  const llmInr =
    (((usage.i ?? 0) * ctx.config.llmInputUsdPerMTok + (usage.o ?? 0) * ctx.config.llmOutputUsdPerMTok) / 1_000_000) * ctx.config.usdToInr;
  const paidMessages = ctx.db.get<N>(
    `SELECT COUNT(*) AS n FROM ${CHATS} JOIN messages m ON m.conversation_id = c.id
     WHERE ${where} AND m.sender = 'agent' AND (m.template_key LIKE 'opener_%' OR m.template_key = 'reminder')`,
    ...params,
  )!.n;
  const channelInr = paidMessages * ctx.config.channelCostInr;
  const totalInr = llmInr + channelInr;

  // An order that went over to online payment is saved too, but the courier collects nothing for it.
  const saved = ctx.db.get<{ value: number | null; cash: number | null }>(
    `SELECT SUM(s.cod_amount) AS value, SUM(CASE WHEN UPPER(s.payment_mode) = 'COD' THEN s.cod_amount ELSE 0 END) AS cash FROM ${CHATS}
     WHERE ${where} AND ${RESCUED}`,
    ...params,
  )!;

  const breakdown = (column: string) =>
    ctx.db.all<{ key: string; contacted: number; resolved: number; rescued: number }>(
      `SELECT ${column} AS key, SUM(CASE WHEN c.last_agent_at IS NOT NULL THEN 1 ELSE 0 END) AS contacted,
              SUM(CASE WHEN ${SETTLED} THEN 1 ELSE 0 END) AS resolved,
              SUM(CASE WHEN ${RESCUED} THEN 1 ELSE 0 END) AS rescued
       FROM ${CHATS} WHERE ${where} GROUP BY ${column} ORDER BY contacted DESC`,
      ...params,
    );

  const byOutcome = Object.fromEntries(
    ctx.db
      .all<{ outcome: string; n: number }>(
        `SELECT c.outcome, COUNT(*) AS n FROM ${CHATS} WHERE ${where} AND ${SETTLED} AND c.outcome IS NOT NULL GROUP BY c.outcome`,
        ...params,
      )
      .map((r) => [r.outcome, r.n]),
  );
  // Everyday questions the agent answered itself, and chats where the customer says the courier never came.
  const events = (what: string, type: string) =>
    ctx.db.get<N>(
      `SELECT COUNT(${what}) AS n FROM ${CHATS} JOIN events e ON e.conversation_id = c.id WHERE ${where} AND e.type = ?`,
      ...params,
      type,
    )!.n;

  // Courier runs beyond one per failed delivery: the bookings we saved, or what the check in the TMS found if that is more.
  // A second run that the desk booked on purpose counts too: the courier goes twice all the same.
  const extraRuns =
    ctx.db.get<{ n: number | null }>(
      `SELECT SUM(MAX(runs, found) - 1) AS n FROM (
       SELECT COALESCE(b.runs, 0) AS runs, MAX(COALESCE((SELECT json_extract(e.data, '$.bookings') FROM events e
           WHERE e.conversation_id = c.id AND e.type = 'tms_checked' AND json_extract(e.data, '$.why') = 'bookings' ORDER BY e.id DESC LIMIT 1), 0)) AS found
       FROM ${CHATS} LEFT JOIN (SELECT shipment_id, COUNT(*) AS runs FROM outbox WHERE action = 'reattempt' AND status = 'applied' GROUP BY shipment_id) b ON b.shipment_id = c.shipment_id
       WHERE ${where} GROUP BY c.shipment_id
     ) WHERE MAX(runs, found) > 1`,
      ...params,
    )!.n ?? 0;

  return {
    /** How many chats there are of each kind, whatever is filtered: a screen without TMS traffic can offer the test chats. */
    sources: {
      live: 0,
      demo: 0,
      eval: 0,
      ...Object.fromEntries(
        ctx.db.all<{ source: string; n: number }>('SELECT source, COUNT(*) AS n FROM conversations GROUP BY source').map((r) => [r.source, r.n]),
      ),
    },
    /** Whichever traffic is on screen: a desk that looks at one kind must see that somebody waits in the other. */
    need_in: { live: needIn(ctx, 'live', filter.period), demo: needIn(ctx, 'demo', filter.period) },
    contacted,
    replied,
    resolved,
    rescued,
    rescued_by_desk: count(`${RESCUED} AND ${BY_DESK}`),
    rescued_pct: contacted ? Math.round((rescued / contacted) * 1000) / 10 : 0,
    reply_rate_pct: contacted ? Math.round((replied / contacted) * 1000) / 10 : 0,
    rto_confirmed: rtoConfirmed,
    opted_out: count("c.state = 'OPTED_OUT'"),
    closed: count("c.state = 'CLOSED'"),
    with_ops: countAll("c.state = 'WITH_OPS'"),
    needs_person: countAll(NEEDS_PERSON),
    /** Of those: an outcome is saved, and still somebody has to look. */
    needs_person_settled: countAll(`${NEEDS_PERSON} AND c.outcome IS NOT NULL`),
    waiting: countAll(STAGE.open),
    stages: Object.fromEntries(Object.entries(STAGE).map(([name, sql]) => [name, countAll(sql)])),
    by_outcome: byOutcome,
    talk: { questions_answered: events('*', 'question_answered'), attempts_disputed: events('DISTINCT e.conversation_id', 'attempt_disputed') },
    /** The agent's parcels and the desk's share, side by side. Null until the desk has a share. */
    sides: sides(ctx, chats, params),
    median_minutes_to_resolve: median(durations) === null ? null : Math.round(median(durations)! * 10) / 10,
    double_bookings: extraRuns,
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
      cod_value_rescued_inr: saved.value ?? 0,
      cash_to_collect_inr: saved.cash ?? 0,
      rto_cost_avoided_inr: rescued * ctx.config.rtoCostInr,
    },
    by_reason: breakdown('s.reason_code'),
    by_language: breakdown('c.language'),
    by_brand: breakdown('s.brand'),
  };
}

/** How the service itself is doing. Most of it is counted in memory, so it is never kept. */
function reliability(ctx: Ctx) {
  const outbox = Object.fromEntries(
    ctx.db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM outbox GROUP BY status').map((r) => [r.status, r.n]),
  );
  const own = ownTenantId(ctx);
  return {
    answer_times: ctx.latency.report(),
    last_backup: lastBackup(ctx),
    ndr_feed_read: lastPoll(ctx),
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
  };
}
