// Replays the 300 samples and the hand-written edge cases through the eval hooks, with 20% errors and 20% lost responses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadSamples, runReplay } from '../tools/replay-eval.ts';

const adversarial = loadSamples(fileURLToPath(new URL('./evalsets/adversarial.jsonl', import.meta.url)));
for (const [label, samples] of [['300 samples', undefined], ['edge cases', adversarial]] as const) {
  test(`replay of the ${label}, with 20% errors and 20% lost responses`, async () => {
    const { results } = await runReplay({ samples: samples as never, chaos: { errorRate: 0.2, lostResponseRate: 0.2 }, quiet: true });
    assert.ok(results.length > 0);
    assert.deepEqual(results.filter((x) => !x.pass).map((f) => `${f.id}: ${f.why.join('; ')}`), []);
  });
}
