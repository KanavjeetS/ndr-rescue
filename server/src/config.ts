// All runtime settings come from environment variables and are read once, here.
// Nothing else in the codebase touches process.env.

/** While this is the password, nobody is asked for one: the desk is a public demo on test data, open to every visitor as a guest. */
export const DEFAULT_OPS_PASSWORD = 'dellivery-demo';

export type Config = {
  port: number;
  dbPath: string;
  /** Base URL of the TMS. Fixed by env so a request can never point us at another host. */
  tmsBaseUrl: string;
  /** Our own sandbox key, used by the poller and the ops console. Empty = live ingestion off. */
  ownTmsKey: string;
  /** Secret used to encrypt stored TMS keys and to sign ops and chat tokens. */
  appSecret: string;
  /** The two /api/eval hooks answer only when this is true. */
  evalHooksEnabled: boolean;
  opsPassword: string;
  /** Whoever signs in with this one is a lead and may change what the agent offers for a brand. Empty = everybody at the desk may. */
  opsLeadPassword: string;
  publicUrl: string;
  /** Webhook of the desk's chat tool, see alerts.ts. A secret: whoever has it can post there. Empty = no alerts. */
  deskAlertUrl: string;
  /** Set by Railway itself. Decides whose word we take for the caller's address, see http/throttle.ts. */
  onRailway: boolean;
  /** The commit that runs here, so that a live test can say what it tested. */
  version: string;
  /** Groq. Empty = rules only. */
  llmApiKey: string;
  llmModel: string;
  llmTimeoutMs: number;
  /** Client-side cap, kept under the TMS limit of 30 a minute. */
  tmsRatePerMin: number;
  /** Background work (polling, reconciling) may use at most this many calls a minute. */
  tmsBackgroundPerMin: number;
  tmsRequestTimeoutMs: number;
  /** How long one customer message may wait for a TMS that does not answer, all calls and retries together. */
  tmsDeadlineMs: number;
  /**
   * With a tester's key it may take this long when the rate limit is used up. Their tests share the 28 calls a minute, so at
   * the back of a burst of 70 chats a call waits two or three minutes for its turn. Longer than this helps nobody: Railway
   * closes a silent request after five minutes, Vercel (vercel.json) already after two. The price: a caller who gives up
   * earlier never sees the reply, although the write goes on.
   */
  tmsTesterDeadlineMs: number;
  /** Of 100 failed deliveries, how many the desk gets untouched, to compare it with the agent. */
  deskSharePct: number;
  reminderAfterSec: number;
  handoffAfterSec: number;
  pollIntervalSec: number;
  /** For the cost per rescue. INR per USD; Meta's rate for one utility template to an Indian number (INR 0.115, before tax);
   *  Groq's list price for gpt-oss-120b since 1 Dec 2026, in USD per million tokens. All read in December 2026. */
  usdToInr: number;
  channelCostInr: number;
  llmInputUsdPerMTok: number;
  llmOutputUsdPerMTok: number;
  rtoCostInr: number;
};

function bool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : fallback;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  // APP_SECRET encrypts the stored TMS keys and signs ops logins. A guessable one gives both away.
  if (env.NODE_ENV === 'production' && (!env.APP_SECRET || env.APP_SECRET.length < 24 || env.APP_SECRET.startsWith('change-me'))) {
    throw new Error('APP_SECRET must be set to a long random string in production');
  }
  return {
    port: num(env.PORT, 8080),
    dbPath: env.DB_PATH || './data/ndr.sqlite',
    tmsBaseUrl: (env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net').replace(/\/+$/, ''),
    ownTmsKey: env.TMS_API_KEY || '',
    appSecret: env.APP_SECRET || 'dev-only-secret-change-me',
    evalHooksEnabled: bool(env.EVAL_HOOKS_ENABLED, false),
    opsPassword: env.OPS_PASSWORD || DEFAULT_OPS_PASSWORD,
    opsLeadPassword: env.OPS_LEAD_PASSWORD || '',
    publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
    deskAlertUrl: /^https?:\/\//.test(env.DESK_ALERT_URL ?? '') ? env.DESK_ALERT_URL! : '',
    onRailway: Boolean(env.RAILWAY_PROJECT_ID),
    version: (env.RAILWAY_GIT_COMMIT_SHA ?? '').slice(0, 7) || 'local',
    llmApiKey: env.LLM_API_KEY || '',
    llmModel: env.LLM_MODEL || 'openai/gpt-oss-120b',
    llmTimeoutMs: num(env.LLM_TIMEOUT_MS, 4000),
    tmsRatePerMin: num(env.TMS_RATE_PER_MIN, 28),
    tmsBackgroundPerMin: num(env.TMS_BACKGROUND_PER_MIN, 12),
    tmsRequestTimeoutMs: num(env.TMS_REQUEST_TIMEOUT_MS, 8000),
    tmsDeadlineMs: num(env.TMS_DEADLINE_MS, 20000),
    tmsTesterDeadlineMs: num(env.TMS_TESTER_DEADLINE_MS, 180000),
    deskSharePct: num(env.DESK_SHARE_PCT, 0),
    reminderAfterSec: num(env.REMINDER_AFTER_SEC, 7200),
    handoffAfterSec: num(env.HANDOFF_AFTER_SEC, 7200),
    pollIntervalSec: num(env.POLL_INTERVAL_SEC, 60),
    usdToInr: num(env.USD_TO_INR, 92.8),
    channelCostInr: num(env.CHANNEL_COST_INR, 0.115),
    llmInputUsdPerMTok: num(env.LLM_INPUT_USD_PER_MTOK, 0.33),
    llmOutputUsdPerMTok: num(env.LLM_OUTPUT_USD_PER_MTOK, 0.71),
    rtoCostInr: num(env.RTO_COST_INR, 175),
  };
}
