// Which screen belongs to which address.
import { useUrl } from './nav.ts';
import { Call } from './pages/Call.tsx';
import { Chat } from './pages/Chat.tsx';
import { Console } from './pages/Console.tsx';
import { Landing } from './pages/Landing.tsx';

export function App() {
  const { pathname } = useUrl();
  if (pathname.startsWith('/c/')) return <Chat token={pathname.slice(3)} />;
  if (pathname.startsWith('/call/')) return <Call token={pathname.slice(6)} />;
  if (pathname.startsWith('/console')) return <Console />;
  return <Landing />;
}
