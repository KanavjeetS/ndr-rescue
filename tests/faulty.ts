// For the tests of the write path: the usual rig, and a TMS that loses answers, refuses, or never answers.
import { retryUnknownWrites } from '../server/src/scheduler.ts';
import { RateBudgetError } from '../server/src/tms/rateLimiter.ts';
import { rig } from './helpers.ts';

export type Fault = (req: { method: string; url: string }, real: () => Promise<Response>) => Promise<Response>;
export const answer = (status: number, code = 'X', headers = {}) => new Response(JSON.stringify({ error: { code } }), { status, headers });
/** The TMS did the work, and we do not get to hear it. */
export const lose = async (real: () => Promise<Response>) => {
  await (await real()).text();
  return answer(500, 'INTERNAL');
};
/** The write lands, and from then on nobody tells us: neither the answer to it nor the read-back gets through. */
export const landsUnheard = (): Fault => {
  let sent = false;
  return async (req, real) => {
    sent ||= req.method === 'POST';
    return req.method === 'POST' ? lose(real) : sent ? answer(500) : real();
  };
};
export const never = () => new Promise<Response>(() => {});

export async function faulty(opts: Parameters<typeof rig>[0] = {}) {
  const net = { fault: null as Fault | null, reads: 0 };
  const fetchImpl = ((url: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    if (method === 'GET' && url.includes('/v1/shipments/')) net.reads++;
    const real = () => fetch(url, init);
    return net.fault ? net.fault({ method, url }, real) : real();
  }) as typeof fetch;
  const r = await rig({ ...opts, fetchImpl });
  const rows = () =>
    r.ctx.db.all<{ action: string; status: string; attempts: number; idem_key: string; last_error: string | null }>(
      'SELECT * FROM outbox ORDER BY id',
    );
  const events = (id: string, type: string) =>
    r.ctx.db
      .all<{ data: string }>('SELECT data FROM events WHERE conversation_id = ? AND type = ? ORDER BY id', id, type)
      .map((e) => JSON.parse(e.data));
  const lastOf = (id: string) =>
    r.ctx.db.get<{ text: string }>("SELECT text FROM messages WHERE conversation_id = ? AND sender = 'agent' ORDER BY id DESC LIMIT 1", id)!.text;
  /** A chat that has read back "tomorrow evening" and waits for the yes. */
  const asked = async (says = 'tomorrow evening', ndr = {}) => {
    const awb = await r.newNdr(ndr);
    const { id } = await r.start(awb);
    await r.say(id, says);
    return { awb, id };
  };
  const retry = (minutes = 1) => {
    r.clock.t += minutes * 60_000;
    return retryUnknownWrites(r.ctx);
  };
  /** Somebody at the desk works in the TMS itself. */
  const inTms = async (awb: string, action: string, body: object) =>
    (
      await fetch(`${r.fake.url}/v1/shipments/${awb}/${action}`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + r.key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).text();
  const fatima = async (method: 'GET' | 'POST', path: string, body?: object) => {
    const token = (await r.call('POST', '/api/ops/login', { name: 'fatima', password: r.ctx.config.opsPassword })).json.token;
    return (await r.call(method, '/api/ops/conversations' + path, body, token)).json;
  };
  const press = (id: string, button: string, body: object = {}) => fatima('POST', `/${id}/${button}`, body);
  /** The screen tells how many bookings the person has seen (`bookings`). A test about that warning sends its own number. */
  const desk = (id: string, body: object) => press(id, 'actions', { bookings: 9, ...body });
  /** Does the desk see that this chat needs somebody? */
  const onDesk = async (id: string, source = 'eval') =>
    (await fatima('GET', `?needs_ops=1&source=${source}`)).conversations.some((c: { id: string }) => c.id === id);
  /** Our calls of this minute are used up for the next `n` calls. */
  const noTurn = (n = 1) => {
    const real = r.ctx.limiter.acquire;
    r.ctx.limiter.acquire = async (...a) => {
      if (n-- > 0) throw new RateBudgetError();
      return real.apply(r.ctx.limiter, a);
    };
  };
  const book = (date: string, slot: string) => ({ action: 'reattempt', date, slot });
  return { ...r, net, rows, events, lastOf, asked, retry, inTms, press, fatima, desk, onDesk, book, noTurn };
}
