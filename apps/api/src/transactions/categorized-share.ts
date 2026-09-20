import type { PrismaService } from '../prisma/prisma.service';

/** How many of the reader's operations are filed, out of how many there are. */
export interface CategorizedFiling {
  /** Operations carrying a category. */
  categorized: number;
  /** Operations the reader owns, filed or not. */
  total: number;
}

/**
 * The reader's filing progress, counted once.
 *
 * `/insights` shows it as a completeness card and `/progression` reads two badges off it
 * (80 % and 95 %). Both used to run this pair of counts themselves, word for word, which
 * is how the two screens ended up rounding one figure two ways -- see `categorizedShare`.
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
 * What share of the reader's operations is filed, as a whole percent -- the one figure,
 * with the one rounding.
 *
 * ## Why floor, deliberately
 *
 * This percentage is read as a threshold before it is read as a figure: two badges are
 * won at 80 and at 95, and the completeness card calls the book healthy from 90. A
 * rounding that goes up hands out a target that has not been reached -- at 79,6 % the
 * card wrote "80 %" while the badge for 80 % stayed unearned at 79/80, the same second,
 * two screens of one app. Worse at the top: 99,6 % reads "100 %" with operations still
 * sitting unfiled, which is the one thing a completeness figure must never say.
 *
 * Flooring understates by up to a point and never overstates. A reader who is told 79 %
 * and is at 79,6 finds the badge exactly where the card left it, and 100 % means the
 * backlog is empty.
 *
 * Nothing to file yet is 0 %: a book with no operation has reached no share of anything,
 * and a badge handed out for an empty account is not a step taken.
 */
export function categorizedShare({ categorized, total }: CategorizedFiling): number {
  return total === 0 ? 0 : Math.floor((categorized / total) * 100);
}
