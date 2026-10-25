import { TOOLS, type ToolDef } from '../tools/registry';

/**
 * A bridge from a passage of the Learn area to the simulators that let a reader try it:
 * authored once in code, only worded per language, and naming tools by the registry slug
 * `/outils/:slug` resolves.
 */
export interface Bridge {
  /** Registry slugs, in the order they should be offered to the reader. */
  tools: string[];
  /**
   * The passage's titles in both languages, never rendered: an integrity anchor, so
   * retitling or reordering fails `bridges.test.ts`.
   */
  anchor: [fr: string, en: string];
}

/** Course bridges, keyed by `${chapter slug}#${section index}` (see `lib/courseProgress`). */
export const COURSE_BRIDGES: Record<string, Bridge> = {
  // 1 000 € at 7 % over ten to thirty years, 500 €/month, and the rule of 72.
  'arithmetique-du-long-terme#0': {
    tools: ['interets-composes', 'regle-72'],
    anchor: ['La durée en exposant', 'Duration in the exponent'],
  },
  // "1,5 % face à 2,5 % d'inflation" is the residual-purchasing-power calculation.
  'arithmetique-du-long-terme#1': {
    tools: ['erosion-monetaire'],
    anchor: ["Nominal, réel, pouvoir d'achat", 'Nominal, real, purchasing power'],
  },
  // The withdrawal rule of `SAFE_WITHDRAWAL_RATE_PCT`, not restated here.
  'risque-horizon-allocation#5': {
    tools: ['simulateur-patrimoine', 'objectif-epargne'],
    anchor: ['Consommer le capital', 'Spending the capital'],
  },
  // Borrowing capacity from the HCSF ceiling (`HCSF_MAX_DEBT_RATIO_PCT`), and the loan's
  // full cost.
  'immobilier-et-credit#1': {
    tools: ['mensualite-pret', 'capacite-emprunt'],
    anchor: ['Le levier et le coût complet de la dette', 'Leverage and the full cost of debt'],
  },
  // The savings rate, the budget simulator's headline figure.
  'flux-reserve-et-discipline#0': {
    tools: ['budget-mensuel'],
    anchor: [
      "Le taux d'épargne comme variable de commande",
      'The savings rate as the control variable',
    ],
  },
};

/** Concept-card bridges, keyed by the index of the card in `learn.concepts.list`. */
export const CONCEPT_BRIDGES: Record<number, Bridge> = {
  0: { tools: ['interets-composes'], anchor: ['Les intérêts composés', 'Compound interest'] },
  3: { tools: ['erosion-monetaire'], anchor: ["L'inflation", 'Inflation'] },
  // Both halves of the rule, as the course section offers them.
  10: {
    tools: ['simulateur-patrimoine', 'objectif-epargne'],
    anchor: ['La règle des 4\u202f%', 'The 4\u202f% rule'],
  },
};

export const courseBridge = (chapterSlug: string, sectionIndex: number): Bridge | undefined =>
  COURSE_BRIDGES[`${chapterSlug}#${sectionIndex}`];

export const conceptBridge = (index: number): Bridge | undefined => CONCEPT_BRIDGES[index];

/**
 * Resolves a bridge to its registry entries; an unknown slug is dropped, never a dead link,
 * and the test suite fails on it.
 */
export function bridgeTools(bridge: Bridge | undefined): ToolDef[] {
  if (!bridge) return [];
  return bridge.tools
    .map((slug) => TOOLS.find((tool) => tool.slug === slug))
    .filter((tool): tool is ToolDef => tool !== undefined);
}
