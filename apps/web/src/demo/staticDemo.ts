/**
 * The static demonstration (`pnpm build:demo`, apps/demo): the API itself runs in a worker
 * of this page, on a database that lives in the tab, and every `/api` request the app makes
 * is answered there instead of crossing the network. The one module that reads
 * VITE_STATIC_DEMO; nothing else in the app knows how the answers arrive.
 */
import { toLocale } from '@badlen/shared';
import { PREF_LANG_KEY, readLangPref } from '../lib/preferences';
import { readStored, removeStored, writeStored } from '../lib/storage';
import { claimTab, dropIdb, forgetTab, idbStore, TAB_KEY } from './demoDatabase';
import type { Progress } from './demoDownload';

export const STATIC_DEMO = Boolean(import.meta.env.VITE_STATIC_DEMO);

/**
 * How far the worker has got: `started` once its code is in and it fetches PGlite, `preparing`
 * once those are down, `database` once the schema and data are there.
 */
export type DemoStage = 'loading' | 'started' | 'preparing' | 'database' | 'ready' | 'failed';
let stage: DemoStage = 'loading';
let downloaded: Progress | null = null;
const listeners = new Set<() => void>();
export const demoStage = () => stage;
/** A failure is final: the worker's later messages (`preparing`, `database`) must not bring the ring back. */
export const nextStage = (from: DemoStage, to: DemoStage): DemoStage =>
  from === 'failed' ? from : to;
/** Bytes of PGlite fetched so far, null before the worker reports any; one object per change. */
export const demoDownload = () => downloaded;
export function onDemoStage(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// At import, ahead of i18n in main.tsx: a first visit reads the demo in its browser's language.
if (STATIC_DEMO && readStored(PREF_LANG_KEY) === null) {
  writeStored(PREF_LANG_KEY, toLocale(navigator.language));
}

interface Reply {
  id: number;
  status: number;
  headers: [string, string][];
  body: ArrayBuffer;
}

// Umami's own switch: its script reads this key before every send (packages/brand/umami.ts is the sites' twin).
const COUNT_OFF_KEY = 'umami.disabled';
export const isCountingOff = () => readStored(COUNT_OFF_KEY) !== null;
export function setCountingOff(off: boolean): void {
  if (off) writeStored(COUNT_OFF_KEY, '1');
  else removeStored(COUNT_OFF_KEY);
}

/**
 * The audience counter, for page views only: Umami follows the router's `pushState` itself and
 * sends no figure or label. `data-domains` keeps localhost and any copy silent.
 */
function countVisits(): void {
  const tag = document.createElement('script');
  tag.defer = true;
  tag.src = 'https://umami.metalhearf.fr/stats.js';
  tag.dataset.websiteId = '8e2fcc79-8dda-48f7-b539-15785b246c81';
  tag.dataset.domains = 'demo.badlen.fr';
  tag.dataset.doNotTrack = 'true';
  document.head.append(tag);
}

let current: { worker: Promise<Worker>; tab: string } | null = null;

/**
 * Starts over from the pristine snapshot: this tab's database goes, and the reload that follows
 * finds none. The worker is stopped first, since a database cannot be deleted while open.
 */
export async function resetDemo(): Promise<void> {
  if (current) {
    (await current.worker).terminate();
    await forgetTab(idbStore, dropIdb, current.tab).catch(() => {
      // Still held: purged with the other abandoned ones, and this tab leaves it behind.
    });
  }
  removeStored(TAB_KEY, { session: true });
  location.reload();
}

export function startStaticDemo(): void {
  countVisits();
  const tab = claimTab(
    {
      getItem: (k) => readStored(k, { session: true }),
      setItem: (k, v) => void writeStored(k, v, { session: true }),
    },
    navigator.locks,
  );
  const worker = tab.then(
    (id) => new Worker(`/demo-api/worker.js?lang=${readLangPref()}&tab=${id}`, { type: 'module' }),
  );
  void tab.then((id) => (current = { worker, tab: id }));
  const pending = new Map<number, (reply: Reply) => void>();
  const jar = new Map<string, string>();
  let seq = 0;

  void worker.then((w) => {
    w.onmessage = ({
      data,
    }: MessageEvent<Reply | { stage: DemoStage } | { progress: Progress }>) => {
      if ('stage' in data) stage = nextStage(stage, data.stage);
      else if ('progress' in data) downloaded = data.progress;
      else {
        pending.get(data.id)?.(data);
        pending.delete(data.id);
        return;
      }
      listeners.forEach((fn) => fn());
    };
    // A script that never loads, or throws as it evaluates, says so only here.
    w.onerror = w.onmessageerror = () => {
      stage = 'failed';
      listeners.forEach((fn) => fn());
    };
  });

  async function answer(url: URL, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const id = ++seq;
    const reply = await new Promise<Reply>((resolve) => {
      pending.set(id, resolve);
      void worker.then((w) =>
        w.postMessage({
          id,
          url: url.href,
          method: init.method ?? 'GET',
          headers: [...headers],
          body: typeof init.body === 'string' ? init.body : undefined,
        }),
      );
    });
    // A Response built here drops Set-Cookie, so the jar reads it off the raw list.
    for (const [k, v] of reply.headers) {
      if (k.toLowerCase() !== 'set-cookie') continue;
      const [pair = '', ...attrs] = v.split(';');
      const [name = '', ...value] = pair.split('=');
      if (attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) jar.delete(name.trim());
      else jar.set(name.trim(), value.join('='));
    }
    const empty = reply.status === 204 || reply.status === 304;
    return new Response(empty ? null : reply.body, {
      status: reply.status,
      headers: reply.headers,
    });
  }

  // The visitor is signed in before anything else is asked, so the app's first question finds a session.
  const signedIn = answer(new URL('/api/auth/demo', location.href), { method: 'POST' });

  const network = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin === location.origin && url.pathname.startsWith('/api/'))
      return signedIn.then(() => answer(url, init));
    return network(input, init);
  };
}
