// The front door for graders and the client: fill in the courier's slip and answer as the customer, or open the desk.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type ApiError } from '../api.ts';
import { follow, go } from '../nav.ts';
import { noNewParcel, REASON, trouble } from '../labels.ts';
import { OpenDesk } from './Enter.tsx';

/** One pincode the courier serves and one it does not, so that an address can be tried to the end (tests/chat.test.ts). */
const SERVED = '560038';
const NOT_SERVED = '999999';
const LANGS = [
  ['en', 'English'],
  ['hi', 'हिन्दी'],
  ['ta', 'தமிழ்'],
] as const;

export function Landing() {
  const [reason, setReason] = useState('CUSTOMER_NOT_REACHABLE');
  const [language, setLanguage] = useState('en');
  const [demo, setDemo] = useState<{ can_create: boolean; open_console: boolean; failing_since?: string } | null>(null);
  const [health, setHealth] = useState('Checking the server');
  const [opening, setOpening] = useState<'' | '/c/' | '/call/'>('');
  const [error, setError] = useState('');
  const wrong = useRef<HTMLParagraphElement>(null);
  // On a phone it stands below the fold, and the button would seem dead.
  // In braces: newer browsers answer with a promise here, and React would take that for a clean-up to call.
  useEffect(() => {
    wrong.current?.scrollIntoView({ block: 'center' });
  }, [error]);

  useEffect(() => {
    document.title = 'Dellivery NDR Rescue';
    api
      .demo()
      .then(setDemo)
      .catch(() => setDemo({ can_create: false, open_console: false }));
    api
      .health()
      .then((h) =>
        setHealth(`Server is up. Eval hooks are ${h.eval_hooks ? 'on' : 'off'}. Language model is ${h.llm}${h.llm === 'off' ? ', rules only' : ''}.`),
      )
      .catch(() => setHealth('The server is not answering.'));
  }, []);

  /** `standIn`: on our own copy of the TMS, which is offered only while the sandbox gives no parcels. */
  async function open(page: '/c/' | '/call/', standIn = false) {
    setOpening(page);
    setError('');
    try {
      const { chat_token } = await api.demoChat({ reason_code: reason, language, stand_in: standIn });
      go(page + chat_token);
    } catch (err) {
      setError(trouble(err));
      const since = (err as ApiError).body?.failing_since as string | undefined;
      if (since) setDemo((d) => d && { ...d, failing_since: since });
      setOpening('');
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void open('/c/');
  }
  const failing = demo?.failing_since;
  const blocked = Boolean(opening) || !demo?.can_create;

  return (
    <main className="landing">
      <header>
        <p className="wordmark">Dellivery NDR Rescue</p>
        <h1>A failed delivery, fixed in one chat</h1>
        <p className="lead">
          When a cash-on-delivery parcel comes back undelivered, the agent messages the customer in their language, agrees one fix, asks for a clear
          yes and writes it to the courier system once.
        </p>
      </header>

      <div className="slip">
        <form className="slip-main" onSubmit={submit}>
          <h2>Courier's non-delivery slip</h2>
          <fieldset>
            <legend>Why was it not delivered?</legend>
            {Object.entries(REASON).map(([code, label]) => (
              <label key={code} className="tick">
                <input type="radio" name="reason" checked={reason === code} onChange={() => setReason(code)} />
                {label}
              </label>
            ))}
            {reason === 'ADDRESS_ISSUE' && (
              <p className="note">
                When it asks for the address, try pincode {SERVED} (we deliver there) or {NOT_SERVED} (we do not).
              </p>
            )}
          </fieldset>
          <fieldset className="inline">
            <legend>First message in</legend>
            {LANGS.map(([code, label]) => (
              <label key={code} className="tick" lang={code}>
                <input type="radio" name="language" checked={language === code} onChange={() => setLanguage(code)} />
                {label}
              </label>
            ))}
          </fieldset>
          {/* Before anybody has tried it: the server knows from the last visitor. The buttons still work, because only a try can show that it is over. */}
          {(error || failing) && (
            <p className={error ? 'error' : 'slip-warning'} role="alert" ref={wrong}>
              {error || noNewParcel(failing!)}{' '}
              {failing && (
                <a href="/console?source=all&stage=rescued" onClick={follow}>
                  Finished chats
                </a>
              )}
            </p>
          )}
          {failing && (
            <div className="slip-start">
              <button type="button" disabled={blocked} onClick={() => void open('/c/', true)}>
                Try it on our stand-in TMS
              </button>
              <p className="note">The same agent and the same desk. Only the courier system behind them is our own copy, and the chat says so.</p>
            </div>
          )}
          <div className="slip-start">
            <button className="primary" disabled={blocked}>
              {opening === '/c/' ? 'Opening the chat' : 'Open the chat as this customer'}
            </button>
            <button type="button" disabled={blocked} onClick={() => void open('/call/')}>
              {opening === '/call/' ? 'Placing the call' : 'Let it call me'}
            </button>
          </div>
          {demo && !demo.can_create && <p className="note">New chats need a sandbox key on the server. Existing ones can be opened from the desk.</p>}
          <p className="note">In the chat, reply in any mix of English, Hinglish, Hindi and Tamil. The agent follows you.</p>
          <p className="note">
            The call is simulated: it rings in your browser and no number is dialled. It normally comes by itself, when one reminder in the chat stays
            unanswered while the chat page is open.
          </p>
        </form>

        <section className="slip-stub" aria-labelledby="stub">
          <h2 id="stub">Desk copy</h2>
          <p>
            The ops console shows every chat, its timeline and its writes, and lets a person take over. A chat you open here appears there at once.
          </p>
          {demo?.open_console ? (
            <div className="stub-door">
              <OpenDesk
                onDone={() => {
                  go('/console?source=demo');
                  window.scrollTo(0, 0);
                }}
              />
            </div>
          ) : (
            <a className="button" href="/console?source=demo" onClick={follow}>
              Open the ops console
            </a>
          )}
        </section>
      </div>

      <footer>
        <p role="status">
          {health}
          {failing && ' The TMS sandbox gives no new test parcels at the moment.'}
        </p>
        <p>All customers here are test data from the pilot sandbox.</p>
      </footer>
    </main>
  );
}
