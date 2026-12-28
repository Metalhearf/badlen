// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { YEAR_FIGURES, citedFigures, formatFigure, type YearFigure } from './yearFigures';

/**
 * The course cites a year's figures as `{{fig.key}}` so that a finance law is one edit in
 * `yearFigures.ts`. A figure typed out again in a lesson would stay behind on that day, so
 * none may be: only amounts that happen to equal one, and mean something else, are let
 * through, by the lesson they stand in.
 */
const COINCIDENCES: Partial<Record<YearFigure, string[]>> = {
  // A rent, a reserve, a sum spread over a year, and the home-services ceiling.
  ldds: ['nu-ou-meuble', 'services-et-dons', 'support-de-reserve', 'investissement-programme'],
  // A loan and a purchase price.
  peaCap: ['cout-complet', 'rendement-brut-net'],
  lifeReducedRatePremiums: ['cout-complet', 'rendement-brut-net'],
  // A bare-ownership discount and the duty between siblings.
  debtRatio: ['nue-propriete', 'droits-de-succession'],
};

type Course = {
  chapters: { lessons: { id: string; example?: string }[] }[];
  examples: Record<string, Record<string, string>>;
};
const LOCALES = ['fr', 'en'] as const;
const courseOf = (locale: string): Course =>
  JSON.parse(
    readFileSync(join(__dirname, '..', 'i18n', 'locales', locale, 'course.json'), 'utf8'),
  ) as Course;
const KEYS = Object.keys(YEAR_FIGURES) as YearFigure[];

describe.each(LOCALES)('the %s course and the year figures', (locale) => {
  const course = courseOf(locale);
  // Each place a string sits, named by its lesson when it has one.
  const places: [where: string, text: string][] = [
    ...course.chapters.flatMap((c) =>
      c.lessons.map((l) => [l.id, JSON.stringify(l)] as [string, string]),
    ),
    ['examples', JSON.stringify(course.examples)],
    ['course', JSON.stringify({ ...course, chapters: [], examples: {} })],
  ];

  it('types out no figure the table carries', () => {
    const copies = KEYS.flatMap((key) => {
      const printed = formatFigure(key, locale).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
      const copy = new RegExp(`(?<![\\d.,\\u202f])${printed}(?!\\d)`);
      return places
        .filter(([where, text]) => copy.test(text) && !COINCIDENCES[key]?.includes(where))
        .map(([where]) => `${key} in ${where}`);
    });
    expect(copies).toEqual([]);
  });

  it('cites only figures the table has', () => {
    const named = places.flatMap(([, text]) =>
      [...text.matchAll(/\{\{fig\.(\w+)\}\}/g)].map((m) => m[1]),
    );
    expect(named.length).toBeGreaterThan(50);
    expect(named.filter((k) => k !== 'year' && !KEYS.includes(k as YearFigure))).toEqual([]);
  });
});

// Source: audit finding "Course, concept cards and pyramid give different numbers". The
// concept cards, the glossary and the pyramid are read beside the course, so they cite the
// table too: a figure typed there would stay behind on the day the course is updated.
describe.each(LOCALES)(
  'the %s concept cards, glossary and pyramid and the year figures',
  (locale) => {
    const read = (file: string) =>
      readFileSync(join(__dirname, '..', 'i18n', 'locales', locale, file), 'utf8');
    const learn = read('learn.json');
    const pyramid = JSON.stringify(
      (JSON.parse(read('advice.json')) as { pyramid: unknown }).pyramid,
    );

    it.each([
      ['learn.json', learn],
      ['the pyramid', pyramid],
    ])('types out no figure the table carries in %s', (_where, text) => {
      const copies = KEYS.filter((key) => {
        const printed = formatFigure(key, locale).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
        return new RegExp(`(?<![\\d.,\\u202f])${printed}(?!\\d)`).test(text);
      });
      expect(copies).toEqual([]);
    });

    it('cites only figures the table has', () => {
      const named = [...learn.matchAll(/\{\{fig\.(\w+)\}\}/g)].map((m) => m[1]);
      expect(named.length).toBeGreaterThan(5);
      expect(named.filter((k) => k !== 'year' && !KEYS.includes(k as YearFigure))).toEqual([]);
    });
  },
);

describe('the two languages', () => {
  it('cite the same figures in every lesson', () => {
    const [fr, en] = LOCALES.map((l) =>
      courseOf(l).chapters.flatMap((c) => c.lessons.map((x) => citedFigures(JSON.stringify(x)))),
    );
    expect(en).toEqual(fr);
  });

  it('print a figure the way the prose around it is written', () => {
    expect(formatFigure('flatTax', 'fr')).toBe('31,4 %');
    expect(formatFigure('flatTax', 'en')).toBe('31.4%');
    expect(formatFigure('livretA', 'fr')).toBe('22 950 €');
    expect(formatFigure('livretA', 'en')).toBe('€22,950');
    expect(formatFigure('flatTaxKeep', 'fr')).toBe('0,686');
    expect(formatFigure('debtRatio', 'en')).toBe('35%');
  });
});
