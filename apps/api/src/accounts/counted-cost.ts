import { Decimal } from 'decimal.js';
import type { PrismaService } from '../prisma/prisma.service';
import { VALUATION_CURRENCY } from '../common/valuation-currency';

/** The newest usable quote of one security: the price, and the day it is from. */
export interface KnownPrice {
  price: Decimal;
  date: Date;
}

/**
 * The newest price of each of the reader's securities, in the valuation currency, and
 * the one place the API asks whether a line has a price at all.
 *
 * Two statements rather than one, on purpose: the newest date per asset, then only those
 * rows. Reading the whole series ordered by date and keeping the first row per asset gave
 * the same answer, but it carried every price ever stored across the wire and rebuilt each
 * one as a Decimal, on a portfolio with eight years of daily history 59 224 rows read to
 * produce 24, on every dashboard, on every recorded snapshot, and one row more per asset
 * per day, forever. The two statements read the indexes and return as many rows as there
 * are assets.
 *
 * The alternative was a `latestPrice` column kept on Asset, which would make it one
 * statement and no aggregation; it was not taken because it puts the freshness of the
 * figure in the hands of every write path that stores a price (daily sync, nightly
 * backfill, import, restore), and a cache that misses a write is exactly the stale price
 * the two-statement read exists to prevent.
 *
 * The currency filter is part of the answer and not an optimisation. A line quoted in
 * dollars has a perfectly good stored price that no total in this build may read (see
 * `valuation-currency.ts`, nothing converts), so it is an *unpriced* line here, and the
 * accounts screen says so in its own words rather than sending the reader to a refresh
 * button that will never help.
 *
 * Read live by both callers rather than off the stored point they are about to subtract
 * from, because a stored point records only how many lines it could not price and not
 * which ones (`snapshot-pricing.ts`). A price that arrived after the last point was taken
 * therefore counts a line here that the point weighed at zero, and that seam is what
 * `seriesGap` on the performance page already names.
 */
export async function latestPriceMap(
  prisma: PrismaService,
  userId: string,
): Promise<Map<string, KnownPrice>> {
  const newest = await prisma.priceHistory.groupBy({
    by: ['assetId'],
    where: { asset: { userId }, currency: VALUATION_CURRENCY },
    _max: { date: true },
  });
  const pairs = newest.flatMap((n) =>
    n._max.date ? [{ assetId: n.assetId, date: n._max.date, currency: VALUATION_CURRENCY }] : [],
  );
  if (pairs.length === 0) return new Map();
  const rows = await prisma.priceHistory.findMany({
    // The ownership filter stays on this statement too: `pairs` is already scoped to
    // the reader's assets, and a guard that is only implied by an earlier query is a
    // guard the next person to edit this can drop without noticing.
    where: { asset: { userId }, OR: pairs },
    select: { assetId: true, price: true, date: true },
  });
  const map = new Map<string, KnownPrice>();
  for (const r of rows) {
    if (!map.has(r.assetId))
      map.set(r.assetId, { price: new Decimal(r.price.toString()), date: r.date });
  }
  return map;
}

/** The two facts about a held line the rule below reads, and nothing else. */
export interface HeldLine {
  assetId: string;
  /** The day the reader declared the line dead, absent while they have not. */
  worthlessAt?: Date | null;
}

/**
 * Whether the reader has declared this line dead.
 *
 * A line they declared dead is worth zero, and that zero is a fact: it beats whatever
 * the last quote said, because the last quote of a delisted share is the price it had
 * before it fell. So the declaration is asked before any price source and no source can
 * contradict it.
 *
 * `?? null` rather than a bare comparison: a stored row always carries the column, a
 * payload written before it existed does not, and an absent one has to read as "never
 * declared" and never as "declared".
 */
export function isDeclaredWorthless(line: HeldLine): boolean {
  return (line.worthlessAt ?? null) !== null;
}

/**
 * The one rule deciding whether a held line brings its cost into a gain -- and the only
 * place in the API allowed to answer it.
 *
 * **Only a line that weighs its real value brings its cost along.** Counting what an
 * unpriced line cost against the zero it contributes invents a total loss on that line:
 * the value and the cost must describe the same lines. A declared-worthless line does
 * weigh its real value, so its cost comes along and the whole of it shows as the loss it
 * is; a line nothing quotes weighs zero in every total this build draws, so its cost is
 * left out with its value.
 *
 * It was written here because it was applied in one of its two readers and in neither the
 * other. `valuation.service.ts` held it, so the PEA row of /patrimoine read the ordinary
 * case right; `analytics.service.ts` did not, so /performance answered the same two lines
 * with the opposite sign. One PEA, two ETFs: 100 shares bought for 9 000 and quoted at
 * 110 (11 000), plus 200 shares of a hand-typed fund bought for 10 000 that no source
 * quotes. /patrimoine said `valeur 11 000, gain +2 000 (+22,22 %)`; /performance said
 * `Versements 19 000, Valeur investie 11 000, Plus-value latente -8 000 (-42,11 %)`. Ten
 * thousand euros apart on two screens of one app, out of the same two rows, and the sign
 * inverted: a reader up 2 000 read that they were down 8 000, in the large negative ink.
 *
 * What is left when the filter empties the book is a silence and not a zero. A book whose
 * every invested line is unpriced states no money-in at all, so the gain tile shows a dash
 * and `lotCoverage.linesWithoutPrice` carries the reason to the page -- the same choice
 * already made one screen over for a book carrying lots on some lines only, which "is
 * therefore left silent rather than added up out of two sources".
 *
 * `priced` and not a price map, because the three readers hold the quote in three shapes:
 * the map above for the account totals and the money-in, and the whole EUR series per line
 * for the positions page, which draws a sparkline off it. What they must not hold in three
 * shapes is the decision, and that is this line.
 */
export function bringsItsCost(line: HeldLine, priced: boolean): boolean {
  return isDeclaredWorthless(line) || priced;
}
