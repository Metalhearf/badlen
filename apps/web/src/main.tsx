// IBM Plex Sans for text (its Latin letters and figures: index.css, from IBM's own files), JetBrains Mono for codes.
import '@fontsource/ibm-plex-sans/latin-ext-400.css';
import '@fontsource/ibm-plex-sans/latin-ext-500.css';
import '@fontsource/ibm-plex-sans/latin-ext-600.css';
import '@fontsource/ibm-plex-sans/extra-400.css';
import '@fontsource/ibm-plex-sans/extra-500.css';
import '@fontsource/ibm-plex-sans/extra-600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import './index.css';
// Ahead of i18n, which reads the stored language as it loads.
import { STATIC_DEMO, startStaticDemo } from './demo/staticDemo';
import { i18nReady } from './i18n';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { adoptLegacyKeys } from './lib/storage';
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

// The first visit fetched its language before its service worker existed, so the worker
// never saw it pass: hand it what was loaded, and it keeps what it caches on first use.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !navigator.serviceWorker.controller) {
  void navigator.serviceWorker.ready.then((registration) => {
    const urlsToCache = performance.getEntriesByType('resource').map((entry) => entry.name);
    registration.active?.postMessage({ type: 'CACHE_URLS', payload: { urlsToCache } });
  });
}

adoptLegacyKeys();
if (STATIC_DEMO) startStaticDemo();

// Neither waits for the locale: both travel beside it.
startSessionCheck();
preloadRoute(location.pathname);
await i18nReady;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
