import { TOOLS, type ToolDef } from '../tools/registry';

/**
 * A bridge from a passage of the Learn area to the simulators that let a reader
 * try what the passage just described.
 *
 * Bridges live here rather than in the locale files on purpose. A bridge states
 * a fact about the content ("this passage is what the withdrawal-rate simulator
 * computes") that does not change with the language, so it is authored once and
 * only its wording is translated. A translator editing course text can neither
 * break a link nor forget to port one, and there is no markup or URL inside a
 * translated string.
 *
 * Tools are named by their registry slug, the same identifier the `/outils/:slug`
 * route resolves, so there is no parallel list of tools to keep in step with
 * `components/tools/registry.tsx`.
 */
export interface Bridge {
  /** Registry slugs, in the order they should be offered to the reader. */
  tools: string[];
  /**
   * French and English titles of the passage this bridge was written for. Never
   * rendered: it is an integrity anchor, so that inserting, reordering or
   * retitling a section fails `bridges.test.ts` instead of silently moving the
   * link onto a neighbouring passage.
   */
  anchor: [fr: string, en: string];
}

/**
 * Course bridges, keyed by `${chapter slug}#${section index}`: the same identity
 * the reading-progress store uses for a section (see `lib/courseProgress`).
 */
export const COURSE_BRIDGES: Record<string, Bridge> = {
  // Computes 1 000 € at 7 % over ten, twenty and thirty years, then 500 €/month
  // over twenty and forty, and spends one point entirely on the rule of 72.
  'arithmetique-du-long-terme#0': {
    tools: ['interets-composes', 'regle-72'],
    anchor: ['La durée en exposant', 'Duration in the exponent'],
  },
  // "1,5 % face à 2,5 % d'inflation fait perdre environ 10 % en dix ans" is the
  // residual-purchasing-power calculation.
  'arithmetique-du-long-terme#1': {
    tools: ['erosion-monetaire'],
    anchor: ["Nominal, réel, pouvoir d'achat", 'Nominal, real, purchasing power'],
  },
  // The withdrawal rule of `SAFE_WITHDRAWAL_RATE_PCT`: a target capital of annual
  // expenses divided by that rate, then living off it. The figure is not spelled
  // out here, and neither is the multiple it inverts to: writing "25 times" made
  // this comment a second copy of the rule with the division already done by hand.
  // The patrimony simulator carries the withdrawal rate and turns a projected
  // capital into a monthly income; the savings goal answers the effort to reach
  // that target.
  'risque-horizon-allocation#5': {
    tools: ['simulateur-patrimoine', 'objectif-epargne'],
    anchor: ['Consommer le capital', 'Spending the capital'],
  },
  // Borrowing capacity from the HCSF debt-service ceiling, and the full cost of
  // the loan: the two modes of the mortgage simulator. The figure is not written
  // here; `HCSF_MAX_DEBT_RATIO_PCT` holds it, with the decision that set it.
  'immobilier-et-credit#1': {
    tools: ['pret-immobilier'],
    anchor: ['Le levier et le coût complet de la dette', 'Leverage and the full cost of debt'],
  },
  // The savings rate as the one variable a household sets, which is exactly the
  // headline figure of the budget simulator.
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
  // The card states the two halves of the rule, so it offers the two tools the
  // course section does: the withdrawal rate on a projected capital, then the
  // monthly effort to reach 25 times the annual expenses.
  10: {
    tools: ['simulateur-patrimoine', 'objectif-epargne'],
    anchor: ['La règle des 4 %', 'The 4 % rule'],
  },
};

export const courseBridge = (chapterSlug: string, sectionIndex: number): Bridge | undefined =>
  COURSE_BRIDGES[`${chapterSlug}#${sectionIndex}`];

export const conceptBridge = (index: number): Bridge | undefined => CONCEPT_BRIDGES[index];

/**
 * Resolves a bridge to its registry entries. A slug with no match is dropped, so
 * a typo can only ever render one link fewer, never a dead one; the test suite is
 * what turns that typo into a failure.
 */
export function bridgeTools(bridge: Bridge | undefined): ToolDef[] {
  if (!bridge) return [];
  return bridge.tools
    .map((slug) => TOOLS.find((tool) => tool.slug === slug))
    .filter((tool): tool is ToolDef => tool !== undefined);
}
