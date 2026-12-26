import React from 'react';
import { createRoot } from 'react-dom/client';
// Mukta covers Latin and Devanagari, Mukta Malar is its Tamil. Served by us, so no visitor is sent to a font host.
import '@fontsource/mukta/latin-400.css';
import '@fontsource/mukta/latin-600.css';
import '@fontsource/mukta/latin-700.css';
import '@fontsource/mukta/devanagari-400.css';
import '@fontsource/mukta/devanagari-600.css';
import '@fontsource/mukta/devanagari-700.css';
import '@fontsource/mukta-malar/tamil-400.css';
import '@fontsource/mukta-malar/tamil-600.css';
import '@fontsource/mukta-malar/tamil-700.css';
import { App } from './App.tsx';
import './styles/base.css';
import './styles/landing.css';
import './styles/chat.css';
import './styles/console.css';
import './styles/list.css';
import './styles/case.css';
import './styles/numbers.css';

// We have published a new version since this page was opened, and the part it wants now is gone. The new page knows the new name.
// Once only: a part that still does not come is another trouble, and a page that reloads for ever helps nobody.
window.addEventListener('vite:preloadError', () => {
  const again = new URL(window.location.href);
  if (again.hash === '#again') return;
  again.hash = 'again';
  window.location.replace(again);
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
