// App shell and routes. The pages are placeholders: the screens are still to be built (see CLAUDE.md, "Web app").
// Routing is by path, with no router library: four screens do not need one.
import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { Placeholder } from './pages/Placeholder.tsx';

export function App() {
  const path = window.location.pathname;
  if (path.startsWith('/c/')) {
    return <Placeholder title="Customer chat" todo="WhatsApp-style chat for the token in the URL: messages, quick-reply chips, live updates over SSE, voice-call overlay." />;
  }
  if (path.startsWith('/console/')) {
    return <Placeholder title="Conversation" todo="Chat, per-shipment timeline, trace view, evidence card, takeover and manual actions." />;
  }
  if (path.startsWith('/console')) {
    return <Placeholder title="Ops console" todo="Login, live list with filters, metrics tiles, reliability panel, brand settings." />;
  }
  return <Landing />;
}

function Landing() {
  const [health, setHealth] = useState<string>('checking...');
  useEffect(() => {
    api.health().then((h) => setHealth(`server ok, eval hooks ${h.eval_hooks ? 'on' : 'off'}, LLM ${h.llm}`)).catch(() => setHealth('server not reachable'));
  }, []);
  return (
    <main className="page">
      <h1>Dellivery NDR Rescue</h1>
      <p>An agent that saves failed COD deliveries over chat and writes the outcome back to the TMS.</p>
      <p className="status">{health}</p>
      <ul>
        <li><a href="/console">Ops console</a></li>
        <li><a href="/health">Health check</a></li>
      </ul>
    </main>
  );
}
