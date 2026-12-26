// What the sixth round of judges found: STOPs with a reason in front, money or a doubt beside a yes, addresses without commas, notes
// for the courier that named the wrong person, one parcel with two chats, and a desk that sent a parcel to another city by a slip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeForNewerChat } from '../server/src/agent/contact.ts';
import { getConversation } from '../server/src/agent/store.ts';
import { soundsLikePromise } from '../server/src/deskPromise.ts';
import { isOptOut } from '../server/src/nlu/optout.ts';
import { reminderTick } from '../server/src/scheduler.ts';
import { faulty } from './faulty.ts';

type Rig = Awaited<ReturnType<typeof faulty>>;
const lines = (text: string) => text.trim().split('\n');

test('STOP: with a reason in front, in Hinglish, and as an end of all messages', () => {
  const STOP = `
not interested please stop
i already told your guy no, stop
stop this nonsense
mute this
🛑
do not send any more reminders
no need of further communication
reminder mat bhejo
mujhe kuch mat bhejo ab
dont send this again
cancel subscription of messages
msg aana band karo
kitne msg bhejoge band karo ab
roz roz msg kyu bhejte ho band karo
kyu msg karte ho baar baar band karo
call aur msg dono band karo
list se naam hatao
ab bas, koi msg nahi
band karo ye sab msg aana
message aana band hona chahiye
why are you spamming me every day. stop this nonsense
no more reminders
dont send me anything again
dont send me any more of these
apni list se mera number hata do
itne msg kyu? band karo
do not send me updates
cancel my subscription
end messages
meri list se naam nikalo
mera naam list se hata do`;
  assert.deepEqual(
    lines(STOP).filter((t) => !isOptOut(t)),
    [],
  );
});

test('no STOP: messages, bus stops, closed shops, and a delivery that should stop', () => {
  const NONE = `
come to the bus stop
near metro stop, flat 12
the driver did not stop
delivery stop
please delivery stop
msg dekha, dukaan band thi, kal aana
message mila, office band karke jaunga 6 baje
gate band karke jata hu message karna
dont send it again tomorrow, i am out
do not send the parcel again
dont send it back
mujhe kuch nahi mila
koi msg nahi aaya
koi message nahi mila mujhe
phone band tha
message aaya tha par phone band ho gaya
no update on my order
no updates about my order
i got no update
no reminder needed, come tomorrow evening
list me naam nahi hai mera
delivery band karo
send a reminder before you come
dont send another boy
cancel my order
dont send that guy again
dont send him again
no notification came from the courier
cancel the message, come tomorrow
reminder nahi aaya
stop this order
msg padha, order cancel karo
mujhe parcel mat bhejo
dont send this parcel again
never send this again to me, return it`;
  assert.deepEqual(lines(NONE).filter(isOptOut), []);
});

/** What a chat wrote to the TMS, without the courier's note. */
const written = (r: Rig, awb: string) =>
  r.applied(awb).map((w) => {
    const b = w.body as Record<string, string>;
    return w.action === 'reattempt' ? `${b.date} ${b.slot}` : w.action === 'address' ? [b.line1, b.landmark, b.pincode].join(' / ') : w.action;
  });

const CHATS: [reason: string, language: string, says: string[], writes: string[]][] = [
  // Money beside a yes: the yes counts, and the price does not change.
  ['CUSTOMER_REFUSED', 'en', ['cancel it', 'yes and refund my money'], ['rto']],
  ['CUSTOMER_NOT_REACHABLE', 'en', ['tomorrow morning', 'yes. also is there any offer'], ['2026-12-29 morning']],
  // A condition or a bargain is no yes, but the next one is.
  ['CUSTOMER_NOT_REACHABLE', 'en', ['kal subah', 'haan par thoda discount do'], []],
  ['CUSTOMER_NOT_REACHABLE', 'en', ['kal subah', 'haan par thoda discount do', 'ok haan'], ['2026-12-29 morning']],
  // Not this, that.
  ['COD_NOT_READY', 'en', ['kal sham cash dunga', 'nahi rehne do online hi kar do', 'haan'], ['payment-mode']],
  ['CUSTOMER_NOT_REACHABLE', 'en', ['kal sham', 'nahi rehne do cancel hi kar do', 'haan'], ['rto']],
  ['COD_NOT_READY', 'en', ['will pay online if u give 5% off', 'ok fine no discount, switch it', 'yes'], ['payment-mode']],
  // They doubt us: no yes.
  ['CUSTOMER_NOT_REACHABLE', 'en', ['kal subah', 'pakka aayega na kal? guarantee do'], []],
  // The courier hears it, the booking stands.
  ['CUSTOMER_NOT_REACHABLE', 'en', ['tomorrow morning', 'yes and tell him lift is not working'], ['2026-12-29 morning']],
  ['CUSTOMER_NOT_REACHABLE', 'en', ['tomorrow morning', 'yes dont be late like last time'], ['2026-12-29 morning']],
  // Short forms.
  ['CUSTOMER_NOT_REACHABLE', 'en', ['tomorrow', '4', 'yes'], ['2026-12-29 evening']],
  ['CUSTOMER_NOT_REACHABLE', 'en', ['kl shm ko bhejna', 'h'], ['2026-12-29 evening']],
  ['CUSTOMER_NOT_REACHABLE', 'en', ['delivery stop kar do', 'haan'], ['rto']],
  // Addresses without commas, and one piece corrected.
  [
    'ADDRESS_ISSUE',
    'en',
    ['flat no 302 shanti apartment 12th main indiranagar SBI atm ke pass 560038', 'haan'],
    ['flat no 302 shanti apartment 12th main indiranagar / SBI atm / 560038'],
  ],
  ['ADDRESS_ISSUE', 'en', ['c 14 sector 9 rohini dps school ke samne 110085', 'haan'], ['c 14 sector 9 rohini / dps school / 110085']],
  ['ADDRESS_ISSUE', 'en', ['b 22 laxmi nagar metro ke paas 110092', 'nahi b 23', 'haan'], ['b 23 laxmi nagar / metro / 110092']],
  // Hindi and Tamil.
  ['CUSTOMER_REFUSED', 'hi', ['ये मैने मंगाया ही नही', 'हां कैंसिल कर दो'], ['rto']],
  ['CUSTOMER_NOT_REACHABLE', 'hi', ['कल सुबह', 'हां और दाम कम करो थोड़ा'], []],
  ['CUSTOMER_NOT_REACHABLE', 'ta', ['நாளை காலை', 'ஆமா, லிஃப்ட் வேலை செய்யல'], ['2026-12-29 morning']],
];

test('whole chats that went wrong: what each one writes to the TMS now', async () => {
  const r = await faulty();
  for (const [reason_code, language, says, writes] of CHATS) {
    const awb = await r.newNdr({ reason_code, language });
    const { id } = await r.start(awb);
    for (const text of says) await r.say(id, text);
    assert.deepEqual(written(r, awb), writes, says.join(' | '));
  }
  await r.close();
});

test('the note for the courier names who decided: the chat, or the desk', async () => {
  const r = await faulty();
  const { awb, id } = await r.asked();
  await r.say(id, 'yes, there is no lift');
  assert.equal((r.applied(awb)[0].body as { note: string }).note, 'Customer confirmed on chat. There is no working lift.');
  const other = await r.newNdr();
  await r.desk((await r.start(other)).id, r.book('2026-12-29', 'evening'));
  assert.equal((r.applied(other)[0].body as { note: string }).note, 'Booked by the NDR desk.');
  await r.close();
});

/** The same parcel fails once more: a second NDR, and a second chat. */
async function failsAgain(r: Rig, awb: string) {
  const tenant = r.tenant();
  const again = structuredClone(tenant.ndrs.get(awb)!);
  again.ndr_id += 'B';
  again.attempt_no = 2;
  again.attempted_at = new Date(r.clock.t + 1000).toISOString();
  tenant.ndrs.set(awb, again);
  return r.live(awb);
}

test('one parcel, two chats: the second yes books no second run, also when no call is left to look', async () => {
  const r = await faulty();
  const awb = await r.newNdr();
  const first = await r.live(awb);
  await r.say(first.id, 'tomorrow evening');
  const second = await failsAgain(r, awb);
  await r.say(second.id, 'wednesday morning');
  await r.say(second.id, 'yes');
  r.noTurn(9);
  await r.say(first.id, 'yes');
  assert.deepEqual(written(r, awb), ['2026-12-30 morning']);
  await r.close();
});

test('one parcel, two chats: only the newer one is reminded', async () => {
  const r = await faulty();
  const awb = await r.newNdr();
  const first = await r.live(awb);
  const second = await failsAgain(r, awb);
  r.clock.t += 2 * 3600_000 + 60_000;
  assert.equal((await reminderTick(r.ctx)).reminders, 1);
  assert.equal(r.state(first.id).state, 'CLOSED');
  assert.equal(r.events(first.id, 'newer_chat_opened').length, 1);
  assert.equal(r.state(second.id).state, 'AWAITING_REPLY');
  assert.equal(closeForNewerChat(r.ctx, getConversation(r.ctx, second.id)!), false);
  await r.close();
});

test('the desk is asked again before a parcel goes to another city', async () => {
  const r = await faulty();
  const awb = await r.newNdr({ city: 'Chennai', pincode: '600042' });
  const { id } = await r.start(awb);
  const address = { action: 'address', line1: '12 MG Road', landmark: '', pincode: '560038' };
  assert.deepEqual(await r.desk(id, address), { error: 'other_city', city: 'Bengaluru' });
  assert.deepEqual(r.applied(awb), []);
  assert.equal((await r.desk(id, { ...address, sure: 'yes' })).status, 'applied');
  await r.close();
});

test('the promise guard: a guarantee, less money and "no cost" are asked about, plain sentences are not', () => {
  const ASKED = `
I guarantee delivery tomorrow
you can pay only 700
Aap bas 700 de dena
we will adjust 100 rupees
it will not cost you anything
बस 700 दे दीजिए`;
  const PLAIN = `
Please keep 799 ready in cash
You can pay ₹799 in cash or online
We cannot guarantee a time
Bas pincode de dijiye
We can adjust the time to evening`;
  assert.deepEqual(
    lines(ASKED).filter((t) => !soundsLikePromise(t)),
    [],
  );
  assert.deepEqual(lines(PLAIN).filter(soundsLikePromise), []);
});
