/**
 * The shape of the course, without a word of its text: which chapters exist and how many
 * sections each one holds.
 *
 * It exists for the readers outside the Learn area, which must not drag the course in:
 * `course.json` is hundreds of kilobytes per language and deliberately kept out of the
 * eager locale glob, and a settings card summarising progress would otherwise fetch the
 * whole course to print two numbers.
 *
 * It is a copy, so it is inventoried: `courseOutline.test.ts` reads both `course.json`
 * files and fails the day a chapter is added, renamed, reordered or resized.
 */
export const COURSE_OUTLINE: { slug: string; total: number }[] = [
  { slug: 'arithmetique-du-long-terme', total: 6 },
  { slug: 'risque-horizon-allocation', total: 6 },
  { slug: 'marches-cotes-propriete-et-creance', total: 6 },
  { slug: 'supports-et-enveloppes', total: 6 },
  { slug: 'immobilier-et-credit', total: 6 },
  { slug: 'actifs-numeriques-non-cote-tangibles', total: 6 },
  { slug: 'impot-du-foyer-et-transmission', total: 6 },
  { slug: 'flux-reserve-et-discipline', total: 6 },
];

/** Sections in the whole course: the denominator a share of it is read against. */
export const COURSE_SECTIONS = COURSE_OUTLINE.reduce((n, c) => n + c.total, 0);
