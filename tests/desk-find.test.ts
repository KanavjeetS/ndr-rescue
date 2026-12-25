// Finding a customer at the desk, what the queue shows of their words, a pincode that contradicts the city, and who changed a brand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers.ts';
import { reminderTick } from '../server/src/scheduler.ts';

async function desk() {
  const r = await rig();
  const token = (await r.call('POST', '/api/ops/login', { name: 'Fatima', password: r.ctx.config.opsPassword })).json.token as string;
  return {
    ...r,
    token,
    open: async (ndr: object = {}) => r.live(await r.newNdr({ ...ndr })),
    chat: async (c: { token: string }, ...texts: string[]) => {
      for (const text of texts) await r.call('POST', `/api/chat/${c.token}/messages`, { text });
    },
    find: async (find: string, filter: object = {}) => (await r.call('POST', '/api/ops/conversations/search', { ...filter, find }, token)).json,
    row: async (id: string) =>
      (await r.call('GET', '/api/ops/conversations', undefined, token)).json.conversations.find((c: { id: string }) => c.id === id),
  };
}

test('the desk finds a customer by the last digits of the phone, and the answer shows no number', async () => {
  const r = await desk();
  const c = await r.open({ customer_phone: '+91 98200-12345', customer_name: 'Asha Rao' });
  await r.open({ customer_phone: '+919811167890' });
  for (const typed of ['2345', '98200 12345', '+91 98200-12345', '09820012345']) {
    const found = await r.find(typed);
    assert.deepEqual(
      found.conversations.map((x: { id: string }) => x.id),
      [c.id],
      typed,
    );
    assert.doesNotMatch(JSON.stringify(found), /12345|Asha|Rao/, typed);
  }
  for (const typed of ['345', '12345', '9820', '1234'])
    assert.ok(
      !(await r.find(typed)).conversations.some((x: { id: string; awb: string }) => x.id === c.id && !x.awb.includes(typed)),
      'only the last four digits, or the whole number: ' + typed,
    );
  const { awb } = await r.row(c.id);
  assert.equal((await r.find(awb.toLowerCase())).total, 1, 'a part of the AWB still works');
  assert.equal((await r.find('2345', { source: 'demo' })).total, 0, 'the filters hold');
  assert.equal(
    (await r.call('GET', '/api/ops/conversations?q=2345', undefined, r.token)).json.conversations.some((x: { id: string }) => x.id === c.id),
    awb.includes('2345'),
    'an address in the browser is no place for a phone number',
  );
  assert.equal((await r.call('POST', '/api/ops/conversations/search', { find: '2345' })).status, 401);
  assert.doesNotMatch(r.logs.join('\n'), /2345/);
  await r.close();
});

test('the queue shows the last words of the customer, hidden like in the chat itself', async () => {
  const r = await desk();
  const c = await r.open({ customer_name: 'Asha Rao' });
  assert.equal((await r.row(c.id)).said, null);
  await r.chat(c, 'Please tell him to call me before coming');
  assert.equal((await r.row(c.id)).said.text, 'Please tell him to call me before coming');
  await r.chat(c, 'Asha here, my number is 98200 12345');
  assert.doesNotMatch((await r.row(c.id)).said.text, /Asha|98200|12345/);
  await r.chat(c, 'word '.repeat(100));
  assert.ok((await r.row(c.id)).said.text.length <= 141);

  const a = await r.open({ reason_code: 'ADDRESS_ISSUE', customer_phone: '+919811167890' });
  await r.chat(a, 'Plot 9, Shivaji Colony, 411045', 'SBI ATM'); // the second is a place only because we asked for a landmark
  assert.doesNotMatch(JSON.stringify(await r.row(a.id)), /Shivaji|SBI|411045/);
  await r.close();
});

test('a key pressed on the call is no sentence of the customer in the queue either', async () => {
  const r = await desk();
  const c = await r.open();
  r.clock.t += 2 * 3600_000;
  await reminderTick(r.ctx);
  const voice = (body: object) => r.call('POST', `/api/chat/${c.token}/voice`, body);
  await voice({ event: 'ring' });
  const { at } = (await voice({ event: 'answer' })).json;
  await voice({ event: 'key', digit: '2', at });
  assert.deepEqual((await r.row(c.id)).said?.pressed, { key: '2', means: 'return' });
  await r.close();
});

test('a new pincode from another region than the city is saved as confirmed, and the desk checks the city', async () => {
  const r = await desk();
  const where = { city: 'Mumbai', pincode: '400013', reason_code: 'ADDRESS_ISSUE' };
  const far = await r.open(where);
  await r.chat(far, '12, Rose Villa, MG Road, near City Mall, 577001', 'yes');
  assert.deepEqual([r.state(far.id).state, r.state(far.id).outcome, r.state(far.id).flag], ['RESOLVED', 'address', 'pincode_region']);
  await r.chat(far, 'tomorrow evening', 'yes');
  assert.deepEqual([r.state(far.id).outcome, r.state(far.id).flag], ['reattempt', 'pincode_region'], 'the booking does not answer the question');
  assert.equal((await r.row(far.id)).needs, 1);

  const near = await r.open({ ...where, customer_phone: '+919811167890' });
  await r.chat(near, '12, Rose Villa, MG Road, near City Mall, 400050', 'yes');
  assert.deepEqual([r.state(near.id).outcome, r.state(near.id).flag], ['address', '']);
  await r.close();
});

test('a change of a brand’s rules keeps who made it and when; saving the same again is no change', async () => {
  const r = await desk();
  await r.open({ brand: 'Plum' });
  const save = async (body: object) => (await r.call('PUT', '/api/ops/brands/Plum', body, r.token)).json;
  assert.deepEqual((await save({ tone: 'formal', allowed_actions: [] })).changes, [
    { at: r.ctx.now().toISOString(), by: 'Fatima', what: ['tone', 'allowed_actions'] },
  ]);
  r.clock.t += 60_000;
  assert.equal((await save({ tone: 'formal' })).changes.length, 1);
  await save({ support_contact: '+91 80 4567 8900' });
  const { changes } = (await r.call('GET', '/api/ops/brands', undefined, r.token)).json.brands.find((b: { brand: string }) => b.brand === 'Plum');
  assert.deepEqual(
    changes.map((c: { what: string[] }) => c.what),
    [['support_contact'], ['tone', 'allowed_actions']],
    'the newest first',
  );
  assert.doesNotMatch(JSON.stringify(r.ctx.db.all("SELECT data FROM events WHERE type = 'brand_changed'")), /4567/);
  await r.close();
});
