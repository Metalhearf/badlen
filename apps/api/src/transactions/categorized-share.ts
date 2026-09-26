import type { PrismaService } from '../prisma/prisma.service';

/** How many of the reader's operations are filed, out of how many there are. */
export interface CategorizedFiling {
  /** Operations carrying a category. */
  categorized: number;
  /** Operations the reader owns, filed or not. */
  total: number;
}

/**
 * The reader's filing progress, counted once for the completeness card of `/insights` and
 * the two badges of `/progression`, which would otherwise round one figure two ways (see
 * `categorizedShare`).
 *
 * Every operation counts, filed or not, and none of the cashflow rules of
 * `countedTransactions` apply: an internal transfer is still a row waiting to be put
 * somewhere, and a reader clearing their backlog wants it in the count.
 */
export async function countCategorized(
  prisma: PrismaService,
  userId: string,
): Promise<CategorizedFiling> {
  const [categorized, total] = await Promise.all([
    prisma.transaction.count({ where: { account: { userId }, categoryId: { not: null } } }),
    prisma.transaction.count({ where: { account: { userId } } }),
  ]);
  return { categorized, total };
}

/**
 * What share of the reader's operations is filed, as a whole percent: the one figure, with
 * the one rounding.
 *
 * Floored, because this percentage is read as a threshold before it is read as a figure:
 * two badges are won at 80 and at 95, and the completeness card calls the book healthy
 * from 90. Rounding up hands out a target that has not been reached, and at the top it
 * reads "100 %" with operations still unfiled, which is the one thing a completeness
 * figure must never say.
 *
 * Nothing to file yet is 0 %: a badge handed out for an empty account is not a step taken.
 */
export function categorizedShare({ categorized, total }: CategorizedFiling): number {
  return total === 0 ? 0 : Math.floor((categorized / total) * 100);
}
