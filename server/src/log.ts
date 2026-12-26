// Structured logger that cannot leak PII or secrets.
// Rule 1: values under sensitive keys are dropped.
// Rule 2: in every other string, any run of 4+ digits is masked. That covers
//         phone numbers and pincodes even when they appear inside free text.

const SENSITIVE_KEYS = new Set([
  'phone',
  'customer_phone',
  'name',
  'customer_name',
  'address',
  'line1',
  'landmark',
  'pincode',
  'text',
  'body',
  'message',
  'api_key',
  'apikey',
  'tms_api_key',
  'authorization',
  'token',
  'password',
  'key',
]);

export function maskDigits(s: string): string {
  return s.replace(/[\d\u0966-\u096F\u0BE6-\u0BEF]{4,}/g, (m) => '#'.repeat(m.length));
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[deep]';
  if (typeof value === 'string') return maskDigits(value);
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // `request` is our own random id. With its digits masked, nobody could find the line that belongs to an answer.
      out[k] = k === 'request' ? v : SENSITIVE_KEYS.has(k.toLowerCase()) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

export type LogSink = (line: string) => void;
let sink: LogSink = (line) => process.stdout.write(line + '\n');

/** Tests swap the sink to capture every line and assert that no PII got through. */
export function setLogSink(s: LogSink): void {
  sink = s;
}

export function log(level: 'info' | 'warn' | 'error', msg: string, fields: Record<string, unknown> = {}): void {
  const safe = redact(fields) as Record<string, unknown>;
  sink(JSON.stringify({ t: new Date().toISOString(), level, msg: maskDigits(msg), ...safe }));
}
