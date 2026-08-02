import { BadRequestException, ValidationPipe, type ValidationError } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PutProgressDto } from './course.controller';
import { CourseService } from './course.service';

const USER = 'user-1';

/**
 * The one row this service reads and writes, held in memory. Nothing here filters, on
 * purpose: the whole question the file asks is what the sanitizer keeps, so the double
 * has to hand back exactly what was written to it.
 */
function makeService() {
  let row: { userId: string; read: unknown; quiz: unknown } | null = null;
  const prisma = {
    courseProgress: {
      findUnique: async () => row,
      upsert: async ({ create, update }: { create: object; update: object }) => {
        row = row ? { ...row, ...update } : { userId: USER, ...(create as typeof row) }!;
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
 * The claim under test is the one about keys: the docblock used to say unknown ones are
 * dropped, and a chapter slug is never checked at all, because the course text lives in
 * the web bundle and this process holds no list to measure a slug against.
 */
describe('CourseService.put, ce que le nettoyage garde', () => {
  it('garde un slug de chapitre dont le serveur n a jamais entendu parler', async () => {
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

  it('laisse tomber ce qui n a pas la forme, sans rien refuser', async () => {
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

  it('coupe aux plafonds au lieu de refuser', async () => {
    const { service } = makeService();
    const read: Record<string, number[]> = {};
    for (let i = 0; i < 45; i++) read[`c${i}`] = i === 0 ? [...Array(250).keys()] : [0];
    const out = await service.put(USER, { read });
    expect(Object.keys(out.read)).toHaveLength(40);
    expect(out.read.c0).toHaveLength(200);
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
describe('les plafonds tiennent le cours reel a distance', () => {
  interface Question {
    options: string[];
  }
  interface Section {
    quiz: Question[];
  }
  interface Chapter {
    slug: string;
    sections: Section[];
  }

  const LOCALES = join(__dirname, '..', '..', '..', '..', 'apps', 'web', 'src', 'i18n', 'locales');
  const chaptersOf = (locale: string): Chapter[] =>
    (
      JSON.parse(readFileSync(join(LOCALES, locale, 'course.json'), 'utf8')) as {
        chapters: Chapter[];
      }
    ).chapters;

  it('8 chapitres de 6 sections, 2 questions par section, 3 options par question', () => {
    for (const locale of ['fr', 'en']) {
      const chapters = chaptersOf(locale);
      expect(chapters, locale).toHaveLength(8);
      // A set rather than a max: the sentence says every chapter has six, so a single
      // chapter of five falsifies it just as much as one of forty.
      expect([...new Set(chapters.map((c) => c.sections.length))], locale).toEqual([6]);
      const sections = chapters.flatMap((c) => c.sections);
      expect([...new Set(sections.map((s) => s.quiz.length))], locale).toEqual([2]);
      const questions = sections.flatMap((s) => s.quiz);
      expect([...new Set(questions.map((q) => q.options.length))], locale).toEqual([3]);
    }
  });

  it('rend intacte la place d un lecteur qui a tout lu et tout repondu', async () => {
    // Every section of every chapter ticked, every question answered with its last
    // option: the largest state the real course can produce, and the highest index it
    // can name. A cap dropping under the course, or the course growing over a cap,
    // truncates this and the sentence at the head of course.service.ts stops holding.
    const { service } = makeService();
    const chapters = chaptersOf('fr');
    const read: Record<string, number[]> = {};
    const quiz: Record<string, Record<string, number[]>> = {};
    for (const chapter of chapters) {
      read[chapter.slug] = chapter.sections.map((_, i) => i);
      quiz[chapter.slug] = Object.fromEntries(
        chapter.sections.map((section, i) => [
          String(i),
          section.quiz.map((question) => question.options.length - 1),
        ]),
      );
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
describe('PUT /course/progress, le corps lui-meme', () => {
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

  it('refuse une troisieme carte a cote de read et quiz', async () => {
    expect((await throughPipe({ read: {}, quiz: {}, notes: {} })).refused).toEqual(['notes']);
  });

  it('accepte les deux cartes, et aucune des deux', async () => {
    for (const payload of [{ read: {}, quiz: {} }, {}]) {
      const { refused, body } = await throughPipe(payload);
      expect(refused).toEqual([]);
      expect(body).not.toBeNull();
    }
  });
});
