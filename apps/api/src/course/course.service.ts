import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Sections ticked off, by chapter slug. */
type ReadState = Record<string, number[]>;
/** Option picked per question, by chapter slug then section index. */
type QuizState = Record<string, Record<string, (number | null)[]>>;

export interface CourseProgressPayload {
  read: ReadState;
  quiz: QuizState;
}

// The course is 8 chapters of 6 sections, 2 questions a section, 3 options a question,
// and both locales carry that same shape. Every cap below sits well above it: 40
// chapters for 8, 200 ticked sections in a chapter for 6, 20 picks in a section for 2,
// and a highest accepted index of 999 where the highest real one is 5. So none of them
// can ever cut a real reader's place short; what they stop is a hand-crafted request
// bloating the row. `course.service.test.ts` reads both `course.json` files and fails
// the day the course grows past one of them.
const MAX_CHAPTERS = 40;
const MAX_SECTIONS = 200;
const MAX_QUESTIONS = 20;
const MAX_INDEX = 999;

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
 * `forbidNonWhitelisted`, so a third map next to `read` and `quiz` is a 400 naming it,
 * not a key quietly left behind. Both halves are pinned in `course.service.test.ts`.
 */
function sanitizeRead(input: unknown): ReadState {
  if (!input || typeof input !== 'object') return {};
  const out: ReadState = {};
  for (const [slug, list] of Object.entries(input).slice(0, MAX_CHAPTERS)) {
    if (!Array.isArray(list)) continue;
    const idx = [...new Set(list.filter(isIndex))].sort((a, b) => a - b).slice(0, MAX_SECTIONS);
    out[slug] = idx;
  }
  return out;
}

function sanitizeQuiz(input: unknown): QuizState {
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

/**
 * The reader's place in the course, stored server-side so it follows them across
 * browsers. The whole state travels in one row: it is always read and written
 * whole for a single user and never aggregated, so two Json columns beat a row
 * per section.
 */
@Injectable()
export class CourseService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string): Promise<CourseProgressPayload> {
    const row = await this.prisma.courseProgress.findUnique({ where: { userId } });
    if (!row) return { read: {}, quiz: {} };
    return { read: sanitizeRead(row.read), quiz: sanitizeQuiz(row.quiz) };
  }

  /** Replaces the stored state. The client owns the merge (it holds the full
   * state in memory), so a partial write would lose ticks. */
  async put(
    userId: string,
    body: { read?: unknown; quiz?: unknown },
  ): Promise<CourseProgressPayload> {
    const read = sanitizeRead(body.read);
    const quiz = sanitizeQuiz(body.quiz);
    await this.prisma.courseProgress.upsert({
      where: { userId },
      create: { userId, read, quiz },
      update: { read, quiz },
    });
    return { read, quiz };
  }

  /** Back to a blank course: the reader keeps the text, loses their place. */
  async reset(userId: string): Promise<CourseProgressPayload> {
    await this.prisma.courseProgress.deleteMany({ where: { userId } });
    return { read: {}, quiz: {} };
  }
}
