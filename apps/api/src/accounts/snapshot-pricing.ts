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
 * Whether one stored point is known to have been taken on an incomplete valuation.
 *
 * The same test `seriesGapOf` counts with, given a name because a curve needs it per
 * point and not only as a total: the sentence under a chart can say how many points
 * are understated, but only the drawing can say which. A point that recorded nothing
 * is false here for the same reason it is not counted below: unknown is not the same
 * as incomplete, and marking every point of every install that predates the record
 * would make the mark mean nothing.
 */
export function isIncomplete(breakdown: unknown): boolean {
  const pricing = readSnapshotPricing(breakdown);
  return pricing.recorded && pricing.unpricedHoldings > 0;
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
    if (!isIncomplete(point.breakdown)) continue;
    incompletePoints++;
    if (firstDate === null || point.date < firstDate) firstDate = point.date;
    if (lastDate === null || point.date > lastDate) lastDate = point.date;
  }
  if (firstDate === null || lastDate === null) return null;
  return { incompletePoints, firstDate, lastDate };
}

/**
 * Reading back the other thing a stored point rested on: the quantities.
 *
 * A live daily point values the lines as they are held today, which is what today
 * is. A reconstructed point values them at a past price, and the quantity it uses
 * comes from the dated lots when there are any and from *today's quantity* when
 * there are none. Nothing in the product writes a lot, so for a reader who typed
 * their lines by hand the whole reconstructed history says they have always owned
 * what they own now: a line bought last month gives a curve reaching back to the
 * fund's inception, and the change pill reads the price appreciation of shares
 * that were never held as growth of their wealth.
 */

/** What one stored point says about the quantities its figures rested on. */
export interface StoredQuantities {
  /** True for a point rebuilt from price history rather than valued live. */
  reconstructed: boolean;
  /** Lines it valued at today's quantity for want of any dated lot. */
  assumedLines: number;
  /** Lines whose quantity that day came from dated lots. */
  datedLines: number;
  /** False when the point carries no such record (written before this was stored). */
  recorded: boolean;
}

/** Reads `breakdown.quantities` off one stored point, tolerating every older shape. */
export function readSnapshotQuantities(breakdown: unknown): StoredQuantities {
  const absent = { reconstructed: false, assumedLines: 0, datedLines: 0, recorded: false };
  if (!breakdown || typeof breakdown !== 'object' || Array.isArray(breakdown)) return absent;
  const reconstructed = (breakdown as { reconstructed?: unknown }).reconstructed === true;
  const quantities = (breakdown as { quantities?: unknown }).quantities;
  if (!quantities || typeof quantities !== 'object' || Array.isArray(quantities)) {
    return { ...absent, reconstructed };
  }
  const q = quantities as { assumed?: unknown; dated?: unknown };
  if (typeof q.assumed !== 'number' || !Number.isFinite(q.assumed)) {
    return { ...absent, reconstructed };
  }
  return {
    reconstructed,
    assumedLines: Math.max(0, Math.trunc(q.assumed)),
    datedLines: typeof q.dated === 'number' && Number.isFinite(q.dated) ? Math.trunc(q.dated) : 0,
    recorded: true,
  };
}

/** What a whole drawn series does not say: how much of it was never really held. */
export interface SeriesAssumption {
  /** Points whose figure rested on at least one assumed quantity. */
  assumedPoints: number;
  /** First and last such point (YYYY-MM-DD), equal when there is only one. */
  firstDate: string;
  lastDate: string;
}

/**
 * Rolls the assumption behind the points a chart actually draws into one sentence.
 * `null` when nothing drawn was assumed, so an exact history carries no caveat:
 * a reader whose accounts are all dated manual balances has one, and so does a
 * reader whose lines all carry lots.
 *
 * A reconstructed point carrying no record at all counts as assumed, the opposite
 * of the choice made above for the freshness. The reason is that the two unknowns
 * are not the same: an unrecorded *live* point is one of thousands taken over
 * years, most of them fine, whereas an unrecorded *reconstructed* point can only
 * have come from the one code path that has always assumed today's quantity when
 * lots were missing. And it costs nothing lasting: the nightly run deletes and
 * rewrites every reconstructed point, so the unknown clears itself within a day.
 */
export function seriesAssumptionOf(
  points: { date: string; breakdown: unknown }[],
): SeriesAssumption | null {
  let assumedPoints = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  for (const point of points) {
    const q = readSnapshotQuantities(point.breakdown);
    if (!q.reconstructed) continue;
    if (q.recorded && q.assumedLines === 0) continue;
    assumedPoints++;
    if (firstDate === null || point.date < firstDate) firstDate = point.date;
    if (lastDate === null || point.date > lastDate) lastDate = point.date;
  }
  if (firstDate === null || lastDate === null) return null;
  return { assumedPoints, firstDate, lastDate };
}
