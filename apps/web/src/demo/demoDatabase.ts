/**
 * Which database the static demonstration opens, shared by the page and the worker that
 * bundles it (apps/demo/src/worker.mjs). A tab owns one, named by an id kept in its
 * `sessionStorage`: a reload reopens it, a new tab gets a copy of the pristine snapshot, and
 * a closed tab's is purged by a later start. Everything lives in this browser's IndexedDB.
 */

export const TAB_KEY = 'badlen-demo-tab';
/** A database untouched for this long belongs to a tab that was closed. */
const ABANDONED_MS = 24 * 60 * 60 * 1000;

/** The records, `tabs` by tab id and `pristine` by `pristineKey`, behind an interface a test can fake. */
export interface DemoStore {
  get<T>(area: 'tabs' | 'pristine', key: string): Promise<T | undefined>;
  put(area: 'tabs' | 'pristine', key: string, value: unknown): Promise<void>;
  delete(area: 'tabs' | 'pristine', key: string): Promise<void>;
  keys(area: 'tabs' | 'pristine'): Promise<string[]>;
}

interface TabRecord {
  version: string;
  lang: string;
  touched: number;
}

/** The directory name PGlite is given; its IndexedDB database is `/pglite/` plus this. */
export const dbNameOf = (tab: string) => `badlen-demo-${tab}`;

/** A snapshot is good for one build, one language and one day: the seed dates its data to that day. */
export const pristineKey = (version: string, lang: string, day: string) =>
  `${version}|${lang}|${day}`;

/** The tab's own id, kept in `session`, unless another tab holds it: a duplicated tab copies it. */
export async function claimTab(
  session: Pick<Storage, 'getItem' | 'setItem'>,
  locks: LockManager | undefined,
  fresh: () => string = () => crypto.randomUUID(),
): Promise<string> {
  const take = (id: string) =>
    new Promise<boolean>((resolve) => {
      if (!locks) return resolve(true);
      void locks.request(dbNameOf(id), { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        // Held until the tab closes: that is how a second tab sees this id is taken.
        return lock ? new Promise<never>(() => {}) : undefined;
      });
    });
  let id = session.getItem(TAB_KEY) ?? fresh();
  while (!(await take(id))) id = fresh();
  session.setItem(TAB_KEY, id);
  return id;
}

interface Who {
  tab: string;
  version: string;
  lang: string;
  day: string;
}

/**
 * Where this tab's database comes from: its own (same build and language), a copy of the
 * pristine snapshot, or nothing yet. Anything else on file for the tab is dropped first,
 * since a snapshot cannot be loaded over a directory that exists.
 */
export async function openTab(
  store: DemoStore,
  drop: (name: string) => Promise<void>,
  who: Who,
): Promise<{ from: 'tab' } | { from: 'pristine'; snapshot: Blob } | { from: 'build' }> {
  const record = await store.get<TabRecord>('tabs', who.tab);
  if (record?.version === who.version && record.lang === who.lang) return { from: 'tab' };
  await drop(dbNameOf(who.tab));
  const snapshot = await store.get<Blob>('pristine', pristineKey(who.version, who.lang, who.day));
  return snapshot ? { from: 'pristine', snapshot } : { from: 'build' };
}

/** Records the tab's database as in use, now. */
export const keepTab = (store: DemoStore, who: Who, now: number) =>
  store.put('tabs', who.tab, { version: who.version, lang: who.lang, touched: now });

/** The snapshot of a freshly seeded database, and no other: older builds' are dead weight. */
export async function keepPristine(store: DemoStore, key: string, snapshot: Blob): Promise<void> {
  await store.put('pristine', key, snapshot);
  for (const other of await store.keys('pristine')) {
    if (other !== key) await store.delete('pristine', other);
  }
}

/** Drops the tab's database, then its record: a database that would not go keeps being purged. */
export async function forgetTab(
  store: DemoStore,
  drop: (name: string) => Promise<void>,
  tab: string,
): Promise<void> {
  await drop(dbNameOf(tab));
  await store.delete('tabs', tab);
}

/** Forgets every other tab's database not touched for a day. Returns how many went. */
export async function purgeAbandoned(
  store: DemoStore,
  drop: (name: string) => Promise<void>,
  current: string,
  now: number,
): Promise<number> {
  let purged = 0;
  for (const tab of await store.keys('tabs')) {
    const record = await store.get<TabRecord>('tabs', tab);
    if (tab === current || (record && now - record.touched < ABANDONED_MS)) continue;
    try {
      await forgetTab(store, drop, tab);
      purged++;
    } catch {
      // Held open somewhere or refused: the next start tries again.
    }
  }
  return purged;
}

const STORES = ['tabs', 'pristine'] as const;
let opened: Promise<IDBDatabase> | undefined;
const open = () =>
  (opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('badlen-demo', 1);
    request.onupgradeneeded = () => STORES.forEach((s) => request.result.createObjectStore(s));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
const run = async <T>(
  area: (typeof STORES)[number],
  mode: IDBTransactionMode,
  act: (s: IDBObjectStore) => IDBRequest<T>,
) => {
  const request = act((await open()).transaction(area, mode).objectStore(area));
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const idbStore: DemoStore = {
  get: (area, key) => run(area, 'readonly', (s) => s.get(key)),
  put: async (area, key, value) => void (await run(area, 'readwrite', (s) => s.put(value, key))),
  delete: async (area, key) => void (await run(area, 'readwrite', (s) => s.delete(key))),
  keys: async (area) => (await run(area, 'readonly', (s) => s.getAllKeys())).map(String),
};

/** Deletes the IndexedDB database PGlite keeps for a directory name, once its holder has closed it. */
export const dropIdb = (name: string) =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(`/pglite/${name}`);
    request.onerror = () => reject(request.error);
    // Still open in a worker that is going: the request completes when it lets go.
    const giveUp = setTimeout(() => reject(new Error(`${name} is still open`)), 5000);
    request.onsuccess = () => {
      clearTimeout(giveUp);
      resolve();
    };
  });
