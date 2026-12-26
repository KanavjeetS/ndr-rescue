// One shipment: the chat, what the desk can do, the proof behind the outcome, and the full timeline.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { Icon, Product, Tag } from '../icons.tsx';
import { ACTION, clock, day, dayOf, LANGUAGE, needOf, notLoaded, REASON, rupees, statusOf } from '../labels.ts';
import { useAction, useLive, useTick } from '../live.ts';
import { Skeleton } from '../motion.tsx';
import { arrive, follow, lastList } from '../nav.ts';
import { Ask } from './Ask.tsx';
import { Outcome, TwoRuns, type Start } from './Outcome.tsx';
import { outcomes, Proofs, Writes } from './Proof.tsx';
import { nth } from './Shipments.tsx';
import { Reply, Thread } from './Thread.tsx';
import { describe, whoStopped } from './timeline.ts';

const CAN_WAIT = ['AWAITING_REPLY', 'COLLECTING', 'AWAITING_CONFIRM'];
/** For these customers "which day should we come?" is the wrong question, so closing the chat is offered before handing it back. */
const NO_DELIVERY = ['customer_received', 'customer_paid', 'customer_wrong_person'];

export function Conversation({ id }: { id: string }) {
  const [data, setData] = useState<any>(null);
  /** The same conversation with the customer's details readable. Only on request, because each look is logged. */
  const [full, setFull] = useState<any>(null);
  /** The details are open: then whatever arrives has to arrive readable. */
  const open = useRef(false);
  /** What the form "Record an outcome" begins with, after "Book what was read back". `n` makes each click a new form. */
  const [start, setStart] = useState<Start & { n: number }>();
  const [error, setError] = useState('');
  /** A reply that is being sent. Only a message is shown before the server has it. A booking never is: it is true when the TMS says so. */
  const [onTheWay, setOnTheWay] = useState('');
  const details = useAction();
  useTick();

  // On a slow line the answer from before a click may come after the one from behind it. Only the last one asked for counts.
  const asked = useRef(0);
  const load = useCallback(() => {
    const mine = ++asked.current;
    return Promise.all([api.conversation(id), open.current ? api.conversation(id, 'still') : null])
      .then(([d, f]) => {
        if (mine !== asked.current) return;
        setData(d);
        if (f && open.current) setFull(f);
        setError('');
      })
      .catch((e) => {
        if (mine === asked.current) setError((e as Error).message === 'not found' ? 'not found' : notLoaded(e));
      });
  }, [id]);
  const connected = useLive(load);
  useEffect(() => {
    if (data) document.title = `${data.needs_person ? `(${data.needs_person}) ` : ''}${data.shipment.awb}, NDR desk`;
  }, [data?.shipment.awb, data?.needs_person]);

  if (!data && !error)
    return (
      <main className="case" aria-busy="true">
        <p className="visually-hidden" role="status">
          Loading the shipment
        </p>
        <Skeleton of="case-waits" n={3} />
      </main>
    );
  if (!data) {
    return (
      <main className="case-empty">
        <p role="status">{error === 'not found' ? 'There is no such shipment here.' : `The shipment could not be loaded. ${error}`}</p>
        <p>
          <a href="/console" onClick={follow}>
            All shipments
          </a>
        </p>
      </main>
    );
  }

  const c = data.conversation;
  const s = full?.shipment ?? data.shipment;
  const status = statusOf(c);
  const need = needOf({ ...data.queue, flag: c.flag, owner: c.owner, outcome: c.outcome });
  /** Then this screen looks on: writing and recording are for the one who has the chat. */
  const theirs = Boolean(c.human && c.owner !== data.me);
  const owner: string = c.owner ?? 'Somebody'; // taken over before the desk wrote down names
  const readable = new Map<number, string>((full?.messages ?? []).map((m: any) => [m.id, m.text]));
  const messages = data.messages.map((m: any) => ({ ...m, text: readable.get(m.id) ?? m.text }));
  /** "chat 1", "this chat": only when the parcel has more than one. */
  const chatName = (chat: string | null) =>
    data.chats.length < 2 || !chat ? '' : chat === id ? 'this chat' : `chat ${data.chats.findIndex((x: any) => x.id === chat) + 1}`;
  /** Whatever a button did, the screen shows it at once and does not wait for the live stream. */
  const then = <T,>(call: Promise<T>) => call.finally(load);

  return (
    <main className="case">
      <header className="case-head">
        <div className="case-links">
          <a className="button" href={lastList.url} onClick={follow}>
            <Icon name="left" />
            Shipments
          </a>
          {data.next && (
            <a className="button next-case" href={'/console/chat/' + data.next} onClick={follow}>
              Next waiting
              <Icon name="right" />
            </a>
          )}
          {c.source === 'demo' && <DemoTools c={c} skip={() => then(api.skipWait(id))} />}
        </div>
        <div className="case-title">
          <Product name={s.item_name} />
          <h1 tabIndex={-1} ref={arrive}>
            {s.awb} <Tag {...status} />
          </h1>
        </div>
        <p>
          {s.brand}, {s.item_name}. {rupees(s.cod_amount)} {s.payment_mode === 'COD' ? 'to collect' : 'by online payment'}.{' '}
          {REASON[s.reason_code] ?? s.reason_code} on attempt {s.attempt_no}: "{s.courier_remark}"
        </p>
        {data.chats.length > 1 && (
          <p>
            This parcel has {data.chats.length} chats:{' '}
            {data.chats.map((x: any, i: number) => (
              <span key={x.id}>
                {i > 0 && ', '}
                {x.id === id ? (
                  <b>chat {i + 1}, this one</b>
                ) : (
                  <a href={'/console/chat/' + x.id} onClick={follow}>
                    chat {i + 1}, {statusOf({ ...x, human: 0 }).text.toLowerCase()}
                  </a>
                )}
              </span>
            ))}
            .
          </p>
        )}
        <Steps data={data} />
        {!connected && (
          <p className="note" role="status">
            Live updates stopped. Reconnecting.
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            This page may be old. {error}
          </p>
        )}
      </header>

      <section className="card case-chat" aria-label="Chat">
        <Control
          c={c}
          owner={owner}
          theirs={theirs}
          why={need?.why ?? ''}
          asks={data.after_handback}
          asksEn={data.after_handback_en}
          closeFirst={NO_DELIVERY.includes(data.queue.handoff)}
          take={() => then(api.takeover(id, theirs))}
          back={(anyway) => then(api.handback(id, anyway))}
          close={() => then(api.closeChat(id, 'nothing_to_do'))}
        />
        {need && (c.flag || data.queue.handoff || data.queue.turn === 0) && (
          <p className="flag case-flag" role="status">
            <b>{need.why}.</b> {need.wait}.
            {data.queue.runs
              ? ` Call them to cancel ${data.queue.runs === 2 ? 'one' : 'all but one'}, then close this chat.`
              : c.flag === 'tms_differs' && c.state === 'OPTED_OUT'
                ? ' Nobody may message them. Compare it with the TMS screen, tell the courier what is right, then mark it done.'
                : c.flag === 'tms_differs'
                  ? ' Compare it with the TMS screen, then record the right outcome, or close this chat once it is right.'
                  : c.flag === 'stopped_elsewhere'
                    ? ' Nobody may message them. Phone them, or decide with the brand, then close this chat.'
                    : c.flag === 'wish_after_stop'
                      ? ' Nobody may message them, and the TMS takes no more bookings. Phone them, and tell the courier what they want.'
                      : c.flag === 'pincode_region'
                        ? ' Ask the customer which city it is, then record the right address, or tell the courier and close this chat.'
                        : c.flag
                          ? c.outcome
                            ? ' Record a new outcome, or answer them.'
                            : ' Answer them, or record an outcome.'
                          : ''}
          </p>
        )}
        {data.stand_in && (
          <p className="flag case-flag">
            <b>Stand-in TMS.</b> The sandbox gave no test parcels when this chat was opened, so its writes are in our own copy of the TMS, not in the
            real one.
          </p>
        )}
        <TwoRuns bookings={data.bookings} />
        <Thread messages={messages} onTheWay={onTheWay} />
        <Reply
          id={id}
          stopped={c.state === 'OPTED_OUT' ? whoStopped(data.events.filter((e: any) => e.conversation_id === id)) : null}
          ready={data.ready}
          human={Boolean(c.human)}
          owner={theirs ? owner : null}
          send={(text, anyway) => {
            setOnTheWay(text);
            // The screen loads first, so the bubble is not gone for a moment before the real one is there.
            return api.opsMessage(id, text, anyway).finally(() => load().finally(() => setOnTheWay('')));
          }}
        />
      </section>

      <div className="case-side">
        <Proofs
          data={data}
          find={(n) => messages.find((m: any) => m.id === n)}
          book={theirs ? undefined : (o) => setStart({ ...o, n: (start?.n ?? 0) + 1 })}
        />
        <Outcome
          key={start?.n}
          start={start}
          data={data}
          address={full?.heard ?? full?.open}
          locked={theirs}
          write={(a) => then(api.opsAction(id, a))}
          close={(note) => then(api.closeChat(id, note))}
        />
        <Writes data={data} chatName={chatName} />
        <section className="card" aria-labelledby="customer">
          <h2 id="customer">Customer</h2>
          <dl className="facts">
            <dt>Name</dt>
            <dd>{s.customer_name}</dd>
            <dt>Phone</dt>
            <dd>{s.customer_phone}</dd>
            <dt>Address</dt>
            <dd>
              {s.line1}
              {s.landmark && `, ${s.landmark}`}, {s.city} {s.pincode}
            </dd>
            <dt>Language</dt>
            <dd>{LANGUAGE[c.language]}</dd>
            <dt>Payment</dt>
            <dd>{s.payment_mode === 'COD' ? 'Cash on delivery' : 'Online'}</dd>
          </dl>
          {full ? (
            <button
              type="button"
              onClick={() => {
                open.current = false;
                setFull(null);
              }}
            >
              <Icon name="eye" />
              Hide details
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={details.busy}
                onClick={() =>
                  void details.run(() =>
                    then(
                      api.conversation(id, '1').then((d) => {
                        open.current = true;
                        setFull(d);
                      }),
                    ),
                  )
                }
              >
                <Icon name="eye" />
                Show details
              </button>
              <p className="note">Your name goes on the timeline when you do.</p>
            </>
          )}
          {details.error && (
            <p className="error" role="alert">
              {details.error}
            </p>
          )}
        </section>
        <Timeline data={data} chatName={chatName} />
      </div>
    </main>
  );
}

/** Who has the chat, and the way to change that. A colleague's chat is taken only by somebody who says so twice. */
function Control({
  c,
  owner,
  theirs,
  why,
  asks,
  asksEn,
  closeFirst,
  take,
  back,
  close,
}: {
  c: any;
  owner: string;
  theirs: boolean;
  /** What still needs a person, as the line below the buttons says it. */
  why: string;
  /** What the agent writes to the customer the moment it gets the chat back. Null: nothing. */
  asks: string | null;
  /** The same in English, for a colleague who does not read the customer's language. */
  asksEn: string | null;
  closeFirst: boolean;
  take: () => Promise<unknown>;
  back: (anyway: boolean) => Promise<unknown>;
  close: () => Promise<unknown>;
}) {
  const [sure, setSure] = useState(false);
  const [closing, setClosing] = useState(false);
  /** Something still needs a person, so the server wants to be told twice. */
  const [waits, setWaits] = useState(false);
  // No button here is disabled while it works: that would take the keyboard focus away from it.
  const { error, run } = useAction();
  const go = (action: () => Promise<unknown>) => {
    setSure(false);
    return run(action);
  };
  // Whoever takes a chat wants to write, and the button they pressed is gone by then.
  const takeAndWrite = async () => {
    if (await go(take)) document.getElementById('reply')?.focus();
  };
  const handBack = (anyway: boolean) => {
    setWaits(false);
    void go(() =>
      back(anyway).then(
        // The button is gone with the chat. The keyboard goes on from the title.
        () => document.querySelector<HTMLElement>('.case-title h1')?.focus(),
        (e) => {
          if (!(e instanceof ApiError && e.message === 'customer_waits')) throw e;
          setWaits(true);
        },
      ),
    );
  };
  const after = `${asks ? 'The agent asks its own question again' : 'The agent stays silent until the customer writes'}. What they asked of you stays on the desk's list.`;
  if (c.state === 'OPTED_OUT') {
    return (
      <div className="case-control">
        <p>
          <b>All messages are stopped.</b> The agent is silent.{c.outcome && ` In the TMS it stays: ${ACTION[c.outcome].toLowerCase()}.`}
        </p>
        {c.flag &&
          (theirs ? (
            <button type="button" onClick={() => void go(take)}>
              <Icon name="headset" />
              Take over
            </button>
          ) : (
            <button type="button" onClick={() => void go(close)}>
              <Icon name="check" />
              Mark done
            </button>
          ))}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="case-control">
      {theirs ? (
        <>
          <p>
            <b>{owner} has this chat.</b> The agent stays silent.
          </p>
          {!sure && (
            <button type="button" onClick={() => setSure(true)}>
              <Icon name="headset" />
              Take over
            </button>
          )}
        </>
      ) : c.human ? (
        <>
          <p>
            <b>You have the chat.</b> The agent stays silent.
          </p>
          <button type="button" className={closeFirst ? 'primary' : ''} onClick={() => (closeFirst ? void go(close) : setClosing(true))}>
            <Icon name="check" />
            Close chat
          </button>
          <button type="button" onClick={() => handBack(false)}>
            <Icon name="back" />
            Hand back
          </button>
          {asks ? (
            <details className="note">
              <summary>What the agent writes then</summary>
              <q>{asks}</q>
              {asksEn && <p>In English: {asksEn}</p>}
            </details>
          ) : (
            <p className="note">After you hand it back, the agent writes only when the customer does.</p>
          )}
        </>
      ) : (
        <>
          <p>
            {c.state === 'WITH_OPS' ? (
              <>
                <b>Nobody has this chat yet.</b> The agent passed it to the desk.
              </>
            ) : c.state === 'CLOSED' ? (
              <b>This chat is closed.</b>
            ) : c.state === 'RESOLVED' ? (
              <>
                <b>This one is done.</b> The agent answers if the customer writes again.
              </>
            ) : (
              <>
                <b>The agent has the chat.</b> It answers in {LANGUAGE[c.language]}.
              </>
            )}
          </p>
          <button type="button" className="primary" onClick={() => void takeAndWrite()}>
            <Icon name="headset" />
            Take over
          </button>
        </>
      )}
      {closing && c.human && !theirs && (
        <Ask question="Close this chat?" warning="The agent stays silent until the customer writes again." no={() => setClosing(false)}>
          <button
            type="button"
            onClick={() => {
              setClosing(false);
              void go(close);
            }}
          >
            Yes, close
          </button>
          <button type="button" onClick={() => setClosing(false)}>
            Keep open
          </button>
        </Ask>
      )}
      {theirs && sure && (
        <Ask
          question={`Take this chat from ${owner}?`}
          warning={`${owner} may be writing or calling right now, and can then no longer answer here.`}
          no={() => setSure(false)}
        >
          <button type="button" className="danger" onClick={() => void takeAndWrite()}>
            Yes, take it
          </button>
          <button type="button" onClick={() => setSure(false)}>
            Leave it
          </button>
        </Ask>
      )}
      {waits &&
        c.human &&
        !theirs &&
        (['tms_differs', 'pincode_region'].includes(c.flag) ? (
          <Ask question={`${why}. Hand back anyway?`} warning={after} no={() => setWaits(false)}>
            <button type="button" onClick={() => setWaits(false)}>
              Settle first
            </button>
            <button
              type="button"
              onClick={() => {
                setWaits(false);
                void go(close);
              }}
            >
              Mark settled
            </button>
            <button type="button" className="danger" onClick={() => handBack(true)}>
              Hand back anyway
            </button>
          </Ask>
        ) : (
          <Ask question="The customer still waits for an answer. Hand back anyway?" warning={after} no={() => setWaits(false)}>
            <button
              type="button"
              onClick={() => {
                setWaits(false);
                document.getElementById('reply')?.focus();
              }}
            >
              Answer first
            </button>
            <button type="button" className="danger" onClick={() => handBack(true)}>
              Hand back anyway
            </button>
          </Ask>
        ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * How far this delivery has come, from the first message to the line in the TMS. Each step is ticked only by its own record:
 * an outcome that a colleague recorded says so, and never claims that the customer said yes.
 */
function Steps({ data }: { data: any }) {
  const c = data.conversation;
  const said = (who: string) => data.messages.some((m: any) => m.sender === who);
  const p = outcomes(data).at(-1);
  /** Their yes is known, and the TMS has not confirmed the write yet. */
  const onItsWay = data.writes.some(
    (w: any) =>
      w.conversation_id === c.id && ['pending', 'unknown'].includes(w.status) && w.action !== 'opt_out' && !String(w.actor).startsWith('ops:'),
  );
  const saved = Boolean(p?.keys.length) && p!.keys.every((k) => data.writes.some((w: any) => w.idem_key === k && w.status === 'applied'));
  const middle: [string, boolean][] = p?.by
    ? [[`By ${p.by}`, true]]
    : p?.yes && !p.read_back
      ? [['Said stop', true]]
      : [
          ['Read back', Boolean(p) || onItsWay],
          ['Said yes', Boolean(p?.yes) || onItsWay],
        ];
  const steps: [string, boolean][] = [['Messaged', said('agent') || said('ops')], ['Replied', said('customer')], ...middle, ['In TMS', saved]];
  // The next step is marked only while the agent is still at work. A closed or handed-over chat has no next step of its own.
  const next = CAN_WAIT.includes(c.state) && !c.human ? steps.findIndex(([, done]) => !done) : -1;
  return (
    <ol className="steps" aria-label="Progress" style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}>
      {steps.map(([name, done], i) => (
        <li key={name} className={done ? 'done' : i === next ? 'next' : ''} style={nth(i)}>
          <span className="dot" aria-hidden="true">
            {done && <Icon name="check" />}
          </span>
          {name}
          <span className="visually-hidden">{done ? ', done' : i === next ? ', next' : ', not yet'}</span>
        </li>
      ))}
    </ol>
  );
}

/** Only in a test chat: the customer's side of it, and a way past the two-hour wait. */
function DemoTools({ c, skip }: { c: any; skip: () => Promise<unknown> }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <a className="button" href={'/c/' + c.chat_token} target="_blank" rel="noreferrer">
        <Icon name="chat" />
        Play customer
      </a>
      {!c.human && CAN_WAIT.includes(c.state) && (
        <button type="button" disabled={busy} onClick={() => void run(skip)}>
          <Icon name="clock" />
          {c.reminder_count ? 'Skip to desk' : 'Skip to reminder'}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** The rounds of the retry job while the TMS is silent. In an outage of hours there are dozens, all alike. */
const RETRY = (e: any) =>
  ['tms_write_held', 'tms_look_skipped'].includes(e.type) ||
  (e.type === 'tms_write_requested' && e.data.actor === 'retry') ||
  (e.type === 'tms_write_result' && e.data.status === 'unknown');
/** The events with each long run of such rounds as one entry. */
function folded(events: any[]): (any | any[])[] {
  const out: (any | any[])[] = [];
  for (let i = 0; i < events.length;) {
    let end = i;
    while (end < events.length && RETRY(events[end])) end++;
    if (end - i >= 5) out.push(events.slice(i, end));
    else out.push(...events.slice(i, Math.max(end, i + 1)));
    i = Math.max(end, i + 1);
  }
  return out;
}

/** Everything that happened to this parcel. A second failed attempt has a chat of its own, and its lines say which. */
function Timeline({ data, chatName }: { data: any; chatName: (id: string) => string }) {
  const events: any[] = data.events;
  const days = new Set(events.map((e) => dayOf(e.created_at))).size > 1;
  return (
    <section className="card" aria-labelledby="timeline">
      <h2 id="timeline">Timeline</h2>
      <p className="note">Trace {data.conversation.trace_id}. Open a line for the raw record.</p>
      <ol className="timeline">
        {folded(events).map((item, i, all) => {
          if (Array.isArray(item)) {
            const tries = item.filter((e) => ['tms_write_held', 'tms_write_requested'].includes(e.type)).length;
            return (
              <li key={'f' + item[0].id} className="yellow">
                <details>
                  <summary>
                    <time dateTime={item[0].created_at}>{clock(item[0].created_at)}</time>
                    <span>
                      Tried again {tries} times until {clock(item.at(-1).created_at)}, and the TMS did not confirm it
                    </span>
                  </summary>
                  <pre>{item.map((e) => `${clock(e.created_at)}  ${describe(e.type, e.data).text}`).join('\n')}</pre>
                </details>
              </li>
            );
          }
          const e = item;
          const before = all[i - 1];
          const last = Array.isArray(before) ? before.at(-1) : before;
          const { text, tone } = describe(e.type, e.data);
          const chat = chatName(e.conversation_id);
          const starts = days && (!last || dayOf(last.created_at) !== dayOf(e.created_at));
          return (
            <li key={e.id} className={tone}>
              {starts && <b className="timeline-day">{day(dayOf(e.created_at))}</b>}
              <details>
                <summary>
                  <time dateTime={e.created_at}>{clock(e.created_at)}</time>
                  <span>
                    {text}
                    {chat && <small className="chat-name">{chat}</small>}
                  </span>
                </summary>
                <pre>{JSON.stringify({ event: e.type, at: e.created_at, ...e.data }, null, 1)}</pre>
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
