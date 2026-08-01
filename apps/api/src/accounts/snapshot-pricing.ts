/**
 * Reading back what a stored net-worth point rested on.
 *
 * `SnapshotsService.runForUser` writes the valuation freshness of the day into
 * every point it takes (`breakdown.pricing`). A point taken while a price source
 * was down is understated for good: the lines it could not price weighed zero in
 * the total, and no later refresh goes back to fix a past day. Until now nothing
 * read that record back, so every curve drawn from the history showed the hole a
 * source left exactly as it shows a real drop.
 */

/** What one stored point says about the prices its figures rested on. */
export interface StoredPricing {
  /** Lines the valuation could not price that day: they weighed zero in the total. */
  unpricedHoldings: number;
  /** Oldest price date the point rested on (YYYY-MM-DD), as recorded that day. */
  asOf: string | null;
  /**
   * False when the point carries no record at all: written before the freshness
   * was stored, or reconstructed from price history rather than valued live.
   * Unknown is not the same as complete and must never be reported as such.
   */
  recorded: boolean;
}

const UNRECORDED: StoredPricing = { unpricedHoldings: 0, asOf: null, recorded: false };

/** Reads `breakdown.pricing` off one stored point, tolerating every older shape. */
export function readSnapshotPricing(breakdown: unknown): StoredPricing {
  if (!breakdown || typeof breakdown !== 'object' || Array.isArray(breakdown)) return UNRECORDED;
  const pricing = (breakdown as { pricing?: unknown }).pricing;
  if (!pricing || typeof pricing !== 'object' || Array.isArray(pricing)) return UNRECORDED;
  const p = pricing as { unpricedHoldings?: unknown; asOf?: unknown };
  if (typeof p.unpricedHoldings !== 'number' || !Number.isFinite(p.unpricedHoldings)) {
    return UNRECORDED;
  }
  return {
    unpricedHoldings: Math.max(0, Math.trunc(p.unpricedHoldings)),
    asOf: typeof p.asOf === 'string' ? p.asOf : null,
    recorded: true,
  };
}

/**
 * What a whole drawn series does not say by itself: how many of its points were
 * taken while at least one line had no price, and over which stretch of dates.
 */
export interface SeriesGap {
  /** Points drawn from a valuation that was missing at least one price. */
  incompletePoints: number;
  /** First and last such point (YYYY-MM-DD), equal when there is only one. */
  firstDate: string;
  lastDate: string;
}

/**
 * Rolls the stored freshness of the points a chart actually draws into the one
 * sentence worth showing under it. `null` when no drawn point is known to be
 * incomplete, so a healthy history carries no permanent warning.
 *
 * Points with no record (pre-freshness rows, reconstructed history) are left out
 * on purpose: flagging them would put a caveat under every chart of every install
 * that predates the record, for good, which is the surest way to teach the reader
 * to stop reading the caveat. What they are is written in the docs instead.
 */
export function seriesGapOf(points: { date: string; breakdown: unknown }[]): SeriesGap | null {
  let incompletePoints = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  for (const point of points) {
    const pricing = readSnapshotPricing(point.breakdown);
    if (!pricing.recorded || pricing.unpricedHoldings === 0) continue;
    incompletePoints++;
    if (firstDate === null || point.date < firstDate) firstDate = point.date;
    if (lastDate === null || point.date > lastDate) lastDate = point.date;
  }
  if (firstDate === null || lastDate === null) return null;
  return { incompletePoints, firstDate, lastDate };
}
