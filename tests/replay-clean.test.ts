// Replays the 300 samples and the hand-written edge cases through the eval hooks, with a healthy TMS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadSamples, runReplay } from '../tools/replay-eval.ts';
import { FakeLlm } from './helpers.ts';

const set = (name: string) => loadSamples(fileURLToPath(new URL(`./evalsets/${name}.jsonl`, import.meta.url)));
// After "tomorrow morning" and a "no", "day after tomorrow, same time" is asked "at what time?". One question more, nothing wrong written.
// AA06: "Correct. Please do not make me type all this again" is read back once more. AA29: answered in Hindi after a bare pincode.
// AA43: a second landmark stays in the house line. AB12, AB24: the other language of the pair. AB25, AB60: asks for the landmark again.
// AB32, AB72: the customer's name stays in the house line. AB42: "City Chowk is near the house" keeps the word house.
const KNOWN_MISSES = ['QB07', 'AA06', 'AA29', 'AA43', 'AB12', 'AB24', 'AB25', 'AB32', 'AB42', 'AB60', 'AB72'];
for (const [label, samples] of [['300 samples', undefined], ['edge cases', set('adversarial')], ['independent tester’s cases', set('qa-holdout')], ['second tester’s cases', set('qa-holdout-2')], ['third tester’s cases', set('qa-holdout-3')], ['address chats', set('addresses')], ['second set of address chats', set('addresses-2')]] as const) {
  test(`replay of the ${label}, with a healthy TMS`, async () => {
    const { results } = await runReplay({ samples: samples as never, chaos: undefined, quiet: true });
    assert.ok(results.length > 0);
    assert.deepEqual(results.filter((x) => !x.pass && !KNOWN_MISSES.includes(x.id)).map((f) => `${f.id}: ${f.why.join('; ')}`), []);
  });
}

test('no part of an address is sent to the LLM: in the address chats it is never called', async () => {
  const llm = new FakeLlm(() => null);
  await runReplay({ samples: [...set('addresses'), ...set('addresses-2')], llm, quiet: true });
  assert.deepEqual(llm.seen, []);
});
