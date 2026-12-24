// Runs before every shell command. Exit code 2 blocks the command and tells Claude why.
//  - .env must never be committed.
//  - A commit needs passing types and tests.
//  - History must not be rewritten on the remote: the organisers read it.
import { execSync } from 'node:child_process';

let input = '';
for await (const chunk of process.stdin) input += chunk;
const command = String(JSON.parse(input || '{}').tool_input?.command ?? '');

const block = (why) => {
  console.error('Blocked: ' + why);
  process.exit(2);
};

if (/git\s+add\b[^|;&]*(^|[\s/\\])\.env(?!\.example)\b/.test(command)) block('.env holds secrets and must not be committed.');
if (/git\s+push\b[^|;&]*(--force\b|--force-with-lease\b|\s-f\b)/.test(command)) block('no force pushes; the commit history is part of the review.');

if (/\bgit\b[^|;&]*\scommit\b/.test(command)) {
  const cwd = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  try {
    execSync('npm run typecheck && npm test', { cwd, stdio: 'pipe', timeout: 240_000 });
  } catch (err) {
    const out = String(err.stdout ?? '') + String(err.stderr ?? '');
    const lines = out.split('\n').filter((l) => /^not ok|error TS|# fail|Cannot find|not recognized/.test(l)).slice(0, 20);
    block('types or tests fail. Fix them, then commit.\n' + (lines.join('\n') || out.slice(-1500)));
  }
}
