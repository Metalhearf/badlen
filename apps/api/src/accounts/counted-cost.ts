import { Decimal } from 'decimal.js';
import type { PrismaService } from '../prisma/prisma.service';
import { VALUATION_CURRENCY } from '../common/valuation-currency';

/** The newest usable quote of one security: the price, and the day it is from. */
export interface KnownPrice {
  price: Decimal;
  date: Date;
}

/**
 * The newest price of each of the reader's securities, in the valuation currency, and the
 * one place the API asks whether a line has a price at all.
 *
 * Two statements rather than one: the newest date per asset, then only those rows.
 * Reading the whole series and keeping the first row per asset gives the same answer and
 * carries every price ever stored across the wire, growing by one row per asset per day
 * for ever. A `latestPrice` column on Asset would be one statement and was not taken,
 * because it puts the freshness in the hands of every write path that stores a price and
 * a cache that misses a write is the stale price this read exists to prevent.
 *
 * The currency filter is part of the answer and not an optimisation: nothing converts
 * (see `valuation-currency.ts`), so a line quoted elsewhere is an unpriced line here and
 * the screen says so rather than offering a refresh that will never help.
 *
 * Read live rather than off the stored point the callers are about to subtract from,
 * because a stored point records how many lines it could not price and not which ones
 * (`snapshot-pricing.ts`). `seriesGap` on the performance page names that seam.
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
 * Whether the reader has declared this line dead. That zero is a fact and beats whatever
 * the last quote said, because the last quote of a delisted share is the price it had
 * before it fell, so the declaration is asked before any price source.
 *
 * `?? null` rather than a bare comparison: a payload written before the column existed
 * carries no such field, and an absent one reads as "never declared".
 */
export function isDeclaredWorthless(line: HeldLine): boolean {
  return (line.worthlessAt ?? null) !== null;
}

/**
 * The one rule deciding whether a held line brings its cost into a gain, and the only
 * place in the API allowed to answer it.
 *
 * Only a line that weighs its real value brings its cost along: counting what an unpriced
 * line cost against the zero it contributes invents a total loss on that line, and the
 * value and the cost must describe the same lines. A declared-worthless line does weigh
 * its real value, so its cost comes along and shows as the loss it is.
 *
 * Applied in one reader and not the other, it puts the same two lines on two screens with
 * the opposite sign, so a reader with a latent gain reads a latent loss.
 *
 * When the rule empties a book, what is left is a silence and not a zero: a book whose
 * every invested line is unpriced states no money-in, the gain tile shows a dash, and
 * `lotCoverage.linesWithoutPrice` carries the reason to the page.
 *
 * `priced` and not a price map, because the readers hold the quote in different shapes.
 * What they must not hold in different shapes is the decision.
 */
export function bringsItsCost(line: HeldLine, priced: boolean): boolean {
  return isDeclaredWorthless(line) || priced;
}
