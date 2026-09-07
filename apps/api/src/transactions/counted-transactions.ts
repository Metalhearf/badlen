import { Decimal } from 'decimal.js';
import type { PrismaService } from '../prisma/prisma.service';
import { isNonExpense } from '../categories/categories.service';

/**
 * One operation that counts, as `countedTransactions` hands it over: the row, with the
 * amount already a Decimal and the top-level category already resolved.
 *
 * `top` is the row the exclusion was asked about and not just its name, because the two
 * questions asked of it want different halves — see `topLevelCategory`. It is `null`
 * both when the reader filed the operation nowhere and when they filed it under a
 * category that no longer exists, and `categoryId` is what tells those two apart: a
 * caller that has to name the second case reads it there.
 */
export interface CountedTransaction {
  id: string;
  date: Date;
  amount: Decimal;
  label: string;
  categoryId: string | null;
  top: { id: string; name: string; seedKey: string | null } | null;
}

/** Which of the reader's operations the caller is asking about. */
export interface CountedScope {
  /**
   * The accounts to read. Absent means every account the reader owns; an empty list
   * means none of them, which is what an account selector resolving to nothing is.
   */
  accountIds?: string[];
  /** The period to read. Either bound may be left out, and then it does not bind. */
  from?: Date;
  to?: Date;
  /**
   * Hand back the outflows only. A narrowing of the answer and not a third rule: a
   * caller that only ever looks at spending says so instead of dropping the inflows
   * itself. It cannot be a narrowing of the query, because the pairing below has to see
   * the inflow that a transfer's outflow is the other half of.
   */
  outflowsOnly?: boolean;
}

/** The reader's category tree by id, which the grouping and the exclusion both read. */
type CategoryById = Map<
  string,
  { id: string; name: string; parentId: string | null; seedKey: string | null }
>;

/**
 * The one answer to "which of this reader's operations count, on this scope, over this
 * period" — and the only place in the API allowed to answer it.
 *
 * Two rules decide it, and both are stated here because the whole history of this
 * function is halves of it being remembered separately.
 *
 * **A transfer between two of the reader's own accounts is not cashflow.** The euro did
 * not leave, so neither leg counts: not the outflow as spending, not the inflow as
 * income. `findInternalTransferIds` is what pairs them.
 *
 * **A category-tagged transfer or savings move is not spending, and not income either.**
 * That catches the ones the pairing cannot see — a transfer whose counterpart account
 * was never imported has one leg and nothing to pair it with. `isNonExpense` is what
 * recognises it, by the seed key no rename touches.
 *
 * ## Why one function and not a rule written down five times
 *
 * On `/budget` the trend chart applied the second rule and not the first, so a €500
 * transfer between the reader's own two current accounts counted twice: once as income
 * on the receiving side, once as spending on the sending side. One and the same month
 * read 2 600 / 1 320 on the cards and 3 100 / 1 820 on the chart, two blocks one under
 * the other and eight points apart on the savings rate. Fixed in the budget module by
 * making both readings ask this one question once.
 *
 * Four readers outside that module had the same half of the rule, and the figures they
 * got wrong were advice rather than display. On that same sequence:
 *
 * - the average monthly spend of `/profile` announced 151,67 € where the budget's own
 *   rule gives 110,00, a third too high;
 * - `/recommendations` divided the reader's cash by that inflated figure to tell them
 *   how many months of emergency fund they hold, so the app said they would last less
 *   long than they will — on the very number a reader looks at to decide whether they
 *   can invest;
 * - the biggest-expenses card of `/insights` put "Virement vers Courant B, −500 €"
 *   second of three, above "Courses, −420 €";
 * - `/categories/summary`, which draws the spending ring and the podium beside that
 *   card, counted the same €500 as uncategorised spending.
 *
 * So a fifth reading added tomorrow inherits both rules instead of copying one.
 *
 * ## What this does not decide
 *
 * Not the scope, and not the period: a caller says which accounts and which dates it is
 * asking about, because those are its own question. The budget reads the current
 * accounts over the window on screen; the monthly average reads every account over
 * twelve months. Neither of those is this function's business, and merging them here
 * would be a third answer nobody asked for.
 */
export async function countedTransactions(
  prisma: PrismaService,
  userId: string,
  scope: CountedScope = {},
): Promise<CountedTransaction[]> {
  if (scope.accountIds && scope.accountIds.length === 0) return [];

  // One read of the reader's period, and the scope narrowed on it afterwards. The
  // pairing has to see every account — the counterpart of a leg on the account being
  // looked at is by definition on another one — so a second, narrower query would only
  // be re-reading a subset of what is already here. It also means the scope can never
  // reach outside this reader: an account id that is not theirs matches nothing rather
  // than matching their rows' neighbour.
  const rows = await prisma.transaction.findMany({
    where: { account: { userId }, ...dateWhere(scope) },
    select: {
      id: true,
      accountId: true,
      date: true,
      amount: true,
      label: true,
      categoryId: true,
    },
  });
  const internalIds = findInternalTransferIds(rows);
  const catById = await categoryTree(prisma, userId);
  const inScope = scope.accountIds ? new Set(scope.accountIds) : null;

  const counted: CountedTransaction[] = [];
  for (const tx of rows) {
    if (inScope && !inScope.has(tx.accountId)) continue;
    if (internalIds.has(tx.id)) continue;
    const amount = new Decimal(tx.amount.toString());
    if (scope.outflowsOnly && !amount.lt(0)) continue;
    const top = topLevelCategory(tx.categoryId, catById);
    if (isNonExpense(top)) continue;
    counted.push({
      id: tx.id,
      date: tx.date,
      amount,
      label: tx.label,
      categoryId: tx.categoryId,
      top,
    });
  }
  return counted;
}

/** How many months the average below divides by, and the window it reads. */
const AVERAGE_MONTHS = 12;

/**
 * What a month costs this reader: their real spending over the twelve months behind
 * `now`, divided by twelve.
 *
 * Two screens ask it — the average monthly spend of `/profile`, and the months of
 * emergency fund `/recommendations` derives by dividing the reader's cash into it — and
 * they had a character-for-character copy of it each. One figure, one function: they
 * cannot drift apart, and neither can drift from the budget, because all three now read
 * `countedTransactions`.
 *
 * Every account, not just the current ones: a direct debit charged to a savings account
 * is money the reader spent, and a cushion sized on a figure that ignored it would be
 * short. That is a different question from the budget's, which is about the accounts the
 * page is showing; what the two must agree on is the rule, not the scope.
 */
export async function averageMonthlyExpenses(
  prisma: PrismaService,
  userId: string,
  now: Date = new Date(),
): Promise<Decimal> {
  const from = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate()));
  const rows = await countedTransactions(prisma, userId, { from, outflowsOnly: true });
  const total = rows.reduce((s, r) => s.plus(r.amount.abs()), new Decimal(0));
  return total.div(AVERAGE_MONTHS);
}

/** The scope's period said to Prisma, or nothing at all when neither bound is given. */
function dateWhere(scope: CountedScope): { date?: { gte?: Date; lte?: Date } } {
  if (!scope.from && !scope.to) return {};
  return {
    date: { ...(scope.from ? { gte: scope.from } : {}), ...(scope.to ? { lte: scope.to } : {}) },
  };
}

/** The reader's category tree by id, which the grouping and the exclusion both read. */
async function categoryTree(prisma: PrismaService, userId: string): Promise<CategoryById> {
  const cats = await prisma.category.findMany({
    where: { userId },
    select: { id: true, name: true, parentId: true, seedKey: true },
  });
  return new Map(cats.map((c) => [c.id, c]));
}

/**
 * The category an operation is grouped under: itself when it is top-level, its parent
 * when it is not. Answers the row and not just its name, because the two questions asked
 * of it want different halves — the display wants the name the reader gave it, the
 * non-expense exclusion wants the seed key no rename touches.
 */
function topLevelCategory(
  categoryId: string | null,
  catById: CategoryById,
): { id: string; name: string; seedKey: string | null } | null {
  if (!categoryId) return null;
  const cat = catById.get(categoryId);
  if (!cat) return null;
  if (cat.parentId) {
    const parent = catById.get(cat.parentId);
    if (parent) return parent;
  }
  return cat;
}

/**
 * The transactions that are two legs of one move between the reader's own accounts: a
 * transfer-like outflow on one account paired with an equal inflow on another within a
 * few days. Both legs come back, so the caller drops both.
 *
 * Handed every account of the reader and not the caller's scope, on purpose: the
 * counterpart of a leg on the account being looked at is by definition on another one,
 * so a pairing narrowed to the scope would find nothing to pair with and every transfer
 * out of a selected account would read as spending.
 */
function findInternalTransferIds(
  rows: { id: string; accountId: string; date: Date; amount: Decimal.Value; label: string }[],
): Set<string> {
  const isTransfer = (label: string) => /\bvir(ement)?\b/i.test(label);
  const DAY = 86_400_000;
  const WINDOW = 4 * DAY;

  const credits = rows
    .filter((r) => isTransfer(r.label) && new Decimal(r.amount.toString()).gt(0))
    .map((r) => ({ ...r, abs: new Decimal(r.amount.toString()).toFixed(2) }));
  const debits = rows
    .filter((r) => isTransfer(r.label) && new Decimal(r.amount.toString()).lt(0))
    .map((r) => ({ ...r, abs: new Decimal(r.amount.toString()).abs().toFixed(2) }));

  // Group debits by absolute amount for quick pairing.
  const debitsByAmount = new Map<string, typeof debits>();
  for (const d of debits) {
    const list = debitsByAmount.get(d.abs);
    if (list) list.push(d);
    else debitsByAmount.set(d.abs, [d]);
  }

  const internal = new Set<string>();
  const usedDebit = new Set<string>();
  for (const c of credits) {
    const candidates = (debitsByAmount.get(c.abs) ?? [])
      .filter((d) => !usedDebit.has(d.id) && d.accountId !== c.accountId)
      .filter((d) => Math.abs(d.date.getTime() - c.date.getTime()) <= WINDOW)
      .sort(
        (a, b) =>
          Math.abs(a.date.getTime() - c.date.getTime()) -
          Math.abs(b.date.getTime() - c.date.getTime()),
      );
    const match = candidates[0];
    if (match) {
      usedDebit.add(match.id);
      internal.add(c.id);
      internal.add(match.id);
    }
  }
  return internal;
}
