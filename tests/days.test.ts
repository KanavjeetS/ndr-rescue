// Days and hours as people type them, in four languages. Every row of days.jsonl is one message, read with rules alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dates from '../server/src/nlu/dates.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import type { HourWish, Pending } from '../server/src/types.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
/** `read`: the days from today and the slot, "+1 evening"; empty when the message wishes for neither. `hours`: null for none. */
type Row = { text: string; reason: string; pending?: Pending; read: string[]; hours?: HourWish | null };
const rows = readFileSync(new URL('./evalsets/days.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as Row);

test('days and slots are read as a person reads them: choices, corrections, days ruled out, days that are about something else', () => {
  const wrong: string[] = [];
  for (const r of rows) {
    const p = r.pending ?? null;
    const state = !p ? 'AWAITING_REPLY' : p.action === 'reattempt' && !(p.date && p.slot) ? 'COLLECTING' : 'AWAITING_CONFIRM';
    const { u } = ruleUnderstand(r.text, { state, pending: p, reason: r.reason, now });
    const got = [u.day && `+${dates.daysBetween('2026-12-28', dates.resolveDay(u.day, now))}`, u.slot].filter(Boolean).join(' ');
    if (!(r.read.length ? r.read : ['']).includes(got)) wrong.push(`${r.text}: "${got}" (${u.intent}), expected "${r.read.join('" or "')}"`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(rows.length >= 120);
});

test('the hours a customer names inside a slot, on a 24-hour clock', () => {
  const wrong = rows
    .filter((r) => r.hours !== undefined)
    .flatMap((r) => {
      const got = dates.hourWish(r.text, now) ?? null;
      return JSON.stringify(got) === JSON.stringify(r.hours) ? [] : [`${r.text}: ${JSON.stringify(got)}, expected ${JSON.stringify(r.hours)}`];
    });
  assert.deepEqual(wrong, []);
});
