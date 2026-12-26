// The desk: its door, then one of four screens under a shared header.
import { useEffect, useState } from 'react';
import { api, LOGGED_OUT, setVisit, signedInAs, type Lost } from '../api.ts';
import { useLiveStatus } from '../live.ts';
import { follow, go, lastList, useUrl } from '../nav.ts';
import { Brands } from './Brands.tsx';
import { Conversation } from './Conversation.tsx';
import { forgetDrafts } from './Thread.tsx';
import { OpenDesk, PasswordForm, useOpenDesk } from './Enter.tsx';
import { Numbers } from './Numbers.tsx';
import { withScope } from './Scope.tsx';
import { Shipments } from './Shipments.tsx';

const ENDED: Record<Lost, string> = {
  nothing: 'Your visit has ended. Come in again to go on where you were.',
  message: 'Your visit has ended. Your message was not sent. Come in again and it is back in the box.',
  change: 'Your visit has ended. What you just did was not saved. Come in again, then repeat it.',
};

export function Console() {
  const { pathname, searchParams } = useUrl();
  const [me, setMe] = useState(signedInAs());
  /** What happened to the login without this person doing it. */
  const [news, setNews] = useState('');
  const live = useLiveStatus();
  useEffect(() => {
    // Any call that is refused (the login lasts 12 hours) brings the door back.
    const out = (e: Event) => {
      setMe('');
      setNews(ENDED[(e as CustomEvent<Lost>).detail]);
    };
    // The browser keeps one login for all its tabs. Somebody else who signs in in another tab takes this one over too, and
    // takeovers, messages and looks at personal data go on the timeline under a name. So nobody may be left to find out later.
    const elsewhere = () => {
      const now = signedInAs();
      if (now === me) return;
      setNews(
        !now
          ? 'Your visit was ended in another tab of this browser.'
          : me
            ? `You are now signed in as ${now}, not as ${me}. The login was changed in another tab of this browser.`
            : '',
      );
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
    setVisit('');
    void api.logout().catch(() => undefined); // takes the cookie away; without a connection it ends by itself after 12 hours
    forgetDrafts();
    lastList.find = '';
    setMe('');
    setNews('');
  };
  /** A guest who comes straight here begins with the test chats, where customers answer. Whoever was here before stays where they were. */
  const come = (guest: boolean) => {
    if (guest && !news && pathname === '/console' && !searchParams.size) go('/console?source=demo', true);
    setMe(signedInAs());
    setNews('');
  };
  if (!me) return <Login why={news} onDone={come} />;

  const id = /^\/console\/chat\/([\w-]+)/.exec(pathname)?.[1];
  // Whose chats and since when: the same on every screen, until somebody changes it.
  const scope = ['/console', '/console/numbers'].includes(pathname) ? searchParams : new URL(lastList.url, window.location.href).searchParams;
  /** Past the header and the filters: to the list, or to the heading of a screen without one. */
  const skip = () => (document.getElementById('list') ?? document.querySelector<HTMLElement>('main h1'))?.focus();
  const link = (href: string, label: string, here: boolean) => (
    <a href={href} onClick={follow} aria-current={here ? 'page' : undefined}>
      {label}
    </a>
  );
  return (
    <div className="desk">
      <button type="button" className="skip" onClick={skip}>
        {pathname === '/console' ? 'Skip to the shipments' : 'Skip to the content'}
      </button>
      <header className="desk-bar">
        <a className="wordmark" href="/" onClick={follow}>
          <Mark />
          Dellivery <span>NDR desk</span>
        </a>
        <nav aria-label="Console">
          {link(withScope('/console', scope), 'Shipments', pathname === '/console' || Boolean(id))}
          {link(withScope('/console/numbers', scope), 'Numbers', pathname === '/console/numbers')}
          {link('/console/brands', 'Brands', pathname === '/console/brands')}
        </nav>
        <p className={'live' + (live ? '' : ' down')} role="status">
          <i aria-hidden="true" />
          {live ? 'Live' : 'Reconnecting'}
        </p>
        <span className="who">
          <span className="visually-hidden">Signed in as </span>
          {me}
        </span>
        <button type="button" onClick={signOut}>
          Sign out
        </button>
        {news && (
          <p className="who-changed" role="alert">
            {news}{' '}
            <button type="button" onClick={() => setNews('')}>
              All right
            </button>
          </p>
        )}
      </header>
      {/* The name is part of the key: under another name the page loads again, because it may show a chat as mine that is not. */}
      {id ? (
        <Conversation key={id + me} id={id} />
      ) : pathname === '/console/numbers' ? (
        <Numbers />
      ) : pathname === '/console/brands' ? (
        <Brands />
      ) : (
        <Shipments />
      )}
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

function Login({ why, onDone }: { why: string; onDone: (guest: boolean) => void }) {
  const open = useOpenDesk();
  useEffect(() => {
    document.title = 'NDR desk';
  }, []);
  return (
    <main className="login">
      <div className="login-card">
        <h1>
          <Mark />
          NDR desk
        </h1>
        {why && (
          <p className="login-why" role="alert">
            {why}
          </p>
        )}
        {open === null ? (
          <p role="status">Checking the server</p>
        ) : open ? (
          <OpenDesk onDone={() => onDone(true)} />
        ) : (
          <PasswordForm onDone={() => onDone(false)} />
        )}
        <p className="note">
          <a href="/" onClick={follow}>
            Back to the start page
          </a>
        </p>
      </div>
    </main>
  );
}
