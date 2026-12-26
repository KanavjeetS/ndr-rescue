// What an independent safety reviewer broke on 24 Dec, one test per finding, so that none of it comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import type { Pending } from '../server/src/types.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const booking: Pending = { action: 'reattempt', date: '2026-12-29', slot: 'evening' };
const read = (text: string, pending: Pending | null, reason = 'CUSTOMER_NOT_REACHABLE') =>
  ruleUnderstand(text, { state: pending ? 'AWAITING_CONFIRM' : 'AWAITING_REPLY', pending, reason, now }).u.intent;

test('no message, however odd, takes the reader more than a moment', () => {
  const bits = [
    'stop',
    'ि',
    'ு',
    '́',
    ' ',
    '  ',
    ',',
    ', ',
    '. ',
    '-',
    '1',
    '12',
    '411045',
    'near',
    'address is',
    'पता है',
    'ke paas',
    'not',
    'nahi',
    'kal',
    'கோவில்',
    'a',
    'A',
    'ha ',
    '?',
    '\n',
    'message',
    'mat',
    'yes',
    'landmark',
    ':',
    '/',
    '₹',
    '👍',
  ];
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const texts = [
    'stop' + 'ि'.repeat(1900) + ' a b c d e f',
    '1, , , '.repeat(300),
    'a '.repeat(1000),
    'near '.repeat(400),
    '- '.repeat(1000),
    'address is '.repeat(180) + '1',
  ];
  for (const b of bits) texts.push(b.repeat(700));
  for (let i = 0; i < 500; i++) texts.push(Array.from({ length: 5 + next(200) }, () => bits[next(bits.length)]).join(next(2) ? '' : ' '));
  const pendings: (Pending | null)[] = [
    null,
    booking,
    { action: 'rto' },
    { action: 'address', awaiting: 'landmark' },
    { action: 'address', line1: 'Flat 4, MG Road', landmark: 'SBI ATM', pincode: '411045' },
  ];
  const LIMIT_MS = 500; // idle, the slowest takes about 35 ms here and 260 on a shared CI machine; a pattern that explodes takes seconds
  let worst = { ms: 0, text: '' };
  for (const [i, text] of texts.entries()) {
    const time = () => {
      const from = process.cpuUsage(); // our own work, not the wait for other programs
      ruleUnderstand(text, { state: 'AWAITING_CONFIRM', pending: pendings[i % pendings.length], reason: 'ADDRESS_ISSUE', now });
      const { user, system } = process.cpuUsage(from);
      return (user + system) / 1000;
    };
    // Compiling a pattern on first use costs time once, and a busy machine is slow now and then. A pattern that is slow is slow
    // every time: so only the message that is too slow is read again, and its best time counts.
    let ms = time();
    for (let again = 0; ms >= LIMIT_MS && again < 6; again++) ms = Math.min(ms, time());
    if (ms > worst.ms) worst = { ms, text: text.slice(0, 80) };
  }
  assert.ok(worst.ms < LIMIT_MS, `${worst.ms.toFixed(0)} ms for ${JSON.stringify(worst.text)}`);
});

test('an answer that is no yes, or means the opposite, confirms nothing', () => {
  const cases: [Pending, string[]][] = [
    [
      { action: 'rto' },
      [
        'theek hai, cancel na karo',
        'haan, return nahi chahiye',
        'haan de do',
        'சரி, ரத்து செய்ய வேண்டாம்',
        'हाँ, वापस नहीं चाहिए',
        'yes book it',
        "ok, don't cancel",
        'haan wapas mat le jao',
      ],
    ],
    [
      booking,
      [
        'Good morning',
        'na ji',
        'theek hai, na aana',
        'subah ya shaam',
        'is that correct',
        'aaj ya kal',
        'ha ha',
        'morning or evening',
        'kya sahi hai',
        'theek hai mat aana',
      ],
    ],
    [{ action: 'prepaid' }, ['ok link na bhejo', 'ok online nahi']],
  ];
  for (const [p, texts] of cases) for (const t of texts) assert.notEqual(read(t, p), 'yes', `${p.action}: ${t}`);
  // The gate must not become so strict that ordinary answers stop working.
  for (const t of ['haan ji', 'theek hai na', 'haan kar do na', 'ya', 'yes please, good evening']) assert.equal(read(t, booking), 'yes', t);
});

test('STOP is heard when it is one, and only then', () => {
  for (const t of [
    'Not interested. STOP',
    'I said STOP',
    'Ok stop',
    'opt-out',
    'message mat kro',
    "please don't disturb me",
    'Do not call or message me',
    'Remove me from your list',
    'बंद करो',
    'मत भेजो मैसेज',
    'போதும், நிறுத்துங்க',
    'why are you messaging\nSTOP',
    'x '.repeat(500) + '. STOP',
    'Stop. Deliver tomorrow evening',
  ])
    assert.ok(isOptOut(t), t.slice(-40));
  for (const t of [
    'Stop delaying my order',
    'Please stop cancelling it',
    "don't contact the security guard",
    'aane se pehle message karna ghar band hoga',
    'मैसेज देखा नहीं चाहिए',
    'செய்தி பார்த்தேன் ஆர்டர் வேண்டாம்',
    'रुको',
    'stop at the gate and call me',
  ])
    assert.ok(!isOptOut(t), t);
});
