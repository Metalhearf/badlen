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
 * Two statements, newest date per asset then those rows, so the whole series never
 * crosses the wire. Nothing converts (`valuation-currency.ts`), so a line quoted elsewhere
 * is unpriced here. Read live because a stored point counts its unpriced lines without
 * naming them (`snapshot-pricing.ts`).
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
    // The ownership filter stays here too, not only implied by the query above.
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
 * Whether the reader has declared this line dead. Asked before any price source: the last
 * quote of a delisted share is its price before it fell. `?? null` because payloads
 * written before the column existed carry no such field.
 */
export function isDeclaredWorthless(line: HeldLine): boolean {
  return (line.worthlessAt ?? null) !== null;
}

/**
 * The one rule deciding whether a held line brings its cost into a gain, and the only
 * place in the API allowed to answer it.
 *
 * Only a line that weighs its real value brings its cost: the cost of an unpriced line
 * against the zero it contributes invents a total loss. A declared-worthless line does
 * weigh its real value, so its loss shows. A book the rule empties states no money-in,
 * and `lotCoverage.linesWithoutPrice` carries the reason to the page.
 */
export function bringsItsCost(line: HeldLine, priced: boolean): boolean {
  return isDeclaredWorthless(line) || priced;
}
