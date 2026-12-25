// The desk alert: one line to the desk's chat tool when a chat needs a person. It leaves our system, so rule 5 is the
// point of this file: codes and a link go out, and nothing of the customer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { rig } from './helpers.ts';
import { startDeskAlerts } from '../server/src/alerts.ts';
import { handoffSilent } from '../server/src/agent/turn.ts';
import { addEvent, getConversation } from '../server/src/agent/store.ts';
import { computeMetrics } from '../server/src/metrics.ts';

/** A stand-in for the desk's chat tool: keeps what was posted and answers with the status it is told. */
async function chatTool(status = 200) {
  const got: { text: string }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      got.push(JSON.parse(body));
      res.writeHead(status).end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/services/secret-part`;
  return { got, url, close: () => new Promise((done) => server.close(done)) };
}

/** The alert is sent beside the chat, not inside it, so a test has to wait for it. */
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
};
const pause = () => new Promise((r) => setTimeout(r, 150));

async function desk(status = 200) {
  const tool = await chatTool(status);
  const r = await rig({ config: { deskAlertUrl: tool.url, publicUrl: 'https://desk.example' } });
  startDeskAlerts(r.ctx);
  const say = (token: string, text: string) => r.call('POST', `/api/chat/${token}/messages`, { text });
  const close = async () => {
    await r.close();
    await tool.close();
  };
  return { r, tool, say, close };
}

test('a chat that needs a person sends one line: codes and a link, nothing of the customer', async () => {
  const { r, tool, say, close } = await desk();
  const awb = await r.newNdr({ customer_name: 'Meenakshi Iyer', brand: 'Plum', reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'hi' });
  const chat = await r.live(awb);
  const words = 'please connect me to customer care, my flat is 14B Lake View';
  assert.equal((await say(chat.token, words)).status, 200);
  assert.equal(r.state(chat.id).state, 'WITH_OPS');
  await until(() => tool.got.length > 0);
  await pause();
  assert.equal(tool.got.length, 1);

  const { text } = tool.got[0];
  assert.equal(
    text,
    `NDR desk: a chat needs a person (customer asked). Plum, CUSTOMER_NOT_REACHABLE, hi. https://desk.example/console/chat/${chat.id}`,
  );
  const ship = r.ctx.db.get<Record<string, string>>(
    'SELECT customer_name, customer_phone, line1, city, pincode, landmark, item_name FROM shipments WHERE awb = ?',
    awb,
  )!;
  for (const secret of [...Object.values(ship), awb, 'Meenakshi', 'Lake View', '14B']) {
    if (secret) assert.ok(!text.includes(String(secret)), `the alert must not hold "${secret}"`);
  }
  assert.deepEqual(computeMetrics(r.ctx).reliability.desk_alerts, { sent: 1, failed: 0, held_back: 0 });
  assert.equal((await r.call('GET', '/health')).json.desk_alerts, 'on');
  await close();
});

test('a change asked for after the booking alerts the desk too', async () => {
  const { r, tool, say, close } = await desk();
  const chat = await r.live(await r.newNdr());
  await say(chat.token, 'tomorrow evening');
  await say(chat.token, 'yes');
  assert.equal(r.state(chat.id).state, 'RESOLVED');
  await pause();
  assert.equal(tool.got.length, 0, 'a booking that went through needs nobody');
  await say(chat.token, 'actually come in the morning');
  await until(() => tool.got.length > 0);
  assert.match(tool.got[0].text, /needs a person \(change requested after resolution\)/);

  // The later comparison with the TMS: a write that agrees is no news, one that differs is.
  const other = getConversation(r.ctx, (await r.live(await r.newNdr())).id)!;
  addEvent(r.ctx, other, 'tms_checked', { action: 'reattempt', result: 'ok' });
  await pause();
  assert.equal(tool.got.length, 1);
  addEvent(r.ctx, other, 'tms_checked', { action: 'reattempt', result: 'differs', why: 'bookings' });
  await until(() => tool.got.length === 2);
  assert.match(tool.got[1].text, /needs a person \(tms differs\)/);
  await close();
});

test('markup in a brand name cannot become a link or a mention in the channel', async () => {
  const { r, tool, close } = await desk();
  const chat = await r.live(await r.newNdr({ brand: '<!channel> Plum <https://evil.example|open me> @here' }));
  handoffSilent(r.ctx, getConversation(r.ctx, chat.id)!, 'write_unconfirmed');
  await until(() => tool.got.length > 0);
  // Plain letters only, and forty characters at most.
  assert.match(
    tool.got[0].text,
    /\(write unconfirmed\)\. channel Plum httpsevil\.exampleopen me he, CUSTOMER_NOT_REACHABLE, en\. https:\/\/desk\.example\//,
  );
  await close();
});

test('test chats of the organisers and plain silence alert nobody', async () => {
  const { r, tool, close } = await desk();
  const evalChat = await r.start(await r.newNdr());
  await r.say(evalChat.id, 'please connect me to customer care');
  assert.equal(r.state(evalChat.id).state, 'WITH_OPS');
  const quiet = await r.live(await r.newNdr());
  handoffSilent(r.ctx, getConversation(r.ctx, quiet.id)!, 'no_reply');
  await pause();
  assert.equal(tool.got.length, 0);
  await close();
});

test('many hand-overs at once: twenty lines a minute, the rest are held back and counted', async () => {
  const { r, tool, close } = await desk();
  const chats = [];
  for (let i = 0; i < 22; i++) chats.push(await r.live(await r.newNdr()));
  for (const c of chats) handoffSilent(r.ctx, getConversation(r.ctx, c.id)!, 'write_unconfirmed');
  // The same chat again within the minute is held back as well: one chat cannot fill the channel.
  handoffSilent(r.ctx, getConversation(r.ctx, chats[0].id)!, 'write_unconfirmed');
  await until(() => tool.got.length === 20);
  await pause();
  assert.equal(tool.got.length, 20);
  assert.equal(r.ctx.stats.alertsHeldBack, 3);
  r.clock.t += 61_000;
  handoffSilent(r.ctx, getConversation(r.ctx, chats[21].id)!, 'write_unconfirmed');
  await until(() => tool.got.length === 21);
  assert.equal(tool.got.length, 21);
  await close();
});

test('a chat tool that is down never hurts the chat, and its address is never logged', async () => {
  const { r, say, close } = await desk(500);
  const chat = await r.live(await r.newNdr());
  const answer = await say(chat.token, 'please connect me to customer care');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.messages.length, 1);
  await until(() => r.ctx.stats.alertsFailed === 1);
  assert.deepEqual([r.ctx.stats.alertsSent, r.ctx.stats.alertsFailed], [0, 1]);
  assert.ok(r.logs.some((l) => l.includes('desk alert not delivered')));
  assert.ok(!r.logs.join('\n').includes('secret-part'));
  await close();
});

test('without a webhook nothing listens and nothing is sent', async () => {
  const r = await rig();
  const before = r.ctx.bus.listenerCount('update');
  startDeskAlerts(r.ctx);
  assert.equal(r.ctx.bus.listenerCount('update'), before);
  assert.equal((await r.call('GET', '/health')).json.desk_alerts, 'off');
  assert.equal(computeMetrics(r.ctx).reliability.desk_alerts, null);
  await r.close();
});
