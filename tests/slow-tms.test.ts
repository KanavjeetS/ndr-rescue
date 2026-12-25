// A TMS that is slow on every call, and what a guest of the open desk may change for others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryUnknownWrites } from '../server/src/scheduler.ts';
import { DEFAULT_OPS_PASSWORD } from '../server/src/config.ts';
import { rig } from './helpers.ts';

test('a TMS that needs longer than our first try for every call still gets the booking, once', async () => {
  // The real times, 7 times faster: first try 1.2 s (8 s), a customer message 3 s (20 s), the TMS needs 1.35 s (over 9 s).
  // The second try has what is left of the 3 s after a random pause: never less than 1.5 s.
  const r = await rig({ config: { tmsRequestTimeoutMs: 1200, tmsDeadlineMs: 3000, tmsTesterDeadlineMs: 27_000 } });
  const awb = await r.newNdr();
  r.fake.chaos.latencyMs = 1350;
  const c = await r.start(awb);
  assert.equal(c.messages.length, 1, 'the chat opens on the second try');
  await r.say(c.id, 'tomorrow evening');
  const [noted] = await r.say(c.id, 'yes');
  assert.doesNotMatch(noted, /booked/i, 'we do not know yet, so we do not say so');
  r.clock.t += 61_000;
  assert.equal(await retryUnknownWrites(r.ctx), 1);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(r.state(c.id).state, 'RESOLVED');
  await r.close();
});

test('what a guest changes for a brand ends after an hour; behind a password it stays', async () => {
  for (const [opsPassword, after] of [
    [DEFAULT_OPS_PASSWORD, 'friendly'],
    ['a-password-of-our-own', 'formal'],
  ]) {
    const r = await rig({ config: { opsPassword } });
    await r.live(await r.newNdr({ brand: 'Bewakoof' }));
    const token = (await r.call('POST', '/api/ops/login', { name: 'Fatima', password: opsPassword })).json.token;
    const tone = async () =>
      (await r.call('GET', '/api/ops/brands', undefined, token)).json.brands.find((b: { brand: string }) => b.brand === 'Bewakoof').config.tone;
    await r.call('PUT', '/api/ops/brands/Bewakoof', { tone: 'formal' }, token);
    assert.equal(await tone(), 'formal');
    r.clock.t += 61 * 60_000;
    assert.equal(await tone(), after);
    await r.close();
  }
});
