/**
 * Test-only `prisma.$queryRaw` for the two price statements (`latestPriceMap`, newest row per
 * asset, older than its bound when it has one; `pricesByLine`, every row per line, newest
 * first), told apart by their text. The bound currency and, with `ownerOf`, the owner join are applied for real; what the SQL picks is
 * proven in positions/price-reads.live.test.ts.
 */

import { Prisma } from '../generated/prisma/client';

interface Row {
  assetId: string;
  date: Date;
  currency?: string;
  [key: string]: unknown;
}

export function fakePriceReads(rows: unknown[], ownerOf?: (assetId: string) => unknown) {
  return async (strings: TemplateStringsArray, ...parts: unknown[]): Promise<unknown[]> => {
    // Flattened as Prisma does, so a nested fragment's values take their place in the list.
    const { sql, values } = Prisma.sql(strings, ...parts);
    const byLine = sql.includes('unnest(');
    const before = sql.includes('date <') ? (values[1] as Date) : null;
    const [userId, currency] = byLine
      ? [values[3], values[4]]
      : [values[before ? 2 : 1], values[0]];
    const kept = (rows as Row[])
      .filter((r) => (r.currency ?? currency) === currency)
      .filter((r) => !before || r.date < before)
      .filter((r) => !ownerOf || ownerOf(r.assetId) === userId)
      .sort((a, b) => b.date.getTime() - a.date.getTime());
    if (byLine) {
      const [ids, assetIds] = values as [string[], string[]];
      return ids.flatMap((id, i) =>
        kept.filter((r) => r.assetId === assetIds[i]).map((r) => ({ ...r, holdingId: id })),
      );
    }
    const newest = new Map<string, Row>();
    for (const r of kept) if (!newest.has(r.assetId)) newest.set(r.assetId, r);
    return [...newest.values()];
  };
}
