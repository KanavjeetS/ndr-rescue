// Which screen belongs to which address.
import { lazy, Suspense } from 'react';
import { useUrl } from './nav.ts';
import { Call } from './pages/Call.tsx';
import { Chat } from './pages/Chat.tsx';
import { Landing } from './pages/Landing.tsx';

/** The desk is most of our code. A customer on a phone, who only opens a chat, does not download it. */
const Console = lazy(() => import('./pages/Console.tsx').then((m) => ({ default: m.Console })));

export function App() {
  const { pathname } = useUrl();
  if (pathname.startsWith('/c/')) return <Chat token={pathname.slice(3)} />;
  if (pathname.startsWith('/call/')) return <Call token={pathname.slice(6)} />;
  if (pathname.startsWith('/console'))
    return (
      <Suspense fallback={<p className="case-empty">Opening the desk</p>}>
        <Console />
      </Suspense>
    );
  return <Landing />;
}
