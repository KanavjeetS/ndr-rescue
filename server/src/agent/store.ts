// Reads and writes for shipments, conversations, messages and the timeline.
// Every state change also appends a timeline event; the timeline is append-only.
import type { Ctx } from '../app.ts';
import type { Conversation, ConvState, Lang, Ndr, Pending, Shipment } from '../types.ts';
import { decrypt, encrypt, randomId, sha256, tenantIdFor } from '../crypto.ts';

/**
 * Our own client keeps one id, whatever key it uses today. Everything hangs on that id: who said STOP, which failures we have written about,
 * and the idempotency keys of writes that still wait. With an id made of the new key, a changed key would forget all three.
 */
function ownTenant(ctx: Ctx, apiKey: string): string | undefined {
  const row = ctx.db.get<{ id: string; api_key_enc: string }>(
    'SELECT id, api_key_enc FROM tenants WHERE is_own = 1 AND stand_in_url IS NULL ORDER BY id = ? DESC, created_at DESC LIMIT 1',
    tenantIdFor(apiKey),
  );
  if (!row) return undefined;
  let stored = '';
  try {
    stored = decrypt(row.api_key_enc, ctx.config.appSecret);
  } catch {
    // Encrypted with another APP_SECRET: stored anew below.
  }
  if (stored !== apiKey) ctx.db.run('UPDATE tenants SET api_key_enc = ? WHERE id = ?', encrypt(apiKey, ctx.config.appSecret), row.id);
  return row.id;
}

export function upsertTenant(ctx: Ctx, apiKey: string, isOwn = false): string {
  const own = apiKey === ctx.config.ownTmsKey ? ownTenant(ctx, apiKey) : undefined;
  if (own) return own;
  const id = tenantIdFor(apiKey);
  ctx.db.run(
    `INSERT INTO tenants (id, api_key_enc, is_own, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET is_own = MAX(is_own, excluded.is_own)`,
    id,
    encrypt(apiKey, ctx.config.appSecret),
    isOwn ? 1 : 0,
    ctx.now().toISOString(),
  );
  return id;
}

/** Inserts the NDR if new. Returns the row and whether it was new (the poller and webhook both call this). */
export function upsertShipment(ctx: Ctx, tenantId: string, n: Ndr): { shipment: Shipment; created: boolean } {
  const existing = ctx.db.get<Shipment>('SELECT * FROM shipments WHERE tenant_id = ? AND ndr_id = ?', tenantId, n.ndr_id);
  if (existing) return { shipment: existing, created: false };
  const r = ctx.db.run(
    `INSERT INTO shipments (tenant_id, ndr_id, awb, brand, reason_code, courier_remark, attempt_no, attempted_at, payment_mode,
       cod_amount, customer_name, customer_phone, preferred_language, line1, city, pincode, item_name, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    tenantId,
    n.ndr_id,
    n.awb,
    n.brand,
    n.reason_code,
    n.courier_remark,
    n.attempt_no,
    n.attempted_at,
    n.payment_mode,
    n.cod_amount,
    n.customer_name,
    n.customer_phone,
    n.preferred_language,
    n.line1,
    n.city,
    n.pincode,
    n.item_name,
    ctx.now().toISOString(),
  );
  return { shipment: getShipment(ctx, r.lastInsertRowid)!, created: true };
}

export function getShipment(ctx: Ctx, id: number): Shipment | undefined {
  return ctx.db.get<Shipment>('SELECT * FROM shipments WHERE id = ?', id);
}

type ConvRow = Omit<Conversation, 'pending' | 'human'> & { pending: string | null; human: number };

function toConv(row: ConvRow | undefined): Conversation | undefined {
  if (!row) return undefined;
  return { ...row, pending: row.pending ? (JSON.parse(row.pending) as Pending) : null, human: row.human === 1 };
}

export function getConversation(ctx: Ctx, id: string): Conversation | undefined {
  return toConv(ctx.db.get<ConvRow>('SELECT * FROM conversations WHERE id = ?', id));
}

export function getConversationByToken(ctx: Ctx, token: string): Conversation | undefined {
  return toConv(ctx.db.get<ConvRow>('SELECT * FROM conversations WHERE chat_token = ?', token));
}

export function createConversation(ctx: Ctx, s: Shipment, source: Conversation['source'], language: Lang, state: ConvState): Conversation {
  const conv: Conversation = {
    id: randomId('cv'),
    shipment_id: s.id,
    tenant_id: s.tenant_id,
    source,
    state,
    language,
    pending: null,
    unclear_count: 0,
    reminder_count: 0,
    human: false,
    owner: null,
    flag: '',
    outcome: null,
    chat_token: randomId('chat'),
    trace_id: `${s.tenant_id.slice(0, 8)}:${s.ndr_id}`,
    opened_at: ctx.now().toISOString(),
    last_customer_at: null,
    last_agent_at: null,
    resolved_at: null,
  };
  ctx.db.run(
    `INSERT INTO conversations (id, shipment_id, tenant_id, source, state, language, pending, chat_token, trace_id, opened_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    conv.id,
    conv.shipment_id,
    conv.tenant_id,
    conv.source,
    conv.state,
    conv.language,
    conv.chat_token,
    conv.trace_id,
    conv.opened_at,
  );
  return conv;
}

/**
 * Takeover and hand-back. Written on its own, never by saveConversation: a takeover pressed while the agent is
 * waiting for the TMS would otherwise be overwritten when that turn saves its older copy.
 */
export function setOwner(ctx: Ctx, c: Conversation, owner: string | null): void {
  c.human = owner !== null;
  c.owner = owner;
  ctx.db.run('UPDATE conversations SET human = ?, owner = ? WHERE id = ?', c.human ? 1 : 0, owner, c.id);
  // Handing back tells the agent to go on, so an opt-out that only the model heard is lifted, in the chat where it heard it:
  // there the person has read it. A STOP stays.
  const heardHere = ctx.db.get(
    "SELECT 1 AS x FROM events WHERE conversation_id = ? AND type = 'handoff_to_ops' AND data LIKE '%stop_heard_by_the_model_only%'",
    c.id,
  );
  if (owner === null && heardHere && liftGuessedOptOut(ctx, getShipment(ctx, c.shipment_id)!, c.source)) addEvent(ctx, c, 'opt_out_lifted');
}

/** Closed by a person at the desk, here or by settling it in the TMS, and not by the agent after abuse. Such a chat opens again when the customer writes. */
export function closedByDesk(ctx: Ctx, c: Conversation): boolean {
  const last = ctx.db.get<{ type: string }>(
    "SELECT type FROM events WHERE conversation_id = ? AND type IN ('closed_politely', 'closed_by_desk', 'settled_in_tms') ORDER BY id DESC LIMIT 1",
    c.id,
  );
  return Boolean(last) && last!.type !== 'closed_politely';
}

/** Writes back every mutable field of the conversation, except `human` and `owner` (see setOwner). */
export function saveConversation(ctx: Ctx, c: Conversation): void {
  ctx.db.run(
    `UPDATE conversations SET state = ?, language = ?, pending = ?, unclear_count = ?, reminder_count = ?, flag = ?, outcome = ?,
       last_customer_at = ?, last_agent_at = ?, resolved_at = ? WHERE id = ?`,
    c.state,
    c.language,
    c.pending ? JSON.stringify(c.pending) : null,
    c.unclear_count,
    c.reminder_count,
    c.flag,
    c.outcome,
    c.last_customer_at,
    c.last_agent_at,
    c.resolved_at,
    c.id,
  );
  ctx.bus.emit('update', { conversationId: c.id, kind: 'state' });
}

/** `author`: which desk agent wrote it, when the sender is 'ops'. */
export function addMessage(
  ctx: Ctx,
  c: Conversation,
  sender: 'customer' | 'agent' | 'ops',
  text: string,
  templateKey: string | null = null,
  author: string | null = null,
  sentId: string | null = null,
): void {
  const at = ctx.now().toISOString();
  ctx.db.run(
    'INSERT INTO messages (conversation_id, sender, author, text, template_key, created_at, sent_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    c.id,
    sender,
    author,
    text,
    templateKey,
    at,
    sentId,
  );
  if (sender === 'customer') c.last_customer_at = at;
  else c.last_agent_at = at;
  // The timeline records that a message happened and which template it was, never the customer's words.
  addEvent(ctx, c, sender === 'customer' ? 'message_in' : sender === 'ops' ? 'ops_message' : 'message_out', {
    ...(templateKey ? { template: templateKey } : { chars: text.length }),
    ...(author ? { by: author } : {}),
  });
  ctx.bus.emit('update', { conversationId: c.id, kind: 'message' });
}

/** Appends one event to the timeline. `data` must be free of PII: ids, codes, dates and flags only. */
export function addEvent(
  ctx: Ctx,
  c: Pick<Conversation, 'id' | 'shipment_id' | 'tenant_id' | 'trace_id'>,
  type: string,
  data: Record<string, unknown> = {},
): void {
  ctx.db.run(
    'INSERT INTO events (conversation_id, shipment_id, tenant_id, trace_id, type, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    c.id,
    c.shipment_id,
    c.tenant_id,
    c.trace_id,
    type,
    JSON.stringify(data),
    ctx.now().toISOString(),
  );
  ctx.bus.emit('update', { conversationId: c.id, kind: 'event', type });
}

// ---- opt-out: local suppression, keyed by tenant and phone ------------------------------

type Source = Conversation['source'];

/**
 * Who has opted out. For real traffic that is the phone number, so a STOP covers every later shipment.
 * In eval chats it is the shipment: the sandbox gives every test NDR the same phone number, so by phone
 * one tester's STOP would silence all the test conversations that follow it.
 */
function optOutKey(s: Pick<Shipment, 'awb' | 'customer_phone'>, source: Source): string {
  // Without a number we cannot tell two customers apart, and one STOP must not silence them all.
  return source === 'eval' || !/\d/.test(s.customer_phone)
    ? sha256('awb:' + s.awb)
    : sha256('phone:' + s.customer_phone.replace(/\D/g, '').slice(-10));
}

export function isOptedOut(ctx: Ctx, s: Shipment, source: Source): boolean {
  return Boolean(ctx.db.get('SELECT 1 AS x FROM optouts WHERE tenant_id = ? AND phone_hash = ?', s.tenant_id, optOutKey(s, source)));
}

/** `guessed`: not final. Only the model read the message as an opt-out, or a STOP still waits for its turn (hearStop). It silences us
 *  like a STOP; a STOP turns it into one, and the model's a person may lift. */
export function recordOptOut(ctx: Ctx, s: Shipment, source: Source, guessed = false): void {
  ctx.db.run(
    `INSERT INTO optouts (tenant_id, phone_hash, created_at, guessed) VALUES (?, ?, ?, ?)
     ON CONFLICT(tenant_id, phone_hash) DO UPDATE SET guessed = MIN(guessed, excluded.guessed)`,
    s.tenant_id,
    optOutKey(s, source),
    ctx.now().toISOString(),
    guessed ? 1 : 0,
  );
}

export function isGuessedOptOut(ctx: Ctx, s: Shipment, source: Source): boolean {
  return Boolean(ctx.db.get('SELECT 1 AS x FROM optouts WHERE tenant_id = ? AND phone_hash = ? AND guessed = 1', s.tenant_id, optOutKey(s, source)));
}

/** The chats about this customer's other parcels that are still without an outcome. */
export function openChatsOf(ctx: Ctx, s: Shipment): Conversation[] {
  return ctx.db
    .all<{ id: string; awb: string; customer_phone: string }>(
      `SELECT c.id, s.awb, s.customer_phone FROM conversations c JOIN shipments s ON s.id = c.shipment_id
       WHERE c.tenant_id = ? AND c.source != 'eval' AND c.outcome IS NULL AND c.state NOT IN ('OPTED_OUT', 'CLOSED') AND s.id != ?`,
      s.tenant_id,
      s.id,
    )
    .filter((r) => optOutKey(r, 'live') === optOutKey(s, 'live'))
    .map((r) => getConversation(ctx, r.id)!);
}

function liftGuessedOptOut(ctx: Ctx, s: Shipment, source: Source): boolean {
  return ctx.db.run('DELETE FROM optouts WHERE tenant_id = ? AND phone_hash = ? AND guessed = 1', s.tenant_id, optOutKey(s, source)).changes > 0;
}

// ---- per-brand settings -------------------------------------------------------------------

export type BrandConfig = {
  tone: 'friendly' | 'formal';
  allowed_actions: string[];
  languages: Lang[];
  hinglish_openers: boolean;
  support_contact: string;
};

export const DEFAULT_BRAND: BrandConfig = {
  tone: 'friendly',
  allowed_actions: ['reattempt', 'address', 'prepaid', 'rto'],
  languages: ['en', 'hinglish', 'hi', 'ta'],
  hinglish_openers: false,
  support_contact: 'support@dellivery.example',
};

/** `until`: a guest of the open desk changed it. The next visitor should meet the usual agent, so it ends by itself. */
export function getBrandConfig(ctx: Ctx, brand: string): BrandConfig {
  const row = ctx.db.get<{ json: string }>('SELECT json FROM brand_config WHERE brand = ?', brand);
  if (!row) return DEFAULT_BRAND;
  try {
    const { until, ...saved } = JSON.parse(row.json) as Partial<BrandConfig> & { until?: string };
    return until && until < ctx.now().toISOString() ? DEFAULT_BRAND : { ...DEFAULT_BRAND, ...saved };
  } catch {
    return DEFAULT_BRAND;
  }
}

/** The organisers' tests always meet the default settings: whoever has the console login must not be able to change a result. */
export function brandFor(ctx: Ctx, ship: Shipment, source: Source): BrandConfig {
  return source === 'eval' ? DEFAULT_BRAND : getBrandConfig(ctx, ship.brand);
}

/** Who changed which settings of a brand, newest first. */
export type BrandChange = { at: string; by: string; what: (keyof BrandConfig)[] };

export function brandChanges(ctx: Ctx, brand: string): BrandChange[] {
  return ctx.db
    .all<{ data: string; created_at: string }>(
      "SELECT data, created_at FROM events WHERE type = 'brand_changed' AND json_extract(data, '$.brand') = ? ORDER BY id DESC LIMIT 5",
      brand,
    )
    .map((e) => {
      const { by, what } = JSON.parse(e.data);
      return { at: e.created_at, by, what };
    });
}

export function setBrandConfig(ctx: Ctx, brand: string, cfg: Partial<BrandConfig>, by: string, forMs?: number): BrandConfig {
  const old = getBrandConfig(ctx, brand);
  const merged = { ...old, ...cfg };
  // A rule can switch an outcome off for every customer of the brand, so the log that nothing is deleted from says who did it.
  // Only which settings, not their values: the contact may be a phone number. The order in which boxes were ticked is no change.
  const plain = (v: unknown) => JSON.stringify(Array.isArray(v) ? [...v].sort() : v);
  const what = (Object.keys(merged) as (keyof BrandConfig)[]).filter((k) => plain(merged[k]) !== plain(old[k]));
  if (what.length)
    ctx.db.run(
      "INSERT INTO events (type, data, created_at) VALUES ('brand_changed', ?, ?)",
      JSON.stringify({ brand, by, what }),
      ctx.now().toISOString(),
    );
  ctx.db.run(
    'INSERT INTO brand_config (brand, json) VALUES (?, ?) ON CONFLICT(brand) DO UPDATE SET json = excluded.json',
    brand,
    JSON.stringify({ ...merged, ...(forMs ? { until: new Date(ctx.now().getTime() + forMs).toISOString() } : {}) }),
  );
  return merged;
}
