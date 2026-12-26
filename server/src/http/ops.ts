// The ops console API: live list, conversation view, human takeover, manual actions, metrics, brand settings.
// Customer PII is masked in every response unless the ops user asks to reveal it, and each reveal is logged.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { withDeadline, withLock, type Ctx } from '../app.ts';
import type { Slot } from '../types.ts';
import { sameText, signToken, verifyToken } from '../crypto.ts';
import type { Conversation } from '../types.ts';
import { DEFAULT_OPS_PASSWORD } from '../config.ts';
import { checkDate } from '../nlu/dates.ts';
import { resumeAfterDesk } from '../agent/contact.ts';
import { newCity } from '../agent/addressStep.ts';
import { forTheCourier } from '../agent/courier.ts';
import { finalize } from '../agent/outcome.ts';
import { turnFor } from '../agent/turn.ts';
import {
  addEvent,
  addMessage,
  brandChanges,
  DEFAULT_BRAND,
  getBrandConfig,
  getConversation,
  getShipment,
  isOptedOut,
  recordOptOut,
  saveConversation,
  setBrandConfig,
  setOwner,
} from '../agent/store.ts';
import { lookForDesk, shipmentShows, writeOutcome, type WritePayload } from '../writeback/outbox.ts';
import { computeMetrics } from '../metrics.ts';
import { listChats, shipmentView, writeOpen } from '../desk.ts';
import { bookingsOf, unknownToUs } from '../writeback/plans.ts';
import { soundsLikePromise } from '../deskPromise.ts';
import { sse } from './chat.ts';
import { stoppedInTms, stopTheOthers } from '../agent/stop.ts';
import { caller, throttle } from './throttle.ts';

/** Logins are signed with the password too: with a new one, every login made under the old one is over. */
const loginSecret = (ctx: Ctx) => [ctx.config.appSecret, ctx.config.opsPassword, ctx.config.opsLeadPassword].join('|');
const openDesk = (ctx: Ctx) => ctx.config.opsPassword === DEFAULT_OPS_PASSWORD;

/** The browser keeps the login in a cookie that no script on the page can read, and sends it to the desk's addresses only. */
const COOKIE = 'desk_login';
const loginCookie = (ctx: Ctx, req: FastifyRequest, token: string, seconds: number) =>
  `${COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${seconds}${ctx.config.onRailway || req.protocol === 'https' ? '; Secure' : ''}`;

/** Scripts and tests send the login in a header. A cookie comes by itself, also with a request that another site has started, so
 *  beside SameSite the browser must not say that this one came from elsewhere. */
function loginOf(req: FastifyRequest): string {
  const header = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (header) return header;
  const from = req.headers['sec-fetch-site'];
  if (from && from !== 'same-origin' && from !== 'none') return '';
  return new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie ?? '')?.[1] ?? '';
}

type User = { name: string; lead: boolean };
function authed(ctx: Ctx, req: FastifyRequest): User | null {
  const token = loginOf(req);
  const payload = token ? verifyToken(token, loginSecret(ctx)) : null;
  if (!payload) return null;
  const [name, expires, role] = payload.split('|');
  return Number(expires) > Date.now() ? { name, lead: role === 'lead' } : null;
}

type OpsHandler<T> = (req: FastifyRequest, reply: FastifyReply, user: string) => T;
type ChangeHandler = (conv: Conversation, req: FastifyRequest, reply: FastifyReply, user: string) => unknown;

/** Why the desk closes a chat without an outcome. Codes, because the timeline holds no free text. */
const CLOSE_NOTES = ['could_not_reach', 'settled_elsewhere', 'nothing_to_do'];

/** How long a login lasts. */
const LOGIN_MS = 12 * 3600_000;
/** Not settled by words: the courier has to be called, or the right address recorded. A message to the customer does not clear these. */
const NOT_BY_WORDS = ['tms_differs', 'pincode_region'];
/** What a person still has to do, and the agent cannot. Writing to the customer or recording an outcome clears the first three. After a
 *  STOP nobody may write: a person phones about the wish and says that it is done (/close). A hand-back would leave it to nobody. */
const OPEN_REQUEST = ['wrote_again', 'complaint', 'note', 'wish_after_stop', 'stopped_elsewhere', ...NOT_BY_WORDS];

/** Query values as plain strings. "?q=a&q=b" arrives as a list, and a list crashes the database call. */
const strings = (values: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries((values ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(Array.isArray(v) ? v[0] : v)]));
const query = (req: FastifyRequest) => strings(req.query);

/** They asked for a person, and nobody from the desk has written since: handing it back would leave them with the agent they turned down. */
const askedForPerson = (ctx: Ctx, conv: Conversation): boolean =>
  conv.state === 'WITH_OPS' &&
  Boolean(
    ctx.db.get(
      `SELECT 1 AS x FROM events e WHERE e.conversation_id = ? AND e.type = 'handoff_to_ops' AND json_extract(e.data, '$.reason') = 'customer_asked'
         AND NOT EXISTS (SELECT 1 FROM events l WHERE l.conversation_id = e.conversation_id AND l.id > e.id AND l.type IN ('ops_message', 'handoff_to_ops', 'handed_back_to_agent'))`,
      conv.id,
    ),
  );

export function opsGuards(ctx: Ctx) {
  // While the desk is open to everybody, a script could close or take over every chat there is. No person makes so many changes.
  const changes = throttle(ctx, 30);
  const tooMany = (req: FastifyRequest, reply: FastifyReply) => {
    if (!openDesk(ctx)) return false;
    const who = caller(ctx, req);
    if (!changes.allowed(who)) return reply.code(429).header('Retry-After', '60').send({ error: 'too_many_changes' });
    changes.hit(who);
    return false;
  };
  /** Wraps a handler so it runs only for a logged-in ops user. */
  const guard =
    <T>(fn: OpsHandler<T>) =>
    (req: FastifyRequest, reply: FastifyReply) => {
      const user = authed(ctx, req);
      if (!user) return reply.code(401).send({ error: 'login required' });
      return fn(req, reply, user.name);
    };
  /** The same for what decides how the agent treats every customer of a brand. */
  const leads =
    <T>(fn: OpsHandler<T>) =>
    (req: FastifyRequest, reply: FastifyReply) => {
      const user = authed(ctx, req);
      if (user && !user.lead) return reply.code(403).send({ error: 'only a lead can change this' });
      const no = user && tooMany(req, reply);
      if (no) return no;
      return guard(fn)(req, reply);
    };
  /** A change to one conversation. */
  const change = (fn: ChangeHandler, takesOver = false) =>
    guard((req, reply, user) => {
      const conv = getConversation(ctx, (req.params as { id: string }).id);
      if (!conv) return reply.code(404).send({ error: 'not found' });
      // While the desk is open to everybody, visitors may watch the organisers' test chats, not touch them.
      if (conv.source === 'eval' && openDesk(ctx)) {
        return reply.code(409).send({ error: 'test chats of the evaluation cannot be changed while the desk is open to everybody' });
      }
      // One person at a time. Whoever wants a chat that somebody else has must take it over, knowing whose it is.
      const knowingly = takesOver && (req.body as { take?: unknown } | null)?.take === true;
      if (conv.human && conv.owner && conv.owner !== user && !knowingly) {
        return reply.code(409).send({ error: 'taken_by_other', owner: conv.owner });
      }
      return tooMany(req, reply) || fn(conv, req, reply, user);
    });
  /** The same, after a customer message that is being handled, so neither overwrites the other. */
  const locked = (fn: ChangeHandler) =>
    guard((req, reply) => withLock(ctx, 'conv:' + (req.params as { id: string }).id, async () => change(fn)(req, reply)));
  return { guard, leads, change, locked, tooMany };
}

/** How long a change of a brand by a guest of the open desk lasts. */
const GUEST_CHANGE_MS = 60 * 60_000;

export function registerOpsRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { guard, leads, change, locked, tooMany } = opsGuards(ctx);

  // Ten wrong passwords in a minute lock that caller out for the rest of it.
  const wrongLogins = throttle(ctx, 10);
  app.post('/api/ops/login', async (req, reply) => {
    const who = caller(ctx, req);
    if (!wrongLogins.allowed(who)) return reply.code(429).header('Retry-After', '60').send({ error: 'too many attempts, wait a minute' });
    const b = Object.fromEntries(Object.entries(req.body ?? {}).filter(([, v]) => typeof v === 'string')) as { name?: string; password?: string };
    const asGuest = openDesk(ctx) && !b.password;
    const password = String(b.password ?? '');
    const asLead = Boolean(ctx.config.opsLeadPassword) && sameText(password, ctx.config.opsLeadPassword);
    if (!asGuest && !asLead && !sameText(password, ctx.config.opsPassword)) {
      wrongLogins.hit(who);
      return reply.code(401).send({ error: 'wrong password' });
    }
    const user =
      String(b.name ?? 'ops')
        .replace(/[^\w .-]/g, '')
        .slice(0, 30) || 'ops';
    const until = Date.now() + LOGIN_MS;
    // Without a password for leads there is only one kind of person at the desk.
    const lead = asLead || !ctx.config.opsLeadPassword;
    const token = signToken([user, until, ...(lead ? ['lead'] : [])].join('|'), loginSecret(ctx));
    reply.header('set-cookie', loginCookie(ctx, req, token, LOGIN_MS / 1000));
    return { token, user, until };
  });
  app.post('/api/ops/logout', async (req, reply) => {
    reply.header('set-cookie', loginCookie(ctx, req, '', 0));
    return { ok: true };
  });

  // ---- live list -------------------------------------------------------------------------------
  app.get(
    '/api/ops/conversations',
    guard((req, _reply, user) => ({ me: user, ...listChats(ctx, query(req), '', user) })),
  );

  // The same list for what the desk types into the search field. That may be a customer's phone number, and an address ends up
  // in the browser's history and in the access logs of whoever stands in front of us. A body does not.
  app.post(
    '/api/ops/conversations/search',
    guard((req, _reply, user) => {
      const { find = '', ...filter } = strings(req.body);
      return { me: user, ...listChats(ctx, filter, find.trim().slice(0, 40), user) };
    }),
  );

  app.get(
    '/api/ops/facets',
    guard(() => ({
      brands: ctx.db.all<{ v: string }>('SELECT DISTINCT brand AS v FROM shipments ORDER BY 1').map((r) => r.v),
      cities: ctx.db.all<{ v: string }>('SELECT DISTINCT city AS v FROM shipments ORDER BY 1').map((r) => r.v),
      reasons: ctx.db.all<{ v: string }>('SELECT DISTINCT reason_code AS v FROM shipments ORDER BY 1').map((r) => r.v),
    })),
  );

  // ---- one shipment: chat, timeline, writes, proof ----------------------------------------------------
  app.get(
    '/api/ops/conversations/:id',
    guard((req, reply, user) => {
      const conv = getConversation(ctx, (req.params as { id: string }).id);
      if (!conv) return reply.code(404).send({ error: 'not found' });
      // '1': somebody asks for the details. 'still': their screen has them open and refreshes, which is no second look. The word of
      // the screen is not enough for that: without a look by the same person since they can have signed in, it counts as one.
      const { reveal } = query(req);
      const open =
        reveal === 'still' &&
        ctx.db.get(
          "SELECT 1 AS x FROM events WHERE conversation_id = ? AND type = 'pii_revealed' AND json_extract(data, '$.by') = ? AND created_at > ?",
          conv.id,
          user,
          new Date(ctx.now().getTime() - LOGIN_MS).toISOString(),
        );
      const no = reveal && !open && tooMany(req, reply);
      if (no) return no;
      if (reveal && !open) addEvent(ctx, conv, 'pii_revealed', { by: user });
      return { me: user, ...shipmentView(ctx, conv, Boolean(reveal)) };
    }),
  );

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

  app.post(
    '/api/ops/conversations/:id/takeover',
    change((conv, _req, _reply, user) => {
      // Not locked: it must take effect at once, even while the agent is waiting for the TMS.
      takeOver(conv, user);
      return { ok: true };
    }, true),
  );

  app.post(
    '/api/ops/conversations/:id/handback',
    locked((conv, req, reply, user) => {
      if (!conv.human) return reply.code(409).send({ error: 'the agent has this chat already' });
      // Written since the takeover and not answered. The agent does not read it again: it would ask for what they have just said.
      const unread =
        ctx.db.get<{ sender: string }>('SELECT sender FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1', conv.id)?.sender ===
        'customer';
      // Nor does it take up any of the others. Whoever hands it back all the same leaves it on the desk's list.
      const waits = unread || OPEN_REQUEST.includes(conv.flag) || askedForPerson(ctx, conv);
      if (waits && (req.body as { anyway?: unknown } | null)?.anyway !== true) return reply.code(409).send({ error: 'customer_waits' });
      setOwner(ctx, conv, null);
      if (!waits) conv.flag = '';
      else conv.flag ||= 'wrote_again';
      addEvent(ctx, conv, 'handed_back_to_agent', { by: user });
      resumeAfterDesk(ctx, conv);
      saveConversation(ctx, conv);
      return { ok: true };
    }),
  );

  // Nobody can be reached, or it was settled by phone: the chat leaves the queue. Nothing is written to the TMS.
  app.post(
    '/api/ops/conversations/:id/close',
    locked((conv, req, reply, user) => {
      const note = String((req.body as { note?: unknown } | null)?.note ?? '');
      if (!CLOSE_NOTES.includes(note)) return reply.code(400).send({ error: 'note must be one of ' + CLOSE_NOTES.join(', ') });
      // After a STOP there is only one thing to close: the wish that a person was to phone about.
      if (conv.state === 'CLOSED' || (conv.state === 'OPTED_OUT' && !conv.flag))
        return reply.code(409).send({ error: 'this chat is closed already' });
      // A write that may still land needs somebody who watches it.
      if (writeOpen(ctx, conv)) return reply.code(409).send({ error: 'write_unanswered' });
      // An outcome that is saved stays saved. Without one, whatever we read back is void: a late "yes" must not book it.
      if (conv.state !== 'RESOLVED' && conv.state !== 'OPTED_OUT') conv.state = 'CLOSED';
      conv.pending = null;
      conv.flag = '';
      setOwner(ctx, conv, null);
      addEvent(ctx, conv, 'closed_by_desk', { by: user, note });
      saveConversation(ctx, conv);
      return { ok: true };
    }),
  );

  app.post(
    '/api/ops/conversations/:id/messages',
    locked((conv, req, reply, user) => {
      const s = getShipment(ctx, conv.shipment_id)!;
      const b = (req.body ?? {}) as { text?: unknown; anyway?: unknown };
      const text = String(b.text ?? '')
        .trim()
        .slice(0, 1000);
      if (!text) return reply.code(400).send({ error: 'text is required' });
      // The opt-out binds people too, not only the agent.
      if (conv.state === 'OPTED_OUT' || isOptedOut(ctx, s, conv.source))
        return reply.code(409).send({ error: 'customer has opted out and cannot be messaged' });
      // Nor may a person promise money lightly. They may know better than a word list, so they can insist, under their name.
      const promise = soundsLikePromise(text);
      if (promise && b.anyway !== true) return reply.code(409).send({ error: 'looks_like_a_promise' });
      takeOver(conv, user);
      addMessage(ctx, conv, 'ops', text, null, user);
      if (promise) addEvent(ctx, conv, 'promise_sent_by_desk', { by: user });
      if (!NOT_BY_WORDS.includes(conv.flag)) conv.flag = '';
      saveConversation(ctx, conv);
      return { ok: true };
    }),
  );

  // Every write costs two calls of the 28 a minute that all customers share. On the open desk one guest may not use them up.
  const guestWrites = throttle(ctx, 6);

  // A manual outcome from the desk. It goes through the same outbox, so it is idempotent too.
  app.post(
    '/api/ops/conversations/:id/actions',
    locked(async (conv, req, reply, user) => {
      const s = getShipment(ctx, conv.shipment_id)!;
      const b = (req.body ?? {}) as Record<string, string>;
      const place = [b.line1, b.landmark, b.pincode].filter((x) => x !== undefined && x !== null);
      if (Object.values(b).some((x) => typeof x === 'object' && x !== null) || place.some((x) => typeof x !== 'string'))
        return reply.code(400).send({ error: 'every field must be plain text' });
      // The desk confirmed this booking knowing of so many others. If one has been added since, they must see it first.
      let secondRun = false,
        bookings = bookingsOf(ctx, s);
      const oneMore = () => {
        bookings = bookingsOf(ctx, s);
        secondRun = b.action === 'reattempt' && bookings.length > 0 && !bookings.some((x) => x.newest && x.date === b.date && x.slot === b.slot);
        return secondRun && !(Number(b.bookings) >= bookings.length);
      };
      let payload: WritePayload;
      if (b.action === 'reattempt') {
        const problem = /^\d{4}-\d{2}-\d{2}$/.test(b.date ?? '') ? checkDate(b.date, b.slot as Slot, ctx.now()) : 'past';
        if (problem || !['morning', 'afternoon', 'evening'].includes(b.slot))
          return reply.code(400).send({ error: `date or slot not bookable (${problem ?? 'slot'})` });
        if (oneMore()) return reply.code(409).send({ error: 'already_booked' });
        payload = { action: 'reattempt', date: b.date, slot: b.slot as Slot, ...forTheCourier(ctx, conv, b.slot as Slot) };
      } else if (b.action === 'address') {
        const [line1, landmark] = [b.line1, b.landmark].map((x) => (x ?? '').trim().replace(/\s+/g, ' '));
        if (line1.length > 200 || landmark.length > 200) return reply.code(400).send({ error: 'the address is too long' });
        if (!/[\p{L}\p{N}]/u.test(line1) || !/^[1-9]\d{5}$/.test(b.pincode ?? ''))
          return reply.code(400).send({ error: 'line1 and a 6-digit pincode are required' });
        // A slip in the pincode sends the parcel to another city. It may be right all the same, so the desk is asked once more.
        const pinCity = newCity(s, b.pincode)?.en;
        if (pinCity && b.sure !== 'yes') return reply.code(409).send({ error: 'other_city', city: pinCity });
        payload = { action: 'address', line1, landmark, city: pinCity ?? s.city, pincode: b.pincode };
      } else if (b.action === 'prepaid') payload = { action: 'prepaid' };
      else if (b.action === 'rto') payload = { action: 'rto', reason: 'confirmed_by_ops' };
      else if (b.action === 'opt_out') payload = { action: 'opt_out' };
      else return reply.code(400).send({ error: 'unknown action' });

      // One limit for the look, the write and the read-back together: with a TMS that hangs, nobody waits at a button for three of them.
      const tms = withDeadline(ctx, ctx.config.tmsDeadlineMs);
      // Counted apart: six bookings may not keep a STOP out, and a script may not silence every customer.
      const guest = `${payload.action === 'opt_out' ? 'stop' : 'write'} ${caller(ctx, req)}`;
      if (openDesk(ctx) && !guestWrites.allowed(guest)) return reply.code(429).header('Retry-After', '60').send({ error: 'too_many_writes' });
      guestWrites.hit(guest);
      if (payload.action !== 'opt_out') {
        // Room for the look and the write together, or neither. With the last call spent on the look, or none left for it, the booking
        // would go out without anybody knowing what the TMS holds: that is how two couriers come. The desk can press again in a minute.
        return ctx.limiter.holding(s.tenant_id, 2, 4000, async (hold): Promise<unknown> => {
          if (!hold) return reply.code(503).header('Retry-After', '60').send({ error: 'tms_busy' });
          return record({ ...tms, tmsFor: (id) => tms.tmsFor(id).holding(hold) });
        });
      }
      return record(tms);

      async function record(tms: Ctx) {
        // Somebody may have booked, returned or delivered it without us. The desk may still go on, but it has to know.
        const look: Awaited<ReturnType<typeof lookForDesk>> = payload.action === 'opt_out' ? {} : await lookForDesk(tms, s);
        const { plan, json } = look;
        if (look.reason === 'no_call_budget') return reply.code(503).header('Retry-After', '60').send({ error: 'tms_busy' });
        if (json?.opted_out === true) return stopped();
        if (payload.action !== 'opt_out' && !json) addEvent(ctx, conv, 'tms_look_skipped', { action: payload.action, reason: look.reason });
        // A run that is booked goes to the new address and needs no cash. A parcel that is returned or delivered is in the way of everything.
        const inTheWay = plan?.recorded !== 'reattempt' || payload.action === 'reattempt' || payload.action === 'rto';
        if (plan && inTheWay && !shipmentShows(json, payload) && b.despite !== plan.recorded && unknownToUs(ctx, s, plan)) {
          addEvent(ctx, conv, 'tms_write_blocked', { action: payload.action, reason: 'tms_holds_another_plan', by: user, ...plan });
          // A booking is in `bookingsOf` from now on, so the form shows it and the desk decides again. The end of a delivery is asked about.
          return reply
            .code(409)
            .send(plan.recorded === 'reattempt' ? { error: 'already_booked' } : { error: 'delivery_is_over', parcel: plan.recorded });
        }

        // The look took a moment, and a second chat about the same parcel may have booked in it.
        if (oneMore()) return reply.code(409).send({ error: 'already_booked' });

        addEvent(ctx, conv, 'ops_action', { by: user, action: payload.action, ...(secondRun ? { bookings_before: bookings.length } : {}) });
        if (payload.action === 'opt_out') {
          // As when the customer writes STOP: silent from this moment, whatever the TMS answers. The retry job gets it there.
          recordOptOut(ctx, s, conv.source);
          conv.state = 'OPTED_OUT';
          conv.pending = null;
          conv.flag = '';
          addEvent(ctx, conv, 'opted_out', { by: user });
          saveConversation(ctx, conv);
          stopTheOthers(ctx, conv, s);
          return reply.send(await writeOutcome(ctx, conv, s, payload, 'ops:' + user));
        }
        const saved = ctx.db.all<{ id: number }>("SELECT id FROM outbox WHERE shipment_id = ? AND status = 'applied'", s.id).map((w) => w.id);
        const r = await writeOutcome(tms, conv, s, payload, 'ops:' + user, look.json);
        if (r.error === 'OPTED_OUT') return stopped();
        if (r.status === 'opted_out') return reply.code(409).send({ error: 'customer has opted out' });
        // The outbox found it saved already and sent nothing. The customer was told then, so they are not told again.
        if (conv.state === 'RESOLVED' && saved.includes(r.outboxId)) return { ...r, already: true };
        if (r.status === 'applied') {
          if (conv.flag === 'wrote_again') conv.flag = ''; // this is the answer to what they asked for
          finalize(turnFor(ctx, conv), payload); // also tells the customer, in their language
          if (r.extraRuns) conv.flag = 'tms_differs'; // two couriers are on the way: somebody has to call one of them off
          saveConversation(ctx, conv);
        }
        return reply.code(r.status === 'applied' ? 200 : 502).send(r);
      }

      /** They told somebody else to stop, and only the TMS knew. From now on the desk cannot write to them either. */
      function stopped() {
        stoppedInTms(ctx, conv, s);
        conv.flag = '';
        saveConversation(ctx, conv);
        return reply.code(409).send({ error: 'customer has opted out' });
      }
    }),
  );

  // ---- metrics, brand settings -------------------------------------------------------------
  app.get(
    '/api/ops/metrics',
    guard((req) => computeMetrics(ctx, query(req))),
  );

  app.get(
    '/api/ops/brands',
    guard((req) => {
      const brands = ctx.db.all<{ v: string }>('SELECT DISTINCT brand AS v FROM shipments ORDER BY 1').map((r) => r.v);
      return {
        defaults: DEFAULT_BRAND,
        for_an_hour: openDesk(ctx),
        may_change: Boolean(authed(ctx, req)?.lead),
        brands: brands.map((b) => ({ brand: b, config: getBrandConfig(ctx, b), changes: brandChanges(ctx, b) })),
      };
    }),
  );

  app.put(
    '/api/ops/brands/:brand',
    leads((req, reply, user) => {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const clean: Record<string, unknown> = {};
      if (b.tone === 'friendly' || b.tone === 'formal') clean.tone = b.tone;
      if (Array.isArray(b.allowed_actions))
        clean.allowed_actions = b.allowed_actions.filter((a) => ['reattempt', 'address', 'prepaid', 'rto'].includes(String(a)));
      if (Array.isArray(b.languages)) {
        const langs = b.languages.filter((l) => ['en', 'hinglish', 'hi', 'ta'].includes(String(l)));
        if (langs.length) clean.languages = langs;
      }
      if (typeof b.hinglish_openers === 'boolean') clean.hinglish_openers = b.hinglish_openers;
      // This one is shown to customers word for word, so it can only be an email address or a phone number.
      const contact = typeof b.support_contact === 'string' ? b.support_contact.trim() : '';
      if (contact && !/^([\w.+-]{1,40}@[\w-]+(\.[\w-]+)+|\+?\d[\d\s-]{6,16})$/.test(contact))
        return reply.code(400).send({ error: 'the support contact must be an email address or a phone number' });
      const { brand } = req.params as { brand: string };
      // A real desk may prepare a brand before its first parcel. A guest may not fill the table with invented ones.
      if (openDesk(ctx) && !ctx.db.get('SELECT 1 AS x FROM shipments WHERE brand = ? LIMIT 1', brand))
        return reply.code(404).send({ error: 'no parcel of this brand' });
      // Customers write to this address. While anybody may come in, nobody may put their own there.
      if (contact && openDesk(ctx) && contact !== getBrandConfig(ctx, brand).support_contact)
        return reply.code(409).send({ error: 'The contact cannot be changed while the desk is open to everybody' });
      if (contact) clean.support_contact = contact.slice(0, 80);
      return { config: setBrandConfig(ctx, brand, clean, user, openDesk(ctx) ? GUEST_CHANGE_MS : undefined), changes: brandChanges(ctx, brand) };
    }),
  );

  app.get('/api/ops/stream', (req, reply) => {
    // Never with the login in the address: addresses end up in logs. The browser sends the cookie.
    if (!authed(ctx, req)) return reply.code(401).send({ error: 'login required' });
    return sse(ctx, req, reply, () => true);
  });
}
