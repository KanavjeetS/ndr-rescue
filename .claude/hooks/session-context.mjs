// Runs when a session starts, resumes, is cleared, or is compacted. Whatever this prints is added to
// Claude's context, so the rules and the current state survive long sessions.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const read = (p) => {
  try { return readFileSync(join(root, p), 'utf8'); } catch { return `(${p} is missing)`; }
};
const hoursLeft = Math.round((Date.parse('2026-12-27T23:59:00+05:30') - Date.now()) / 3600_000);
const rules = read('CLAUDE.md').match(/## Rules that must never break[\s\S]*?(?=\n## )/)?.[0] ?? '';

console.log(`Hours to the submission deadline (27 Dec 2026, 23:59 IST): ${hoursLeft}

${rules}

Current state, from docs/PROGRESS.md:

${read('docs/PROGRESS.md').slice(0, 6000)}`);
