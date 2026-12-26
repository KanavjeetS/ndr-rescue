// A copy of the database once a day, on the same disk. It helps against a damaged file, a wrong deletion or a bad version.
// It does not help when the disk itself is lost: docs/runbook.md says how to take a copy away.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Ctx } from './app.ts';
import { log } from './log.ts';

const KEEP = 3;
/** A little under a day, so that a job that runs every hour does not slip to the next day. */
const EVERY_MS = 23.5 * 3600_000;
const NAME = /^ndr-\d{4}-\d\d-\d\dT[\d-]+Z\.sqlite$/;

const folder = (ctx: Ctx) => join(dirname(ctx.config.dbPath), 'backups');
/** The newest name last: a name is its date. */
const copies = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => NAME.test(f))
        .sort()
    : [];
const madeAt = (name: string) => Date.parse(name.slice(4, -7).replace(/T(\d\d)-(\d\d)-(\d\d)/, 'T$1:$2:$3'));

/** When the last copy was made, for the desk's health figures. */
export function lastBackup(ctx: Ctx): string | null {
  const last = ctx.config.dbPath === ':memory:' ? undefined : copies(folder(ctx)).at(-1);
  return last ? new Date(madeAt(last)).toISOString() : null;
}

/** Makes a copy when the last one is a day old. Returns its path, or null when there was nothing to do. */
export async function backupIfDue(ctx: Ctx): Promise<string | null> {
  const { dbPath } = ctx.config;
  if (dbPath === ':memory:') return null;
  const dir = folder(ctx);
  const last = lastBackup(ctx);
  if (last && ctx.now().getTime() - Date.parse(last) < EVERY_MS) return null;
  mkdirSync(dir, { recursive: true });
  // A full disk would stop the service itself, and that is worse than a day without a copy.
  const disk = statfsSync(dir);
  const free = disk.bavail * disk.bsize;
  const size = statSync(dbPath).size;
  if (free < size * 2) {
    log('error', 'no backup: the disk is too full', { free_mb: Math.round(free / 1e6), database_mb: Math.round(size / 1e6) });
    return null;
  }
  const path = join(dir, `ndr-${ctx.now().toISOString().slice(0, 19).replaceAll(':', '-')}Z.sqlite`);
  const half = path + '.part';
  // What a restart in the middle of a copy has left: as large as the database, and nobody would ever delete it.
  for (const f of readdirSync(dir)) if (f.endsWith('.part')) rmSync(join(dir, f), { force: true });
  await ctx.db.copyTo(half);
  // A copy that nobody has opened is a hope, not a backup.
  const copy = new DatabaseSync(half);
  const { chats } = copy.prepare('SELECT COUNT(*) AS chats FROM conversations').get() as { chats: number };
  copy.close();
  renameSync(half, path);
  // The two extra names are what SQLite leaves when somebody has looked into a copy.
  for (const old of copies(dir).slice(0, -KEEP)) for (const more of ['', '-wal', '-shm']) rmSync(join(dir, old + more), { force: true });
  log('info', 'backup made', { chats, kb: Math.round(statSync(path).size / 1024) });
  return path;
}
