// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COURSE_LESSONS, COURSE_OUTLINE } from './courseOutline';

/**
 * `courseOutline.ts` copies the lesson list; this stops the copy drifting. Both languages:
 * a lesson id is the key progress is stored under. Read from disk, as
 * `apps/api/src/course/course.service.test.ts` does, to keep the prose out of the graph.
 */
const LOCALES = join(__dirname, '..', 'i18n', 'locales');

const outline = (locale: string): { slug: string; lessons: string[] }[] =>
  (
    JSON.parse(readFileSync(join(LOCALES, locale, 'course.json'), 'utf8')) as {
      chapters: { slug: string; lessons: { id: string }[] }[];
    }
  ).chapters.map((c) => ({ slug: c.slug, lessons: c.lessons.map((l) => l.id) }));

describe('the course outline', () => {
  it.each(['fr', 'en'])('matches the %s course, lesson for lesson', (locale) => {
    expect(COURSE_OUTLINE).toEqual(outline(locale));
  });

  it('never gives two lessons one id', () => {
    const ids = COURSE_OUTLINE.flatMap((c) => c.lessons);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('totals every lesson of it', () => {
    expect(COURSE_LESSONS).toBe(outline('fr').reduce((n, c) => n + c.lessons.length, 0));
  });
});
