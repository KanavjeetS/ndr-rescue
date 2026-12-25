// Prints the full chat for chosen cases, for reading the agent's wording.
//   npx tsx tools/transcript.ts ADV21 ADV33 CONV055
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSamples, runReplay } from './replay-eval.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ids = process.argv.slice(2);
const all = [...loadSamples(), ...loadSamples(join(HERE, '..', 'tests', 'evalsets', 'adversarial.jsonl'))];
const samples = all.filter((s) => ids.includes(s.conversation_id));
const { results, ctx } = await runReplay({ samples, quiet: true });
const convs = ctx.db.all<{ id: string; state: string; outcome: string | null }>('SELECT id, state, outcome FROM conversations ORDER BY rowid');
convs.forEach((c, i) => {
  console.log(
    `\n=== ${samples[i].conversation_id} (${samples[i].reason_code}) -> state ${c.state}, outcome ${c.outcome}, ${results[i].pass ? 'PASS' : 'FAIL ' + results[i].why.join('; ')}`,
  );
  for (const m of ctx.db.all<{ sender: string; text: string }>('SELECT sender, text FROM messages WHERE conversation_id = ? ORDER BY id', c.id)) {
    console.log(`  ${m.sender === 'customer' ? 'CUSTOMER' : 'AGENT   '}: ${m.text}`);
  }
});
