// SQLite storage. One file on disk, opened once. node:sqlite ships with Node, so there is
// no native module to compile on the host.
import { backup, DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,            -- hash of the TMS key
  api_key_enc TEXT NOT NULL,      -- the key itself, encrypted
  is_own INTEGER NOT NULL DEFAULT 0,
  stand_in_url TEXT,              -- set: our own stand-in for the demo (tms/standIn.ts), not the real TMS
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  ndr_id TEXT NOT NULL,
  awb TEXT NOT NULL,
  brand TEXT, reason_code TEXT, courier_remark TEXT,
  attempt_no INTEGER, attempted_at TEXT, payment_mode TEXT, cod_amount INTEGER,
  customer_name TEXT, customer_phone TEXT, preferred_language TEXT,
  line1 TEXT, city TEXT, pincode TEXT, landmark TEXT, item_name TEXT,
  received_at TEXT NOT NULL,
  UNIQUE (tenant_id, ndr_id)
);
CREATE INDEX IF NOT EXISTS shipments_awb ON shipments (tenant_id, awb);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  shipment_id INTEGER NOT NULL,
  tenant_id TEXT NOT NULL,
  source TEXT NOT NULL,           -- eval | live | demo
  state TEXT NOT NULL,
  language TEXT NOT NULL,
  pending TEXT,                   -- JSON of the outcome awaiting confirmation
  unclear_count INTEGER NOT NULL DEFAULT 0,
  reminder_count INTEGER NOT NULL DEFAULT 0,
  human INTEGER NOT NULL DEFAULT 0,
  owner TEXT,                     -- the desk agent who took it over
  flag TEXT NOT NULL DEFAULT '',  -- why a person should look at a finished chat: wrote_again | wish_after_stop | stopped_elsewhere | complaint | note | quiet | tms_differs | pincode_region
  outcome TEXT,
  chat_token TEXT NOT NULL,
  trace_id TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  last_customer_at TEXT,
  last_agent_at TEXT,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS conversations_shipment ON conversations (shipment_id);
CREATE INDEX IF NOT EXISTS conversations_state ON conversations (state);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_token ON conversations (chat_token);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL,
  sender TEXT NOT NULL,           -- customer | agent | ops
  author TEXT,                    -- which desk agent wrote it: for the desk only, the customer's page never gets it
  text TEXT NOT NULL,
  template_key TEXT,
  created_at TEXT NOT NULL,
  sent_id TEXT                    -- the sender's own id: a message that is delivered twice counts once
);
CREATE INDEX IF NOT EXISTS messages_conv ON messages (conversation_id, id);
-- The timeline: an append-only log. Nothing here is ever updated or deleted.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT,
  shipment_id INTEGER,
  tenant_id TEXT,
  trace_id TEXT,
  type TEXT NOT NULL,
  data TEXT NOT NULL,             -- JSON, PII-free
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_conv ON events (conversation_id, id);
CREATE INDEX IF NOT EXISTS events_type ON events (type);
-- "Did this happen in that chat?" With an index on only one of the two, the figures read every handoff once per chat: 12 s for 1,500 chats.
CREATE INDEX IF NOT EXISTS events_conv_type ON events (conversation_id, type, id);
-- Every TMS write is saved here, with its idempotency key, before it is sent.
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT,
  shipment_id INTEGER NOT NULL,
  tenant_id TEXT NOT NULL,
  action TEXT NOT NULL,
  payload TEXT NOT NULL,
  idem_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,           -- pending | applied | rejected | unknown | superseded | cancelled
  attempts INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER,
  last_error TEXT,
  actor TEXT NOT NULL DEFAULT 'agent',
  checked TEXT,                   -- what reconcile.ts found in the TMS later: ok | differs
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS outbox_shipment ON outbox (shipment_id, action, status);
CREATE TABLE IF NOT EXISTS optouts (
  tenant_id TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  guessed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, phone_hash)
);
CREATE TABLE IF NOT EXISTS llm_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT,
  model TEXT, input_tokens INTEGER, output_tokens INTEGER, latency_ms INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS brand_config (
  brand TEXT PRIMARY KEY,
  json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export type Db = {
  run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number };
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[];
  /** All of it or nothing. For steps without an `await` between them. */
  atomic<T>(work: () => T): T;
  /** Goes up with every write. While it stands still, whatever was worked out from the tables is still right. */
  readonly version: number;
  /** A complete copy in another file, while the service goes on. */
  copyTo(path: string): Promise<unknown>;
  close(): void;
};

/**
 * A redeploy meets the disk's older database, and CREATE TABLE IF NOT EXISTS leaves its tables as they are.
 * So the columns it lacks are added. A new column therefore needs a default or must allow NULL.
 */
function addMissingColumns(raw: DatabaseSync): void {
  type Column = { name: string; type: string; notnull: number; dflt_value: string | null };
  const columns = (db: DatabaseSync, table: string) => db.prepare(`PRAGMA table_info(${table})`).all() as Column[];
  const fresh = new DatabaseSync(':memory:');
  fresh.exec(SCHEMA);
  for (const { name: table } of fresh.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as {
    name: string;
  }[]) {
    const has = columns(raw, table).map((c) => c.name);
    if (!has.length) continue; // the table itself is new
    for (const c of columns(fresh, table).filter((x) => !has.includes(x.name))) {
      raw.exec(
        `ALTER TABLE ${table} ADD COLUMN ${c.name} ${c.type}${c.notnull ? ' NOT NULL' : ''}${c.dflt_value === null ? '' : ` DEFAULT ${c.dflt_value}`}`,
      );
    }
  }
  fresh.close();
}

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  addMissingColumns(raw);
  raw.exec(SCHEMA);
  // Prepared statements are cached by SQL text; the same handful of queries run constantly.
  const cache = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  const stmt = (sql: string) => {
    let s = cache.get(sql);
    if (!s) {
      s = raw.prepare(sql);
      cache.set(sql, s);
    }
    return s;
  };
  let version = 0;
  return {
    get version() {
      return version;
    },
    copyTo: (file) => backup(raw, file),
    run(sql, ...params) {
      version++;
      const r = stmt(sql).run(...(params as never[]));
      return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
    },
    get<T>(sql: string, ...params: unknown[]) {
      return stmt(sql).get(...(params as never[])) as T | undefined;
    },
    all<T>(sql: string, ...params: unknown[]) {
      return stmt(sql).all(...(params as never[])) as T[];
    },
    atomic(work) {
      raw.exec('BEGIN');
      try {
        const r = work();
        raw.exec('COMMIT');
        return r;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
    close() {
      raw.close();
    },
  };
}
