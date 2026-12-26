// The screens, played by a real browser against the whole app in memory and the fake TMS: npm run build, then npm run test:web.
// Nine stories: a customer books, the first request of the start page gets lost, the desk takes a chat over and replies, the desk books by hand, also where a colleague was faster, the sandbox is down, the desk searches and replies on a slow line, a deploy breaks the line off, the first chat of an empty desk. Not part of `npm test`,
// because it needs the built web app and a browser on the machine.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { DEFAULT_OPS_PASSWORD } from '../../server/src/config.ts';
import { rig, until } from '../helpers.ts';

let r: Awaited<ReturnType<typeof rig>>;
let browser: Browser;
let url: string;

/** The browser that is installed. A machine without one must say so: a test that skips itself proves nothing. */
async function installed(): Promise<Browser> {
  const why: string[] = [];
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel });
    } catch (err) {
      why.push(`${channel}: ${(err as Error).message.split('\n')[0]}`);
    }
  }
  throw new Error(`test:web needs Google Chrome or Microsoft Edge on this machine, and neither of them started. ${why.join(' | ')}`);
}

before(async () => {
  assert.ok(existsSync('web/dist/index.html'), 'There is no built web app. Run "npm run build" first.');
  browser = await installed();
  r = await rig({ config: { opsPassword: DEFAULT_OPS_PASSWORD } });
  r.ctx.config.ownTmsKey = r.key;
  url = await r.app.listen({ port: 0, host: '127.0.0.1' });
});
after(async () => {
  await browser?.close();
  await r?.close();
});

const COMPUTER = { width: 1366, height: 768 };
/** Each visitor has a browser window of their own. A script error on any screen fails the story. */
async function visit(path: string, viewport: { width: number; height: number }): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (err) => assert.fail(`script error on ${path}: ${err.message}`));
  await page.goto(url + path);
  return page;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Into the desk as a guest, and from the list to the chat. */
async function atTheDesk(awb: string): Promise<Page> {
  const page = await visit('/console?source=all', COMPUTER);
  await button(page, 'Open desk').click();
  await button(page, 'Yes, open').click();
  await page.getByRole('link').filter({ hasText: awb }).first().click();
  return page;
}

test('a customer books the delivery on the chat page', async () => {
  const awb = await r.newNdr({ customer_phone: '9811111111' });
  const page = await visit('/c/' + (await r.live(awb)).token, { width: 390, height: 844 });
  const say = async (text: string) => {
    await page.getByRole('textbox').fill(text);
    await page.keyboard.press('Enter');
  };
  await say('tomorrow evening');
  await page.getByText('Shall I book it?').waitFor();
  assert.equal(r.applied(awb).length, 0, 'nothing is written before the yes');
  await say('yes');
  await page.getByText('your delivery is booked').waitFor();
  assert.deepEqual(
    r.applied(awb).map((w) => w.action),
    ['reattempt'],
  );
});

test('the desk takes a chat over and replies, and the customer reads it', async () => {
  const awb = await r.newNdr({ customer_phone: '9822222222' });
  const chat = await r.live(awb);
  const customer = await visit('/c/' + chat.token, { width: 390, height: 844 });
  const desk = await atTheDesk(awb);
  await button(desk, 'Take over').click();
  // A ready reply only fills the field. The person presses Send.
  await button(desk, 'Say sorry').click();
  const reply = await desk.locator('#reply').inputValue();
  assert.match(reply, /sorry for the trouble/);
  assert.equal(await customer.getByText(reply).count(), 0);
  await button(desk, 'Send').click();
  await customer.getByText(reply).waitFor();
  assert.equal(r.applied(awb).length, 0, 'a reply writes nothing to the TMS');
});

test('the desk books a courier run by hand', async () => {
  const awb = await r.newNdr({ customer_phone: '9833333333' });
  const chat = await r.live(awb);
  const desk = await atTheDesk(awb);
  await desk.getByRole('combobox', { name: 'Outcome' }).selectOption('reattempt');
  await desk.getByRole('combobox', { name: 'Day' }).selectOption('2026-12-29');
  await desk.getByRole('combobox', { name: 'Time' }).selectOption('morning');
  // Escape is "Go back": the question closes and nothing is written.
  await button(desk, 'Check booking').click();
  await desk.getByRole('alertdialog').waitFor();
  await desk.keyboard.press('Escape');
  await desk.getByRole('alertdialog').waitFor({ state: 'detached' });
  assert.equal(r.applied(awb).length, 0);

  await button(desk, 'Check booking').click();
  await button(desk, 'Yes, book').click();
  await desk.getByText('Written to the TMS.').waitFor();
  await until(() => r.state(chat.id).state === 'RESOLVED');
  assert.deepEqual(
    r.applied(awb).map((w) => w.action),
    ['reattempt'],
  );
});

test('a colleague was faster, in the TMS itself: the desk is told, and asked before anything is added', async () => {
  const inTms = (awb: string, action: string, body: object) =>
    fetch(`${r.fake.url}/v1/shipments/${awb}/${action}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + r.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const fillIn = async (desk: Page) => {
    await desk.getByRole('combobox', { name: 'Outcome' }).selectOption('reattempt');
    await desk.getByRole('combobox', { name: 'Day' }).selectOption('2026-12-29');
    await desk.getByRole('combobox', { name: 'Time' }).selectOption('morning');
    await button(desk, 'Check booking').click();
    await button(desk, 'Yes, book').click();
  };
  const awb = await r.newNdr({ customer_phone: '9844444444' });
  await r.live(awb);
  const desk = await atTheDesk(awb);
  await inTms(awb, 'reattempt', { date: '2026-12-30', slot: 'evening' });
  await fillIn(desk);
  await desk.getByText('Somebody else has booked a re-attempt').waitFor();
  assert.equal(r.applied(awb).length, 1, 'only the run of the colleague');
  await button(desk, 'Check booking').click();
  if (process.env.SHOTS) await desk.screenshot({ path: process.env.SHOTS + '/colleague-booked.png' });
  await button(desk, 'Add run').click();
  await until(() => r.applied(awb).length === 2);

  const back = await r.newNdr({ customer_phone: '9855555555' });
  await r.live(back);
  const other = await atTheDesk(back);
  await inTms(back, 'rto', { reason: 'customer_refused' });
  await fillIn(other);
  await other.getByText('going back to the brand, and that did not come from us').waitFor();
  if (process.env.SHOTS) await other.screenshot({ path: process.env.SHOTS + '/colleague-returned.png' });
  assert.equal(r.applied(back).length, 1);
});

test('on a slow line: grey shapes first, one search for a whole word, a reply that shows at once, and a login that no script can read', async () => {
  const awb = await r.newNdr({ customer_phone: '9866666666' });
  await r.live(awb);
  const desk = await atTheDesk(awb);
  await desk.locator('.thread').waitFor();
  assert.equal(await desk.evaluate(() => document.cookie + Object.values(localStorage).join()).then((all) => /\.[\w-]{40}/.test(all)), false);
  let searches = 0;
  await desk.route('**/api/ops/**', async (route) => {
    if (route.request().url().endsWith('/search')) searches++;
    if (!route.request().url().endsWith('/stream')) await new Promise((done) => setTimeout(done, 400));
    await route.continue();
  });
  await desk.locator('#reply').fill('We are looking into it.');
  await desk.keyboard.press('Enter');
  await desk.locator('.bubble.unsent', { hasText: 'looking into it' }).waitFor();
  await desk.locator('.bubble.unsent').waitFor({ state: 'detached' });
  assert.equal(await desk.locator('.bubble.ops', { hasText: 'looking into it' }).count(), 1);
  await desk.goto(url + '/console?source=all');
  await desk.locator('.skeleton').first().waitFor();
  await desk.getByRole('searchbox').pressSequentially(awb, { delay: 30 });
  await desk.getByText('1 shipment.').waitFor();
  assert.equal(searches, 1);
  await button(desk, 'Sign out').click();
  await button(desk, 'Open desk').waitFor();
  assert.equal(await desk.evaluate(() => fetch('/api/ops/facets').then((answer) => answer.status)), 401);
});

test('the sandbox is down: the visitor is told, and can try the chat on the stand-in, which says what it is', async () => {
  r.fake.chaos.errorRate = 1;
  try {
    const page = await visit('/', { width: 390, height: 844 });
    await button(page, 'Open chat').click();
    await page.getByRole('alert').getByText('no new test parcel').waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/stand-in-start.png' });
    await button(page, 'Open chat').click();
    await page.getByText('Test chat on our stand-in for the TMS').waitFor();
    await page.getByRole('textbox').fill('tomorrow evening');
    await page.keyboard.press('Enter');
    await page.getByText('Shall I book it?').waitFor();
    await page.getByRole('textbox').fill('yes');
    await page.keyboard.press('Enter');
    await page.getByText('your delivery is booked').waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/stand-in-chat.png' });
    const { shipment_id } = r.ctx.db.get<{ shipment_id: number }>('SELECT shipment_id FROM conversations ORDER BY rowid DESC LIMIT 1')!;
    const desk = await atTheDesk(r.ctx.db.get<{ awb: string }>('SELECT awb FROM shipments WHERE id = ?', shipment_id)!.awb);
    await desk.getByText('Stand-in TMS.').waitFor();
    if (process.env.SHOTS) await desk.screenshot({ path: process.env.SHOTS + '/stand-in-desk.png' });
  } finally {
    r.fake.chaos.errorRate = 0;
  }
});

test('a deploy breaks the live line off: both sides find back to it, and Back from a shipment returns to the same row', async () => {
  const awbs = [];
  for (let i = 0; i < 25; i++) awbs.push(await r.newNdr({ customer_phone: `98777777${10 + i}` }));
  const chats = [];
  for (const awb of awbs) chats.push(await r.live(awb));
  const visitor = async (path: string, stream: string) => {
    const page = await visit('/', COMPUTER);
    let broken = 1;
    await page.route(stream, (route) => (broken-- > 0 ? route.fulfill({ status: 502, body: 'Bad gateway' }) : route.continue()));
    await page.goto(url + path);
    return page;
  };
  const [customer, desk] = await Promise.all([visitor('/c/' + chats[0].token, '**/stream'), visitor('/console?source=all', '**/api/ops/stream')]);
  await customer.waitForTimeout(3500);
  await r.say(chats[0].id, 'hello');
  await customer.getByText('hello', { exact: true }).waitFor(); // nobody reloads the page: the live line brings it
  await button(desk, 'Open desk').click();
  await button(desk, 'Yes, open').click();
  await desk.getByText('Live updates stopped.').waitFor();
  await desk.getByText('Live updates stopped.').waitFor({ state: 'detached' });
  const row = desk.locator(`.rows a[href="${await desk.locator('.rows a').nth(18).getAttribute('href')}"]`);
  const place = () => row.evaluate((r) => ({ top: Math.round(r.getBoundingClientRect().top), scrolled: Math.round(window.scrollY) }));
  for (const back of [() => desk.goBack(), () => desk.locator('.case-links').getByRole('link', { name: 'Shipments' }).click()]) {
    await row.hover();
    await desk.waitForTimeout(400); // the row lifts under the mouse. Playwright scrolls the page itself when it clicks on something that moves
    const before = await place();
    assert.ok(before.scrolled > 300, JSON.stringify(before));
    await desk.mouse.down();
    await desk.mouse.up();
    await desk.locator('.thread').waitFor();
    await back();
    await row.waitFor();
    await desk.waitForTimeout(600);
    const after = await place();
    assert.ok(Math.abs(after.top - before.top) < 40, JSON.stringify({ before, after }));
  }
  // A slow answer from before the click may not undo what came after it.
  await desk.goto(url + '/console/chat/' + chats[1].id);
  await desk.locator('.thread').waitFor();
  let slow = 1;
  await desk.route('**/api/ops/conversations/' + chats[1].id, async (route) => {
    const answer = await route.fetch();
    if (slow-- > 0) await new Promise((done) => setTimeout(done, 1500));
    await route.fulfill({ response: answer });
  });
  await r.say(chats[1].id, 'hello');
  await desk.waitForTimeout(600);
  await button(desk, 'Take over').click();
  await desk.getByText('You have the chat').first().waitFor();
  await desk.waitForTimeout(1500);
  assert.ok((await desk.getByText('You have the chat').count()) > 0);
});

test('the first request of the start page gets lost: it asks again, and the chat can be opened without a reload', async () => {
  const page = await (await browser.newContext({ viewport: COMPUTER })).newPage();
  page.setDefaultTimeout(10_000);
  let lost = 0;
  await page.route('**/api/demo', (route) => (lost++ < 1 ? route.fulfill({ status: 502, body: 'Bad gateway' }) : route.continue()));
  await page.goto(url);
  await page.getByText('Trying again').waitFor();
  assert.equal(await button(page, 'Open chat').isDisabled(), true);
  await page.getByText('The server is up').waitFor();
  await button(page, 'Open chat').click();
  await page.getByText('Reply STOP').waitFor();
  await page.context().close();
});

test('on an empty desk "New chat" stays open and offers both sides of the chat', async () => {
  const empty = await rig({ config: { opsPassword: DEFAULT_OPS_PASSWORD } });
  empty.ctx.config.ownTmsKey = empty.key;
  const page = await visit('/', COMPUTER);
  await page.goto((await empty.app.listen({ port: 0, host: '127.0.0.1' })) + '/console');
  await button(page, 'Open desk').click();
  await button(page, 'Yes, open').click();
  await button(page, 'New chat').click();
  await button(page, 'Create').click();
  await page.getByText('Customer messaged').waitFor();
  await page.waitForTimeout(700);
  await page.getByRole('link', { name: 'Play customer' }).waitFor();
  await page.close();
  await empty.close();
});
