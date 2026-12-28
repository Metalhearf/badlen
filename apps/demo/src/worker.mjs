/* global DEMO_BUILD, DEMO_ASSET_BYTES -- both are esbuild defines, written by build.mjs */
// The demonstration's server, in a worker of the page: PGlite, the schema's migrations, then the real AppModule.
import { PGlite } from '@electric-sql/pglite';
import { migrations } from 'virtual:migrations';
import {
  dbNameOf,
  dropIdb,
  idbStore,
  keepPristine,
  keepTab,
  openTab,
  pristineKey,
  purgeAbandoned,
} from '../../web/src/demo/demoDatabase.ts';
import { expectedBytes, readCounting, sumProgress } from '../../web/src/demo/demoDownload.ts';

// Only a cross-origin-isolated page has it, and @nestjs/config names it in its list of built-ins.
globalThis.SharedArrayBuffer ??= class SharedArrayBuffer {};

// Quotes, ETF compositions, mail: nothing leaves the tab, whatever the server code asks.
const ownFetch = self.fetch.bind(self);
self.fetch = (input, init) =>
  new URL(input instanceof Request ? input.url : String(input), self.location.href).origin ===
  self.location.origin
    ? ownFetch(input, init)
    : Promise.reject(new TypeError('The demonstration sends no request out of this tab'));

const params = new URL(self.location.href).searchParams;
const lang = params.get('lang') ?? 'fr';
// A snapshot is good for one build and one day: the seed anchors its history to the day it ran.
const who = {
  tab: params.get('tab'),
  version: DEMO_BUILD,
  lang,
  day: new Date().toISOString().slice(0, 10),
};
const dataDir = `idb://${dbNameOf(who.tab)}`;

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
  DEMO_SEED_LOCALE: lang,
  REGISTRATION_ENABLED: 'false',
  // Shown and never used: the syncs screen fakes its reads, and this tab has no network.
  BANK_SYNC_ENABLED: 'true',
};

const step = (stage) => self.postMessage({ stage });
step('started');

// Streamed rather than handed to compileStreaming, so the loading screen can count the bytes.
// Handed over rather than located: the process shim makes PGlite think it runs under Node.
const assets = (async () => {
  const sum = sumProgress((progress) => self.postMessage({ progress }));
  const names = Object.keys(DEMO_ASSET_BYTES);
  names.forEach((name) => sum.expect(DEMO_ASSET_BYTES[name]));
  const [wasm, initdb, data] = await Promise.all(
    names.map(async (name) => {
      const response = await fetch(new URL(`./${name}`, import.meta.url));
      sum.expect(expectedBytes(response, DEMO_ASSET_BYTES[name]) - DEMO_ASSET_BYTES[name]);
      return readCounting(response, sum.add);
    }),
  );
  step('preparing');
  return {
    wasmModule: await WebAssembly.compile(wasm),
    initdbWasmModule: await WebAssembly.compile(initdb),
    fsBundle: new Blob([data]),
  };
})();
// Not durable per query: IndexedDB is rewritten in the background, and a first start seeds in memory.
const create = async (options) =>
  PGlite.create({ ...(await assets), relaxedDurability: true, ...options });

// The in-memory database of a first start, until the seeded result is stored and reopened.
let building;
globalThis.__pgliteReady = (async () => {
  const source = await openTab(idbStore, dropIdb, who).catch(() => ({ from: 'build' }));
  let db;
  try {
    if (source.from === 'tab') {
      db = await create({ dataDir });
      // A reload before the background write landed finds no directory, and PGlite makes an empty one.
      if (!(await db.query(`select to_regclass('public."User"') as t`)).rows[0].t) {
        await db.close();
        throw new Error('the tab database was never written');
      }
    } else if (source.from === 'pristine')
      db = await create({ dataDir, loadDataDir: source.snapshot });
    if (db) await keepTab(idbStore, who, Date.now());
  } catch (e) {
    // An unreadable or refused store is a first start, not a broken demo.
    console.warn('the demonstration could not reopen its database', e);
    db = undefined;
    await dropIdb(dbNameOf(who.tab)).catch(() => {});
  }
  if (!db) {
    db = building = await create();
    for (const step of migrations) await db.query(step.sql, step.params ?? []);
  }
  step('database');
  return db;
})();

// Once the seed has run: keep it as the snapshot every new tab starts from, and move on to the
// tab's own persistent copy. Before the first request, so none lands on the one being replaced.
async function settle(mem) {
  try {
    const snapshot = await mem.dumpDataDir('gzip');
    await keepPristine(idbStore, pristineKey(who.version, who.lang, who.day), snapshot);
    const db = await create({ dataDir, loadDataDir: snapshot });
    await keepTab(idbStore, who, Date.now());
    globalThis.__pgliteReady = Promise.resolve(db);
    await mem.close();
  } catch (e) {
    console.warn('the demonstration could not keep its database', e);
  }
}

const ready = import('./app.mjs')
  .then(({ bootApi }) => bootApi())
  .then(async (answer) => {
    if (building) await settle(building);
    return answer;
  });
ready.then(
  () => {
    step('ready');
    // A tab open for days keeps its database from being taken for an abandoned one.
    setInterval(() => keepTab(idbStore, who, Date.now()).catch(() => {}), 10 * 60 * 1000);
    purgeAbandoned(idbStore, dropIdb, who.tab, Date.now()).catch(() => {});
  },
  (e) => {
    console.error('the demonstration failed to start', e?.stack ?? e);
    step('failed');
  },
);

// Under relaxed durability PGlite answers before IndexedDB holds a change, and its own
// syncToFs() returns at once, so a reload right after a write could lose it. Writes wait for
// the filesystem's save before their answer. The sign-in is left out: every page load makes it.
const keptOverReload = (method, url) =>
  !/^(GET|HEAD)$/i.test(method) && new URL(url).pathname !== '/api/auth/demo';

self.onmessage = async ({ data: { id, url, method, headers, body } }) => {
  try {
    const reply = await (await ready)({ url, method, headers, body });
    if (keptOverReload(method, url)) {
      const db = await globalThis.__pgliteReady;
      await db.fs.syncToFs().catch((e) => console.warn('the demonstration could not save', e));
    }
    self.postMessage({ id, ...reply }, [reply.body]);
  } catch (e) {
    const body = new TextEncoder().encode(JSON.stringify({ message: String(e) })).buffer;
    self.postMessage({ id, status: 500, headers: [], body }, [body]);
  }
};
