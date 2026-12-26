// What makes the desk easy to try, in one menu: one test chat to play yourself, or a dozen that play themselves.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { Icon } from '../icons.tsx';
import { REASON, trouble } from '../labels.ts';
import { follow, go } from '../nav.ts';

const CUSTOMERS = 12;

/** `notice` says on the list what was started. */
export function DemoMenu({ notice }: { notice: (text: string) => void }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const newNdr = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (menu.current) menu.current.open = false;
  };

  // Like any menu: Escape and a click elsewhere close it. The browser does neither for <details>.
  useEffect(() => {
    const away = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
    };
  }, []);

  async function simulate() {
    setBusy(true);
    try {
      const { started, busy: full } = await api.simulate(CUSTOMERS);
      notice(
        full
          ? "This minute's calls to the TMS are used up. Try again in a minute."
          : started < CUSTOMERS
            ? `${started} of ${CUSTOMERS} test customers are typing now. Each needs three calls to the TMS, and it takes only 30 a minute. Try again in a minute for more.`
            : `${started} test customers are typing now. Real chats are left alone.`,
      );
      if (started) go('/console?source=demo', true);
    } catch (e) {
      notice(trouble(e));
    }
    setBusy(false);
    close();
  }

  return (
    <>
      <details
        className="menu"
        ref={menu}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          close();
          menu.current?.querySelector('summary')?.focus();
        }}
      >
        <summary className="button">
          Demo
          <Icon name="down" />
        </summary>
        <div className="card menu-box">
          <button
            type="button"
            onClick={() => {
              close();
              newNdr.current?.showModal();
            }}
          >
            <Icon name="chat" />
            New chat<small>One failed delivery. You play the customer.</small>
          </button>
          <button type="button" disabled={busy} onClick={() => void simulate()}>
            <Icon name="play" />
            {busy ? 'Starting' : `${CUSTOMERS} customers`}
            <small>They write by themselves. Watch the desk fill.</small>
          </button>
        </div>
      </details>
      <NewNdr box={newNdr} />
    </>
  );
}

/** Asks the sandbox for one more failed delivery, then offers both sides of the new chat. */
function NewNdr({ box }: { box: React.RefObject<HTMLDialogElement> }) {
  const [made, setMade] = useState<{ awb: string; conversation_id: string; chat_token: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      setMade(await api.testNdr(form));
      go('/console?source=demo', true); // the list behind this sheet shows it too
    } catch (err) {
      setError(trouble(err));
    }
    setBusy(false);
  }
  return (
    <dialog
      ref={box}
      className="sheet"
      aria-labelledby="new-ndr"
      onClose={() => {
        setMade(null);
        setError('');
      }}
    >
      <h2 id="new-ndr">{made ? 'Customer messaged' : 'New test chat'}</h2>
      {made ? (
        <>
          <p>
            Shipment <b>{made.awb}</b>. Open both sides next to each other to watch it work.
          </p>
          <div className="actions">
            <a className="button" href={'/c/' + made.chat_token} target="_blank" rel="noreferrer">
              <Icon name="chat" />
              Play customer
            </a>
            <a className="button" href={'/console/chat/' + made.conversation_id} onClick={follow}>
              <Icon name="eye" />
              Open here
            </a>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <label>
            Reason
            <select name="reason_code">
              {Object.entries(REASON).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label>
            Language
            <select name="language">
              <option value="">Not known</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="ta">Tamil</option>
            </select>
          </label>
          <label>
            Name
            <input name="customer_name" maxLength={40} />
            <small>Leave it empty for the sandbox's own.</small>
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? 'Creating' : 'Create'}
          </button>
        </form>
      )}
      <button type="button" onClick={() => box.current?.close()}>
        Close
      </button>
    </dialog>
  );
}
