// What makes the desk easy to try, in one menu: one test chat to play yourself, or a dozen that play themselves.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { Icon } from '../icons.tsx';
import { noNewParcel, REASON, trouble } from '../labels.ts';
import { follow, go } from '../nav.ts';

const CUSTOMERS = 12;

/** Both ways to start, for the menu and for an empty desk. `notice` says on the list what was started. One for the whole screen: the
 *  sheet for a new chat belongs to the menu, which stays when the first chat takes the place of the empty desk. */
export function useDemo(notice: (text: string) => void) {
  const newNdr = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  /** Since when the sandbox gives no parcels. Then the menu says so, and what it starts runs on our own copy of the TMS. */
  const [failing, setFailing] = useState<string>();
  const ask = () =>
    void api.demo().then(
      (d) => setFailing(d.failing_since),
      () => undefined,
    );
  async function simulate() {
    setBusy(true);
    try {
      const { started, busy: full } = await api.simulate(CUSTOMERS, Boolean(failing));
      notice(
        full
          ? 'Test customers are still arriving, or the calls of this minute are used up. Try again in a minute.'
          : `${started} test customers are on their way. The TMS takes 30 calls a minute, so they arrive over two or three minutes. One of them asks for a person.`,
      );
      if (started) go('/console?source=demo', true);
    } catch (e) {
      notice(trouble(e));
    }
    setBusy(false);
  }
  return { newNdr, busy, failing, ask, simulate };
}
type Demo = ReturnType<typeof useDemo>;

/** On a desk without a single chat: the same two, in the middle of the page. */
export function DemoStart({ demo: { newNdr, busy, failing, ask, simulate } }: { demo: Demo }) {
  useEffect(ask, []);
  return (
    <>
      {failing && <p className="flag">{noNewParcel(failing)}</p>}
      <button type="button" className="primary" disabled={busy} onClick={() => void simulate()}>
        <Icon name="play" />
        {busy ? 'Starting' : `${CUSTOMERS} customers`}
      </button>
      <button type="button" onClick={() => newNdr.current?.showModal()}>
        <Icon name="chat" />
        New chat
      </button>
    </>
  );
}

export function DemoMenu({ demo: { newNdr, busy, failing, ask, simulate } }: { demo: Demo }) {
  const menu = useRef<HTMLDetailsElement>(null);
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

  return (
    <>
      <details
        className="menu"
        ref={menu}
        onToggle={(e) => e.currentTarget.open && ask()}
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
          {failing && <p className="flag">{noNewParcel(failing)}</p>}
          <button
            type="button"
            onClick={() => {
              close();
              menu.current?.querySelector('summary')?.focus(); // where the sheet gives the focus back to: this button is gone by then
              newNdr.current?.showModal();
            }}
          >
            <Icon name="chat" />
            New chat<small>One failed delivery. You play the customer.</small>
          </button>
          <button type="button" disabled={busy} onClick={() => void simulate().then(close)}>
            <Icon name="play" />
            {busy ? 'Starting' : `${CUSTOMERS} customers`}
            <small>They write by themselves. Watch the desk fill.</small>
          </button>
        </div>
      </details>
      <NewNdr box={newNdr} failing={failing} ask={ask} />
    </>
  );
}

/** Asks the sandbox for one more failed delivery, then offers both sides of the new chat. */
function NewNdr({ box, failing, ask }: { box: React.RefObject<HTMLDialogElement>; failing?: string; ask: () => void }) {
  const [made, setMade] = useState<{ awb: string; conversation_id: string; chat_token: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      setMade(await api.testNdr({ ...form, stand_in: Boolean(failing) }));
      go('/console?source=demo', true); // the list behind this sheet shows it too
    } catch (err) {
      setError(trouble(err));
      ask();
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
