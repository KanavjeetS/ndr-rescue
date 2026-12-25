// "Yes, switch it, and come tomorrow": a day beside the answer to "shall I switch it to online payment?".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pending } from '../server/src/types.ts';
import { rig } from './helpers.ts';

const after = async (language: string, answer: string) => {
  const r = await rig();
  const awb = await r.newNdr({ language, reason_code: 'COD_NOT_READY' });
  const c = await r.start(awb);
  await r.say(c.id, 'can I pay online? upi');
  const reply = (await r.say(c.id, answer)).join(' | ');
  const pending = JSON.parse(
    r.ctx.db.get<{ pending: string | null }>('SELECT pending FROM conversations WHERE id = ?', c.id)!.pending ?? 'null',
  ) as Pending | null;
  const out = { reply, paid: r.applied(awb).some((w: any) => w.body.mode === 'prepaid'), pending };
  await r.close();
  return out;
};

test('a clear yes with a day beside it switches the payment and then asks for the time of that day', async () => {
  for (const [lang, said] of [
    ['en', 'yes switch it, and come tomorrow'],
    ['en', 'yes switch it. will it come tomorrow or not?'],
    ['hinglish', 'haan kar do, kal aa jana'],
    ['hi', 'हाँ कर दो, कल आ जाना'],
    ['ta', 'சரி மாத்துங்க. நாளைக்கு வருமா வராதா?'],
  ]) {
    const { paid, pending } = await after(lang, said);
    assert.ok(paid, said);
    assert.ok(pending?.action === 'reattempt' && pending.date && !pending.slot, said);
  }
});

test('a condition, a mild ok or no yes at all writes nothing, and the reply shows that the day was heard', async () => {
  for (const said of ['yes if you come tomorrow', 'ok will you come tomorrow', 'come tomorrow', "I don't have cash. come tomorrow"]) {
    const { paid, reply } = await after('en', said);
    assert.equal(paid, false, said);
    assert.match(reply, /^Noted, tomorrow .*Shall I switch it\?$/, said);
  }
  assert.equal((await after('en', "yes switch it, don't come tomorrow")).paid, false);
});

test('"leave it, come tomorrow" drops the switch', async () => {
  for (const [lang, said] of [
    ['en', 'leave it, come tomorrow'],
    ['hi', 'रहने दो, कल आ जाना'],
    ['ta', 'வேண்டாம், நாளைக்கு வாங்க'],
    ['en', 'I will give cash, come tomorrow'],
  ]) {
    const { paid, pending } = await after(lang, said);
    assert.equal(paid, false, said);
    assert.equal(pending?.action, 'reattempt', said);
  }
});
