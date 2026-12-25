// What the last round of our own judges found on the version with the open desk. Each case was wrong before it was fixed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_OPS_PASSWORD } from '../server/src/config.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { extractSlot, hoursNamed } from '../server/src/nlu/hours.ts';
import { topicOf } from '../server/src/nlu/talk.ts';
import { retryUnknownWrites } from '../server/src/scheduler.ts';
import { rig, SATURDAY } from './helpers.ts';

async function run(language: string, reason_code: string, says: string[]) {
  const r = await rig();
  const awb = await r.newNdr({ language, reason_code, payment_mode: 'COD' });
  const { id } = await r.start(awb);
  const replies: string[] = [];
  for (const text of says) replies.push((await r.say(id, text)).join(' | '));
  const out = { replies, last: replies.at(-1)!, writes: r.applied(awb).map((w) => [w.action, w.body]) as [string, any][], state: r.state(id).state };
  await r.close();
  return out;
}

test('STOP also with words between "band karo" and "messages"', () => {
  for (const s of [
    'बंद करो ये सब मैसेज',
    'बंद करो यार ये मैसेज भेजना',
    'band karo ye sab message',
    'band karo yaar ye messages',
    'நிறுத்துங்க இந்த மெசேஜ் எல்லாம்',
    'niruthunga indha message ellam',
  ])
    assert.ok(isOptOut(s), s);
  for (const s of ['band karo ye drama, kal message karke aana', 'band karo yaar, message karo jab aao', 'बंद करो ये ड्रामा, कल आओ'])
    assert.ok(!isOptOut(s), s);
});

test('"nahi chahiye, cash hi dunga" turns down the online payment, not the parcel', async () => {
  const kept: [string, string, string][] = [
    ['ta', 'online pay panren', 'வேண்டாம் கேஷ் தான்'],
    ['ta', 'online pay panren', 'வேணாம் கேஷே தரேன்'],
    ['ta', 'online pay panren', 'venam cash dhan'],
    ['hinglish', 'online pay karunga', 'nahi chahiye, cash hi dunga'],
    ['hinglish', 'online pay karunga', 'nahi rehne do, cash de dunga'],
    ['hi', 'ऑनलाइन पे करूँगा', 'नहीं चाहिए, कैश ही दूँगा'],
    ['en', 'I will pay online', 'dont want, will give cash'],
  ];
  for (const c of await Promise.all(kept.map(([lang, first, no]) => run(lang, 'COD_NOT_READY', [first, no, 'yes']))))
    assert.deepEqual(c.writes, [], c.replies.join('\n'));
  // The parcel itself refused, with or without a word about cash, is still a refusal.
  for (const no of ['nahi chahiye parcel, cash bhi nahi hai', 'nahi chahiye, wapas le jao']) {
    const c = await run('hinglish', 'COD_NOT_READY', ['online pay karunga', no, 'haan']);
    assert.equal(c.writes[0]?.[0], 'rto', no);
  }
});

test('"home until 5, not after that" ends at 5', () => {
  for (const s of [
    'आज शाम 5 बजे तक घर पर हूँ, उसके बाद नहीं',
    'kal 5 baje tak ghar pe hu uske baad nahi',
    'நாளைக்கு 5 மணி வரைக்கும் தான் வீட்ல இருப்பேன் அதுக்கு அப்புறம் இல்ல',
    'I am home till 5 tomorrow, not after that',
    'kal sham 5 baje tak hi ghar pe hu',
  ]) {
    assert.deepEqual(hoursNamed(s), { to: 17 }, s);
    assert.equal(extractSlot(s), 'afternoon', s);
  }
  assert.equal(extractSlot('office till 5 tomorrow, after that I am home'), 'evening');
});

test('after "tomorrow evening?", 8 is 8 at night', async () => {
  const says: [string, string, string][] = [
    ['en', 'tomorrow evening', 'ok but after 8'],
    ['en', 'tomorrow evening', 'yes, around 8'],
    ['hinglish', 'kal shaam', 'ok 8 baje aana'],
    ['hi', 'कल शाम', 'हाँ अगर 8 बजे के बाद आओ तो'],
    ['ta', 'நாளைக்கு சாயங்காலம்', 'ஆமா 8 மணிக்கு மேல வந்தா மட்டும்'],
  ];
  for (const c of await Promise.all(says.map(([lang, ...s]) => run(lang, 'CUSTOMER_UNREACHABLE', s)))) {
    assert.deepEqual(c.writes, []);
    assert.match(c.last, /evening|shaam|शाम|மாலை/, c.last);
    assert.doesNotMatch(c.last, /in the morning\. Shall|subah ki delivery|सुबह की डिलीवरी|காலை டெலிவரி/);
  }
  const no = await run('hinglish', 'CUSTOMER_UNREACHABLE', ['kal shaam', 'nahi 9 baje subah aao', 'haan']);
  assert.equal(no.writes[0]?.[1].slot, 'morning');
});

test('"yes, both" agrees to both, "not both" does not', async () => {
  for (const [lang, ...says] of [
    ['en', 'I will pay online, come tomorrow evening', 'yes both'],
    ['hinglish', 'online pay karunga, kal shaam ko aao', 'haan dono kar do'],
    ['hi', 'ऑनलाइन पे करूँगा, कल शाम को आओ', 'हाँ दोनों कर दो'],
    ['ta', 'online pay panren, நாளைக்கு சாயங்காலம் வாங்க', 'ஆமா ரெண்டும் பண்ணுங்க'],
  ])
    assert.deepEqual(
      (await run(lang, 'COD_NOT_READY', says)).writes.map((w) => w[0]),
      ['payment-mode', 'reattempt'],
      says[1],
    );
  assert.deepEqual((await run('en', 'COD_NOT_READY', ['I will pay online, come tomorrow evening', 'yes but not both'])).writes, []);
});

test('small talk is answered with the right thing', () => {
  const cases: [string, string | undefined][] = [
    ['abhi office me hu sham ko baat karta hu', 'later'],
    ['in office now will talk in the evening', 'later'],
    ['சாயங்காலம் பேசுறேன்', 'later'],
    ['शाम को बात करता हूँ', 'later'],
    ['rider ka number milega?', 'rider'],
    ['delivery boy ka number milega?', 'rider'],
    ['link kis number pe aayega?', 'link'],
    ['कल शाम को आएगा इसकी गारंटी है?', 'window'],
    ['is there a guarantee on the shoes?', 'product'],
    ['नया पता भेजूँ?', 'nudge'],
    ['shall I send my new address?', 'nudge'],
  ];
  for (const [s, topic] of cases) assert.equal(topicOf(s.toLowerCase()), topic, s);
});

test('starred insults close the chat, and a starred word that is none does not', async () => {
  for (const s of ['f*** off', 'f**k you', 'b*tch', 'poda loosu']) assert.equal((await run('en', 'CUSTOMER_UNREACHABLE', [s])).state, 'CLOSED', s);
  assert.equal((await run('en', 'CUSTOMER_UNREACHABLE', ['flat 5 B*Block, tomorrow evening'])).state, 'AWAITING_CONFIRM');
});

test('a guest at the open desk cannot write into a test that is running', async () => {
  const r = await rig({ config: { opsPassword: DEFAULT_OPS_PASSWORD } });
  const awb = await r.newNdr();
  const started = (await r.call('POST', '/api/eval/conversations', { awb, tms_api_key: r.key })).json;
  const guest = (await r.call('POST', '/api/ops/login', { name: 'Guest' })).json.token;
  const seen = (await r.call('GET', '/api/ops/conversations?source=all', undefined, guest)).json.conversations[0].id as string;
  assert.notEqual(seen, started.conversation_id);
  for (const id of [seen, seen + '-', seen + '-' + 'a'.repeat(32)])
    assert.equal((await r.call('POST', `/api/eval/conversations/${id}/messages`, { text: 'STOP' })).status, 404);
  assert.ok(!JSON.stringify((await r.call('GET', '/api/ops/conversations/' + seen, undefined, guest)).json).includes(started.conversation_id));
  assert.equal((await r.call('POST', `/api/eval/conversations/${started.conversation_id}/messages`, { text: 'tomorrow evening' })).status, 200);
  // And the hook speaks for no real customer.
  const live = await r.live(await r.newNdr());
  assert.equal((await r.call('POST', `/api/eval/conversations/${live.id}/messages`, { text: 'yes' })).status, 404);
  await r.close();
});

test('a new password ends every login made before it, and guests cannot change where customers write to', async () => {
  const r = await rig({ config: { opsPassword: DEFAULT_OPS_PASSWORD } });
  await r.start(await r.newNdr());
  const guest = (await r.call('POST', '/api/ops/login', { name: 'Guest' })).json.token;
  const { brands } = (await r.call('GET', '/api/ops/brands', undefined, guest)).json;
  const save = (support_contact: string) =>
    r.call('PUT', '/api/ops/brands/' + encodeURIComponent(brands[0].brand), { ...brands[0].config, tone: 'formal', support_contact }, guest);
  assert.equal((await save('someone@else.example')).status, 409);
  assert.equal((await save(brands[0].config.support_contact)).json.config.tone, 'formal');
  r.ctx.config.opsPassword = 'a-private-one';
  assert.equal((await r.call('GET', '/api/ops/conversations', undefined, guest)).status, 401);
  await r.close();
});

test('a wish for the courier that comes while the TMS is silent reaches the desk', async () => {
  const r = await rig();
  const awb = await r.newNdr();
  const { id } = await r.start(awb);
  await r.say(id, 'tomorrow evening');
  r.fake.chaos.errorRate = 1;
  await r.say(id, 'yes');
  await r.say(id, 'please ask him to call me first');
  r.fake.chaos.errorRate = 0;
  r.clock.t += 60_000;
  await retryUnknownWrites(r.ctx);
  assert.equal(r.applied(awb).length, 1);
  assert.equal(r.state(id).flag, 'note');
  await r.close();
});

test('a used-up minute is told as "try again", not as a broken server', async () => {
  const r = await rig({ ownTenantSeed: 1, config: { tmsRatePerMin: 1, tmsBackgroundPerMin: 1, tmsDeadlineMs: 50 } });
  const answers = [];
  for (let i = 0; i < 6; i++) answers.push((await r.call('POST', '/api/demo/chat', { reason_code: 'ADDRESS_ISSUE' })).status);
  assert.ok(!answers.includes(500), answers.join());
  await r.close();
});

test('no button offers a Sunday', async () => {
  const r = await rig({ startAt: SATURDAY });
  for (const [language, words] of [
    ['en', /^Monday /],
    ['hi', /^सोमवार /],
    ['ta', /^திங்கட்கிழமை /],
    ['hinglish', /^Monday /],
  ] as [string, RegExp][]) {
    const c = await r.live(await r.newNdr({ language }));
    const buttons = (await r.call('GET', '/api/chat/' + c.token)).json.quick_replies as string[];
    assert.equal(buttons.length, 3);
    for (const b of buttons) assert.match(b, words);
    await r.call('POST', `/api/chat/${c.token}/messages`, { text: buttons[2] });
    const p = JSON.parse(r.ctx.db.get<{ pending: string }>('SELECT pending FROM conversations WHERE id = ?', c.id)!.pending);
    assert.deepEqual([p.date, p.slot], ['2026-12-28', 'evening'], buttons[2]);
  }
  await r.close();
});

test('the figure "Need a person" and the filter "Needs a person" are one list', async () => {
  const r = await rig();
  const c = await r.live(await r.newNdr());
  r.ctx.db.run("UPDATE conversations SET state = 'RESOLVED', outcome = 'address', flag = 'pincode_region' WHERE id = ?", c.id);
  const token = (await r.call('POST', '/api/ops/login', { name: 'Fatima', password: r.ctx.config.opsPassword })).json.token;
  const list = (await r.call('GET', '/api/ops/conversations?state=WITH_OPS', undefined, token)).json.conversations;
  assert.equal(list.length, (await r.call('GET', '/api/ops/metrics', undefined, token)).json.needs_person);
  assert.equal(list.length, 1);
  await r.close();
});

test('after a hand-back the agent reads back the time that the customer agreed with the desk', async () => {
  const cases: [string, [who: 'desk' | 'customer', text: string][], [string, string] | null][] = [
    [
      'ta',
      [
        ['desk', 'Would tomorrow evening suit you?'],
        ['customer', 'ஆமா'],
      ],
      ['2026-12-29', 'evening'],
    ],
    [
      'en',
      [
        ['desk', 'Which day suits you?'],
        ['customer', 'tomorrow morning'],
      ],
      ['2026-12-29', 'morning'],
    ],
    [
      'hinglish',
      [
        ['desk', 'Kal aa sakte hain, kaunsa time?'],
        ['customer', 'shaam ko'],
      ],
      ['2026-12-29', 'evening'],
    ],
    [
      'en',
      [
        ['desk', 'Would tomorrow evening suit you?'],
        ['customer', 'no'],
      ],
      null,
    ],
    [
      'en',
      [
        ['desk', 'Tomorrow morning or evening?'],
        ['customer', 'yes'],
      ],
      null,
    ],
    [
      'en',
      [
        ['customer', 'tomorrow morning'],
        ['customer', 'no, cancel it, I dont want it'],
      ],
      null,
    ],
    [
      'en',
      [
        ['desk', 'Would tomorrow evening suit you?'],
        ['customer', 'who is this?'],
      ],
      null,
    ],
  ];
  await Promise.all(
    cases.map(async ([language, talk, agreed]) => {
      const r = await rig();
      const awb = await r.newNdr({ language });
      const c = await r.live(awb);
      const token = (await r.call('POST', '/api/ops/login', { name: 'Fatima', password: r.ctx.config.opsPassword })).json.token;
      const post = (what: string, body: object = {}) => r.call('POST', `/api/ops/conversations/${c.id}/${what}`, body, token);
      await post('takeover');
      for (const [who, text] of talk) await (who === 'desk' ? post('messages', { text }) : r.call('POST', `/api/chat/${c.token}/messages`, { text }));
      const before = (await r.call('GET', '/api/ops/conversations/' + c.id, undefined, token)).json.after_handback;
      await post('handback', { anyway: true });
      const last = (await r.call('GET', '/api/ops/conversations/' + c.id, undefined, token)).json.messages.at(-1).text;
      assert.equal(last, before, 'the desk has read the very words');
      assert.equal(r.applied(awb).length, 0, 'read back, not booked');
      assert.equal(r.state(c.id).state, agreed ? 'AWAITING_CONFIRM' : 'AWAITING_REPLY', talk.flat().join(' / '));
      if (agreed) {
        await r.call('POST', `/api/chat/${c.token}/messages`, { text: 'yes' });
        assert.deepEqual([r.applied(awb)[0]?.body.date, r.applied(awb)[0]?.body.slot], agreed);
      }
      await r.close();
    }),
  );
});
