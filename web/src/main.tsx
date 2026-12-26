import React from 'react';
import { createRoot } from 'react-dom/client';
// Mukta covers Latin and Devanagari, Mukta Malar is its Tamil. Served by us, so no visitor is sent to a font host.
// These files say which letters each font has, so an English page does not load the Hindi and Tamil ones.
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';
import '@fontsource/mukta/700.css';
import '@fontsource/mukta-malar/400.css';
import '@fontsource/mukta-malar/600.css';
import '@fontsource/mukta-malar/700.css';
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
