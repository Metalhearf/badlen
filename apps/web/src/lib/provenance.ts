/**
 * What a figure rests on, as the API reports it beside the figure: pricing, incomplete
 * points, assumed quantities, lot coverage. Read by `PriceFreshness`, `SeriesGapNote`,
 * `SeriesAssumptionNote` and `LotCoverageNote`.
 */

/** What a total rests on, as the API reports it alongside every valued figure. */
export interface Pricing {
  pricedHoldings: number;
  unpricedHoldings: number;
  /** Oldest price date the total rests on (YYYY-MM-DD), null when nothing is priced. */
  asOf: string | null;
  /** The oldest date per asset kind; absent on an aggregate, where `asOf` is judged instead. */
  asOfByKind?: Record<string, string>;
  /**
   * Non-euro currencies some unpriced lines are quoted in: nothing converts, so no refresh
   * will fix them, and the screen says so.
   */
  foreignCurrency?: string[];
}

/** What a drawn history rests on, as the API reads it back from each stored point. */
export interface SeriesGap {
  /** Drawn points taken from a valuation that was missing at least one price. */
  incompletePoints: number;
  /** First and last such point (YYYY-MM-DD), equal when there is only one. */
  firstDate: string;
  lastDate: string;
}

/** What the quantities behind a drawn history rested on, as the API reports it. */
export interface SeriesAssumption {
  /** Drawn points valued at today's quantity for want of a dated lot. */
  assumedPoints: number;
  /** First and last such point (YYYY-MM-DD), equal when there is only one. */
  firstDate: string;
  lastDate: string;
}

/** What the money-in figures of the performance page rest on, as the API reports it. */
export interface LotCoverage {
  /** Held lines of an invested account (PEA/AV/CTO) those figures cover. */
  investedLines: number;
  /** Of those, the ones carrying at least one dated buy or sell lot. */
  linesWithLots: number;
  /** The rest: their money-in is unknown, so no flow figure can be stated. */
  linesWithoutLots: number;
  /** Held lines nothing quotes, left out of value and cost alike. */
  linesWithoutPrice: number;
}
