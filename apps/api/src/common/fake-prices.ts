/**
 * Test-only `prisma.$queryRaw` for the two price statements (`latestPriceMap`, newest row per
 * asset; `pricesByLine`, every row per line, newest first), told apart by their text. The bound
 * currency and, with `ownerOf`, the owner join are applied for real; what the SQL picks is
 * proven in positions/price-reads.live.test.ts.
 */

interface Row {
  assetId: string;
  date: Date;
  currency?: string;
  [key: string]: unknown;
}

export function fakePriceReads(rows: unknown[], ownerOf?: (assetId: string) => unknown) {
  return async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    const sql = strings.join('?');
    const byLine = sql.includes('unnest(');
    const [userId, currency] = byLine ? [values[3], values[4]] : [values[1], values[0]];
    const kept = (rows as Row[])
      .filter((r) => (r.currency ?? currency) === currency)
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
