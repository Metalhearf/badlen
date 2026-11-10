import { BadRequestException, ValidationPipe, type ValidationError } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client';
import { PutProgressDto } from './course.controller';
import { CourseService } from './course.service';

const USER = 'user-1';

/**
 * The one row this service reads and writes, held in memory. Nothing here filters, on
 * purpose: the whole question the file asks is what the sanitizer keeps, so the double
 * has to hand back exactly what was written to it.
 */
function makeService() {
  type Row = { userId: string; read: unknown; quiz: unknown; lessons: unknown };
  let row: Row | null = null;
  // What Postgres does with the two defaults and the null marker.
  const stored = (data: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v === Prisma.DbNull ? null : v]));
  const prisma = {
    courseProgress: {
      findUnique: async () => row,
      upsert: async ({ create, update }: { create: object; update: object }) => {
        row = row
          ? { ...row, ...stored(update as Record<string, unknown>) }
          : {
              read: {},
              quiz: {},
              lessons: null,
              ...stored(create as Record<string, unknown>),
              userId: USER,
            };
        return row;
      },
      deleteMany: async () => {
        const count = row ? 1 : 0;
        row = null;
        return { count };
      },
    },
  };
  return { service: new CourseService(prisma as never) };
}

/**
 * What the sanitizer lets through, asserted against the docblock above it.
 *
 * The claim under test is the one about keys: an unknown chapter slug is not dropped and
 * is never checked at all, because the course text lives in the web bundle and this
 * process holds no list to measure a slug against.
 */
describe('CourseService.put, what the cleaning keeps', () => {
  it('keeps a chapter slug the server has never heard of', async () => {
    const { service } = makeService();
    const out = await service.put(USER, {
      read: { 'pas-un-chapitre': [0, 2] },
      quiz: { 'pas-un-chapitre': { '0': [1] } },
    });
    expect(out.read).toEqual({ 'pas-un-chapitre': [0, 2] });
    expect(out.quiz).toEqual({ 'pas-un-chapitre': { '0': [1] } });
    // And it comes straight back on the next read, so nothing downstream drops it either.
    expect(await service.get(USER)).toEqual(out);
  });

  it('drops what does not have the shape, refusing nothing', async () => {
    const { service } = makeService();
    const out = await service.put(USER, {
      read: { pasUneListe: 'nope', chapitre: [2, 1.5, -1, 1000, 0, 2] },
      quiz: { chapitre: { pasUnIndex: [0], '1': [0, 'a', 3] } },
    });
    // The float, the negative, the out-of-range index and the duplicate all go; the
    // rest is deduplicated and sorted. A non-list value takes its key with it.
    expect(out.read).toEqual({ chapitre: [0, 2] });
    // A quiz section key has to read as a whole number, so that one *is* dropped, and a
    // pick that is not an index becomes null rather than taking the section with it.
    expect(out.quiz).toEqual({ chapitre: { '1': [0, null, 3] } });
  });

  it('cuts at the ceilings instead of refusing', async () => {
    const { service } = makeService();
    const read: Record<string, number[]> = {};
    for (let i = 0; i < 45; i++) read[`c${i}`] = i === 0 ? [...Array(250).keys()] : [0];
    const out = await service.put(USER, { read });
    expect(Object.keys(out.read)).toHaveLength(40);
    expect(out.read.c0).toHaveLength(200);
  });
});

describe('CourseService.put, the lessons', () => {
  it('reads the done list no further than four times its cap, before sorting it', async () => {
    const { service } = makeService();
    const done = [...Array<number>(8_000).fill(0), 'a'];
    const out = await service.put(USER, { lessons: { done, answers: {}, reviews: {} } });
    expect(out.lessons).toEqual({ done: [], answers: {}, reviews: {} });
  });

  it('writes the lessons alone and leaves the older maps for a rollback', async () => {
    const { service } = makeService();
    await service.put(USER, { read: { chapitre: [0] }, quiz: {} });
    const out = await service.put(USER, {
      lessons: { done: ['b', 'a'], answers: { 'a#0': 2 }, reviews: {} },
    });
    expect(out).toEqual({
      read: { chapitre: [0] },
      quiz: {},
      lessons: { done: ['a', 'b'], answers: { 'a#0': 2 }, reviews: {} },
    });
  });

  it('is null until a lesson-aware browser writes, so the browser converts the older maps', async () => {
    const { service } = makeService();
    expect((await service.get(USER)).lessons).toBeNull();
    await service.put(USER, { read: { chapitre: [0] } });
    expect((await service.get(USER)).lessons).toBeNull();
  });

  it('drops what does not have the shape, refusing nothing', async () => {
    const { service } = makeService();
    const out = await service.put(USER, {
      lessons: {
        done: ['a', 'a', 3, '', 'x'.repeat(121)],
        answers: { 'a#0': 1, 'a#1': 1.5, 'a#2': -1, 'a#3': '2' },
        reviews: {
          'a#0': { step: 1, due: '2026-11-02', seen: 'hier' },
          'a#1': { step: 99, due: '2026-11-02' },
          'a#2': { step: 0, due: 'demain' },
          'a#3': 'nope',
        },
        notes: 'ignored',
      },
    });
    expect(out.lessons).toEqual({
      done: ['a'],
      answers: { 'a#0': 1 },
      reviews: { 'a#0': { step: 1, due: '2026-11-02' } },
    });
  });
});

/**
 * "On all your devices": a reset deleted the row, so the next device to load merged its own
 * copy back in, and two tabs each replaced the whole state, losing the other's lessons.
 */
describe('CourseService, a reset and several devices', () => {
  const lessons = (done: string[], resets?: number) => ({
    done,
    answers: {},
    reviews: {},
    ...(resets && { resets }),
  });

  it('keeps every lesson two devices sent', async () => {
    const { service } = makeService();
    await service.put(USER, { lessons: lessons(['a']) });
    const out = await service.put(USER, { lessons: lessons(['b']) });
    expect(out.lessons?.done).toEqual(['a', 'b']);
  });

  it('counts the reset, and refuses what a device kept from before it', async () => {
    const { service } = makeService();
    await service.put(USER, { lessons: lessons(['a']) });
    expect((await service.reset(USER)).lessons).toEqual(lessons([], 1));

    const out = await service.put(USER, { lessons: lessons(['a', 'b']) });
    expect(out.lessons).toEqual(lessons([], 1));
    await service.put(USER, { lessons: lessons(['c'], 1) });
    expect((await service.get(USER)).lessons).toEqual(lessons(['c'], 1));
  });
});

/**
 * The four caps at the head of course.service.ts open on a sentence about the real
 * course, and the whole worth of that sentence is that no reader can ever meet one of
 * them. It said 'a few dozen sections each' where every chapter has six, which read as
 * the caps sitting just above a big course when each of them is in fact several times
 * over a small one.
 *
 * Both halves are checked here. The shape is read off the course text itself rather
 * than restated, and the caps are checked the way a reader meets them: the fullest
 * state the real course can produce goes through the sanitizer and has to come back
 * whole. The text lives in the web bundle, which is exactly what the sanitizer's own
 * docblock says makes this process unable to measure a slug, so it is read from disk.
 */
describe("the ceilings keep the real course at arm's length", () => {
  interface Question {
    options: string[];
  }
  interface Lesson {
    id: string;
    quiz: Question[];
  }
  interface Chapter {
    slug: string;
    lessons: Lesson[];
  }

  const LOCALES = join(__dirname, '..', '..', '..', '..', 'apps', 'web', 'src', 'i18n', 'locales');
  const chaptersOf = (locale: string): Chapter[] =>
    (
      JSON.parse(readFileSync(join(LOCALES, locale, 'course.json'), 'utf8')) as {
        chapters: Chapter[];
      }
    ).chapters;

  it('8 chapters, a few hundred lessons at most, one question of 3 options each', () => {
    for (const locale of ['fr', 'en']) {
      const chapters = chaptersOf(locale);
      expect(chapters, locale).toHaveLength(8);
      const lessons = chapters.flatMap((c) => c.lessons);
      expect(lessons.length, locale).toBeLessThanOrEqual(200);
      expect(Math.max(...lessons.map((l) => l.id.length)), locale).toBeLessThanOrEqual(60);
      expect([...new Set(lessons.map((l) => l.quiz.length))], locale).toEqual([1]);
      const questions = lessons.flatMap((l) => l.quiz);
      expect([...new Set(questions.map((q) => q.options.length))], locale).toEqual([3]);
    }
  });

  it('serves intact the place of a reader who has done and missed everything', async () => {
    // Every lesson done, every question answered with its last option and under review:
    // the largest state the real course can produce. A cap dropping under the course, or
    // the course growing over a cap, truncates this and the sentence at the head of
    // course.service.ts stops holding.
    const { service } = makeService();
    const lessons = chaptersOf('fr').flatMap((c) => c.lessons);
    const state = {
      done: lessons.map((l) => l.id).sort(),
      answers: Object.fromEntries(
        lessons.flatMap((l) => l.quiz.map((q, i) => [`${l.id}#${i}`, q.options.length - 1])),
      ),
      reviews: Object.fromEntries(
        lessons.flatMap((l) =>
          l.quiz.map((_, i) => [
            `${l.id}#${i}`,
            { step: 2, due: '2026-11-02', seen: '2026-10-26' },
          ]),
        ),
      ),
    };
    const out = await service.put(USER, { lessons: state });
    expect(out.lessons).toEqual(state);
  });

  it('still serves intact the fullest place stored by section', async () => {
    const { service } = makeService();
    const read: Record<string, number[]> = {};
    const quiz: Record<string, Record<string, number[]>> = {};
    for (const { slug } of chaptersOf('fr')) {
      read[slug] = [0, 1, 2, 3, 4, 5];
      quiz[slug] = Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [String(i), [2, 2]]));
    }
    const out = await service.put(USER, { read, quiz });
    expect(out.read).toEqual(read);
    expect(out.quiz).toEqual(quiz);
  });
});

/**
 * The tolerance stops at the sanitizer. The pipe is the one main.ts installs, options and
 * all, so what is refused here is what a request is refused.
 */
describe('PUT /course/progress, the body itself', () => {
  async function throughPipe(payload: object) {
    let refused: string[] = [];
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors: ValidationError[]) => {
        refused = errors.map((e) => e.property).sort();
        return new BadRequestException(refused);
      },
    });
    const body = (await pipe
      .transform(payload, { type: 'body', metatype: PutProgressDto })
      .catch(() => null)) as PutProgressDto | null;
    return { refused, body };
  }

  it('refuses a map beside read, quiz and lessons', async () => {
    expect((await throughPipe({ lessons: {}, notes: {} })).refused).toEqual(['notes']);
  });

  it('accepts each map, all three, and none', async () => {
    for (const payload of [
      { read: {}, quiz: {} },
      { lessons: {} },
      { read: {}, quiz: {}, lessons: {} },
      {},
    ]) {
      const { refused, body } = await throughPipe(payload);
      expect(refused).toEqual([]);
      expect(body).not.toBeNull();
    }
  });
});
