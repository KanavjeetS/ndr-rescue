// Questions, claims and wishes about the chat itself, as customers type them: which language, whether a STOP is one, and what
// the agent answers. The rows are in evalsets/questions.jsonl; `yes` and `no` are what the last answer must and must not say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectLanguage, languageAskedFor } from '../server/src/nlu/language.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { notesIn } from '../server/src/nlu/notes.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import type { Lang, Pending } from '../server/src/types.ts';
import { rig } from './helpers.ts';

type Row = {
  text: string;
  known?: Lang;
  language?: Lang;
  stop?: boolean;
  chat?: string[];
  reason?: string;
  amount?: number;
  yes?: string;
  no?: string;
};
const rows = readFileSync(new URL('./evalsets/questions.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as Row);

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
  for (const [text, state] of [
    ['are you scammers?', 'AWAITING_REPLY'],
    ['कहीं आप लोग ठग तो नहीं', 'AWAITING_REPLY'],
    ['my name is Gadhe', 'AWAITING_REPLY'],
    ['tum log chor ho', 'CLOSED'],
  ] as const) {
    const c = await r.start(await r.newNdr({ language: 'en' }));
    await r.say(c.id, text);
    assert.equal(r.state(c.id).state === 'CLOSED', state === 'CLOSED', text);
  }
  await r.close();
});

const now = new Date('2026-12-28T04:30:00Z'); // Monday
const readAddress = (text: string, awaiting: 'landmark' | 'pincode') => {
  const pending: Pending = { action: 'address', line1: 'Makan 47', awaiting, ...(awaiting === 'pincode' ? { landmark: 'Shiv Mandir' } : {}) };
  return ruleUnderstand(text, { state: 'COLLECTING', pending, reason: 'ADDRESS_ISSUE', now }).u;
};

test('a word for the courier or a question about him is no landmark, and the house stays', () => {
  for (const [text, landmark] of [
    ['शिव मंदिर के पास। लड़के को बता देना, और कब आएगा?', 'शिव मंदिर'],
    ['rider ko bol dena phone kare, SBI ATM ke samne', 'SBI ATM'],
    ['Murugan temple pakkathula. boy eppo varuvaan?', 'Murugan temple'],
    ['tell the driver to come slowly, near sbi atm', 'sbi atm'],
  ])
    assert.equal(readAddress(text, 'landmark').address?.landmark, landmark, text);
  for (const text of [
    'लड़का आने से पहले फोन करेगा ना?',
    'will the boy call before coming?',
    'ask him to ring me when he reaches',
    'டெலிவரி பையன் கிட்ட சொல்லுங்க, வர முன்னாடி போன் பண்ணனும்',
    'गेट पर आकर बेल बजाए, लड़के को बोल दो',
  ]) {
    assert.equal(readAddress(text, 'landmark').address, undefined, text);
  }
  const both = readAddress('पिन याद नहीं, 226010 या 226016 है शायद। गोमती नगर लखनऊ है। लड़का आने से पहले फोन करेगा ना?', 'pincode').address!;
  assert.deepEqual([both.pincode, both.landmark], ['226010', undefined]);
  assert.match(both.line1!, /^Makan 47/);
  assert.doesNotMatch(both.line1!, /226016/);
});

test('the note names a wish they had, and no other', () => {
  for (const [text, notes] of [
    ['गुरुवार दोपहर को ठीक है, तब बेटा घर पर रहेगा', ['receiver']],
    ['உங்க பையன் வேண்டாம், வேற ஆள் அனுப்புங்க', ['other_rider']],
    ['उस लड़के को मत भेजना', ['other_rider']],
    ['उस दिन मत भेजना, बेटी की शादी है', []],
    ['main nahi rahunga, koi aur aayega gate pe lene', []],
    ['என் மனைவி வீட்டுல இருப்பாங்க. ஆனா காசு 1ம் தேதி தான்', []],
    ['mom will be home but she has no cash', []],
  ] as const)
    assert.deepEqual(notesIn(text), notes, text);
});

test('a day they ruled out is never offered: the limit is named, and who else could take it', async () => {
  const r = await rig();
  for (const [language, chat] of [
    ['en', ['thursday i am out of town, only after sunday']],
    ['en', ['thursday is not possible for me', 'any day after sunday']],
    ['hinglish', ['wednesday aur thursday dono din bahar hu, sunday ke baad hi milunga']],
    ['hi', ['गुरुवार को मैं शहर से बाहर हूँ, रविवार के बाद ही मिलूंगा']],
    ['ta', ['வியாழக்கிழமை ஊர்ல இருக்க மாட்டேன், ஞாயிறுக்கு அப்புறம் தான் முடியும்']],
  ] as const) {
    const c = await r.start(await r.newNdr({ language }));
    let last: string[] = [];
    for (const m of chat) last = await r.say(c.id, m);
    assert.match(last[0], /AGENT/, chat.join(' / '));
    const row = r.ctx.db.get<{ pending: string }>('SELECT pending FROM conversations WHERE id = ?', c.id)!;
    assert.doesNotMatch(row.pending, /2026-/, chat.join(' / '));
  }
  await r.close();
});
