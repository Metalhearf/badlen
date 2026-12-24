import { Inject, Injectable } from '@nestjs/common';
import { toJson } from '../common/json';
import { DB, type Db } from '../prisma/db';

/** Sections ticked off, by chapter slug. */
type ReadState = Record<string, number[]>;
/** Option picked per question, by chapter slug then section index. */
type QuizState = Record<string, Record<string, (number | null)[]>>;

/** Lessons gone through, last pick by question, and the missed questions coming back. */
interface LessonState {
  done: string[];
  answers: Record<string, number>;
  reviews: Record<string, { step: number; due: string; seen?: string }>;
  /** Resets so far, absent before the first: a state carrying another count predates one. */
  resets?: number;
}

export interface CourseProgressPayload {
  read: ReadState;
  quiz: QuizState;
  /** Null until a lesson-aware browser first writes; it converts `read` and `quiz` then. */
  lessons: LessonState | null;
}

// Before lessons, the course was 8 chapters of 6 sections, 2 questions a section, 3
// options a question. Every cap below sits well above that: 40 chapters for 8, 200 ticked
// sections in a chapter for 6, 20 picks in a section for 2, and a highest accepted index
// of 999 where the highest real one is 5. The lesson caps do the same for the course as
// it is now, at most a few hundred lessons and questions, ids of a few dozen characters,
// and three review steps. So none of them can ever cut a real reader's place short; what
// they stop is a hand-crafted request bloating the row. `course.service.test.ts` reads
// both `course.json` files and fails the day the course grows past one of them.
const MAX_CHAPTERS = 40;
const MAX_SECTIONS = 200;
const MAX_QUESTIONS = 20;
const MAX_INDEX = 999;
const MAX_LESSONS = 2000;
const MAX_ID = 120;
const MAX_STEP = 10;

const isIndex = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_INDEX;

/**
 * Keeps only what the shape allows, and drops rather than refuses, so a client sending
 * something this version does not understand still gets its place stored: a value that
 * is not a list goes and takes its key with it, an index that is not a whole number in
 * `[0, MAX_INDEX]` goes, a repeated index goes, and anything past the caps above is cut
 * off at them.
 *
 * The chapter slug itself is not among what is checked, and cannot be: the course text
 * and its section counts live in the web bundle rather than here (see
 * `achievements/registry.ts`, which is why the course criteria are signals), so this
 * process holds no list to measure a slug against. A slug nobody ever published is
 * stored and handed straight back on the next read, up to `MAX_CHAPTERS` of them. The
 * one key this file does drop is a quiz section, which has to read as a whole number.
 *
 * And the tolerance stops at the sanitizer: the body goes through the global pipe with
 * `forbidNonWhitelisted`, so a map other than `read`, `quiz` and `lessons` is a 400 naming it,
 * not a key quietly left behind. Both halves are pinned in `course.service.test.ts`.
 */
export function sanitizeRead(input: unknown): ReadState {
  if (!input || typeof input !== 'object') return {};
  const out: ReadState = {};
  for (const [slug, list] of Object.entries(input).slice(0, MAX_CHAPTERS)) {
    if (!Array.isArray(list)) continue;
    const idx = [...new Set(list.filter(isIndex))].sort((a, b) => a - b).slice(0, MAX_SECTIONS);
    out[slug] = idx;
  }
  return out;
}

export function sanitizeQuiz(input: unknown): QuizState {
  if (!input || typeof input !== 'object') return {};
  const out: QuizState = {};
  for (const [slug, sections] of Object.entries(input).slice(0, MAX_CHAPTERS)) {
    if (!sections || typeof sections !== 'object') continue;
    const bySection: Record<string, (number | null)[]> = {};
    for (const [section, picks] of Object.entries(sections).slice(0, MAX_SECTIONS)) {
      if (!isIndex(Number(section)) || !Array.isArray(picks)) continue;
      bySection[section] = picks.slice(0, MAX_QUESTIONS).map((p) => (isIndex(p) ? p : null));
    }
    out[slug] = bySection;
  }
  return out;
}

const isId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_ID;
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The same tolerance for the lesson state: what does not fit the shape goes, alone. */
export function sanitizeLessons(input: unknown): LessonState | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { done, answers, reviews, resets } = input as Record<string, unknown>;
  const out: LessonState = { done: [], answers: {}, reviews: {} };
  if (Number.isSafeInteger(resets) && (resets as number) > 0) out.resets = resets as number;
  if (Array.isArray(done)) {
    const kept = done.slice(0, MAX_LESSONS * 4).filter(isId);
    out.done = [...new Set(kept)].sort().slice(0, MAX_LESSONS);
  }
  if (answers && typeof answers === 'object') {
    for (const [q, pick] of Object.entries(answers).slice(0, MAX_LESSONS)) {
      if (isId(q) && isIndex(pick)) out.answers[q] = pick;
    }
  }
  if (reviews && typeof reviews === 'object') {
    for (const [q, r] of Object.entries(reviews).slice(0, MAX_LESSONS)) {
      if (!isId(q) || !r || typeof r !== 'object') continue;
      const { step, due, seen } = r as Record<string, unknown>;
      if (!Number.isInteger(step) || (step as number) < 0 || (step as number) > MAX_STEP) continue;
      if (!isDay(due)) continue;
      out.reviews[q] = { step: step as number, due, ...(isDay(seen) && { seen }) };
    }
  }
  return out;
}

const payload = (row: { read: unknown; quiz: unknown; lessons: unknown }) => ({
  read: sanitizeRead(row.read),
  quiz: sanitizeQuiz(row.quiz),
  lessons: sanitizeLessons(row.lessons),
});

/**
 * The reader's place in the course, stored server-side so it follows them across
 * browsers. The whole state travels in one row: it is always read and written
 * whole for a single user and never aggregated, so Json columns beat a row per lesson.
 */
@Injectable()
export class CourseService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async get(userId: string): Promise<CourseProgressPayload> {
    const row = await this.db.orm.public.CourseProgress.where({ userId }).first();
    if (!row) return { read: {}, quiz: {}, lessons: null };
    return {
      read: sanitizeRead(row.read),
      quiz: sanitizeQuiz(row.quiz),
      lessons: sanitizeLessons(row.lessons),
    };
  }

  /**
   * Replaces what the body carries and leaves the rest: a lesson-aware browser sends
   * `lessons` alone, so the older maps stay as they were for a rollback, and a browser
   * still on the old bundle sends `read` and `quiz`.
   *
   * `lessons` is merged into what is stored, since another tab or device may have written
   * since this one loaded: lessons by union, answers and reviews key by key. One that
   * carries another reset count is from before a reset and changes nothing; the answer
   * hands the browser the state to adopt instead.
   */
  async put(
    userId: string,
    body: { read?: unknown; quiz?: unknown; lessons?: unknown },
  ): Promise<CourseProgressPayload> {
    let lessons: LessonState | null | undefined;
    if (body.lessons !== undefined) {
      const row = await this.db.orm.public.CourseProgress.where({ userId }).first();
      const stored = sanitizeLessons(row?.lessons);
      lessons = sanitizeLessons(body.lessons);
      if ((lessons?.resets ?? 0) !== (stored?.resets ?? 0)) {
        return payload(row ?? { read: {}, quiz: {}, lessons: null });
      }
      if (stored && lessons) {
        lessons = {
          ...lessons,
          done: [...new Set([...stored.done, ...lessons.done])].sort(),
          answers: { ...stored.answers, ...lessons.answers },
          reviews: { ...stored.reviews, ...lessons.reviews },
        };
      }
    }
    const data = {
      ...(body.read !== undefined && { read: toJson(sanitizeRead(body.read)) }),
      ...(body.quiz !== undefined && { quiz: toJson(sanitizeQuiz(body.quiz)) }),
      ...(lessons !== undefined && { lessons: toJson(lessons) }),
    };
    const row = await this.db.orm.public.CourseProgress.upsert({
      create: { userId, ...data },
      update: data,
      conflictOn: ['userId'],
    });
    return payload(row);
  }

  /**
   * Back to a blank course: the reader keeps the text, loses their place. The row stays,
   * counting the reset, so a device still holding the old place drops it rather than send it back.
   */
  async reset(userId: string): Promise<CourseProgressPayload> {
    const row = await this.db.orm.public.CourseProgress.where({ userId }).first();
    const resets = (sanitizeLessons(row?.lessons)?.resets ?? 0) + 1;
    const data = {
      read: toJson({}),
      quiz: toJson({}),
      lessons: toJson({ done: [], answers: {}, reviews: {}, resets }),
    };
    return payload(
      await this.db.orm.public.CourseProgress.upsert({
        create: { userId, ...data },
        update: data,
        conflictOn: ['userId'],
      }),
    );
  }
}
