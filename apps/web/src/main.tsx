// Two self-hosted typefaces: IBM Plex Sans for text, JetBrains Mono for figures.
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import './index.css';
import { i18nReady } from './i18n';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startSessionCheck } from './auth/AuthProvider';
import { preloadRoute } from './routeChunks';

// Dev safety net: a service worker left over from a production build once served
// on this same origin (e.g. a LAN IP) would intercept the dev server with stale,
// non-existent asset hashes and 404. In dev, proactively unregister any SW and
// drop its caches so the dev server is always served fresh.
if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  void navigator.serviceWorker
    .getRegistrations()
    .then((regs) => regs.forEach((r) => void r.unregister()));
  if ('caches' in window)
    void caches.keys().then((keys) => keys.forEach((k) => void caches.delete(k)));
}

// Neither waits for the locale: both travel beside it.
startSessionCheck();
preloadRoute(location.pathname);
await i18nReady;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
