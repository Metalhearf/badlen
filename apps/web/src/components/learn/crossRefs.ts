/**
 * Cross references between the surfaces of the Learn area, for the ideas that more than
 * one of them covers.
 *
 * The sibling of `bridges.ts`, and deliberately built the same way. A cross reference
 * states a fact about the content ("this card is the short form of that course section")
 * which does not change with the language, so it is authored once, in code, and only its
 * wording is translated. A translator can neither break a link nor forget to port one,
 * and no locale string carries markup or a URL.
 *
 * The reason it exists: the 4 % rule was covered on the course, the concept cards and the
 * glossary alike, the concept card was the most visible and the least careful of them, and
 * none of the three cited the others. So a reader who met the rule on the card had no way
 * of reaching the section that develops it, or the two glossary terms that qualify it,
 * except by knowing they were there. Pointing at them is cheaper and more honest than
 * copying them, because the copy is what goes stale. The Monte Carlo tab joined them as a
 * fourth place the same rule is covered, and is wired the same way in both directions.
 *
 * Each entry carries the target's title in both languages. That does double duty: it is
 * the visible label of the link, and it is the integrity anchor, so retitling or
 * reordering the passage a reference was written for fails `crossRefs.test.ts` instead of
 * quietly moving the link onto its neighbour.
 */

/** A place in the Learn area a passage can point at. */
export type CrossRef =
  | {
      to: 'course';
      /** Chapter slug, the same one `/apprendre/cours/:slug` resolves. */
      chapter: string;
      /** Section index within the chapter, the identity `lib/courseProgress` uses. */
      section: number;
      title: [fr: string, en: string];
    }
  /**
   * A term of the vocabulary, by its wording in both languages. Still called `glossary`
   * after the tab of that name was folded into the concept cards, because that is what
   * the reference means: a definition, wherever the page chooses to render it.
   */
  | { to: 'glossary'; term: [fr: string, en: string] }
  /**
   * A simulator, by the registry slug `/outils/:slug` resolves. The only kind of
   * reference that leaves the Learn area, and the only one whose title is not a
   * passage: it is the tool's own heading, `tools.registry.<key>.title`.
   */
  | { to: 'tool'; slug: string; title: [fr: string, en: string] };

const WITHDRAWAL_RATE: CrossRef = {
  to: 'glossary',
  term: ['Taux de retrait', 'Withdrawal rate'],
};
const SEQUENCE_RISK: CrossRef = {
  to: 'glossary',
  term: ['Risque de séquence', 'Sequence risk'],
};
const SPENDING_THE_CAPITAL: CrossRef = {
  to: 'course',
  chapter: 'risque-horizon-allocation',
  section: 5,
  title: ['Consommer le capital', 'Spending the capital'],
};
const HORIZON_AND_SEQUENCE: CrossRef = {
  to: 'course',
  chapter: 'risque-horizon-allocation',
  section: 3,
  title: ['Horizon, séquence et désensibilisation', 'Horizon, sequence and de-risking'],
};
/**
 * The Monte Carlo simulator, offered from every passage that states the 4 % rule or
 * names the sequence. Those passages say that the order of the returns decides the
 * outcome; that is where a reader watches it happen on their own net worth.
 *
 * A reference rather than a bridge (`bridges.ts`), even though it points at a tool,
 * because the two glossary terms have to offer it as well and a bridge only knows how
 * to hang off a course section or a concept card.
 */
const MONTE_CARLO: CrossRef = {
  to: 'tool',
  slug: 'monte-carlo',
  title: ['Et si les marchés ne font pas la moyenne ?', 'What if the markets do not average out?'],
};

/** Concept-card cross references, keyed by the index of the card in `learn.concepts.list`. */
export const CONCEPT_CROSS_REFS: Record<number, CrossRef[]> = {
  // "Horizon et risque". The card says equities swing in the short term and rise in the
  // long one, which is the claim the simulator draws: the spread of where a portfolio
  // lands, and how much of it the horizon closes.
  6: [MONTE_CARLO],
  // "La règle des 4 %". The card states the rule and now its 3 % counterpart; the section
  // is where the arithmetic is worked, the two terms are where the withdrawal rate is
  // defined and where the reason 3 % is safer already lives, and the Monte Carlo page is
  // where the "without depleting it" of the card stops being an assertion.
  10: [SPENDING_THE_CAPITAL, WITHDRAWAL_RATE, SEQUENCE_RISK, MONTE_CARLO],
};

/** Course cross references, keyed by `${chapter slug}#${section index}` like the bridges. */
export const COURSE_CROSS_REFS: Record<string, CrossRef[]> = {
  'risque-horizon-allocation#3': [MONTE_CARLO],
  'risque-horizon-allocation#5': [WITHDRAWAL_RATE, SEQUENCE_RISK, MONTE_CARLO],
};

/**
 * The two passages the Objectifs page points at, and the only references in this file
 * that are read from outside the Learn area.
 *
 * They are declared here rather than beside the page for one reason: this file carries
 * the integrity check, so retitling either passage fails `crossRefs.test.ts` instead of
 * quietly moving the link onto a neighbouring section. The page renders them with its
 * own small link, since the Learn area's renderer reads the lazily loaded `learn`
 * namespace and the Objectifs chunk has no business pulling the course text in.
 *
 * `CUSHION_INFLATION` is where the top band of the slider sends a reader: the section
 * that states a guarantee covers the nominal and never the value, which is exactly what
 * "part of that savings could be better invested" means. `CUSHION_RESERVE` is the
 * section the whole feature is about, and it is what the under-funded case links to.
 */
export const CUSHION_INFLATION: CrossRef = {
  to: 'course',
  chapter: 'arithmetique-du-long-terme',
  section: 1,
  title: ["Nominal, réel, pouvoir d'achat", 'Nominal, real, purchasing power'],
};
export const CUSHION_RESERVE: CrossRef = {
  to: 'course',
  chapter: 'flux-reserve-et-discipline',
  section: 2,
  title: ['La réserve de précaution', 'The precautionary reserve'],
};

/**
 * Glossary cross references. Keyed by the term in both languages rather than by an index,
 * because the list is sorted alphabetically per language and so the same term sits at
 * different positions in `fr` and in `en`.
 */
export const GLOSSARY_CROSS_REFS: { term: [fr: string, en: string]; refs: CrossRef[] }[] = [
  {
    term: ['Taux de retrait', 'Withdrawal rate'],
    refs: [SPENDING_THE_CAPITAL, SEQUENCE_RISK, MONTE_CARLO],
  },
  {
    term: ['Risque de séquence', 'Sequence risk'],
    refs: [SPENDING_THE_CAPITAL, WITHDRAWAL_RATE, MONTE_CARLO],
  },
];

/**
 * What the Monte Carlo page itself points back at, so the fifth surface is not a dead
 * end either. The two passages that state the rule it puts to the test, and the term
 * that names the effect it draws.
 */
export const MONTE_CARLO_SOURCES: CrossRef[] = [
  SPENDING_THE_CAPITAL,
  HORIZON_AND_SEQUENCE,
  SEQUENCE_RISK,
];

export const conceptCrossRefs = (index: number): CrossRef[] => CONCEPT_CROSS_REFS[index] ?? [];

export const courseCrossRefs = (chapterSlug: string, sectionIndex: number): CrossRef[] =>
  COURSE_CROSS_REFS[`${chapterSlug}#${sectionIndex}`] ?? [];

/** The references for a glossary term, found by its wording in either language. */
export const glossaryCrossRefs = (term: string): CrossRef[] =>
  GLOSSARY_CROSS_REFS.find((e) => e.term[0] === term || e.term[1] === term)?.refs ?? [];

/**
 * The fragment that identifies a term of the vocabulary inside `/apprendre/concepts`.
 *
 * Derived from the term as the reader sees it, so the link an English reader copies says
 * `withdrawal-rate` rather than a French word they never saw. The path stays French; this
 * is content, not a route.
 *
 * It used to name a row of `/apprendre/glossaire`, and it is unchanged: the glossary tab
 * became the vocabulary of the concept cards, the old address redirects with its query
 * intact, and `lexicon.ts` is what turns the slug back into the card it now sits in.
 */
export function termSlug(term: string): string {
  return term
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** The section fragment a course cross reference lands on. */
export const sectionAnchorId = (sectionIndex: number): string => `section-${sectionIndex}`;

/** Visible label of a reference, in the language being read. */
export function crossRefLabel(ref: CrossRef, lang: string): string {
  const pair = ref.to === 'glossary' ? ref.term : ref.title;
  return lang.startsWith('en') ? pair[1] : pair[0];
}

/** Where a reference points, including the fragment that lands on the passage itself. */
export function crossRefHref(ref: CrossRef, lang: string): string {
  if (ref.to === 'course') {
    return `/apprendre/cours/${ref.chapter}#${sectionAnchorId(ref.section)}`;
  }
  if (ref.to === 'tool') return `/outils/${ref.slug}`;
  return `/apprendre/concepts?terme=${termSlug(crossRefLabel(ref, lang))}`;
}
