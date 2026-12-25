// The customer's chat page and the first contact: tappable replies, the start page's example pincodes, a wrong TMS key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rig } from './helpers.ts';
import { setBrandConfig } from '../server/src/agent/store.ts';
import { fakeServiceable } from '../tools/fake-tms.ts';

test('the buttons under the chat never offer what the brand does not allow', async () => {
  const r = await rig();
  const buttons = async (reason_code: string, allowed_actions: string[]) => {
    setBrandConfig(r.ctx, 'Bewakoof', { allowed_actions }, 'Ritu');
    const c = await r.live(await r.newNdr({ reason_code }));
    return (await r.call('GET', '/api/chat/' + c.token)).json.quick_replies;
  };
  const all = ['reattempt', 'address', 'prepaid', 'rto'];
  assert.deepEqual(await buttons('COD_NOT_READY', all), ['Pay online', 'Tomorrow evening']);
  // Paying online is switched off: our question is only "which day?", so the buttons are the three times of day.
  assert.deepEqual(await buttons('COD_NOT_READY', ['reattempt', 'rto']), ['Tomorrow morning', 'Tomorrow afternoon', 'Tomorrow evening']);
  assert.deepEqual(await buttons('COD_NOT_READY', ['address']), []);
  assert.deepEqual(await buttons('CUSTOMER_REFUSED', all), ['Tomorrow evening', 'Return it']);
  assert.deepEqual(await buttons('CUSTOMER_REFUSED', ['reattempt']), ['Tomorrow evening']);
  assert.deepEqual(await buttons('CUSTOMER_NOT_REACHABLE', ['prepaid']), []);
  await r.close();
});

test('while the desk has the chat there are no buttons: one tap would take it out of their queue', async () => {
  const r = await rig();
  const c = await r.live(await r.newNdr());
  const buttons = async () => (await r.call('GET', '/api/chat/' + c.token)).json.quick_replies.length;
  assert.equal(await buttons(), 3);
  await r.call('POST', `/api/chat/${c.token}/messages`, { text: 'I want to talk to a person' });
  assert.deepEqual([r.state(c.id).state, await buttons()], ['WITH_OPS', 0]);
  await r.close();
});

test('the start page names one pincode that is served and one that is not, both from our test data', () => {
  const page = readFileSync(new URL('../web/src/pages/Landing.tsx', import.meta.url), 'utf8');
  const [served, refused, ...more] = page.match(/\b\d{6}\b/g)!;
  assert.deepEqual([fakeServiceable(served), fakeServiceable(refused), more], [true, false, []]);
  // The fake serves almost everything. In the pilot data the first one belongs to a real order; the second is what we probe the sandbox with.
  assert.match(readFileSync(new URL('../fixtures/ndr_events.jsonl', import.meta.url), 'utf8'), new RegExp(`"pincode":\\s?"${served}"`));
  assert.match(readFileSync(new URL('../tools/probe-tms.ts', import.meta.url), 'utf8'), new RegExp(`/v1/pincodes/${refused}`));
});

test('eval hook: a wrong TMS key is a 401 with the reason, a TMS that is down stays a 502', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const start = (tms_api_key: string) => r.call('POST', '/api/eval/conversations', { awb, tms_api_key });
  assert.deepEqual(await start('sk_test_not_a_key'), { status: 401, json: { error: 'the TMS does not accept this tms_api_key' } });
  assert.equal((await start(r.key)).status, 200);
  r.fake.chaos.errorRate = 1;
  assert.deepEqual(await start(r.key), { status: 502, json: { error: 'TMS did not answer in time' } });
  await r.close();
});
