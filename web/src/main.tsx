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

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
