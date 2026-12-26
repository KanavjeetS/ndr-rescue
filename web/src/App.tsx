// Which screen belongs to which address, and what lies over and around all of them: the opening and the phone's status bar.
import { lazy, Suspense, useEffect } from 'react';
import { useUrl } from './nav.ts';
import { Opening } from './Opening.tsx';
import { Call } from './pages/Call.tsx';
import { Chat } from './pages/Chat.tsx';
import { Landing } from './pages/Landing.tsx';

/** The desk is most of our code. A customer on a phone, who only opens a chat, does not download it. */
const Console = lazy(() => import('./pages/Console.tsx').then((m) => ({ default: m.Console })));

/** Brownie above a chat and a call, whose top is brownie. Cream above everything else. The two colours of base.css. */
const barColour = (path: string) => (/^\/(c|call)\//.test(path) ? '#341a10' : '#fff6e8');

export function App() {
  const { pathname } = useUrl();
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', barColour(pathname));
  }, [pathname]);
  return (
    <>
      <Screen path={pathname} />
      <Opening />
    </>
  );
}

function Screen({ path }: { path: string }) {
  if (path.startsWith('/c/')) return <Chat token={path.slice(3)} />;
  if (path.startsWith('/call/')) return <Call token={path.slice(6)} />;
  if (path.startsWith('/console'))
    return (
      <Suspense fallback={<p className="case-empty">Opening the desk</p>}>
        <Console />
      </Suspense>
    );
  return <Landing />;
}
