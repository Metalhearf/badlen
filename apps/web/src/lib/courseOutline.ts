/**
 * The shape of the course, without a word of its text: which chapters exist and how
 * many sections each one holds.
 *
 * Everything that reads course progress inside the Learn area gets these counts for
 * free, because it is already holding the chapters (`components/learn/CourseView.tsx`
 * reads them off the `course` locale namespace). This list exists for the readers
 * that are not in the Learn area and must not drag it in: `course.json` is 228 kB per
 * language, deliberately kept out of the eager locale glob (`i18n/index.ts`), and the
 * settings card that summarises progress before offering to erase it would otherwise
 * fetch the whole course to say "14 sections out of 48".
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
