// Replays 240 address chats, written by three testers who had not seen the code. Addresses are parsed on our side only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadSamples, runReplay } from '../tools/replay-eval.ts';
import { FakeLlm } from './helpers.ts';

/** What the parser still gets wrong. None of these saves another place. A chat that is not listed here must pass. */
const KNOWN_MISSES = {
  // A part is cut, or carries a stray word: the customer's name, a second landmark, the word "house".
  untidy: ['AA43', 'AB32', 'AB42', 'AB72', 'AC16', 'AC17', 'AC23', 'AC25', 'AC33', 'AC35', 'AC45', 'AC47', 'AC48', 'AC51', 'AC73', 'AC80'],
  // Asks once more, or hands over. AA06: "Correct. Please do not make me type all this again" is read back again.
  asksAgain: ['AA06', 'AB25', 'AB60', 'AC05', 'AC07', 'AC12', 'AC19', 'AC62'],
  // Saved right, answered in the other language: a bare pincode or a Latin address says little about it.
  language: ['AA29', 'AB12', 'AB24', 'AC27', 'AC29', 'AC31'],
};
const known = Object.values(KNOWN_MISSES).flat();

for (const name of ['addresses', 'addresses-2', 'addresses-3']) {
  test(`replay of ${name}, and nothing goes to the LLM`, async () => {
    const llm = new FakeLlm(() => null);
    const { results } = await runReplay({ samples: loadSamples(fileURLToPath(new URL(`./evalsets/${name}.jsonl`, import.meta.url))), llm, quiet: true });
    assert.equal(results.length, 80);
    assert.deepEqual(results.filter((x) => !x.pass && !known.includes(x.id)).map((f) => `${f.id}: ${f.why.join('; ')}`), []);
    assert.deepEqual(llm.seen, []);
  });
}
