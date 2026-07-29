import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Sections ticked off, by chapter slug. */
export type ReadState = Record<string, number[]>;
/** Option picked per question, by chapter slug then section index. */
export type QuizState = Record<string, Record<string, (number | null)[]>>;

export interface CourseProgressPayload {
  read: ReadState;
  quiz: QuizState;
}

// The course has 8 chapters and a few dozen sections each; these caps are far
// above anything real and keep a hand-crafted request from bloating the row.
const MAX_CHAPTERS = 40;
const MAX_SECTIONS = 200;
const MAX_QUESTIONS = 20;
const MAX_INDEX = 999;

const isIndex = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_INDEX;

/** Keeps only what the shape allows: unknown keys, floats and oversized lists are
 * dropped rather than rejected, so a stale client can never lock the reader out. */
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
