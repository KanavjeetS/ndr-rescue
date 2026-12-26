// What the audit of 26 December found at the doors: requests without a login that fill the memory or hold up the one process we have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskChat } from '../server/src/nlu/mask.ts';
import { DEFAULT_OPS_PASSWORD } from '../server/src/config.ts';
import { log, setLogSink } from '../server/src/log.ts';
import { rig } from './helpers.ts';

const tenants = (r: Awaited<ReturnType<typeof rig>>) => r.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM tenants')!.n;

test('invented TMS keys leave nothing behind, are not tried by the thousand, and a real key is not harmed by them', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  assert.equal((await r.start(awb)).messages.length, 1);
  const before = tenants(r);
  const ask = (tms_api_key: string) => r.call('POST', '/api/eval/conversations', { awb, tms_api_key });
  assert.equal((await ask('k'.repeat(5000))).status, 400);
  const answers: number[] = [];
  for (let i = 0; i < 65; i++) answers.push((await ask('invented-' + i)).status);
  assert.deepEqual([answers.filter((x) => x === 401).length, answers.filter((x) => x === 429).length], [60, 5]);
  assert.equal(tenants(r), before);
  r.clock.t += 61_000;
  assert.equal((await ask(r.key)).status, 200);
  await r.close();
});

test('no message of a customer holds up the desk that looks at it', () => {
  const long = ['अ'.repeat(2000), 'a'.repeat(2000), 'a.-_'.repeat(500), 'x '.repeat(1000), '9 '.repeat(1000), 'dot '.repeat(500), 'a@'.repeat(1000)];
  const look = (text: string) => maskChat([{ sender: 'customer', text, template_key: null }], 'Asha Rao');
  look(long[0]); // the patterns are compiled at their first use
  for (const text of long) {
    // The best of three: the first runs also compile the patterns, and other tests run beside this one.
    const took = [1, 2, 3].map(() => {
      const began = performance.now();
      look(text);
      return performance.now() - began;
    });
    assert.ok(Math.min(...took) < 150, `${text.slice(0, 8)}: ${Math.round(Math.min(...took))} ms`);
  }
});

test('an address in the middle of a very long message is hidden too', () => {
  const place = 'I moved to Flat 302, Shanti Apartments, Koramangala.';
  const talk = 'I was waiting the whole day and nobody came to the door. ';
  const [m] = maskChat([{ sender: 'customer', text: talk.repeat(8) + place + ' ' + talk.repeat(8), template_key: null }], 'Asha Rao');
  for (const word of ['302', 'Shanti', 'Koramangala']) assert.ok(!m.text.includes(word), word);
  assert.match(m.text, /waiting the whole day/);
});

test('one guest of the open desk cannot stop, close or take over everybody', async () => {
  const r = await rig({ config: { opsPassword: DEFAULT_OPS_PASSWORD }, ownTenantSeed: 40 });
  const token = (await r.call('POST', '/api/ops/login', { name: 'Guest' })).json.token;
  const { pollOnce } = await import('../server/src/ingest.ts');
  await pollOnce(r.ctx);
  const ids = r.ctx.db.all<{ id: string }>("SELECT id FROM conversations WHERE source = 'live' LIMIT 40").map((c) => c.id);
  assert.equal(ids.length, 40);
  const press = async (what: string, body: object, from: string[]) => {
    const got: number[] = [];
    for (const id of from) got.push((await r.call('POST', `/api/ops/conversations/${id}/${what}`, body, token)).status);
    return got.filter((s) => s === 200).length;
  };
  assert.equal(await press('actions', { action: 'opt_out' }, ids.slice(0, 10)), 6);
  r.clock.t += 61_000;
  assert.equal(await press('takeover', {}, ids), 30);
  r.clock.t += 61_000;
  assert.equal((await r.call('PUT', '/api/ops/brands/Invented', { tone: 'formal' }, token)).status, 404);
  await r.close();
});

test('odd names at the login are no fault of ours, and the id of a request can be found in the log', async () => {
  const r = await rig();
  assert.equal((await r.call('POST', '/api/ops/login', { name: [[['x']]], password: { a: 1 } })).status, 401);
  await r.close();
  const lines: string[] = [];
  setLogSink((l) => lines.push(l));
  log('error', 'request failed', { request: '0f12-3456-789012345678', error: '9876543210' });
  assert.match(lines[0], /0f12-3456-789012345678/);
  assert.doesNotMatch(lines[0], /9876543210/);
});
