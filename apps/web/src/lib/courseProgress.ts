import { useEffect, useSyncExternalStore } from 'react';
import { ymd } from '@badlen/shared';
import { api } from './api';
import { readStored, readStoredJson, removeStored, writeStored, writeStoredJson } from './storage';
import { useAuth } from '../auth/AuthProvider';
import { fromLegacy, questionId, upgrade } from './courseLegacy';
import { currentReader } from './demoSession';

/**
 * Course progress: the lessons the reader went through, the option they last picked on
 * each question, and the questions they missed, which come back on a widening schedule.
 *
 * The store lives in the browser, so moving on stays instant and works offline, and mirrors
 * to the API, which is the source of truth across devices: the course achievements are
 * read off this progress, so without that mirror a cleared browser would take them with it.
 *
 * A tiny store with subscribers keeps the reader, the review and the contents page in sync
 * within the same tab.
 *
 * It belongs to one account: another signing in on this browser starts from nothing, so
 * neither the previous reader's place nor the demo's sample is ever merged into theirs and
 * pushed to their account.
 */
const KEY = 'badlen:course:lessons';
const OWNER_KEY = 'badlen:course:owner';
const SEEDED_KEY = 'badlen:course:seeded';

/** A missed question coming back: `step` into `REVIEW_DAYS`, on `due`, last reviewed `seen`. */
export interface Review {
  step: number;
  due: string;
  seen?: string;
}

export interface Progress {
  /** Lesson ids gone through. */
  done: string[];
  /** Option last picked, by question id (`lesson#index`). */
  answers: Record<string, number>;
  reviews: Record<string, Review>;
  /** Resets the server has counted, absent before the first. */
  resets?: number;
}

/** Days before a missed question comes back, step by step; right at the last step retires it. */
export const REVIEW_DAYS = [1, 3, 7];
/** Missed questions served in a day, however many are due. */
const REVIEWS_A_DAY = 4;

const EMPTY: Progress = { done: [], answers: {}, reviews: {} };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Whatever a store or the API hands back, cut down to the shape above. */
function sanitize(raw: unknown): Progress {
  if (!isRecord(raw)) return EMPTY;
  const done = Array.isArray(raw.done)
    ? raw.done.filter((v): v is string => typeof v === 'string')
    : [];
  const answers: Progress['answers'] = {};
  if (isRecord(raw.answers)) {
    for (const [q, pick] of Object.entries(raw.answers)) {
      if (Number.isInteger(pick)) answers[q] = pick as number;
    }
  }
  const reviews: Progress['reviews'] = {};
  if (isRecord(raw.reviews)) {
    for (const [q, r] of Object.entries(raw.reviews)) {
      if (!isRecord(r) || !Number.isInteger(r.step) || !isDay(r.due)) continue;
      reviews[q] = { step: r.step as number, due: r.due, ...(isDay(r.seen) && { seen: r.seen }) };
    }
  }
  const resets = Number.isSafeInteger(raw.resets) && (raw.resets as number) > 0;
  return upgrade({ done, answers, reviews, ...(resets && { resets: raw.resets as number }) });
}

let state: Progress = sanitize(readStoredJson(KEY));
// Progress stored with no owner predates owners and may be anyone's: the first reader drops it.
let owner = readStored(OWNER_KEY);
const listeners = new Set<() => void>();

function commit(next: Progress, { push = true } = {}) {
  state = next;
  // Best-effort: a refused store keeps the progress for this page and loses it on reload.
  writeStoredJson(KEY, state);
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

/**
 * The progress of whoever is signed in. Read during render, before any effect could act on
 * a previous reader's lessons; silent, since every subscriber is reading it in the same pass.
 */
function current(): Progress {
  const reader = currentReader();
  if (reader && reader !== owner) {
    owner = reader;
    state = EMPTY;
    canPush = false;
    hydrating = null;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = null;
    writeStored(OWNER_KEY, reader);
    writeStoredJson(KEY, EMPTY);
    removeStored(SEEDED_KEY);
  }
  return state;
}

/** Debounced: answering a run of questions is one request. */
function schedulePush() {
  if (!canPush) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void api
      .put<Stored | undefined>('/course/progress', { lessons: state })
      .then((stored) => {
        // Refused as older than a reset made elsewhere: the server's state replaces this one.
        const remote = sanitize(stored?.lessons);
        if (remote.resets !== state.resets) commit(remote, { push: false });
      })
      .catch(() => {
        // Offline or a restarting API: the local copy stands, and the next answer retries.
      });
  }, 800);
}

/** A retired review ranks last, so a stale copy cannot bring it back. */
const reviewRank = (r: Review) => (r.step >= REVIEW_DAYS.length ? '9999-12-31' : r.due);

/**
 * Lessons are a union: gone through on either side stays gone through. Answers: this
 * browser wins where it has a pick, being the one the reader just used. Reviews: the one
 * scheduled furthest out, which is the one answered last.
 */
function mergeProgress(local: Progress, remote: Progress): Progress {
  // Kept from before a reset made elsewhere: the reset wins.
  if (local.resets !== remote.resets) return remote;
  const reviews = { ...remote.reviews };
  for (const [q, r] of Object.entries(local.reviews)) {
    const other = reviews[q];
    if (!other || reviewRank(r) >= reviewRank(other)) reviews[q] = r;
  }
  return {
    ...remote,
    done: [...new Set([...remote.done, ...local.done])].sort(),
    answers: { ...remote.answers, ...local.answers },
    reviews,
  };
}

/** Stable stringification, so "same progress" does not depend on key order. */
function canonical(p: unknown): string {
  const sortKeys = (v: unknown): unknown => {
    if (Array.isArray(v)) return [...v].sort();
    if (isRecord(v)) {
      return Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, val]) => [k, sortKeys(val)]),
      );
    }
    return v;
  };
  return JSON.stringify(sortKeys(p));
}

interface Stored {
  read?: Record<string, number[]>;
  quiz?: Record<string, Record<string, (number | null)[]>>;
  /** Null until a lesson-aware browser first writes: `read` and `quiz` are then the place. */
  lessons?: unknown;
}

/** Loads the stored progress and merges it with whatever this browser holds, once per
 * page load. */
function syncCourseProgress({ canWrite }: { canWrite: boolean }): Promise<void> {
  current();
  const reader = owner;
  hydrating ??= (async () => {
    try {
      const stored = await api.get<Stored>('/course/progress');
      current();
      // Someone else signed in meanwhile: this answer is the previous reader's.
      if (owner !== reader) return;
      const migrating = stored.lessons == null;
      const remote = migrating
        ? fromLegacy(stored.read ?? {}, stored.quiz ?? {})
        : sanitize(stored.lessons);
      const merged = mergeProgress(state, remote);
      // Against what is stored, not its upgraded reading, so ids rewritten away get replaced.
      const differs =
        canonical(merged) !== canonical(migrating ? remote : stored.lessons) ||
        (migrating && merged.done.length > 0);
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
  const stored = await api.del<Stored | undefined>('/course/progress');
  commit(sanitize(stored?.lessons), { push: false });
}

/** Mounted once by the Learn area: pulls the stored progress, then mirrors answers. */
export function useCourseSync(): void {
  const { user } = useAuth();
  const canWrite = Boolean(user) && !user?.isDemo;
  useEffect(() => {
    if (!user) return;
    void syncCourseProgress({ canWrite });
  }, [user, canWrite]);
}

/** The reader's calendar day, UTC like every other day this product reads. */
const today = () => ymd(new Date());

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
};

/** Marks a lesson gone through; the progress after it, for the gesture to compare. */
export function completeLesson(id: string): Progress {
  if (!current().done.includes(id)) commit({ ...state, done: [...state.done, id].sort() });
  return state;
}

/** Records a pick in a lesson; a miss schedules the question for tomorrow. */
export function answerQuestion(question: string, pick: number, right: boolean) {
  current();
  const reviews = right
    ? state.reviews
    : { ...state.reviews, [question]: { step: 0, due: addDays(today(), REVIEW_DAYS[0]!) } };
  commit({ ...state, answers: { ...state.answers, [question]: pick }, reviews });
}

/** Records a review: right moves the question one step further out, wrong starts it over. */
export function answerReview(question: string, pick: number, right: boolean): Review {
  const day = today();
  const step = right ? (current().reviews[question]?.step ?? 0) + 1 : 0;
  const review: Review = {
    step,
    due: addDays(day, REVIEW_DAYS[Math.min(step, REVIEW_DAYS.length - 1)]!),
    seen: day,
  };
  commit({
    ...state,
    answers: { ...state.answers, [question]: pick },
    reviews: { ...state.reviews, [question]: review },
  });
  return review;
}

export function useProgress(): Progress {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    current,
    current,
  );
}

type Outline = { slug: string; lessons: string[] }[];

export const lessonsDone = (p: Progress, lessons: string[]) =>
  lessons.filter((id) => p.done.includes(id)).length;

/** Chapters whose every lesson is done. Drives the course achievements. */
export const chaptersDone = (p: Progress, chapters: Outline): number =>
  chapters.filter((c) => c.lessons.length > 0 && lessonsDone(p, c.lessons) === c.lessons.length)
    .length;

/** Overall percentage across every chapter, rounded to an integer. */
export function overallPercent(p: Progress, chapters: Outline): number {
  const total = chapters.reduce((n, c) => n + c.lessons.length, 0);
  if (!total) return 0;
  return Math.round((chapters.reduce((n, c) => n + lessonsDone(p, c.lessons), 0) / total) * 100);
}

/** Questions due today, oldest first, within what is left of the day's allowance. */
export function dueReviews(p: Progress, day = today()): string[] {
  const reviews = Object.entries(p.reviews);
  const left = REVIEWS_A_DAY - reviews.filter(([, r]) => r.seen === day).length;
  return reviews
    .filter(([, r]) => r.step < REVIEW_DAYS.length && r.due <= day)
    .sort(([qa, a], [qb, b]) => a.due.localeCompare(b.due) || qa.localeCompare(qb))
    .slice(0, Math.max(0, left))
    .map(([q]) => q);
}

/**
 * Whether the demo's course sample is still to be given: nothing read on this browser, and
 * never seeded, since someone who deliberately clears their progress should not get it back.
 */
export const demoSampleAhead = () =>
  !current().done.length && !Object.keys(state.answers).length && !readStored(SEEDED_KEY);

/** What the sample earns, ticked before the course is first opened, which seeds it. */
export const DEMO_SAMPLE_ACHIEVEMENTS = ['course_first_section', 'course_chapter_1'];

/**
 * Gives the demo visitor a course already under way, so the feature shows itself instead
 * of starting empty: two chapters done with two misses now due for review, then a third
 * chapter begun. Runs once, and never on a browser that already carries progress.
 */
export function seedDemoProgress(
  chapters: { lessons: { id: string; quiz?: { answer: number; options: unknown[] }[] }[] }[],
) {
  if (!demoSampleAhead() || chapters.length < 3) return;
  // A store that refuses the mark would hand the sample back on every load, so it is the
  // write and not the read that decides whether to seed at all.
  if (!writeStored(SEEDED_KEY, '1')) return;

  const done: string[] = [];
  const answers: Progress['answers'] = {};
  const reviews: Progress['reviews'] = {};
  const day = today();
  const walk = (lessons: (typeof chapters)[number]['lessons'], missEvery: number) =>
    lessons.forEach((lesson, li) => {
      done.push(lesson.id);
      (lesson.quiz ?? []).forEach((q, qi) => {
        const id = questionId(lesson.id, qi);
        const miss = missEvery > 0 && li % missEvery === missEvery - 1 && qi === 0;
        answers[id] = miss ? (q.answer + 1) % Math.max(1, q.options.length) : q.answer;
        if (miss) reviews[id] = { step: 0, due: day };
      });
    });
  walk(chapters[0]!.lessons, 8);
  walk(chapters[1]!.lessons, 0);
  walk(chapters[2]!.lessons.slice(0, 2), 0);

  commit({ done: done.sort(), answers, reviews });
}
