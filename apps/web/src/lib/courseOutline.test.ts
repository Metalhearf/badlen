// @vitest-environment node
// Nothing here renders, so nothing here needs a browser.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COURSE_OUTLINE, COURSE_SECTIONS } from './courseOutline';

/**
 * `courseOutline.ts` copies the chapter list so a page outside the Learn area can
 * say how far a reader got without loading 228 kB of course text. A copy drifts, so
 * this is the inventory that stops it: add a chapter, rename a slug, reorder the
 * list or write a seventh section, and this test names what changed.
 *
 * Both languages are read, because a slug is the key progress is stored under: a
 * chapter whose French and English slugs differ would file a reader's ticks under
 * two names and count them once.
 *
 * The files are read from disk rather than imported, the way
 * `apps/api/src/course/course.service.test.ts` reads them: what is being checked is
 * the JSON as it ships, and importing it would put a quarter of a megabyte of prose
 * into this module graph for two numbers.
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
