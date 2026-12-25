// Questions, claims and wishes about the chat itself, as customers type them: which language, whether a STOP is one, and what
// the agent answers. The rows are in evalsets/questions.jsonl; `yes` and `no` are what the last answer must and must not say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectLanguage, languageAskedFor } from '../server/src/nlu/language.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import type { Lang } from '../server/src/types.ts';
import { rig } from './helpers.ts';

type Row = { text: string; known?: Lang; language?: Lang; stop?: boolean; chat?: string[]; reason?: string; amount?: number; yes?: string; no?: string };
const rows = readFileSync(new URL('./evalsets/questions.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Row);

test('the language they write in, or ask for, is the one we answer in', () => {
  for (const r of rows) if (!r.chat && r.language) assert.equal(languageAskedFor(r.text) ?? detectLanguage(r.text, r.known), r.language, r.text);
});

test('"stop these messages" is an opt-out, "stop calling me, leave it with security" is not', () => {
  for (const r of rows) if (r.stop !== undefined) assert.equal(isOptOut(r.text), r.stop, r.text);
});

test('a question gets its answer: charges, the link, the team, and no word of cash once they pay online', async () => {
  const r = await rig();
  for (const x of rows) {
    if (!x.chat) continue;
    const c = await r.start(await r.newNdr({ language: x.language, reason_code: x.reason, cod_amount: x.amount ?? 799 }));
    let last: string[] = [];
    for (const m of x.chat) last = await r.say(c.id, m);
    const said = last.join(' | ');
    assert.ok(said, `no answer: ${x.chat.join(' / ')}`);
    if (x.yes) assert.match(said, new RegExp(x.yes, 'iu'), x.chat.join(' / '));
    if (x.no) assert.doesNotMatch(said, new RegExp(x.no, 'iu'), x.chat.join(' / '));
  }
  await r.close();
});

test('a doubt or a name never closes the chat, an insult still does', async () => {
  const r = await rig();
  for (const [text, state] of [['are you scammers?', 'AWAITING_REPLY'], ['कहीं आप लोग ठग तो नहीं', 'AWAITING_REPLY'], ['my name is Gadhe', 'AWAITING_REPLY'], ['tum log chor ho', 'CLOSED']] as const) {
    const c = await r.start(await r.newNdr({ language: 'en' }));
    await r.say(c.id, text);
    assert.equal(r.state(c.id).state === 'CLOSED', state === 'CLOSED', text);
  }
  await r.close();
});
