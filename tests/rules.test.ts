// The rules in CLAUDE.md that can be checked by reading the source. If one of these fails,
// the change is wrong, not the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function sources(dir: string): { path: string; text: string }[] {
  return readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name))
    .map((f) => {
      const full = join(f.parentPath, f.name);
      return { path: relative(ROOT, full).split(sep).join('/'), text: readFileSync(full, 'utf8') };
    });
}
const server = sources('server/src');
const offenders = (re: RegExp, allowed: string[]) => server.filter((f) => re.test(f.text) && !allowed.includes(f.path)).map((f) => f.path);

test('rule 1: TMS writes are sent only from the outbox', () => {
  assert.deepEqual(offenders(/\.(reattempt|updateAddress|setPrepaid|requestRto|optOut)\(/, ['server/src/writeback/outbox.ts']), []);
});

test('rule 3: only the intent extractor talks to the LLM, and only understand.ts calls it', () => {
  assert.deepEqual(offenders(/api\.groq\.com/, ['server/src/nlu/llm.ts']), []);
  assert.deepEqual(offenders(/llm\.extract\(/, ['server/src/nlu/understand.ts']), []);
});

test('rule 5: the server logs through log.ts only', () => {
  assert.deepEqual(offenders(/console\.(log|info|warn|error|debug)\(/, []), []);
});

test('rule 6: only the TMS client makes HTTP calls, and the desk alert its one POST', () => {
  // alerts.ts posts to the desk's webhook, an address from config. It never calls the TMS.
  assert.deepEqual(offenders(/(^|[^.\w])fetch\(/m, ['server/src/tms/client.ts', 'server/src/alerts.ts']), []);
  assert.deepEqual(
    offenders(/deskAlertUrl/, [
      'server/src/alerts.ts',
      'server/src/config.ts',
      'server/src/metrics.ts',
      'server/src/http/server.ts',
      'server/src/index.ts',
    ]),
    [],
  );
});

test('no key is written into the source', () => {
  const secret = /gsk_\w{20,}|sk-ant-[\w-]{10,}|sk_(live|test)_[0-9a-f]{12,}/;
  for (const f of [...server, ...sources('web/src'), ...sources('tools')]) assert.ok(!secret.test(f.text), f.path);
});
