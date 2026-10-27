/**
 * The two price statements of the valuation and the positions page, answered from a flat
 * list of rows the way the database answers them. Test-only, like fake-prisma.ts next to it.
 *
 * Both are `$queryRaw` (Prisma has no LATERAL), so this stands in for `prisma.$queryRaw`
 * and tells them apart by their text. The currency each binds is applied for real: a
 * stand-in that ignored it would value a line quoted in dollars and make the very case it
 * exists to describe unprovable. What the SQL itself picks (one row, forty rows) is proven
 * against PostgreSQL in positions/price-reads.live.test.ts.
 *
 *  - `latestPriceMap`: the newest row per asset in the bound currency;
 *  - `pricesByLine`: every row of each line's asset in that currency, newest first, which
 *    `sparklineOf` then narrows exactly as it narrows the database's forty.
 *
 * `ownerOf`, when given, keeps a row only when its asset belongs to the bound user, the
 * join both statements carry.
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
