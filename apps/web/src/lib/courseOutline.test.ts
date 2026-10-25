// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COURSE_OUTLINE, COURSE_SECTIONS } from './courseOutline';

/**
 * `courseOutline.ts` copies the chapter list; this stops the copy drifting. Both languages:
 * a slug is the key progress is stored under. Read from disk, as
 * `apps/api/src/course/course.service.test.ts` does, to keep the prose out of the graph.
 */
const LOCALES = join(__dirname, '..', 'i18n', 'locales');

const outline = (locale: string): { slug: string; total: number }[] =>
  (
    JSON.parse(readFileSync(join(LOCALES, locale, 'course.json'), 'utf8')) as {
      chapters: { slug: string; sections: unknown[] }[];
    }
  ).chapters.map((c) => ({ slug: c.slug, total: c.sections.length }));

describe('the course outline', () => {
  it.each(['fr', 'en'])('matches the %s course, chapter for chapter', (locale) => {
    expect(COURSE_OUTLINE).toEqual(outline(locale));
  });

  it('totals every section of it', () => {
    expect(COURSE_SECTIONS).toBe(outline('fr').reduce((n, c) => n + c.total, 0));
  });
});
