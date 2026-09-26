/**
 * What a figure rests on, as the API reports it beside the figure itself.
 *
 * Four shapes, one subject: how much of a total was priced and how old those prices are,
 * which drawn points were taken on an incomplete valuation, which were rebuilt from
 * today's quantities, and how far dated lots cover the money-in. Each of them is a reason
 * a number on screen may say less than it appears to, and the components that spell that
 * reason out -- `PriceFreshness`, `SeriesGapNote`, `SeriesAssumptionNote`,
 * `LotCoverageNote` -- read them from here rather than declaring them, so the readers in
 * this folder do not have to reach up into the tree for a row shape.
 */

/** What a total rests on, as the API reports it alongside every valued figure. */
export interface Pricing {
  pricedHoldings: number;
  unpricedHoldings: number;
  /** Oldest price date the total rests on (YYYY-MM-DD), null when nothing is priced. */
  asOf: string | null;
  /**
   * The same oldest date per asset kind, as the API breaks it down. Absent on an
   * aggregate built from rows that do not carry the breakdown; the fallback then
   * judges `asOf` against the default threshold.
   */
  asOfByKind?: Record<string, string>;
  /**
   * Currencies, other than the euro, that some of the unpriced lines are quoted in.
   * Nothing converts money, so those lines are missing for a reason no refresh will fix,
   * which is worth saying rather than letting the reader press the sync button forever.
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
  /**
   * Held lines left out of the figures entirely, because nothing quotes them: their
   * value weighs zero on that page, so their cost is left out with it.
   */
  linesWithoutPrice: number;
}
