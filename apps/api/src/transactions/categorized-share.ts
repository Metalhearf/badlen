import type { Queryable } from '../prisma/db';

/** How many of the reader's operations are filed, out of how many there are. */
export interface CategorizedFiling {
  /** Operations carrying a category. */
  categorized: number;
  /** Operations the reader owns, filed or not. */
  total: number;
}

/**
 * The reader's filing progress, counted once for `/insights` and `/progression`. Every
 * operation counts, internal transfers included: they still wait to be filed.
 */
export async function countCategorized(db: Queryable, userId: string): Promise<CategorizedFiling> {
  const owned = db.orm.public.Transaction.where((t) => t.account.some({ userId }));
  const [filed, all] = await Promise.all([
    owned.where((t) => t.categoryId.isNotNull()).aggregate((a) => ({ n: a.count() })),
    owned.aggregate((a) => ({ n: a.count() })),
  ]);
  return { categorized: filed.n, total: all.n };
}

/**
 * What share of the reader's operations is filed, as a whole percent. Floored: badges
 * are won at 80 and 95, and the card must never read "100 %" with operations unfiled.
 * Nothing to file yet is 0 %.
 */
export function categorizedShare({ categorized, total }: CategorizedFiling): number {
  return total === 0 ? 0 : Math.floor((categorized * 100) / total);
}
