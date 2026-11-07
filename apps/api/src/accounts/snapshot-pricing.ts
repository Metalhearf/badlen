/**
 * Reading back the valuation freshness `SnapshotsService.runForUser` writes into every
 * point (`breakdown.pricing`): a point taken while a source was down is understated for
 * good, and without this a curve shows that hole as a real drop.
 */

/** What one stored point says about the prices its figures rested on. */
export interface StoredPricing {
  /** Lines the valuation could not price that day: they weighed zero in the total. */
  unpricedHoldings: number;
  /** Oldest price date the point rested on (YYYY-MM-DD), as recorded that day. */
  asOf: string | null;
  /**
   * False when the point carries no record (older, or reconstructed). Unknown is not
   * complete and must never be reported as such.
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
 * Whether one stored point is known to have been taken on an incomplete valuation, per
 * point so the drawing can mark it. Unrecorded is false: unknown is not incomplete.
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
 * The stored freshness of the drawn points as one sentence, or null. Unrecorded points
 * are left out, or every install predating the record would carry a permanent caveat.
 */
export function seriesGapOf(points: { date: string; breakdown: unknown }[]): SeriesGap | null {
  const stretch = stretchOf(points, isIncomplete);
  if (!stretch) return null;
  const { count, ...dates } = stretch;
  return { incompletePoints: count, ...dates };
}

/** How many points match, and the first and last date among them; null when none does. */
function stretchOf(
  points: { date: string; breakdown: unknown }[],
  matches: (breakdown: unknown) => boolean,
): { count: number; firstDate: string; lastDate: string } | null {
  let count = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  for (const point of points) {
    if (!matches(point.breakdown)) continue;
    count++;
    if (firstDate === null || point.date < firstDate) firstDate = point.date;
    if (lastDate === null || point.date > lastDate) lastDate = point.date;
  }
  if (firstDate === null || lastDate === null) return null;
  return { count, firstDate, lastDate };
}

/**
 * Reading back the quantities a point rested on. A reconstructed point uses dated lots
 * when there are any and today's quantity otherwise, so a hand-typed line bought last
 * month draws a curve back to the fund's inception.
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
 * The assumption behind the drawn points as one sentence, or null.
 *
 * An unrecorded reconstructed point counts as assumed, unlike the freshness above: only
 * the code path that always assumed today's quantity produced such points, and the
 * nightly run rewrites them all within a day.
 */
export function seriesAssumptionOf(
  points: { date: string; breakdown: unknown }[],
): SeriesAssumption | null {
  const stretch = stretchOf(points, (breakdown) => {
    const q = readSnapshotQuantities(breakdown);
    return q.reconstructed && !(q.recorded && q.assumedLines === 0);
  });
  if (!stretch) return null;
  const { count, ...dates } = stretch;
  return { assumedPoints: count, ...dates };
}
