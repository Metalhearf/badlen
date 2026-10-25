/**
 * The shape of the course without its text, for readers outside the Learn area:
 * `course.json` is hundreds of kilobytes per language and lazy. A copy, inventoried by
 * `courseOutline.test.ts`.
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
