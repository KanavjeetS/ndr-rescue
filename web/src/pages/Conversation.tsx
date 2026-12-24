// One shipment: the chat, what the desk can do, the proof behind the outcome, and the full timeline.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { ACTION, clock, day, LANGUAGE, REASON, rupees, statusOf } from '../labels.ts';
import { useLive } from '../live.ts';
import { follow, lastList } from '../nav.ts';
import { nth } from './Shipments.tsx';
import { describe } from './timeline.ts';

const CAN_WAIT = ['AWAITING_REPLY', 'COLLECTING', 'AWAITING_CONFIRM'];

export function Conversation({ id }: { id: string }) {
  const [data, setData] = useState<any>(null);
  /** The same conversation with the customer's details readable. Fetched once, on request, because each look is logged. */
  const [full, setFull] = useState<any>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.conversation(id).then((d) => { setData(d); setError(''); }).catch((e: Error) => setError(e.message));
  }, [id]);
  const connected = useLive(load);
  useEffect(() => {
    if (data) document.title = `${data.shipment.awb}, NDR desk`;
  }, [data?.shipment.awb]);

  /** Runs one desk action, shows what went wrong if anything did, and fetches the result. */
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action();
      setError('');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      api.conversation(id).then(setData).catch(() => undefined);
    }
  }

  if (!data) {
    return (
      <main className="case-empty">
        <p role="status">{error === 'not found' ? 'There is no such shipment here.' : error ? `The shipment could not be loaded: ${error}.` : 'Loading the shipment'}</p>
        <p><a href="/console" onClick={follow}>All shipments</a></p>
      </main>
    );
  }

  const c = data.conversation;
  const s = full?.shipment ?? data.shipment;
  const status = statusOf(c);
  const stopped = c.state === 'OPTED_OUT';
  const readable = new Map<number, string>((full?.messages ?? []).map((m: any) => [m.id, m.text]));

  return (
    <main className="case">
      <header className="case-head">
        <p><a href={lastList.url} onClick={follow}>All shipments</a></p>
        <h1>{s.awb} <b className={'tag ' + status.tone}>{status.text}</b></h1>
        <p>{s.brand}, {s.item_name}. {rupees(s.cod_amount)} to collect. {REASON[s.reason_code] ?? s.reason_code} on attempt {s.attempt_no}: "{s.courier_remark}"</p>
        <Steps data={data} />
        {!connected && <p className="note" role="status">Live updates stopped. Reconnecting.</p>}
        {error && <p className="error" role="alert">That did not work: {error}.</p>}
      </header>

      <section className="case-chat" aria-label="Chat">
        <div className="case-control">
          {c.human
            ? <><p><b>You have the chat.</b> The agent stays silent.</p><button type="button" onClick={() => void run(() => api.handback(id))}>Hand back to the agent</button></>
            : <><p><b>The agent has the chat.</b> It answers in {LANGUAGE[c.language]}.</p><button type="button" className="primary" disabled={stopped} onClick={() => void run(() => api.takeover(id))}>Take over</button></>}
        </div>
        {c.flag && <p className="case-flag" role="status">{c.flag === 'tms_differs' ? 'The TMS does not hold what we wrote. Compare it with the TMS screen, then record the right outcome.' : 'The customer wrote again after this was saved. Record a new outcome, or answer them.'}</p>}
        <Thread messages={data.messages.map((m: any) => ({ ...m, text: readable.get(m.id) ?? m.text }))} />
        <Reply stopped={stopped} human={Boolean(c.human)} send={(text) => run(() => api.opsMessage(id, text))} />
        {c.source === 'demo' && (
          <div className="case-demo">
            <p className="note">Test chat</p>
            <a className="button" href={'/c/' + c.chat_token} target="_blank" rel="noreferrer">Open as the customer</a>
            {!c.human && CAN_WAIT.includes(c.state) && (
              <button type="button" onClick={() => void run(() => api.skipWait(id))}>{c.reminder_count ? 'Skip the wait: pass to the desk' : 'Skip the wait: send the reminder'}</button>
            )}
          </div>
        )}
      </section>

      <div className="case-side">
        <Proof data={full ? { ...data, evidence: full.evidence && { ...full.evidence, write: data.evidence?.write } } : data} />
        <Outcome key={c.state} data={data} write={(a) => run(() => api.opsAction(id, a))} />
        <section className="panel" aria-labelledby="customer">
          <h2 id="customer">Customer</h2>
          <dl className="facts">
            <dt>Name</dt><dd>{s.customer_name}</dd>
            <dt>Phone</dt><dd>{s.customer_phone}</dd>
            <dt>Address</dt><dd>{s.line1}{s.landmark && `, ${s.landmark}`}, {s.city} {s.pincode}</dd>
            <dt>Language</dt><dd>{LANGUAGE[c.language]}</dd>
            <dt>Payment</dt><dd>{s.payment_mode === 'COD' ? 'Cash on delivery' : 'Online'}</dd>
          </dl>
          {full
            ? <button type="button" onClick={() => setFull(null)}>Hide the details</button>
            : <><button type="button" onClick={() => void run(async () => setFull(await api.conversation(id, true)))}>Show full details</button><p className="note">Your name goes on the timeline when you do.</p></>}
        </section>
        <Timeline data={data} />
      </div>
    </main>
  );
}

/** How far this delivery has come: five steps from the first message to the line in the TMS. Each is read from the record. */
function Steps({ data }: { data: any }) {
  const said = (who: string) => data.messages.some((m: any) => m.sender === who);
  const e = data.evidence;
  const reached = [
    said('agent') || said('ops'),
    said('customer'),
    Boolean(e?.agent_echo),
    Boolean(e?.customer_confirmation),
    data.writes.some((w: any) => w.status === 'applied'),
  ];
  // A desk agent may record an outcome agreed by phone. Then the steps before the write are done too.
  const last = reached.lastIndexOf(true);
  // The next step is marked only while the agent is still at work. A closed or handed-over chat has no next step of its own.
  const next = CAN_WAIT.includes(data.conversation.state) ? last + 1 : -1;
  const names = ['Customer messaged', 'Customer replied', 'Outcome read back', 'Customer said yes', 'Saved in the TMS'];
  return (
    <ol className="steps" aria-label="Progress">
      {names.map((name, i) => (
        <li key={name} className={i <= last ? 'done' : i === next ? 'next' : ''} style={nth(i)}>
          {name}<span className="visually-hidden">{i <= last ? ', done' : i === next ? ', next' : ''}</span>
        </li>
      ))}
    </ol>
  );
}

function Thread({ messages }: { messages: any[] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [messages.length]);
  if (!messages.length) return <p className="note thread">No message was sent. The customer had opted out before this delivery.</p>;
  return (
    <div className="thread" ref={box} role="log" aria-live="polite" tabIndex={0}>
      {messages.map((m) => (
        <div key={m.id} className={'bubble ' + m.sender}>
          <b>{m.sender === 'customer' ? 'Customer' : m.sender === 'ops' ? 'Desk' : 'Agent'}</b>
          <p>{m.text}</p>
          <time dateTime={m.created_at}>{clock(m.created_at)}</time>
        </div>
      ))}
    </div>
  );
}

function Reply({ stopped, human, send }: { stopped: boolean; human: boolean; send: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  if (stopped) return <p className="reply-stopped">This customer said stop. Nobody can message them, the desk included.</p>;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await send(text.trim())) setText('');
  }
  return (
    <form className="reply" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="reply">Message to the customer</label>
      <textarea id="reply" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={human ? 'Write to the customer' : 'Writing here takes over the chat'} />
      <button className="primary" disabled={!text.trim()}>Send</button>
    </form>
  );
}

/** The slip that settles an argument: what was asked, what we read back, what they said, and what the TMS holds. */
function Proof({ data }: { data: any }) {
  const e = data.evidence;
  const w = e?.write ?? data.writes.filter((x: any) => x.status === 'applied').at(-1);
  if (!e && !w) return null;
  const saved = w?.status === 'applied';
  return (
    <section className={'proof' + (saved ? (w.action === 'rto' || w.action === 'opt_out' ? ' pink' : ' green') : '')} aria-labelledby="proof">
      <h2 id="proof">{saved ? 'Proof of the outcome' : 'Outcome in progress'}</h2>
      <ol>
        {e?.customer_request && <li><b>Customer asked</b><q>{e.customer_request}</q></li>}
        {e && <li><b>Agent read back</b><q>{e.agent_echo}</q></li>}
        {e && <li><b>Customer answered</b>{e.customer_confirmation ? <q>{e.customer_confirmation}</q> : 'No answer yet, so nothing is written.'}</li>}
        {w && (
          <li>
            <b>Written to the TMS</b>
            <span>
              {ACTION[w.action]}{w.payload.date ? `, ${day(w.payload.date)} ${w.payload.slot}` : ''}{String(w.actor).startsWith('ops:') ? `, by ${w.actor.slice(4)}` : ''}.{' '}
              {saved ? `Accepted at ${clock(w.updated_at)}.` : w.status === 'rejected' ? `Refused${w.last_error ? ` (${w.last_error})` : ''}.` : w.status === 'cancelled' ? 'The customer took it back before the TMS answered. It is not sent again.' : 'Not confirmed yet. It is retried with the same key.'}
              <br /><small>Key {w.idem_key}</small>
            </span>
          </li>
        )}
      </ol>
    </section>
  );
}

/** For an outcome agreed by phone. Same outbox and same idempotency key rules as the agent's own writes. */
function Outcome({ data, write }: { data: any; write: (a: Record<string, string>) => Promise<boolean> }) {
  const [action, setAction] = useState('');
  const [date, setDate] = useState(data.bookable[0]?.date ?? '');
  const [ask, setAsk] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (data.conversation.state === 'OPTED_OUT') return null;
  const recorded = data.conversation.state === 'RESOLVED' ? ACTION[data.conversation.outcome] : null;
  const slots: string[] = data.bookable.find((d: any) => d.date === date)?.slots ?? [];

  async function save(a: Record<string, string>) {
    setBusy(true);
    setDone(await write(a));
    setBusy(false);
    setAsk(null);
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const a = { ...(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>), action };
    // Hard to undo, or replacing something: ask once more.
    if (action === 'rto' || action === 'opt_out' || recorded) setAsk(a);
    else void save(a);
  }
  return (
    <section className="panel" aria-labelledby="outcome">
      <h2 id="outcome">Record an outcome yourself</h2>
      <p className="note">Use this when you have agreed it with the customer. They get the same confirmation message.</p>
      <form onSubmit={submit}>
        <label>Outcome
          <select value={action} onChange={(e) => { setAction(e.target.value); setAsk(null); setDone(false); }} required>
            <option value="" disabled>Choose one</option>
            <option value="reattempt">Book a re-attempt</option>
            <option value="address">Correct the address</option>
            <option value="prepaid">Switch to online payment</option>
            <option value="rto">Return to the brand</option>
            <option value="opt_out">Stop all messages</option>
          </select>
        </label>
        {action === 'reattempt' && (
          <div className="pair">
            <label>Day<select name="date" value={date} onChange={(e) => setDate(e.target.value)}>{data.bookable.map((d: any) => <option key={d.date} value={d.date}>{day(d.date)}</option>)}</select></label>
            <label>Time<select name="slot">{slots.map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select></label>
          </div>
        )}
        {action === 'address' && (
          <>
            <label>House or flat number, street<input name="line1" required maxLength={200} /></label>
            <div className="pair">
              <label>Landmark<input name="landmark" maxLength={100} /></label>
              <label>Pincode<input name="pincode" required inputMode="numeric" pattern="[1-9][0-9]{5}" title="6 digits" maxLength={6} /></label>
            </div>
          </>
        )}
        {ask ? (
          <div className="ask" role="alert">
            <p>{recorded && `"${recorded}" is already recorded. `}{action === 'rto' ? 'This ends the delivery and sends the parcel back.' : action === 'opt_out' ? 'Nobody will be able to message this customer again.' : 'This replaces it.'}</p>
            <button type="button" className="danger" disabled={busy} onClick={() => void save(ask)}>{busy ? 'Writing' : 'Yes, write it'}</button>
            <button type="button" onClick={() => setAsk(null)}>Keep things as they are</button>
          </div>
        ) : (
          <button className="primary" disabled={!action || busy}>{busy ? 'Writing' : 'Write to the TMS'}</button>
        )}
        {done && <p role="status"><b className="tag green">Written to the TMS</b></p>}
      </form>
    </section>
  );
}

function Timeline({ data }: { data: any }) {
  return (
    <section className="panel" aria-labelledby="timeline">
      <h2 id="timeline">Timeline</h2>
      <p className="note">Trace {data.conversation.trace_id}. Open a line for the raw record.</p>
      <ol className="timeline">
        {data.events.map((e: any) => {
          const { text, tone } = describe(e.type, e.data);
          return (
            <li key={e.id} className={tone}>
              <details>
                <summary><time dateTime={e.created_at}>{clock(e.created_at)}</time>{text}</summary>
                <pre>{JSON.stringify({ event: e.type, at: e.created_at, ...e.data }, null, 1)}</pre>
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
