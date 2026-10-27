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
   * retitling it fails `bridges.test.ts`.
   */
  anchor: [fr: string, en: string];
}

/** Course bridges, keyed by lesson id (see `lib/courseOutline`). */
export const COURSE_BRIDGES: Record<string, Bridge> = {
  // 1 000 € at 7 % over ten to thirty years.
  'interets-composes': {
    tools: ['interets-composes'],
    anchor: ['Un capital suit une courbe', 'Capital follows a curve'],
  },
  'regle-des-72': { tools: ['regle-72'], anchor: ['La règle des 72', 'The rule of 72'] },
  // "1,5 % face à 2,5 % d'inflation" is the residual-purchasing-power calculation.
  'garantie-nominale': {
    tools: ['erosion-monetaire'],
    anchor: ['Une garantie porte sur des euros', 'A guarantee is a number of euros'],
  },
  // The withdrawal rule of `SAFE_WITHDRAWAL_RATE_PCT`, not restated here.
  'capital-cible': {
    tools: ['simulateur-patrimoine', 'objectif-epargne'],
    anchor: ['Le capital qui finance des dépenses', 'The capital that funds spending'],
  },
  // Borrowing capacity from the HCSF ceiling (`HCSF_MAX_DEBT_RATIO_PCT`), and the loan's
  // full cost.
  'le-levier-et-le-cout-complet-de-la-dette': {
    tools: ['mensualite-pret', 'capacite-emprunt'],
    anchor: ['Le levier et le coût complet de la dette', 'Leverage and the full cost of debt'],
  },
  // The savings rate, the budget simulator's headline figure.
  'le-taux-d-epargne-comme-variable-de-commande': {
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
  // Both halves of the rule, as the course lesson offers them.
  10: {
    tools: ['simulateur-patrimoine', 'objectif-epargne'],
    anchor: ['La règle des 4\u202f%', 'The 4\u202f% rule'],
  },
};

export const courseBridge = (lessonId: string): Bridge | undefined => COURSE_BRIDGES[lessonId];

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
