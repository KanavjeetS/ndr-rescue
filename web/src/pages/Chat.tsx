// The customer's side: a chat on a phone. Everything the agent says comes from the server; only the few words
// around it (the text box, "not sent") live here.
import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { Icon, Product } from '../icons.tsx';
import { clock, dayOf, dayWord } from '../labels.ts';
import { CallOverChat, langTag } from './VoiceCall.tsx';

type Message = { id: number; sender: 'customer' | 'agent' | 'ops'; text: string; created_at: string };
type Lang = 'en' | 'hinglish' | 'hi' | 'ta';
type ChatData = {
  brand: string;
  item: string;
  stand_in: boolean;
  state: string;
  language: Lang;
  human: boolean;
  messages: Message[];
  quick_replies: string[];
  voice_call: string | null;
};
/** A message on its way. `after` is the last message we knew of when it was sent. `id` stays the same when it is sent again: the
 *  first try may have arrived, and "Return it" heard twice would be a yes. */
type Sending = { key: number; id: string; text: string; after: number; failed: boolean };

const WORDS: Record<Lang, { type: string; send: string; team: string; joined: string; failed: string; offline: string }> = {
  en: {
    type: 'Type a message',
    send: 'Send',
    team: 'Dellivery team',
    joined: 'A person from our team is in this chat',
    failed: 'Not sent. Tap to try again',
    offline: 'No connection. Trying again.',
  },
  hinglish: {
    type: 'Message likhiye',
    send: 'Bhejein',
    team: 'Dellivery team',
    joined: 'Hamari team ab is chat mein hai',
    failed: 'Message nahi gaya. Dobara bhejne ke liye tap karein',
    offline: 'Connection nahi hai. Dobara koshish kar rahe hain.',
  },
  hi: {
    type: 'संदेश लिखिए',
    send: 'भेजें',
    team: 'Dellivery टीम',
    joined: 'हमारी टीम अब इस चैट में है',
    failed: 'संदेश नहीं गया। दोबारा भेजने के लिए टैप करें',
    offline: 'कनेक्शन नहीं है। दोबारा कोशिश कर रहे हैं।',
  },
  ta: {
    type: 'செய்தி எழுதுங்கள்',
    send: 'அனுப்பு',
    team: 'Dellivery குழு',
    joined: 'எங்கள் குழு இப்போது இந்த உரையாடலில் உள்ளது',
    failed: 'செய்தி செல்லவில்லை. மீண்டும் அனுப்ப தட்டவும்',
    offline: 'இணைப்பு இல்லை. மீண்டும் முயல்கிறோம்.',
  },
};

export function Chat({ token }: { token: string }) {
  const [chat, setChat] = useState<ChatData | null>(null);
  const [problem, setProblem] = useState<'' | 'missing' | 'offline'>('');
  const [sending, setSending] = useState<Sending[]>([]);
  const [draft, setDraft] = useState('');
  const [calling, setCalling] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const nextKey = useRef(1);

  // On a slow line two fetches can overtake each other. Only the last one asked for counts.
  const asked = useRef(0);
  const later = useRef<number>();
  const load = useCallback(async () => {
    const mine = ++asked.current;
    window.clearTimeout(later.current);
    try {
      const now = await api.chat(token);
      if (mine !== asked.current) return;
      setChat(now);
      setProblem('');
    } catch (err) {
      if (mine !== asked.current) return;
      const missing = (err as Error).message === 'chat not found';
      setProblem(missing ? 'missing' : 'offline');
      if (!missing) later.current = window.setTimeout(() => void load(), 4000); // the page says that it tries again
    }
  }, [token]);

  // The stream only says "something changed"; we then fetch the chat again. That also heals any missed event.
  useEffect(() => {
    let stream: EventSource;
    let retry: number | undefined;
    const connect = () => {
      stream = new EventSource(api.chatStreamUrl(token));
      stream.onopen = () => void load();
      stream.onmessage = () => void load();
      stream.onerror = () => {
        setProblem((p) => p || 'offline');
        // After an answer such as 502, in the minute of a deploy, the browser does not try again by itself.
        if (stream.readyState === EventSource.CLOSED) retry = window.setTimeout(connect, 3000);
      };
    };
    void load();
    connect();
    return () => {
      asked.current++;
      window.clearTimeout(retry);
      window.clearTimeout(later.current);
      stream.close();
    };
  }, [token, load]);

  // Once answered it no longer rings for the server, but the person is still on the phone.
  useEffect(() => {
    if (chat?.voice_call) setCalling(true);
  }, [chat?.voice_call]);

  // An open keyboard lies over the page on an iPhone and does not make it shorter. So the page is made as high as what is left.
  useEffect(() => {
    const view = window.visualViewport;
    const root = document.documentElement;
    if (!view) return;
    const fit = () => {
      if (view.scale > 1.05) return; // zoomed in with two fingers, not a keyboard
      root.style.setProperty('--screen', Math.round(view.height) + 'px');
      window.scrollTo(0, 0);
      end.current?.scrollIntoView({ block: 'end' });
    };
    view.addEventListener('resize', fit);
    return () => {
      view.removeEventListener('resize', fit);
      root.style.removeProperty('--screen');
    };
  }, []);

  // A sent message is ours to show until the server's list contains it.
  const messages = chat?.messages ?? [];
  const onTheWay = sending.filter((s) => !messages.some((m) => m.sender === 'customer' && m.id > s.after && m.text === s.text));
  const waiting = sending.some((s) => !s.failed);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, onTheWay.length, waiting]);
  useEffect(() => {
    if (chat) document.title = `${chat.brand} delivery`;
  }, [chat?.brand]);

  async function send(text: string, retry?: Sending) {
    text = text.trim();
    if (!text) return;
    const item: Sending = retry
      ? { ...retry, failed: false }
      : {
          key: nextKey.current++,
          id: Date.now().toString(36) + Math.random().toString(36).slice(2),
          text,
          after: messages.at(-1)?.id ?? 0,
          failed: false,
        };
    setSending((all) => [...all.filter((s) => s.key !== item.key), item]);
    try {
      await api.chatSend(token, text, item.id);
      await load();
      setSending((all) => all.filter((s) => s.key !== item.key));
    } catch {
      setSending((all) => all.map((s) => (s.key === item.key ? { ...s, failed: true } : s)));
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void send(draft);
    setDraft('');
  }

  if (problem === 'missing') {
    return (
      <main className="chat-empty">
        <h1>This chat link does not work</h1>
        <p>Open the link from your latest delivery message again.</p>
        <p>
          <a href="/">Go to the start page</a>
        </p>
      </main>
    );
  }
  if (!chat)
    return (
      <main className="chat-empty">
        <p role="status">{problem ? 'The chat cannot be reached. Trying again.' : 'Opening the chat'}</p>
      </main>
    );

  const words = WORDS[chat.language];
  return (
    <main className="chat" lang={langTag(chat.language)}>
      <header>
        <Product name={chat.item} away={problem === 'offline'} />
        <div>
          <h1>{chat.brand}</h1>
          <p>{chat.item}, delivery by Dellivery</p>
        </div>
      </header>
      {problem === 'offline' && (
        <p className="chat-offline" role="status">
          {words.offline}
        </p>
      )}

      {chat.stand_in && problem !== 'offline' && (
        <p className="chat-offline">Test chat on our stand-in for the TMS. The real sandbox gives no test parcels at the moment.</p>
      )}

      <div className="chat-log" role="log" aria-live="polite" tabIndex={0}>
        {messages.map((m, i) => (
          <Fragment key={m.id}>
            {(i === 0 || dayOf(m.created_at) !== dayOf(messages[i - 1].created_at)) && (
              <p className="chat-day">{dayWord(m.created_at, langTag(chat.language))}</p>
            )}
            <div className={'bubble ' + m.sender}>
              {m.sender === 'ops' && <b>{words.team}</b>}
              <p>{m.text}</p>
              <time dateTime={m.created_at}>{clock(m.created_at)}</time>
            </div>
          </Fragment>
        ))}
        {chat.human && chat.state !== 'OPTED_OUT' && (
          <p className="chat-notice">
            <Icon name="headset" />
            {words.joined}
          </p>
        )}
        {onTheWay.map((s) => (
          <div key={s.key} className={'bubble customer' + (s.failed ? ' failed' : ' unsent')}>
            <p>{s.text}</p>
            {s.failed && (
              <button type="button" onClick={() => void send(s.text, s)}>
                {words.failed}
              </button>
            )}
          </div>
        ))}
        {waiting && !chat.human && (
          <div className="bubble agent typing" aria-label="…">
            <i />
            <i />
            <i />
          </div>
        )}
        <div ref={end} />
      </div>

      <footer>
        {!waiting && chat.quick_replies.length > 0 && (
          <div className="chips">
            {chat.quick_replies.map((q) => (
              <button key={q} type="button" onClick={() => void send(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={submit}>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={words.type}
            aria-label={words.type}
            maxLength={1000}
            autoComplete="off"
            enterKeyHint="send"
          />
          <button className="primary" disabled={!draft.trim()}>
            <Icon name="send" />
            {words.send}
          </button>
        </form>
      </footer>

      {calling && <CallOverChat token={token} brand={chat.brand} language={chat.language} toChat={() => setCalling(false)} />}
    </main>
  );
}
