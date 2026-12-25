// An address told in pieces, corrected, or told with talk around it. Parser and rules first, then whole chats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAddress } from '../server/src/nlu/address.ts';
import { joinLines } from '../server/src/nlu/addressLine.ts';
import { ruleUnderstand } from '../server/src/nlu/rules.ts';
import type { Pending } from '../server/src/types.ts';
import { rig } from './helpers.ts';

const now = new Date('2026-12-28T04:30:00Z'); // Monday 10:00 IST
const read = (text: string, pending: Pending | null = null) =>
  ruleUnderstand(text, { state: pending ? 'COLLECTING' : 'AWAITING_REPLY', pending, reason: 'ADDRESS_ISSUE', now }).u;
const askingLandmark: Pending = { action: 'address', line1: 'Flat 5, Rose Villa', awaiting: 'landmark' };

test('a piece joins the house line in a sensible order, and a second number for the same part replaces the first', () => {
  const cases: [string, string, string][] = [
    ['makan no 27', 'gali no 4 subhash colony', 'makan no 27, gali no 4 subhash colony'],
    ['gali no 4 subhash colony', 'makan no 27', 'makan no 27, gali no 4 subhash colony'],
    ['Flat 302, Sai Residency, MG Road', 'flat 203', 'flat 203, Sai Residency, MG Road'],
    ['3rd floor, Anand Bhawan', '4th floor', '4th floor, Anand Bhawan'],
    ['मकान नंबर 45, गली 3', 'मकान नंबर 54', 'मकान नंबर 54, गली 3'],
  ];
  for (const [line, piece, want] of cases) assert.equal(joinLines(line, piece), want, `${line} + ${piece}`);
});

test('words around the value are no part of the address', () => {
  const cases: [string, string | undefined, string | undefined, string | undefined][] = [
    [
      'Wrong address on the parcel. Correct one is Row House 3, Lotus Park, Aundh, near Water Tank, pincode 411021',
      'Row House 3, Lotus Park, Aundh',
      'Water Tank',
      '411021',
    ],
    ['Correct one Row House 3, Lotus Park, Aundh', 'Row House 3, Lotus Park, Aundh', undefined, undefined],
    ['address galat hai, sahi wala 56-C, Laxmi Nagar, metro ke paas 110092', '56-C, Laxmi Nagar', 'metro', '110092'],
    ['पता बदलना है। बी-22, शास्त्री नगर, पोस्ट ऑफिस के पीछे, पिन 110052', 'बी-22, शास्त्री नगर', 'पोस्ट ऑफिस', '110052'],
    ['சரியானது 27A, காந்தி தெரு, அடையாறு', '27A, காந்தி தெரு, அடையாறு', undefined, undefined],
    ['முகவரி மாத்தணும், 5/12, நேரு நகர், வேளச்சேரி', '5/12, நேரு நகர், வேளச்சேரி', undefined, undefined],
    // The first gali is part of the house line, because a better landmark follows it.
    ['45 बी, गरम मसाले वाली गली, जामा मस्जिद के पास 110006', '45 बी, गरम मसाले वाली गली', 'जामा मस्जिद', '110006'],
    // Day and number words that are names here.
    [
      'Flat 7, Evening Star Apartments, Shaniwar Peth, near Laxmi Hall 411030',
      'Flat 7, Evening Star Apartments, Shaniwar Peth',
      'Laxmi Hall',
      '411030',
    ],
    ['No 9, Anna Nagar 2nd Street, near Tower Park 600040', 'No 9, Anna Nagar 2nd Street', 'Tower Park', '600040'],
  ];
  for (const [text, line1, landmark, pincode] of cases) {
    const a = parseAddress(text);
    assert.deepEqual([a.line1, a.landmark, a.pincode], [line1, landmark, pincode], text);
  }
});

test('"A-504" alone is a flat, and a pincode with a doubt around it is a pincode', () => {
  assert.deepEqual(read('A-504').address, { line1: 'A-504' });
  for (const t of ['600042 னு நினைக்கிறேன்', '600042 I think', 'shayad 600042', '600042 शायद']) {
    assert.equal(read(t).address?.pincode, '600042', t);
    assert.equal(read(t, { action: 'address', line1: 'Flat 5', landmark: 'SBI ATM', awaiting: 'pincode' }).address?.pincode, '600042', t);
  }
  assert.equal(read('the order number they gave me is 600042 I think').address?.pincode, undefined);
});

test('there is no landmark, said in four languages', () => {
  for (const t of [
    'no landmark',
    'there is no landmark here',
    'none',
    'koi landmark nahi hai',
    'kuch nahi hai paas me',
    'पास में कोई लैंडमार्क नहीं है',
    'यहाँ आसपास कोई खास जगह नहीं है',
    'பக்கத்துல ஒண்ணும் இல்லைங்க',
    'edhuvum illa',
    'rest all same',
  ])
    assert.deepEqual([read(t, askingLandmark).address?.noLandmark, read(t, askingLandmark).address?.landmark], [true, undefined], t);
  const first = read('Plot 31, Sunrise City, 226401. No landmark here').address!;
  assert.deepEqual([first.line1, first.pincode, first.noLandmark, first.landmark], ['Plot 31, Sunrise City', '226401', true, undefined]);
  assert.deepEqual(read('SBI ATM ke paas', askingLandmark).address, { landmark: 'SBI ATM' });
});

test('"send it to my office" asks for that address; "not to my office" does not', () => {
  for (const t of ['can you deliver to my office instead', 'office ke address pe bhej skte ho?', 'ऑफिस के पते पर भेज दीजिए', 'ஆபீஸுக்கு அனுப்புங்க']) {
    const u = read(t);
    assert.deepEqual([u.intent, u.address?.moved, u.address?.line1], ['address', true, undefined], t);
  }
  assert.notEqual(read('do not send it to my office').address?.moved, true);
});

/** Plays the chat and returns the last reply, and the address the courier got. */
async function play(turns: string[]) {
  const r = await rig();
  const awb = await r.newNdr({ reason_code: 'ADDRESS_ISSUE' });
  const c = await r.start(awb);
  const replies: string[] = [];
  for (const t of turns) replies.push((await r.say(c.id, t)).join(' '));
  const a = r.tenant().state.get(awb)?.address as { line1?: string; landmark?: string; pincode?: string } | undefined;
  const got = { replies, writes: r.applied(awb).length, address: a && [a.line1, a.landmark ?? '', a.pincode], state: r.state(c.id).state };
  await r.close();
  return got;
}

test('chats: pieces, corrections and no landmark end as one address, written once after the yes', async () => {
  const chats: [string[], [string, string, string]][] = [
    [
      ['makan no 27', 'gali no 4 subhash colony', 'shiv mandir ke paas', '110059', 'haan sahi hai'],
      ['makan no 27, gali no 4 subhash colony', 'shiv mandir', '110059'],
    ],
    // Three pieces in a row get the same question three times. That is no circle, so no hand-over.
    [
      ['Flat 604', 'Tower 3, Maple Crest', 'Hennur Main Road', 'near Elite supermarket', '560077', 'yes'],
      ['Flat 604, Tower 3, Maple Crest, Hennur Main Road', 'Elite supermarket', '560077'],
    ],
    [
      ['मकान नंबर 45, गली 3, भजनपुरा, राम मंदिर के पास 110053', 'नहीं, मकान नंबर 54 है, 45 नहीं', 'हाँ सही है'],
      ['मकान नंबर 54, गली 3, भजनपुरा', 'राम मंदिर', '110053'],
    ],
    [
      ['House 9, Hazratganj, Lane 2', 'पास में कोई लैंडमार्क नहीं है', '226001', 'हाँ'],
      ['House 9, Hazratganj, Lane 2', '', '226001'],
    ],
    [
      ['room no 4 anand chawl, tilak nagar, 400089', 'pata nahi', 'nahi pata yaar', 'haan'],
      ['room no 4 anand chawl, tilak nagar', '', '400089'],
    ],
    // A lone name may be the area. It moves to the house line when a real landmark follows.
    [
      ['Flat 12, Sai Krupa Society', 'Kothrud', 'near Vanaz metro', '411038', 'yes'],
      ['Flat 12, Sai Krupa Society, Kothrud', 'Vanaz metro', '411038'],
    ],
    [
      ['Flat 9, MG Road, near City Mall 411001', 'house number is wrong', '18', 'yes'],
      ['Flat 18, MG Road', 'City Mall', '411001'],
    ],
    [
      ['Flat 9, MG Road, near City Mall 411001', 'sorry, near SBI ATM', 'yes'],
      ['Flat 9, MG Road', 'SBI ATM', '411001'],
    ],
  ];
  for (const [turns, want] of chats) {
    const got = await play(turns);
    assert.deepEqual(got.address, want, `${turns.join(' | ')}\n${got.replies.join('\n')}`);
    assert.equal(got.writes, 1, turns.join(' | '));
  }
});

test('chat: "deliver to my office" asks for the address and takes nothing from the order', async () => {
  const got = await play(['can you deliver to my office instead', 'Unit 12, Trade Star, Andheri Kurla Road']);
  assert.match(got.replies[0], /send the full address of that place/i);
  assert.doesNotMatch(got.replies.join(' '), /400021|Old Street/);
  assert.equal(got.writes, 0);
});
