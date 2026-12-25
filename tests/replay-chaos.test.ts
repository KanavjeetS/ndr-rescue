// Replays the 300 samples and the hand-written edge cases through the eval hooks, on a bad day at the TMS: random 500s,
// lost answers, broken connections, retries refused with a 4xx, and customers who write again. See CHAOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { CHAOS, loadSamples, runReplay } from '../tools/replay-eval.ts';

const adversarial = loadSamples(fileURLToPath(new URL('./evalsets/adversarial.jsonl', import.meta.url)));
for (const [label, samples] of [
  ['300 samples', undefined],
  ['edge cases', adversarial],
] as const) {
  test(`replay of the ${label} on a bad day at the TMS: every outcome lands, and none of them twice`, async () => {
    const { results } = await runReplay({ samples: samples as never, chaos: CHAOS, quiet: true });
    assert.ok(results.length > 0);
    assert.deepEqual(
      results.filter((x) => !x.pass).map((f) => `${f.id}: ${f.why.join('; ')}`),
      [],
    );
  });
}
