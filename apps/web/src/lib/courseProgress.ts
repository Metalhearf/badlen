import { useSyncExternalStore } from 'react';

/**
 * Course progress, kept locally: which sections the reader ticked off and which
 * quiz option they picked. It is a bookmark, not user data worth syncing to the
 * API, so localStorage is enough. A tiny store with subscribers keeps the
 * chapter reader and the contents page in sync within the same tab.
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

function commit(next: Partial<Progress>) {
  state = { ...state, ...next };
  try {
    if (next.read) localStorage.setItem(READ_KEY, JSON.stringify(state.read));
    if (next.quiz) localStorage.setItem(QUIZ_KEY, JSON.stringify(state.quiz));
  } catch {
    // Private mode or a full quota: progress is best-effort.
  }
  for (const l of listeners) l();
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
