// Chats the judges of the last round played and we got wrong: a money question taken for a yes, a STOP not heard, a day of next week,
// half an address. Each line says how the chat must end: what was written to the TMS, and what still waits for a yes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rig } from './helpers.ts';

type Case = { lang: string; reason: string; remark?: string; says: string[]; writes: string[]; asks?: string; state: string };
const cases = readFileSync(new URL('./evalsets/judged-chats.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Case);

export const short = (b: any): string =>
  b.date
    ? `reattempt ${b.date} ${b.slot}`
    : b.line1
      ? `address ${b.line1} | ${b.landmark} | ${b.pincode}`
      : b.mode
        ? 'prepaid'
        : b.reason
          ? `rto ${b.reason}`
          : 'opt_out';

for (const lang of ['en', 'hinglish', 'hi', 'ta'])
  test(`judged chats end as they should: ${lang}`, async () => {
    const r = await rig();
    for (const c of cases.filter((x) => x.lang === lang)) {
      const awb = await r.newNdr({
        language: lang,
        reason_code: c.reason,
        cod_amount: 799,
        ...(c.remark ? { courier_remark: c.remark } : {}),
      });
      const { id } = await r.start(awb);
      for (const text of c.says) await r.say(id, text);
      const { pending } = r.ctx.db.get<{ pending: string | null }>('SELECT pending FROM conversations WHERE id = ?', id)!;
      const p = pending ? JSON.parse(pending) : {};
      const { state } = r.state(id);
      const asks = state === 'AWAITING_CONFIRM' ? [p.action, p.date, p.slot].filter(Boolean).join(' ') : undefined;
      const got = { writes: r.applied(awb).map((w) => short(w.body)), asks, state };
      assert.deepEqual(got, { writes: c.writes, asks: c.asks, state: c.state }, c.says.join(' / '));
    }
    await r.close();
  });
