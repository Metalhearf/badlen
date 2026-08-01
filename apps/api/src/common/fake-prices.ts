/**
 * The price reads of the valuation, answered from a flat list of rows the way the
 * database answers them. Test-only, like fake-prisma.ts next to it.
 *
 * The valuation asks for the latest EUR price per asset in two statements: the newest
 * date per asset, then the rows carrying those dates. A `vi.fn()` returning the whole
 * fixture for both would let a wrong aggregate pass unnoticed, since the map would be
 * built from rows the database was never asked for. So both statements are answered
 * here: `groupBy` really aggregates, and `findMany` really applies the pairs it is given.
 */

interface Row {
  assetId: string;
  date: Date;
  [key: string]: unknown;
}

interface Pair {
  assetId: string;
  date: Date;
  currency?: string;
}

/**
 * The currency filter both statements carry, applied for real.
 *
 * A row given a currency in the fixture and asked for in another one must not come
 * back: that is the whole behaviour of a line quoted in dollars, whose stored price is
 * perfectly good and which no total reads. A stand-in that ignored the filter would
 * value that line and make the very case it exists to describe unprovable.
 */
function currencyMatches(row: Row, wanted: unknown): boolean {
  if (typeof wanted !== 'string') return true;
  return (row.currency ?? wanted) === wanted;
}

/** A stand-in for `prisma.priceHistory` covering the two reads of the valuation. */
export function fakePriceHistory(rows: unknown[]) {
  const all = rows as Row[];
  return {
    groupBy: async (args?: {
      where?: { currency?: unknown };
    }): Promise<{ assetId: string; _max: { date: Date | null } }[]> => {
      const newest = new Map<string, Date>();
      for (const r of all) {
        if (!currencyMatches(r, args?.where?.currency)) continue;
        const seen = newest.get(r.assetId);
        if (!seen || r.date.getTime() > seen.getTime()) newest.set(r.assetId, r.date);
      }
      return [...newest].map(([assetId, date]) => ({ assetId, _max: { date } }));
    },
    findMany: async (args: { where?: { OR?: Pair[]; currency?: unknown } }): Promise<Row[]> => {
      const pairs = args.where?.OR;
      const kept = all.filter((r) => currencyMatches(r, args.where?.currency));
      if (!pairs) return kept;
      return kept.filter((r) =>
        pairs.some(
          (p) =>
            p.assetId === r.assetId &&
            p.date.getTime() === r.date.getTime() &&
            currencyMatches(r, p.currency),
        ),
      );
    },
  };
}
