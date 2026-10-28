import { Decimal } from 'decimal.js';
import type { PrismaService } from '../prisma/prisma.service';
import { isNonExpense } from '../categories/default-taxonomy';
import { subMonths } from '../common/date-utc';

/**
 * One operation that counts, as `countedTransactions` hands it over: the row, with the
 * amount already a Decimal and the top-level category already resolved.
 *
 * `top` is the row and not just its name, because the two questions asked of it want
 * different halves (see `topLevelCategory`). It is null both when the reader filed the
 * operation nowhere and when they filed it under a category that no longer exists;
 * `categoryId` is what tells those two apart.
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
 * period", and the only place in the API allowed to answer it.
 *
 * Two rules decide it, and both are stated here because halves of them get remembered
 * separately:
 *
 * A transfer between two of the reader's own accounts is not cashflow. The euro did not
 * leave, so neither leg counts, and `findInternalTransferIds` is what pairs them.
 *
 * A category-tagged transfer or savings move is not spending, and not income either. That
 * catches the ones the pairing cannot see, where the counterpart account was never
 * imported, and `isNonExpense` recognises it by the seed key no rename touches.
 *
 * One function, because a reading that holds one rule and not the other counts a transfer
 * twice, once as income on the receiving side and once as spending on the sending side.
 * That inflates the average monthly spend of `/profile`, shortens the months of emergency
 * fund `/recommendations` announces off it, puts a transfer in the biggest-expenses card
 * of `/insights`, and colours it uncategorised spending on the ring beside it.
 *
 * What it does not decide is the scope and the period: a caller says which accounts and
 * which dates it is asking about, because those are its own question. The budget reads
 * the current accounts over the window on screen; the monthly average reads every account
 * over twelve months.
 */
export async function countedTransactions(
  prisma: PrismaService,
  userId: string,
  scope: CountedScope = {},
): Promise<CountedTransaction[]> {
  if (scope.accountIds && scope.accountIds.length === 0) return [];

  // One read of the reader's period, and the scope narrowed on it afterwards. The
  // pairing has to see every account, since the counterpart of a leg on the account
  // being looked at is by definition on another one, so a second and narrower query
  // would only re-read a subset of what is already here. It also means the scope can
  // never reach outside this reader: an account id that is not theirs matches nothing
  // rather than matching their rows' neighbour.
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
 * Two screens ask it: the average monthly spend of `/profile`, and the months of
 * emergency fund `/recommendations` derives by dividing the reader's cash into it. One
 * figure and one function, so the two cannot drift apart, and neither can drift from the
 * budget, because all three read `countedTransactions`.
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
  const from = subMonths(now, AVERAGE_MONTHS);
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
 * of it want different halves: the display wants the name the reader gave it, the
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
  const WINDOW = 4 * 86_400_000;
  type Leg = { id: string; time: number; order: number };

  // Debits by amount, then by account, each list sorted by date and then by row order: a
  // credit takes the nearest free debit of its amount on another account, the first row
  // winning a tie, and reads each other account's list by binary search rather than by a
  // scan, which held the event loop 17 s over 16 000 legs of one amount.
  const credits: (Leg & { accountId: string; abs: string })[] = [];
  const debits = new Map<string, Map<string, FreeLegs>>();
  rows.forEach((r, order) => {
    if (!isTransfer(r.label)) return;
    const amount = new Decimal(r.amount.toString());
    if (amount.isZero()) return;
    const leg = { id: r.id, time: r.date.getTime(), order };
    const abs = amount.abs().toFixed(2);
    if (amount.gt(0)) {
      credits.push({ ...leg, accountId: r.accountId, abs });
      return;
    }
    const byAccount = debits.get(abs) ?? new Map<string, FreeLegs>();
    debits.set(abs, byAccount);
    const list = byAccount.get(r.accountId) ?? new FreeLegs();
    byAccount.set(r.accountId, list);
    list.legs.push(leg);
  });
  for (const byAccount of debits.values()) for (const list of byAccount.values()) list.seal();

  const internal = new Set<string>();
  for (const c of credits) {
    let best: { list: FreeLegs; at: number; gap: number; order: number } | null = null;
    for (const [accountId, list] of debits.get(c.abs) ?? []) {
      if (accountId === c.accountId) continue;
      for (const at of list.nearest(c.time)) {
        const { time, order } = list.legs[at]!;
        const gap = Math.abs(time - c.time);
        if (gap > WINDOW) continue;
        if (!best || gap < best.gap || (gap === best.gap && order < best.order)) {
          best = { list, at, gap, order };
        }
      }
    }
    if (best) {
      internal.add(c.id);
      internal.add(best.list.take(best.at));
    }
  }
  return internal;
}

/**
 * One account's debits of one amount, sorted, with the ones already paired skipped in
 * near-constant time: `next[i]` and `prev[i]` point at the closest free leg at or past
 * `i` either way, compressed as they are followed.
 */
class FreeLegs {
  legs: { id: string; time: number; order: number }[] = [];
  private next: number[] = [];
  private prev: number[] = [];

  seal(): void {
    this.legs.sort((a, b) => a.time - b.time || a.order - b.order);
    this.next = this.legs.map((_, i) => i);
    this.prev = this.legs.map((_, i) => i);
  }

  /** The free leg dated closest before `time` and the one closest at or after it, each the
   * first row of its date. */
  nearest(time: number): number[] {
    const at = this.firstAtOrAfter(time);
    const after = this.find(this.next, at, 1);
    const before = this.find(this.prev, at - 1, -1);
    const found = after < this.legs.length ? [after] : [];
    if (before >= 0) {
      // The first free row of that date, not the last.
      found.push(this.find(this.next, this.firstAtOrAfter(this.legs[before]!.time), 1));
    }
    return found;
  }

  take(at: number): string {
    this.next[at] = at + 1;
    this.prev[at] = at - 1;
    return this.legs[at]!.id;
  }

  private firstAtOrAfter(time: number): number {
    let lo = 0;
    let hi = this.legs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.legs[mid]!.time < time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** The free leg at or past `i` in `step`'s direction; past either end when none is. */
  private find(links: number[], i: number, step: 1 | -1): number {
    let root = i;
    while (root >= 0 && root < this.legs.length && links[root] !== root) root = links[root]!;
    while (i !== root && i >= 0 && i < this.legs.length) {
      const up = links[i]!;
      links[i] = root;
      i = up;
    }
    return step === 1 ? Math.min(root, this.legs.length) : Math.max(root, -1);
  }
}
