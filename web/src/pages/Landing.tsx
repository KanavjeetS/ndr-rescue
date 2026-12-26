// The front door for graders and the client: say what went wrong at the door and answer as the customer, or open the desk.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type ApiError } from '../api.ts';
import { Icon, Mark, REASON_ICON, type IconName } from '../icons.tsx';
import { follow, go } from '../nav.ts';
import { noNewParcel, REASON, trouble } from '../labels.ts';
import { OpenDesk } from './Enter.tsx';
import { Road } from './Road.tsx';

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
        setHealth(`The server is up. Eval hooks ${h.eval_hooks ? 'on' : 'off'}, language model ${h.llm}${h.llm === 'off' ? ', rules only' : ''}.`),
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
        <p className="wordmark">
          <Mark />
          Dellivery
        </p>
        <div className="hero">
          <div>
            <h1>Missed? Rescued.</h1>
            <p className="lead">
              A cash-on-delivery parcel comes back undelivered. Our agent writes to the customer in their language, agrees one fix, waits for a clear
              yes, and tells the courier once.
            </p>
          </div>
          <Road />
        </div>
      </header>

      <form className="card try" onSubmit={submit}>
        <h2>Try it</h2>
        <fieldset>
          <legend>What happened?</legend>
          <div className="reasons">
            {Object.entries(REASON).map(([code, label]) => (
              <label key={code} className="choice">
                <input type="radio" name="reason" checked={reason === code} onChange={() => setReason(code)} />
                <Icon name={REASON_ICON[code]} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {reason === 'ADDRESS_ISSUE' && (
          <p className="note">
            Asked for the address, try pincode {SERVED} (we deliver there) or {NOT_SERVED} (we do not).
          </p>
        )}
        <fieldset>
          <legend>Language</legend>
          <div className="langs">
            {LANGS.map(([code, label]) => (
              <label key={code} className="choice" lang={code}>
                <input type="radio" name="language" checked={language === code} onChange={() => setLanguage(code)} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {/* Before anybody has tried it: the server knows from the last visitor. The buttons still work, because only a try can show that it is over. */}
        {(error || failing) && (
          <p className={error ? 'error' : 'flag'} role="alert" ref={wrong}>
            {error || noNewParcel(failing!)}{' '}
            {failing && (
              <a href="/console?source=all&stage=rescued" onClick={follow}>
                Finished chats
              </a>
            )}
          </p>
        )}
        {failing && (
          <div className="try-start">
            <button type="button" disabled={blocked} onClick={() => void open('/c/', true)}>
              <Icon name="chat" />
              Use stand-in
            </button>
            <p className="note">The same agent and desk, on our own copy of the courier's system. The chat says so.</p>
          </div>
        )}
        <div className="try-start">
          <button className="primary" disabled={blocked}>
            <Icon name="chat" />
            {opening === '/c/' ? 'Opening' : 'Open chat'}
          </button>
          <button type="button" disabled={blocked} onClick={() => void open('/call/')}>
            <Icon name="phone" />
            {opening === '/call/' ? 'Calling' : 'Call me'}
          </button>
        </div>
        {demo && !demo.can_create && <p className="note">New chats need a sandbox key on the server. Existing ones can be opened from the desk.</p>}
        <p className="note">
          You play the customer. Write in English, Hinglish, Hindi or Tamil, mixed as you like. The call rings in this browser, and no number is
          dialled.
        </p>
      </form>

      <section className="card door" aria-labelledby="door">
        <h2 id="door">The desk</h2>
        <p>Where a person watches the agent and steps in.</p>
        <ul>
          {DESK.map(([icon, text]) => (
            <li key={icon}>
              <span className="tile" aria-hidden="true">
                <Icon name={icon} />
              </span>
              {text}
            </li>
          ))}
        </ul>
        {demo?.open_console ? (
          <OpenDesk
            onDone={() => {
              go('/console?source=demo');
              window.scrollTo(0, 0);
            }}
          />
        ) : (
          <a className="button" href="/console?source=demo" onClick={follow}>
            <Icon name="headset" />
            Open desk
          </a>
        )}
      </section>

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

const DESK: [IconName, string][] = [
  ['eye', 'Every chat, live, with its proof'],
  ['headset', 'Take over any chat'],
  ['chart', 'What was saved, and what it cost'],
];
