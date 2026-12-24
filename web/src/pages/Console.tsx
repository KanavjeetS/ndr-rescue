// The desk: login, then one of four screens under a shared header.
import { useEffect, useState, type FormEvent } from 'react';
import { api, getToken, LOGGED_OUT, setToken } from '../api.ts';
import { useLiveStatus } from '../live.ts';
import { follow, useUrl } from '../nav.ts';
import { Brands } from './Brands.tsx';
import { Conversation } from './Conversation.tsx';
import { Numbers } from './Numbers.tsx';
import { Shipments } from './Shipments.tsx';

export function Console() {
  const { pathname } = useUrl();
  const [loggedIn, setLoggedIn] = useState(Boolean(getToken()));
  const live = useLiveStatus();
  // Any call that is refused (the login lasts 12 hours) brings the login form back.
  useEffect(() => {
    const out = () => setLoggedIn(false);
    window.addEventListener(LOGGED_OUT, out);
    return () => window.removeEventListener(LOGGED_OUT, out);
  }, []);
  if (!loggedIn) return <Login onDone={() => setLoggedIn(true)} />;

  const id = /^\/console\/chat\/([\w-]+)/.exec(pathname)?.[1];
  const link = (href: string, label: string, here: boolean) => <a href={href} onClick={follow} aria-current={here ? 'page' : undefined}>{label}</a>;
  return (
    <div className="desk">
      <header className="desk-bar">
        <a className="wordmark" href="/" onClick={follow}><Mark />Dellivery <span>NDR desk</span></a>
        <nav aria-label="Console">
          {link('/console', 'Shipments', pathname === '/console' || Boolean(id))}
          {link('/console/numbers', 'Numbers', pathname === '/console/numbers')}
          {link('/console/brands', 'Brands', pathname === '/console/brands')}
        </nav>
        <p className={'live' + (live ? '' : ' down')} role="status"><i aria-hidden="true" />{live ? 'Live' : 'Reconnecting'}</p>
        <button type="button" onClick={() => { setToken(''); setLoggedIn(false); }}>Sign out</button>
      </header>
      {id ? <Conversation key={id} id={id} /> : pathname === '/console/numbers' ? <Numbers /> : pathname === '/console/brands' ? <Brands /> : <Shipments />}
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

function Login({ onDone }: { onDone: () => void }) {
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
        <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" placeholder="Shown next to what you do" /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Sign in</button>
        <p className="note">The demo password is on the <a href="/" onClick={follow}>start page</a>.</p>
      </form>
    </main>
  );
}
