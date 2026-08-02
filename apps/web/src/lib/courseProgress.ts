import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import { useAuth } from '../auth/AuthProvider';

/**
 * Course progress: which sections the reader ticked off and which quiz option they
 * picked. The store lives in the browser (localStorage, so ticking stays instant
 * and works offline) and mirrors to the API, which is the source of truth across
 * devices: four of the achievements are read off this progress and no others
 * (course_first_section, course_chapter_1, course_chapters_4, course_done, all four
 * reported from `components/learn/CourseView.tsx`), so without that mirror a cleared
 * browser would take those four badges with it. The count is pinned in
 * apps/api/src/achievements/signal-callers.test.ts.
 *
 * A tiny store with subscribers keeps the chapter reader and the contents page in
 * sync within the same tab.
 */
const READ_KEY = 'badlen:course:read';
const QUIZ_KEY = 'badlen:course:quiz';
const SEEDED_KEY = 'badlen:course:seeded';

/** Sections ticked off, by chapter slug. */
export type ReadState = Record<string, number[]>;
/** Option picked per question, by chapter slug then section index. */
export type QuizState = Record<string, Record<number, (number | null)[]>>;

interface Progress {
  read: ReadState;
  quiz: QuizState;
}

let state: Progress = { read: loadRead(), quiz: loadQuiz() };
const listeners = new Set<() => void>();

function parse(key: string): unknown {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function loadRead(): ReadState {
  const parsed = parse(READ_KEY);
  if (!parsed || typeof parsed !== 'object') return {};
  const out: ReadState = {};
  for (const [slug, list] of Object.entries(parsed as Record<string, unknown>)) {
    if (Array.isArray(list)) out[slug] = list.filter((n): n is number => typeof n === 'number');
  }
  return out;
}

function loadQuiz(): QuizState {
  const parsed = parse(QUIZ_KEY);
  if (!parsed || typeof parsed !== 'object') return {};
  return parsed as QuizState;
}

function commit(next: Partial<Progress>, { push = true } = {}) {
  state = { ...state, ...next };
  try {
    if (next.read) localStorage.setItem(READ_KEY, JSON.stringify(state.read));
    if (next.quiz) localStorage.setItem(QUIZ_KEY, JSON.stringify(state.quiz));
  } catch {
    // Private mode or a full quota: progress is best-effort.
  }
  if (push) schedulePush();
  for (const l of listeners) l();
}

// --- Server mirror -------------------------------------------------------------

// Pushing is off until the server state has been merged in, so an empty local
// store can never wipe a reader's progress, and off for good on the read-only
// demo account.
let canPush = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let hydrating: Promise<void> | null = null;

/** Debounced: ticking every section of a chapter in a row is one request. */
function schedulePush() {
  if (!canPush) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void api.put('/course/progress', { read: state.read, quiz: state.quiz }).catch(() => {
      // Offline or a restarting API: the local copy stands, and the next tick retries.
    });
  }, 800);
}

/** Union of the ticks: a section read on either side stays read. */
function mergeRead(local: ReadState, remote: ReadState): ReadState {
  const out: ReadState = {};
  for (const slug of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const union = new Set([...(local[slug] ?? []), ...(remote[slug] ?? [])]);
    out[slug] = [...union].sort((a, b) => a - b);
  }
  return out;
}

/** Answer by answer, this browser wins where it has a pick: it is the one the
 * reader just used. Elsewhere the server's answers fill in. */
function mergeQuiz(local: QuizState, remote: QuizState): QuizState {
  const out: QuizState = {};
  for (const slug of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const l = local[slug] ?? {};
    const r = remote[slug] ?? {};
    const sections: Record<number, (number | null)[]> = {};
    for (const key of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const si = Number(key);
      const lp = l[si] ?? [];
      const rp = r[si] ?? [];
      const len = Math.max(lp.length, rp.length);
      sections[si] = Array.from({ length: len }, (_, i) => lp[i] ?? rp[i] ?? null);
    }
    out[slug] = sections;
  }
  return out;
}

/** Stable stringification, so "same progress" does not depend on key order. */
function canonical(p: Progress): string {
  const sortKeys = (v: unknown): unknown => {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, val]) => [k, sortKeys(val)]),
      );
    }
    return v;
  };
  return JSON.stringify(sortKeys({ read: p.read, quiz: p.quiz }));
}

/**
 * Loads the stored progress and merges it with whatever this browser holds, once
 * per page load. This is also the migration path: a reader who progressed before
 * the server took over sees their ticks pushed on the first run.
 */
function syncCourseProgress({ canWrite }: { canWrite: boolean }): Promise<void> {
  hydrating ??= (async () => {
    try {
      const remote = await api.get<Progress>('/course/progress');
      const merged: Progress = {
        read: mergeRead(state.read, remote.read ?? {}),
        quiz: mergeQuiz(state.quiz, remote.quiz ?? {}),
      };
      const differs =
        canonical(merged) !== canonical({ read: remote.read ?? {}, quiz: remote.quiz ?? {} });
      commit(merged, { push: false });
      canPush = canWrite;
      if (differs) schedulePush();
    } catch {
      // No server progress available: the app keeps working on the local copy.
    }
  })();
  return hydrating;
}

/** Clears the reader's place, here and on the server. The course text is untouched. */
export async function resetCourseProgress(): Promise<void> {
  await api.del('/course/progress');
  commit({ read: {}, quiz: {} }, { push: false });
}

/** Mounted once by the Learn area: pulls the stored progress, then mirrors ticks. */
export function useCourseSync(): void {
  const { user } = useAuth();
  const canWrite = Boolean(user) && !user?.isDemo;
  useEffect(() => {
    if (!user) return;
    void syncCourseProgress({ canWrite });
  }, [user, canWrite]);
}

export function toggleSectionRead(slug: string, index: number) {
  const current = state.read[slug] ?? [];
  const next = current.includes(index)
    ? current.filter((i) => i !== index)
    : [...current, index].sort((a, b) => a - b);
  commit({ read: { ...state.read, [slug]: next } });
}

/** Ticks a section without ever unticking it (used when a quiz comes out right). */
export function markSectionRead(slug: string, index: number) {
  const current = state.read[slug] ?? [];
  if (current.includes(index)) return;
  commit({ read: { ...state.read, [slug]: [...current, index].sort((a, b) => a - b) } });
}

/** Ticks every section of a chapter, or clears them all when already complete. */
export function setChapterRead(slug: string, total: number, read: boolean) {
  commit({
    read: { ...state.read, [slug]: read ? Array.from({ length: total }, (_, i) => i) : [] },
  });
}

/** Records (or clears, with null) the option picked for one question. */
export function setQuizPick(slug: string, section: number, question: number, value: number | null) {
  const chapter = state.quiz[slug] ?? {};
  const picks = [...(chapter[section] ?? [])];
  picks[question] = value;
  commit({ quiz: { ...state.quiz, [slug]: { ...chapter, [section]: picks } } });
}

export function useProgress(): Progress {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => state,
    () => state,
  );
}

export const readCount = (s: ReadState, slug: string, total: number) =>
  (s[slug] ?? []).filter((i) => i < total).length;

export const isSectionRead = (s: ReadState, slug: string, index: number) =>
  (s[slug] ?? []).includes(index);

export const sectionPicks = (s: QuizState, slug: string, section: number): (number | null)[] =>
  s[slug]?.[section] ?? [];

/** Chapters whose every section is ticked off. Drives the course achievements. */
export const chaptersDone = (s: ReadState, chapters: { slug: string; total: number }[]): number =>
  chapters.filter((c) => c.total > 0 && readCount(s, c.slug, c.total) === c.total).length;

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

/**
 * Gives the demo visitor a course already under way: two chapters behind them, a
 * third in progress, and quiz answers including a couple of misses, so the
 * feature shows itself instead of starting empty. Runs once, and never on a
 * browser that already carries progress of its own.
 */
export function seedDemoProgress(
  chapters: { slug: string; sections: { quiz?: { answer: number; options: unknown[] }[] }[] }[],
) {
  if (Object.keys(state.read).length || Object.keys(state.quiz).length) return;
  if (chapters.length < 3) return;
  // Once per browser: someone who deliberately clears their progress should not
  // get the sample back on the next page load.
  try {
    if (localStorage.getItem(SEEDED_KEY)) return;
    localStorage.setItem(SEEDED_KEY, '1');
  } catch {
    return;
  }

  const right = (q: { answer: number }) => q.answer;
  const wrong = (q: { answer: number; options: unknown[] }) =>
    (q.answer + 1) % Math.max(1, q.options.length);

  const read: ReadState = {};
  const quiz: QuizState = {};

  // Two chapters done, the last of them with one miss, then a third under way.
  chapters.slice(0, 2).forEach((c, ci) => {
    read[c.slug] = c.sections.map((_, i) => i);
    quiz[c.slug] = {};
    c.sections.forEach((s, si) => {
      const missHere = ci === 1 && si === c.sections.length - 1;
      quiz[c.slug]![si] = (s.quiz ?? []).map((q, qi) =>
        missHere && qi === 0 ? wrong(q) : right(q),
      );
    });
  });

  const current = chapters[2]!;
  read[current.slug] = [0, 1];
  quiz[current.slug] = {};
  current.sections.forEach((s, si) => {
    const picks = (s.quiz ?? []).map((q, qi) => {
      if (si === 0) return right(q);
      if (si === 1) return qi === 0 ? right(q) : wrong(q);
      if (si === 2 && qi === 0) return wrong(q);
      return null;
    });
    if (picks.some((v) => v !== null)) quiz[current.slug]![si] = picks;
  });

  commit({ read, quiz });
}
