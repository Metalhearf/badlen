import { Decimal } from 'decimal.js';
import { param } from '@prisma/orm-postgres/runtime';
import { toDecimal } from '../prisma/columns';
import type { Queryable } from '../prisma/db';
import { VALUATION_CURRENCY } from '../common/valuation-currency';

/** The newest usable quote of one security: the price, and the day it is from. */
export interface KnownPrice {
  price: Decimal;
  date: Date;
}

/**
 * The newest price of each of the reader's securities, in the valuation currency, and the
 * one place the API asks whether a line has a price at all; with `before`, the newest older
 * than that day.
 *
 * One backward probe of `PriceHistory_assetId_date_currency_key` per security, so the
 * series never leaves the database. Nothing converts (`valuation-currency.ts`), so a line
 * quoted elsewhere is unpriced here. Read live because a stored point counts its unpriced
 * lines without naming them (`snapshot-pricing.ts`).
 */
export async function latestPriceMap(
  db: Queryable,
  userId: string,
  before?: Date,
): Promise<Map<string, KnownPrice>> {
  const until = param(before ?? null, { codecId: 'pg/timestamp-date@1' });
  const rows = await db.query(
    db.raw.sql`
    SELECT a.id AS "assetId", p.price, p.date
    FROM "Asset" a
    CROSS JOIN LATERAL (
      SELECT price, date FROM "PriceHistory"
      WHERE "assetId" = a.id AND currency = ${VALUATION_CURRENCY}
        AND (${until}::timestamp IS NULL OR date < ${until})
      ORDER BY date DESC LIMIT 1
    ) p
    WHERE a."userId" = ${userId}`
      .returnsRow({
        assetId: 'pg/text@1',
        price: 'pg/numeric-bignumber@1',
        date: 'pg/timestamp-date@1',
      })
      .build(),
  );
  return new Map(rows.map((r) => [r.assetId, { price: toDecimal(r.price), date: r.date }]));
}

/** The two facts about a held line the rules below read. */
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

/**
 * The lots whose line is still held and brings its cost: the only money-in a curve valued
 * line by line contains. A sold-and-deleted or unquoted line's buys would read as a loss.
 */
export function lotsOfCountedLines<T extends { accountId: string; assetId: string | null }>(
  lots: T[],
  lines: (HeldLine & { accountId: string })[],
  priced: (assetId: string) => boolean,
): T[] {
  const counted = new Set(
    lines
      .filter((h) => bringsItsCost(h, priced(h.assetId)))
      .map((h) => `${h.accountId}:${h.assetId}`),
  );
  return lots.filter((t) => t.assetId !== null && counted.has(`${t.accountId}:${t.assetId}`));
}
