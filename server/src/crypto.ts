// Small crypto helpers: hashing, the idempotency key, encryption of stored TMS keys, signed tokens.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/** A tenant is identified by the hash of its TMS key, so the key itself never becomes an id. */
export function tenantIdFor(apiKey: string): string {
  return sha256('tenant:' + apiKey).slice(0, 24);
}

/** JSON with keys sorted, so the same payload always serialises to the same string. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return (
      '{' +
      Object.keys(obj)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(value);
}

/**
 * The idempotency key for a TMS write.
 * Same tenant + same NDR + same action + same payload => same key, on every retry and after a restart.
 * That is what lets the TMS drop a repeated reschedule instead of booking the courier twice.
 * `revision` is above 0 only when the desk returns to an earlier choice (A, then B, then A again):
 * the TMS would treat the first A's key as a repeat and ignore it.
 */
export function idempotencyKey(tenantId: string, ndrId: string, action: string, payload: unknown, revision = 0): string {
  const parts = [tenantId, ndrId, action, canonicalJson(payload)];
  if (revision > 0) parts.push('rev' + revision);
  return 'ndr-' + sha256(parts.join('|')).slice(0, 40);
}

function keyFrom(secret: string): Buffer {
  return createHash('sha256')
    .update('enc:' + secret)
    .digest();
}

/** AES-256-GCM. Output is iv.tag.ciphertext in base64url. Used for the tester's TMS key at rest. */
export function encrypt(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

export function decrypt(blob: string, secret: string): string {
  const [iv, tag, data] = blob.split('.').map((p) => Buffer.from(p, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/** Signed token "payload.signature" for the ops login. No session table needed. */
export function signToken(payload: string, secret: string): string {
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return Buffer.from(payload).toString('base64url') + '.' + sig;
}

export function verifyToken(token: string, secret: string): string | null {
  const [p, sig] = token.split('.');
  if (!p || !sig) return null;
  const payload = Buffer.from(p, 'base64url').toString('utf8');
  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? payload : null;
}

/** The id of a chat as the test hook gives it out: ours and a signature. Our own id is on every guest's screen of the open desk, and
 *  with it alone anybody could write into the organisers' running test. */
export function hookId(id: string, secret: string): string {
  return (
    id +
    '-' +
    createHmac('sha256', secret)
      .update('hook:' + id)
      .digest('hex')
      .slice(0, 32)
  );
}

/** Compares two secrets without leaking, through timing, how much of a guess was right. */
export function sameText(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

export function randomId(prefix: string): string {
  return prefix + '_' + randomBytes(9).toString('base64url');
}
