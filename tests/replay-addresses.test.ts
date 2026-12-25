// Replays 240 address chats written by three testers who had not seen the code, and 40 (`-4`) written by whoever
// last changed the parser: those 40 are the weaker proof. Addresses are parsed on our side only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadSamples, runReplay } from '../tools/replay-eval.ts';
import { FakeLlm } from './helpers.ts';

/** What the parser still gets wrong. None of these saves another place. A chat that is not listed here must pass. */
const KNOWN_MISSES = {
  // A part is cut, or carries another one: a second landmark, the city behind the landmark.
  untidy: ['AA43', 'AC05', 'AC16'],
  // Asks once more, or hands over. AA06: "Correct. Please do not make me type all this again" is read back again.
  asksAgain: ['AA06', 'AB60', 'AC12', 'AC19'],
  // Saved right, answered in the other language: a bare pincode or a Latin address says little about it.
  language: ['AA29', 'AB12', 'AB24', 'AC27', 'AC29', 'AC31', 'AD11', 'AD15', 'AD20', 'AD36'],
};
const known = Object.values(KNOWN_MISSES).flat();

for (const [name, count] of [['addresses', 80], ['addresses-2', 80], ['addresses-3', 80], ['addresses-4', 40]] as const) {
  test(`replay of ${name}, and nothing goes to the LLM`, async () => {
    const llm = new FakeLlm(() => null);
    const { results } = await runReplay({ samples: loadSamples(fileURLToPath(new URL(`./evalsets/${name}.jsonl`, import.meta.url))), llm, quiet: true });
    assert.equal(results.length, count);
    assert.deepEqual(results.filter((x) => !x.pass && !known.includes(x.id)).map((f) => `${f.id}: ${f.why.join('; ')}`), []);
    assert.deepEqual(llm.seen, []);
  });
}
