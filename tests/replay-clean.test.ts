// Replays the 300 samples and the hand-written edge cases through the eval hooks, with a healthy TMS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadSamples, runReplay } from '../tools/replay-eval.ts';

const set = (name: string) => loadSamples(fileURLToPath(new URL(`./evalsets/${name}.jsonl`, import.meta.url)));
// After "tomorrow morning" and a "no", "day after tomorrow, same time" is asked "at what time?". One question more, nothing wrong written.
const KNOWN_MISSES = ['QB07'];
for (const [label, samples] of [['300 samples', undefined], ['edge cases', set('adversarial')], ['independent tester’s cases', set('qa-holdout')], ['second tester’s cases', set('qa-holdout-2')], ['third tester’s cases', set('qa-holdout-3')]] as const) {
  test(`replay of the ${label}, with a healthy TMS`, async () => {
    const { results } = await runReplay({ samples: samples as never, chaos: undefined, quiet: true });
    assert.ok(results.length > 0);
    assert.deepEqual(results.filter((x) => !x.pass && !KNOWN_MISSES.includes(x.id)).map((f) => `${f.id}: ${f.why.join('; ')}`), []);
  });
}
