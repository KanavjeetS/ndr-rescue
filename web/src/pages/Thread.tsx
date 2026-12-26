// The chat on the desk's screen: the messages, and the field to write to the customer.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError } from '../api.ts';
import { Icon } from '../icons.tsx';
import { clock } from '../labels.ts';
import { useAction } from '../live.ts';
import { Ask } from './Ask.tsx';
import { gist } from './timeline.ts';

/** What is typed and not sent, for this tab only: neither an ended login nor a reload may lose it. */
const drafts = {
  read: (id: string): string => {
    try {
      return sessionStorage.getItem('draft ' + id) ?? '';
    } catch {
      return '';
    }
  },
  keep: (id: string, text: string): void => {
    try {
      if (text) sessionStorage.setItem('draft ' + id, text);
      else sessionStorage.removeItem('draft ' + id);
    } catch {
      /* storage may be unavailable */
    }
  },
};
/** On signing out: the next person at this screen is somebody else. */
export function forgetDrafts(): void {
  try {
    sessionStorage.clear();
  } catch {
    /* storage may be unavailable */
  }
}

/** `onTheWay`: what the desk has just sent. It is shown at once, and as unsent until the server has it. */
export function Thread({ messages, onTheWay }: { messages: any[]; onTheWay: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const end = () => el.scrollTo({ top: el.scrollHeight });
    end();
    // A takeover makes the thread shorter: the last message must not slip out of sight.
    const resized = new ResizeObserver(end);
    resized.observe(el);
    return () => resized.disconnect();
  }, [messages.length, onTheWay]);
  if (!messages.length) return <p className="note thread">No message was sent. The customer had opted out before this delivery.</p>;
  return (
    <div className="thread" ref={box} role="log" aria-live="polite" aria-label="Messages" tabIndex={0}>
      {messages.map((m) => (
        <div key={m.id} className={'bubble ' + m.sender}>
          <b>
            {m.pressed
              ? `Customer, key ${m.pressed.key} on the call`
              : m.sender === 'customer'
                ? 'Customer'
                : m.sender === 'ops'
                  ? m.author
                    ? `${m.author}, desk`
                    : 'Desk'
                  : 'Agent'}
          </b>
          <p>{m.text}</p>
          {gist(m) && <p className="gist">{gist(m)}</p>}
          <time dateTime={m.created_at}>{clock(m.created_at)}</time>
        </div>
      ))}
      {onTheWay && (
        <div className="bubble ops unsent">
          <p>{onTheWay}</p>
          <small>Sending</small>
        </div>
      )}
    </div>
  );
}

/** The sentences that the server offers (desk.ts, readyReplies), by what they are for: the desk agent may not read the language they are in. */
const READY: Record<string, string> = {
  sorry: 'Say sorry',
  day: 'Ask day',
  booked: 'Booked day',
  returning: 'Going back',
  hours: 'Our hours',
  limits: 'Possible days',
  address: 'Ask address',
};

export function Reply({
  id,
  stopped,
  human,
  owner,
  ready,
  send,
}: {
  id: string;
  /** Who stopped the messages. Null: nobody did. */
  stopped: string | null;
  human: boolean;
  owner: string | null;
  ready: { key: string; text: string; en: string }[];
  send: (text: string, anyway: boolean) => Promise<unknown>;
}) {
  const [text, setText] = useState(() => drafts.read(id));
  const type = (words: string) => {
    setText(words);
    drafts.keep(id, words);
  };
  const [promise, setPromise] = useState(false);
  /** The ready reply that was put in last, in English, for whoever does not read the customer's language. */
  const [means, setMeans] = useState('');
  const { busy, error, run, forget } = useAction();
  const field = useRef<HTMLTextAreaElement>(null);
  if (stopped)
    return (
      <p className="flag reply-stopped">
        <Icon name="stop" />
        {stopped}. Nobody can message them, the desk included.
      </p>
    );

  async function submit(anyway: boolean) {
    if (busy || owner || !text.trim()) return;
    setPromise(false);
    let asked = false;
    const fine = await run(() =>
      send(text.trim(), anyway).catch((e) => {
        // Not a failure but a question back: the server found words that read like money.
        asked = e instanceof ApiError && e.message === 'looks_like_a_promise';
        if (!asked) throw e;
      }),
    );
    setPromise(asked);
    if (!fine || asked) return; // the text stays for them to change
    type('');
    setMeans('');
    field.current?.focus();
  }
  // Behind what is typed already, never in its place. Nothing goes out: they read it, change it and press Send.
  function fill(words: string, english: string) {
    setMeans(english === words ? '' : english);
    type([text.trim(), words].filter(Boolean).join(' '));
    setPromise(false);
    forget();
    field.current?.focus();
  }
  const change = () => {
    setPromise(false);
    field.current?.focus();
  };
  function key(e: KeyboardEvent) {
    // Enter also ends a word while Hindi or Tamil is typed through an input method. That Enter is not ours.
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void submit(false);
  }
  return (
    <form
      className="reply"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void submit(false);
      }}
    >
      {!owner && (
        <div className="ready" role="group" aria-label="Ready replies, in the customer's language">
          {ready.map((r) => (
            <button key={r.key} type="button" title={r.en} onClick={() => fill(r.text, r.en)}>
              {READY[r.key]}
            </button>
          ))}
        </div>
      )}
      <label className="visually-hidden" htmlFor="reply">
        Message to the customer
      </label>
      <textarea
        id="reply"
        ref={field}
        rows={2}
        maxLength={1000}
        value={text}
        readOnly={Boolean(owner)}
        aria-describedby="reply-help"
        onKeyDown={key}
        onChange={(e) => {
          type(e.target.value);
          setPromise(false);
          forget();
        }}
        placeholder={owner ? `${owner} has this chat` : 'Write to the customer'}
      />
      <button className="primary" disabled={!text.trim() || busy || Boolean(owner)}>
        <Icon name="send" />
        Send
      </button>
      {/* Not disabled when a colleague takes the chat over: that would throw the cursor out of a half-written sentence. */}
      <p id="reply-help" className={owner && text ? 'error' : 'note'} role="status">
        {!owner
          ? `${human ? '' : 'Writing here takes over the chat. '}${means && text ? `In English: ${means}` : 'Enter sends, Shift and Enter makes a new line.'}`
          : text
            ? `${owner} has this chat now, so your text was not sent. It stays here until you take the chat over.`
            : `${owner} has this chat. Take it over to write.`}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {promise && (
        <Ask question="This reads like a promise about money. Send it anyway?" warning="If you do, the timeline notes it with your name." no={change}>
          <button type="button" onClick={change}>
            Change text
          </button>
          <button type="button" className="danger" onClick={() => void submit(true)}>
            Send anyway
          </button>
        </Ask>
      )}
    </form>
  );
}
