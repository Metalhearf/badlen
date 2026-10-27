// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A question whose right answer is the longest option is answered without reading: the
 * course used to be like that in 57 questions out of 96. The options of a question have to
 * be of comparable length, and across the course the right one may be the longest no more
 * often than chance allows.
 */
/** Longest over shortest option, in characters. */
const SPREAD = 1.25;
/** Share of questions whose right option is strictly the longest; chance is a third. */
const LONGEST_RIGHT = 0.4;

type Question = { question: string; options: string[]; answer: number };
type Chapter = { lessons: { id: string; quiz?: Question[] }[] };
const chaptersOf = (locale: string): Chapter[] =>
  (
    JSON.parse(readFileSync(join(__dirname, 'locales', locale, 'course.json'), 'utf8')) as {
      chapters: Chapter[];
    }
  ).chapters;

describe.each(['fr', 'en'])('the %s questions', (locale) => {
  const questions = chaptersOf(locale).flatMap((c) => c.lessons.flatMap((l) => l.quiz ?? []));

  it('give each question options of comparable length', () => {
    const uneven = questions.filter((q) => {
      const lengths = q.options.map((o) => o.length);
      return Math.max(...lengths) / Math.min(...lengths) > SPREAD;
    });
    expect(uneven.map((q) => q.question)).toEqual([]);
  });

  it('do not make the right answer the longest more often than chance', () => {
    const longest = questions.filter((q) => {
      const lengths = q.options.map((o) => o.length);
      const right = lengths[q.answer]!;
      return lengths.every((n, i) => i === q.answer || n < right);
    });
    expect(questions.length).toBeGreaterThan(0);
    expect(longest.length / questions.length).toBeLessThanOrEqual(LONGEST_RIGHT);
  });
});
