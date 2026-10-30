// The demonstration's server, in a worker of the page: PGlite, the schema's migrations, then the real AppModule.
import { PGlite } from '@electric-sql/pglite';
import { migrations } from 'virtual:migrations';

// Only a cross-origin-isolated page has it, and Prisma's client names it in an instanceof.
globalThis.SharedArrayBuffer ??= class SharedArrayBuffer {};

// Quotes, ETF compositions, mail: nothing leaves the tab, whatever the server code asks.
const ownFetch = self.fetch.bind(self);
self.fetch = (input, init) =>
  new URL(input instanceof Request ? input.url : String(input), self.location.href).origin ===
  self.location.origin
    ? ownFetch(input, init)
    : Promise.reject(new TypeError('The demonstration sends no request out of this tab'));

const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
// unenv's process.env reads this object. Secrets are drawn per tab: nothing they guard outlives it.
// No NODE_ENV: production is the one setting that never seeds the demo account.
globalThis.__env__ = {
  DATABASE_URL: 'postgresql://demo@pglite/demo',
  JWT_ACCESS_SECRET: [...bytes(32)].map((b) => b.toString(16).padStart(2, '0')).join(''),
  SECRET_ENCRYPTION_KEY: btoa(String.fromCharCode(...bytes(32))),
  WEB_ORIGIN: self.location.origin,
  COOKIE_SECURE: 'false',
  DEMO_SEED_ENABLED: 'true',
  DEMO_SEED_LOCALE: new URL(self.location.href).searchParams.get('lang') ?? 'fr',
  REGISTRATION_ENABLED: 'false',
};

const step = (stage) => self.postMessage({ stage });
step('started');

globalThis.__pgliteReady = (async () => {
  // Handed over rather than located: the process shim makes PGlite think it runs under Node.
  const wasm = (name) => WebAssembly.compileStreaming(fetch(new URL(name, import.meta.url)));
  const [wasmModule, initdbWasmModule, fsBundle] = await Promise.all([
    wasm('./pglite.wasm'),
    wasm('./initdb.wasm'),
    fetch(new URL('./pglite.data', import.meta.url)).then((r) => r.blob()),
  ]);
  const db = await PGlite.create({ wasmModule, initdbWasmModule, fsBundle });
  for (const sql of migrations) await db.exec(sql);
  step('database');
  return db;
})();

const ready = import('./app.mjs').then(({ bootApi }) => bootApi());
ready.then(
  () => step('ready'),
  (e) => {
    console.error('the demonstration failed to start', e?.stack ?? e);
    step('failed');
  },
);

self.onmessage = async ({ data: { id, url, method, headers, body } }) => {
  try {
    const reply = await (await ready)({ url, method, headers, body });
    self.postMessage({ id, ...reply }, [reply.body]);
  } catch (e) {
    const body = new TextEncoder().encode(JSON.stringify({ message: String(e) })).buffer;
    self.postMessage({ id, status: 500, headers: [], body }, [body]);
  }
};
