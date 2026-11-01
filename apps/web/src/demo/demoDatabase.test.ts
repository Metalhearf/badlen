// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  claimTab,
  dbNameOf,
  forgetTab,
  keepPristine,
  keepTab,
  openTab,
  pristineKey,
  purgeAbandoned,
  TAB_KEY,
  type DemoStore,
} from './demoDatabase';

function fakeStore(): DemoStore & { rows: Map<string, unknown> } {
  const rows = new Map<string, unknown>();
  const at = (a: string, k: string) => `${a}/${k}`;
  return {
    rows,
    get: async (a, k) => rows.get(at(a, k)) as never,
    put: async (a, k, v) => void rows.set(at(a, k), v),
    delete: async (a, k) => void rows.delete(at(a, k)),
    keys: async (a) =>
      [...rows.keys()].filter((k) => k.startsWith(`${a}/`)).map((k) => k.slice(a.length + 1)),
  };
}
const session = (initial?: string) => {
  const kept = new Map(initial ? [[TAB_KEY, initial]] : []);
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  };
};
const who = { tab: 'a', version: 'v1', lang: 'fr', day: '2026-11-01' };
const DAY = 24 * 60 * 60 * 1000;

describe('the tab-scoped demonstration database', () => {
  it('keeps a tab’s id across reloads and gives a duplicated tab one of its own', async () => {
    const held = new Set<string>();
    const locks = {
      request: (name: string, _o: unknown, run: (l: object | null) => unknown) => {
        const free = !held.has(name);
        held.add(name);
        return Promise.resolve(run(free ? {} : null));
      },
    } as unknown as LockManager;
    const first = session();
    const id = await claimTab(first, locks, () => 'one');
    expect(id).toBe('one');
    expect(first.getItem(TAB_KEY)).toBe('one');
    // A copy of the first tab's sessionStorage: the id is taken, so it draws another.
    let n = 0;
    const copy = session('one');
    expect(await claimTab(copy, locks, () => `other${++n}`)).toBe('other1');
    expect(copy.getItem(TAB_KEY)).toBe('other1');
  });

  it('reopens its own database for the same build and language, and builds or copies otherwise', async () => {
    const store = fakeStore();
    const dropped: string[] = [];
    const drop = async (name: string) => void dropped.push(name);

    expect(await openTab(store, drop, who)).toEqual({ from: 'build' });
    await keepTab(store, who, 1);
    expect(await openTab(store, drop, who)).toEqual({ from: 'tab' });

    // Another build left a database under this id: it goes, and the snapshot is what opens.
    const snapshot = new Blob(['dump']);
    await keepPristine(store, pristineKey('v2', 'fr', who.day), snapshot);
    dropped.length = 0;
    expect(await openTab(store, drop, { ...who, version: 'v2' })).toEqual({
      from: 'pristine',
      snapshot,
    });
    expect(dropped).toEqual([dbNameOf('a')]);
  });

  it('keeps one snapshot, the newest', async () => {
    const store = fakeStore();
    await keepPristine(store, 'old', new Blob(['1']));
    await keepPristine(store, 'new', new Blob(['2']));
    expect(await store.keys('pristine')).toEqual(['new']);
  });

  it('purges the databases of tabs untouched for a day, never the current one', async () => {
    const store = fakeStore();
    const now = 10 * DAY;
    await keepTab(store, { ...who, tab: 'old' }, now - 2 * DAY);
    await keepTab(store, { ...who, tab: 'recent' }, now - DAY / 2);
    await keepTab(store, { ...who, tab: 'me' }, now - 5 * DAY);
    const dropped: string[] = [];
    const purged = await purgeAbandoned(store, async (n) => void dropped.push(n), 'me', now);
    expect(purged).toBe(1);
    expect(dropped).toEqual([dbNameOf('old')]);
    expect((await store.keys('tabs')).sort()).toEqual(['me', 'recent']);
  });

  it('forgets a tab’s database and record on reset, so the next start copies the snapshot', async () => {
    const store = fakeStore();
    await keepTab(store, who, 1);
    await keepPristine(store, pristineKey(who.version, who.lang, who.day), new Blob(['x']));
    const dropped: string[] = [];
    await forgetTab(store, async (n) => void dropped.push(n), 'a');
    expect(dropped).toEqual([dbNameOf('a')]);
    expect((await openTab(store, async () => {}, who)).from).toBe('pristine');
  });

  it('leaves a record behind when its database would not go, to be purged later', async () => {
    const store = fakeStore();
    await keepTab(store, who, 1);
    await expect(forgetTab(store, () => Promise.reject(new Error('open')), 'a')).rejects.toThrow();
    expect(await store.keys('tabs')).toEqual(['a']);
  });
});
