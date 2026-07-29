import { useSyncExternalStore } from 'react';

/**
 * Reading progress for the course, kept locally: which sections the reader has
 * ticked off, per chapter. It is a bookmark, not user data worth syncing to the
 * API, so localStorage is enough. A tiny store with subscribers keeps the
 * chapter reader and the contents page in sync within the same tab.
 */
const KEY = 'badlen:course:read';

export type ReadState = Record<string, number[]>;

let state: ReadState = load();
const listeners = new Set<() => void>();

function load(): ReadState {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object') return {};
    const out: ReadState = {};
    for (const [slug, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(list)) out[slug] = list.filter((n): n is number => typeof n === 'number');
    }
    return out;
  } catch {
    return {};
  }
}

function commit(next: ReadState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode or a full quota: the bookmark is best-effort.
  }
  for (const l of listeners) l();
}

export function toggleSectionRead(slug: string, index: number) {
  const current = state[slug] ?? [];
  const next = current.includes(index)
    ? current.filter((i) => i !== index)
    : [...current, index].sort((a, b) => a - b);
  commit({ ...state, [slug]: next });
}

/** Ticks a section without ever unticking it (used when a quiz comes out right). */
export function markSectionRead(slug: string, index: number) {
  const current = state[slug] ?? [];
  if (current.includes(index)) return;
  commit({ ...state, [slug]: [...current, index].sort((a, b) => a - b) });
}

/** Ticks every section of a chapter, or clears them all when already complete. */
export function setChapterRead(slug: string, total: number, read: boolean) {
  commit({ ...state, [slug]: read ? Array.from({ length: total }, (_, i) => i) : [] });
}

export function useReadState(): ReadState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state,
  );
}

export const readCount = (s: ReadState, slug: string, total: number) =>
  (s[slug] ?? []).filter((i) => i < total).length;

export const isSectionRead = (s: ReadState, slug: string, index: number) =>
  (s[slug] ?? []).includes(index);

/** Overall percentage across every chapter, rounded to an integer. */
export function overallPercent(s: ReadState, chapters: { slug: string; total: number }[]): number {
  const total = chapters.reduce((n, c) => n + c.total, 0);
  if (!total) return 0;
  const done = chapters.reduce((n, c) => n + readCount(s, c.slug, c.total), 0);
  return Math.round((done / total) * 100);
}

/**
 * Where to send the reader next: the first chapter with unread sections, or
 * null once everything is ticked.
 */
export function nextUnread(
  s: ReadState,
  chapters: { slug: string; total: number }[],
): { slug: string; index: number } | null {
  for (const c of chapters) {
    for (let i = 0; i < c.total; i += 1) {
      if (!isSectionRead(s, c.slug, i)) return { slug: c.slug, index: i };
    }
  }
  return null;
}
