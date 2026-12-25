// The desk: login, then one of four screens under a shared header.
import { useEffect, useState, type FormEvent } from 'react';
import { api, LOGGED_OUT, setToken, signedInAs, type Lost } from '../api.ts';
import { useLiveStatus } from '../live.ts';
import { follow, lastList, useUrl } from '../nav.ts';
import { Brands } from './Brands.tsx';
import { Conversation, forgetDrafts } from './Conversation.tsx';
import { Numbers } from './Numbers.tsx';
import { withScope } from './Scope.tsx';
import { Shipments } from './Shipments.tsx';

const ENDED: Record<Lost, string> = {
  nothing: 'Your login has ended. Sign in to go on where you were.',
  message: 'Your login has ended. Your message was not sent. Sign in and it is back in the box.',
  change: 'Your login has ended. What you just did was not saved. Sign in, then do it again.',
};

export function Console() {
  const { pathname, searchParams } = useUrl();
  const [me, setMe] = useState(signedInAs());
  /** What happened to the login without this person doing it. */
  const [news, setNews] = useState('');
  const live = useLiveStatus();
  useEffect(() => {
    // Any call that is refused (the login lasts 12 hours) brings the login form back.
    const out = (e: Event) => {
      setMe('');
      setNews(ENDED[(e as CustomEvent<Lost>).detail]);
    };
    // The browser keeps one login for all its tabs. Somebody else who signs in in another tab takes this one over too, and
    // takeovers, messages and looks at personal data go on the timeline under a name. So nobody may be left to find out later.
    const elsewhere = () => {
      const now = signedInAs();
      if (now === me) return;
      setNews(!now ? 'Your login was ended in another tab of this browser.' : me ? `You are now signed in as ${now}, not as ${me}. The login was changed in another tab of this browser.` : '');
      setMe(now);
    };
    window.addEventListener(LOGGED_OUT, out);
    window.addEventListener('storage', elsewhere);
    return () => {
      window.removeEventListener(LOGGED_OUT, out);
      window.removeEventListener('storage', elsewhere);
    };
  }, [me]);
  const signOut = () => {
    setToken('');
    forgetDrafts();
    lastList.find = '';
    setMe('');
    setNews('');
  };
  if (!me) return <Login why={news} onDone={() => { setMe(signedInAs()); setNews(''); }} />;

  const id = /^\/console\/chat\/([\w-]+)/.exec(pathname)?.[1];
  // Whose chats and since when: the same on every screen, until somebody changes it.
  const scope = ['/console', '/console/numbers'].includes(pathname) ? searchParams : new URL(lastList.url, window.location.href).searchParams;
  /** Past the header and the filters: to the list, or to the heading of a screen without one. */
  const skip = () => (document.getElementById('list') ?? document.querySelector<HTMLElement>('main h1'))?.focus();
  const link = (href: string, label: string, here: boolean) => <a href={href} onClick={follow} aria-current={here ? 'page' : undefined}>{label}</a>;
  return (
    <div className="desk">
      <button type="button" className="skip" onClick={skip}>{pathname === '/console' ? 'Skip to the shipments' : 'Skip to the content'}</button>
      <header className="desk-bar">
        <a className="wordmark" href="/" onClick={follow}><Mark />Dellivery <span>NDR desk</span></a>
        <nav aria-label="Console">
          {link(withScope('/console', scope), 'Shipments', pathname === '/console' || Boolean(id))}
          {link(withScope('/console/numbers', scope), 'Numbers', pathname === '/console/numbers')}
          {link('/console/brands', 'Brands', pathname === '/console/brands')}
        </nav>
        <p className={'live' + (live ? '' : ' down')} role="status"><i aria-hidden="true" />{live ? 'Live' : 'Reconnecting'}</p>
        <span className="who"><span className="visually-hidden">Signed in as </span>{me}</span>
        <button type="button" onClick={signOut}>Sign out</button>
        {news && <p className="who-changed" role="alert">{news} <button type="button" onClick={() => setNews('')}>All right</button></p>}
      </header>
      {/* The name is part of the key: under another name the page loads again, because it may show a chat as mine that is not. */}
      {id ? <Conversation key={id + me} id={id} /> : pathname === '/console/numbers' ? <Numbers /> : pathname === '/console/brands' ? <Brands /> : <Shipments />}
    </div>
  );
}

/** The desk's sign: a parcel, drawn with three strokes. */
const Mark = () => (
  <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" />
    <path d="M8 12l8-4.5 8 4.5v8.5L16 25l-8-4.500z M8 12l8 4.500 8-4.500 M16 16.500V25" />
  </svg>
);

function Login({ why, onDone }: { why: string; onDone: () => void }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Sign in to the NDR desk'; }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      setToken((await api.login(name.trim() || 'ops', password)).token);
      onDone();
    } catch (err) {
      const m = (err as Error).message;
      setError(m === 'wrong password' ? 'That password is not right.' : m.startsWith('too many') ? 'Too many wrong passwords. Wait a minute, then try again.' : 'The server is not answering. Try again.');
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <form onSubmit={submit}>
        <h1><Mark />NDR desk</h1>
        {why && <p className="login-why" role="alert">{why}</p>}
        <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" placeholder="Shown next to what you do" /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Sign in</button>
        <p className="note">The demo password is on the <a href="/" onClick={follow}>start page</a>.</p>
      </form>
    </main>
  );
}
