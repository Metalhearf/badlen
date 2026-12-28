/**
 * Cross references between the surfaces of the Learn area, for ideas more than one covers.
 * Like `bridges.ts`, authored once in code and only worded per language, so a translator
 * can neither break a link nor forget one. Each target's title, in both languages, is the
 * label and the integrity anchor: retitling the passage fails `crossRefs.test.ts`.
 */

/** A place in the Learn area a passage can point at. */
export type CrossRef =
  | {
      to: 'course';
      /** Chapter slug, the same one `/apprendre/cours/:slug` resolves. */
      chapter: string;
      /** Lesson id within the chapter, the identity `lib/courseProgress` uses. */
      lesson: string;
      title: [fr: string, en: string];
    }
  /** A term of the vocabulary, by its wording in both languages. */
  | { to: 'glossary'; term: [fr: string, en: string] }
  /**
   * A simulator, by the slug `/outils/:slug` resolves: the one kind leaving the Learn area,
   * titled by the tool's own heading (`tools.registry.<key>.title`).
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
  lesson: 'capital-cible',
  title: ['Le capital qui finance des dépenses', 'The capital that funds spending'],
};
const HORIZON_AND_SEQUENCE: CrossRef = {
  to: 'course',
  chapter: 'risque-horizon-allocation',
  lesson: 'risque-de-sequence',
  title: [
    "L'ordre des années compte quand on retire",
    'The order of the years matters when you withdraw',
  ],
};
/**
 * The Monte Carlo simulator, offered from every passage stating the 4 % rule or naming the
 * sequence. Its title names the destination, since a chip is read out of context; the
 * tool's heading was retitled with it, and the question lives in `monteCarlo.introWhy`.
 * A reference rather than a bridge, because glossary terms offer it too.
 */
export const MONTE_CARLO: CrossRef = {
  to: 'tool',
  slug: 'monte-carlo',
  title: ["Votre patrimoine à l'épreuve des marchés", 'Your wealth tested against the markets'],
};

/** Concept-card cross references, keyed by the index of the card in `learn.concepts.list`. */
export const CONCEPT_CROSS_REFS: Record<number, CrossRef[]> = {
  // "Horizon et risque": the spread the simulator draws, and how the horizon closes it.
  6: [MONTE_CARLO],
  // "La règle des 4 %": the arithmetic, the definitions, and the simulator.
  10: [SPENDING_THE_CAPITAL, WITHDRAWAL_RATE, SEQUENCE_RISK, MONTE_CARLO],
};

/** Course cross references, keyed by lesson id like the bridges. */
export const COURSE_CROSS_REFS: Record<string, CrossRef[]> = {
  'risque-de-sequence': [MONTE_CARLO],
  'capital-cible': [WITHDRAWAL_RATE, SEQUENCE_RISK, MONTE_CARLO],
};

/**
 * The two passages the Objectifs page points at, the only references read from outside
 * Learn; declared here for the integrity check. `CUSHION_INFLATION`: a guarantee covers the
 * nominal, never the value (the slider's top band). `CUSHION_RESERVE`: the feature's own
 * lesson (the under-funded case).
 */
export const CUSHION_INFLATION: CrossRef = {
  to: 'course',
  chapter: 'arithmetique-du-long-terme',
  lesson: 'garantie-nominale',
  title: ['Une garantie porte sur des euros', 'A guarantee is a number of euros'],
};
export const CUSHION_RESERVE: CrossRef = {
  to: 'course',
  chapter: 'flux-reserve-et-discipline',
  lesson: 'reserve-de-precaution',
  title: ['La réserve de précaution', 'The precautionary reserve'],
};

const ORDER_OF_OPERATIONS: CrossRef = {
  to: 'course',
  chapter: 'flux-reserve-et-discipline',
  lesson: 'ordre-des-operations',
  title: ['Dans quel ordre agir', 'In what order to act'],
};
const EQUITY_HORIZON: CrossRef = {
  to: 'course',
  chapter: 'risque-horizon-allocation',
  lesson: 'horizon-actions',
  title: ['Huit à dix ans pour des actions', 'Eight to ten years for shares'],
};
const EURO_FUND: CrossRef = {
  to: 'course',
  chapter: 'marches-cotes-propriete-et-creance',
  lesson: 'fonds-en-euros',
  title: ['Le fonds en euros suit les taux avec retard', 'The euro fund follows rates with a lag'],
};
const HOME_AS_SERVICE: CrossRef = {
  to: 'course',
  chapter: 'immobilier-et-credit',
  lesson: 'residence-principale',
  title: ['Sa résidence principale rend un service', 'Your home provides a service'],
};
const PROPERTY_LEVERAGE: CrossRef = {
  to: 'course',
  chapter: 'immobilier-et-credit',
  lesson: 'levier-immobilier',
  title: ['Le levier sur un bien', 'Leverage on a property'],
};
const ACCEPTABLE_LOSS: CrossRef = {
  to: 'course',
  chapter: 'actifs-numeriques-non-cote-tangibles',
  lesson: 'perte-acceptable',
  title: ['Dimensionner sur la perte acceptable', 'Sizing on the acceptable loss'],
};

/** The lessons each tier of the investment pyramid is taught in, keyed by tier. */
export const PYRAMID_CROSS_REFS: Record<string, CrossRef[]> = {
  precaution: [CUSHION_RESERVE, ORDER_OF_OPERATIONS],
  funds: [EURO_FUND],
  stocks: [EQUITY_HORIZON],
  property: [PROPERTY_LEVERAGE],
  exotic: [ACCEPTABLE_LOSS],
  home: [HOME_AS_SERVICE],
};

/** Glossary cross references, keyed by the term in both languages: each list sorts apart. */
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

/** What the Monte Carlo page points back at, so it is no dead end. */
export const MONTE_CARLO_SOURCES: CrossRef[] = [
  SPENDING_THE_CAPITAL,
  HORIZON_AND_SEQUENCE,
  SEQUENCE_RISK,
];

export const conceptCrossRefs = (index: number): CrossRef[] => CONCEPT_CROSS_REFS[index] ?? [];

export const courseCrossRefs = (lessonId: string): CrossRef[] => COURSE_CROSS_REFS[lessonId] ?? [];

/** The references for a glossary term, found by its wording in either language. */
export const glossaryCrossRefs = (term: string): CrossRef[] =>
  GLOSSARY_CROSS_REFS.find((e) => e.term[0] === term || e.term[1] === term)?.refs ?? [];

/**
 * The fragment identifying a term inside `/apprendre/concepts`, from the term as the reader
 * sees it (`withdrawal-rate` in English). `/apprendre/glossaire` redirects here with its
 * query; `lexicon.ts` turns the slug back into its card.
 */
export function termSlug(term: string): string {
  return term
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Visible label of a reference, in the language being read. */
export function crossRefLabel(ref: CrossRef, lang: string): string {
  const pair = ref.to === 'glossary' ? ref.term : ref.title;
  return lang.startsWith('en') ? pair[1] : pair[0];
}

/** Where a reference points: a course one lands on its lesson. */
export function crossRefHref(ref: CrossRef, lang: string): string {
  if (ref.to === 'course') return `/apprendre/cours/${ref.chapter}/${ref.lesson}`;
  if (ref.to === 'tool') return `/outils/${ref.slug}`;
  return `/apprendre/concepts?terme=${termSlug(crossRefLabel(ref, lang))}`;
}
