// The ops console API: live list, conversation view, human takeover, manual actions, metrics, brand settings.
// Customer PII is masked in every response unless the ops user asks to reveal it, and each reveal is logged.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { withLock, type Ctx } from '../app.ts';
import type { Slot } from '../types.ts';
import { sameText, signToken, verifyToken } from '../crypto.ts';
import type { Conversation } from '../types.ts';
import { DEFAULT_OPS_PASSWORD } from '../config.ts';
import { checkDate } from '../nlu/dates.ts';
import { PROMISE } from '../nlu/rules.ts';
import { resumeAfterDesk } from '../agent/contact.ts';
import { forTheCourier } from '../agent/courier.ts';
import { finalize } from '../agent/outcome.ts';
import { turnFor } from '../agent/turn.ts';
import { addEvent, addMessage, DEFAULT_BRAND, getBrandConfig, getConversation, getShipment, isOptedOut, recordOptOut, saveConversation, setBrandConfig, setOwner } from '../agent/store.ts';
import { writeOutcome, type WritePayload } from '../writeback/outbox.ts';
import { computeMetrics } from '../metrics.ts';
import { bookingsOf, listChats, shipmentView, writeOpen } from '../desk.ts';
import { sse } from './chat.ts';
import { caller, throttle } from './throttle.ts';

function authed(ctx: Ctx, req: FastifyRequest): string | null {
  const header = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const token = header || (query(req).token ?? '');
  const payload = token ? verifyToken(token, ctx.config.appSecret) : null;
  if (!payload) return null;
  const [user, expires] = payload.split('|');
  return Number(expires) > Date.now() ? user : null;
}

type OpsHandler<T> = (req: FastifyRequest, reply: FastifyReply, user: string) => T;
type ChangeHandler = (conv: Conversation, req: FastifyRequest, reply: FastifyReply, user: string) => unknown;

/** Why the desk closes a chat without an outcome. Codes, because the timeline holds no free text. */
const CLOSE_NOTES = ['could_not_reach', 'settled_elsewhere', 'nothing_to_do'];

/**
 * Promises of money in the words of a person at the desk. PROMISE knows how customers ask for money ("discount?"); "your
 * money will be returned" is a sentence that only we would write. Text is in NFC, which keeps the dot of फ़ (\u093C) apart.
 */
const DESK_PROMISE = new RegExp([
  'pais[ea] (wapis|vapas|lauta|return)', // Hinglish
  '(पैसे|पैसा|रकम|राशि) (आपको )?(वापस|वापिस|लौटा)', 'र[िी]फ\u093C?(ं|न्|ण्)ड', 'धन ?वापसी', 'कैश ?बैक', 'कूपन', 'वाउचर', 'मुआवज', 'नि[ः:]?शुल्क', // Hindi
  'பண(ம்|த்தை|த்தைத்) (உங்களுக்கு )?திரு(ப்பி|ம்ப)', 'ர[ிீ]ஃ?பண்ட்', 'கேஷ் ?பேக்', 'கூப்பன்', 'சலுகை', 'இழப்பீடு', // Tamil
].join('|'), 'i');

/** Query values as plain strings. "?q=a&q=b" arrives as a list, and a list crashes the database call. */
const query = (req: FastifyRequest): Record<string, string> =>
  Object.fromEntries(Object.entries((req.query ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(Array.isArray(v) ? v[0] : v)]));

export function opsGuards(ctx: Ctx) {
  /** Wraps a handler so it runs only for a logged-in ops user. */
  const guard = <T>(fn: OpsHandler<T>) => (req: FastifyRequest, reply: FastifyReply) => {
    const user = authed(ctx, req);
    if (!user) return reply.code(401).send({ error: 'login required' });
    return fn(req, reply, user);
  };
  /** A change to one conversation. */
  const change = (fn: ChangeHandler, takesOver = false) =>
    guard((req, reply, user) => {
      const conv = getConversation(ctx, (req.params as { id: string }).id);
      if (!conv) return reply.code(404).send({ error: 'not found' });
      // The landing page publishes the default password. Whoever uses it may watch the organisers' test chats, not touch them.
      if (conv.source === 'eval' && ctx.config.opsPassword === DEFAULT_OPS_PASSWORD) {
        return reply.code(409).send({ error: 'test chats of the evaluation cannot be changed with the published password' });
      }
      // One person at a time. Whoever wants a chat that somebody else has must take it over, knowing whose it is.
      const knowingly = takesOver && (req.body as { take?: unknown } | null)?.take === true;
      if (conv.human && conv.owner && conv.owner !== user && !knowingly) {
        return reply.code(409).send({ error: 'taken_by_other', owner: conv.owner });
      }
      return fn(conv, req, reply, user);
    });
  /** The same, after a customer message that is being handled, so neither overwrites the other. */
  const locked = (fn: ChangeHandler) =>
    guard((req, reply, user) => withLock(ctx, 'conv:' + (req.params as { id: string }).id, async () => change(fn)(req, reply)));
  return { guard, change, locked };
}

export function registerOpsRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { guard, change, locked } = opsGuards(ctx);

  // Ten wrong passwords in a minute lock that caller out for the rest of it.
  const wrongLogins = throttle(ctx, 10);
  app.post('/api/ops/login', async (req, reply) => {
    const who = caller(ctx, req);
    if (!wrongLogins.allowed(who)) return reply.code(429).header('Retry-After', '60').send({ error: 'too many attempts, wait a minute' });
    const b = (req.body ?? {}) as { name?: string; password?: string };
    if (!sameText(String(b.password ?? ''), ctx.config.opsPassword)) {
      wrongLogins.hit(who);
      return reply.code(401).send({ error: 'wrong password' });
    }
    const user = String(b.name ?? 'ops').replace(/[^\w .-]/g, '').slice(0, 30) || 'ops';
    return { token: signToken(`${user}|${Date.now() + 12 * 3600_000}`, ctx.config.appSecret), user };
  });

  // ---- live list -------------------------------------------------------------------------------
  app.get('/api/ops/conversations', guard((req, _reply, user) => ({ me: user, ...listChats(ctx, query(req)) })));

  app.get('/api/ops/facets', guard(() => ({
    brands: ctx.db.all<{ v: string }>('SELECT DISTINCT brand AS v FROM shipments ORDER BY 1').map((r) => r.v),
    cities: ctx.db.all<{ v: string }>('SELECT DISTINCT city AS v FROM shipments ORDER BY 1').map((r) => r.v),
    reasons: ctx.db.all<{ v: string }>('SELECT DISTINCT reason_code AS v FROM shipments ORDER BY 1').map((r) => r.v),
  })));

  // ---- one shipment: chat, timeline, writes, proof ----------------------------------------------------
  app.get('/api/ops/conversations/:id', guard((req, reply, user) => {
    const conv = getConversation(ctx, (req.params as { id: string }).id);
    if (!conv) return reply.code(404).send({ error: 'not found' });
    const reveal = query(req).reveal === '1';
    if (reveal) addEvent(ctx, conv, 'pii_revealed', { by: user });
    return { me: user, ...shipmentView(ctx, conv, reveal) };
  }));

  // ---- human takeover --------------------------------------------------------------------------------
  const takeOver = (conv: Conversation, user: string) => {
    if (conv.human && conv.owner === user) return;
    const from = conv.human ? conv.owner : null;
    setOwner(ctx, conv, user);
    // Whoever writes into a closed chat opens it again. Otherwise the customer's reply would reach nobody.
    if (conv.state === 'CLOSED') {
      conv.state = 'WITH_OPS';
      ctx.db.run("UPDATE conversations SET state = 'WITH_OPS' WHERE id = ? AND state = 'CLOSED'", conv.id);
    }
    addEvent(ctx, conv, 'human_takeover', { by: user, ...(from ? { from } : {}) });
  };

  app.post('/api/ops/conversations/:id/takeover', change((conv, _req, _reply, user) => {
    // Not locked: it must take effect at once, even while the agent is waiting for the TMS.
    takeOver(conv, user);
    return { ok: true };
  }, true));

  app.post('/api/ops/conversations/:id/handback', locked((conv, _req, reply, user) => {
    if (!conv.human) return reply.code(409).send({ error: 'the agent has this chat already' });
    setOwner(ctx, conv, null);
    conv.flag = '';
    addEvent(ctx, conv, 'handed_back_to_agent', { by: user });
    resumeAfterDesk(ctx, conv);
    saveConversation(ctx, conv);
    return { ok: true };
  }));

  // Nobody can be reached, or it was settled by phone: the chat leaves the queue. Nothing is written to the TMS.
  app.post('/api/ops/conversations/:id/close', locked((conv, req, reply, user) => {
    const note = String((req.body as { note?: unknown } | null)?.note ?? '');
    if (!CLOSE_NOTES.includes(note)) return reply.code(400).send({ error: 'note must be one of ' + CLOSE_NOTES.join(', ') });
    if (conv.state === 'OPTED_OUT' || conv.state === 'CLOSED') return reply.code(409).send({ error: 'this chat is closed already' });
    // A write that may still land needs somebody who watches it.
    if (writeOpen(ctx, conv)) return reply.code(409).send({ error: 'write_unanswered' });
    // An outcome that is saved stays saved. Without one, whatever we read back is void: a late "yes" must not book it.
    if (conv.state !== 'RESOLVED') conv.state = 'CLOSED';
    conv.pending = null;
    conv.flag = '';
    setOwner(ctx, conv, null);
    addEvent(ctx, conv, 'closed_by_desk', { by: user, note });
    saveConversation(ctx, conv);
    return { ok: true };
  }));

  app.post('/api/ops/conversations/:id/messages', locked((conv, req, reply, user) => {
    const s = getShipment(ctx, conv.shipment_id)!;
    const b = (req.body ?? {}) as { text?: unknown; anyway?: unknown };
    const text = String(b.text ?? '').trim().slice(0, 1000);
    if (!text) return reply.code(400).send({ error: 'text is required' });
    // The opt-out binds people too, not only the agent.
    if (conv.state === 'OPTED_OUT' || isOptedOut(ctx, s, conv.source)) return reply.code(409).send({ error: 'customer has opted out and cannot be messaged' });
    // Nor may a person promise money lightly. They may know better than a word list, so they can insist, under their name.
    const said = text.normalize('NFC');
    const promise = PROMISE.test(said) || DESK_PROMISE.test(said);
    if (promise && b.anyway !== true) return reply.code(409).send({ error: 'looks_like_a_promise' });
    takeOver(conv, user);
    addMessage(ctx, conv, 'ops', text, null, user);
    if (promise) addEvent(ctx, conv, 'promise_sent_by_desk', { by: user });
    conv.flag = '';
    saveConversation(ctx, conv);
    return { ok: true };
  }));

  // A manual outcome from the desk. It goes through the same outbox, so it is idempotent too.
  app.post('/api/ops/conversations/:id/actions', locked(async (conv, req, reply, user) => {
    const s = getShipment(ctx, conv.shipment_id)!;
    const b = (req.body ?? {}) as Record<string, string>;
    const bookings = bookingsOf(ctx, s);
    const secondRun = b.action === 'reattempt' && bookings.length > 0 && !bookings.some((x) => x.newest && x.date === b.date && x.slot === b.slot);
    let payload: WritePayload;
    if (b.action === 'reattempt') {
      const problem = /^\d{4}-\d{2}-\d{2}$/.test(b.date ?? '') ? checkDate(b.date, b.slot as Slot, ctx.now()) : 'past';
      if (problem || !['morning', 'afternoon', 'evening'].includes(b.slot)) return reply.code(400).send({ error: `date or slot not bookable (${problem ?? 'slot'})` });
      // The desk confirmed this booking knowing of so many others. If the agent has booked one since, they must see it first.
      if (secondRun && b.bookings !== undefined && Number(b.bookings) < bookings.length) return reply.code(409).send({ error: 'already_booked' });
      payload = { action: 'reattempt', date: b.date, slot: b.slot as Slot, ...forTheCourier(ctx, conv, b.slot as Slot) };
    } else if (b.action === 'address') {
      if (!b.line1 || !/^[1-9]\d{5}$/.test(b.pincode ?? '')) return reply.code(400).send({ error: 'line1 and a 6-digit pincode are required' });
      payload = { action: 'address', line1: b.line1, landmark: b.landmark ?? '', city: s.city, pincode: b.pincode };
    } else if (b.action === 'prepaid') payload = { action: 'prepaid' };
    else if (b.action === 'rto') payload = { action: 'rto', reason: 'confirmed_by_ops' };
    else if (b.action === 'opt_out') payload = { action: 'opt_out' };
    else return reply.code(400).send({ error: 'unknown action' });

    addEvent(ctx, conv, 'ops_action', { by: user, action: payload.action, ...(secondRun ? { bookings_before: bookings.length } : {}) });
    if (payload.action === 'opt_out') {
      // As when the customer writes STOP: silent from this moment, whatever the TMS answers. The retry job gets it there.
      recordOptOut(ctx, s, conv.source);
      conv.state = 'OPTED_OUT';
      conv.pending = null;
      conv.flag = '';
      addEvent(ctx, conv, 'opted_out', { by: user });
      saveConversation(ctx, conv);
      return reply.send(await writeOutcome(ctx, conv, s, payload, 'ops:' + user));
    }
    const saved = ctx.db.all<{ id: number }>("SELECT id FROM outbox WHERE shipment_id = ? AND status = 'applied'", s.id).map((w) => w.id);
    const r = await writeOutcome(ctx, conv, s, payload, 'ops:' + user);
    if (r.status === 'opted_out') return reply.code(409).send({ error: 'customer has opted out' });
    // The outbox found it saved already and sent nothing. The customer was told then, so they are not told again.
    if (conv.state === 'RESOLVED' && saved.includes(r.outboxId)) return { ...r, already: true };
    if (r.status === 'applied') {
      finalize(turnFor(ctx, conv), payload); // also tells the customer, in their language
      saveConversation(ctx, conv);
    }
    return reply.code(r.status === 'applied' ? 200 : 502).send(r);
  }));

  // ---- metrics, brand settings -------------------------------------------------------------
  app.get('/api/ops/metrics', guard((req) => computeMetrics(ctx, query(req))));

  app.get('/api/ops/brands', guard(() => {
    const brands = ctx.db.all<{ v: string }>('SELECT DISTINCT brand AS v FROM shipments ORDER BY 1').map((r) => r.v);
    return { defaults: DEFAULT_BRAND, brands: brands.map((b) => ({ brand: b, config: getBrandConfig(ctx, b) })) };
  }));

  app.put('/api/ops/brands/:brand', guard((req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    if (b.tone === 'friendly' || b.tone === 'formal') clean.tone = b.tone;
    if (Array.isArray(b.allowed_actions)) clean.allowed_actions = b.allowed_actions.filter((a) => ['reattempt', 'address', 'prepaid', 'rto'].includes(String(a)));
    if (Array.isArray(b.languages)) {
      const langs = b.languages.filter((l) => ['en', 'hinglish', 'hi', 'ta'].includes(String(l)));
      if (langs.length) clean.languages = langs;
    }
    if (typeof b.hinglish_openers === 'boolean') clean.hinglish_openers = b.hinglish_openers;
    // This one is shown to customers word for word, so it can only be an email address or a phone number.
    const contact = typeof b.support_contact === 'string' ? b.support_contact.trim() : '';
    if (contact && !/^([\w.+-]{1,40}@[\w-]+(\.[\w-]+)+|\+?\d[\d\s-]{6,16})$/.test(contact)) return reply.code(400).send({ error: 'the support contact must be an email address or a phone number' });
    if (contact) clean.support_contact = contact.slice(0, 80);
    return setBrandConfig(ctx, (req.params as { brand: string }).brand, clean);
  }));

  app.get('/api/ops/stream', (req, reply) => {
    if (!authed(ctx, req)) return reply.code(401).send({ error: 'login required' });
    sse(ctx, req, reply, () => true);
  });
}
