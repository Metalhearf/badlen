import { Decimal } from 'decimal.js';
import { toDecimal } from '../prisma/columns';
import type { Queryable } from '../prisma/db';
import { isNonExpense } from '../categories/default-taxonomy';
import { subMonths } from '../common/date-utc';
import { monthsBetween } from '../budget/budget-math';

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
  /** The sub-category the operation is filed under; null when it sits on a top-level category or none. */
  leaf?: { id: string; name: string } | null;
  /** The seed key of the category the operation itself is filed under, null when none or customised. */
  leafSeedKey?: string | null;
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
  db: Queryable,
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
  // Widened by the pairing window, so a transfer straddling a bound still finds its other leg.
  const from = scope.from && new Date(scope.from.getTime() - PAIRING_WINDOW_MS);
  const to = scope.to && new Date(scope.to.getTime() + PAIRING_WINDOW_MS);
  const rows = (
    await db.orm.public.Transaction.where((t) => t.account.some({ userId }))
      .with((q) => from !== undefined && q.where((t) => t.date.gte(from)))
      .with((q) => to !== undefined && q.where((t) => t.date.lte(to)))
      .select('id', 'accountId', 'date', 'amount', 'label', 'categoryId')
      .all()
  ).map((r) => ({ ...r, amount: toDecimal(r.amount) }));
  const internalIds = findInternalTransferIds(rows);
  const catById = await categoryTree(db, userId);
  const inScope = scope.accountIds ? new Set(scope.accountIds) : null;

  const counted: CountedTransaction[] = [];
  for (const tx of rows) {
    if (inScope && !inScope.has(tx.accountId)) continue;
    if ((scope.from && tx.date < scope.from) || (scope.to && tx.date > scope.to)) continue;
    if (internalIds.has(tx.id)) continue;
    const amount = tx.amount;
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
      leaf: subCategoryOf(tx.categoryId, catById),
      leafSeedKey: tx.categoryId ? (catById.get(tx.categoryId)?.seedKey ?? null) : null,
    });
  }
  return counted;
}

/** The most months the average below divides by, and the window it reads. */
const AVERAGE_MONTHS = 12;

/**
 * What a month costs this reader: their real spending over the twelve months behind
 * `now`, divided by the months of that window their history actually covers. Nothing
 * under a month, where there is no month to average yet.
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
  db: Queryable,
  userId: string,
  now: Date = new Date(),
): Promise<Decimal> {
  const from = subMonths(now, AVERAGE_MONTHS);
  const rows = await countedTransactions(db, userId, { from, outflowsOnly: true });
  if (rows.length === 0) return new Decimal(0);
  // The oldest operation of any kind, so a long history is never shortened by a quiet first week.
  const oldest = await db.orm.public.Transaction.where((t) => t.account.some({ userId }))
    .orderBy((t) => t.date.asc())
    .select('date')
    .first();
  const months = monthsBetween(oldest && oldest.date > from ? oldest.date : from, now);
  if (months.lt(1)) return new Decimal(0);
  const total = rows.reduce((s, r) => s.plus(r.amount.abs()), new Decimal(0));
  return total.div(months);
}

/** The reader's category tree by id, which the grouping and the exclusion both read. */
async function categoryTree(db: Queryable, userId: string): Promise<CategoryById> {
  const cats = await db.orm.public.Category.where({ userId })
    .select('id', 'name', 'parentId', 'seedKey')
    .all();
  return new Map(cats.map((c) => [c.id, c]));
}

function subCategoryOf(
  categoryId: string | null,
  catById: CategoryById,
): { id: string; name: string } | null {
  const cat = categoryId ? catById.get(categoryId) : undefined;
  return cat?.parentId && catById.has(cat.parentId) ? { id: cat.id, name: cat.name } : null;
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
export function findInternalTransferIds(
  rows: { id: string; accountId: string; date: Date; amount: Decimal.Value; label: string }[],
): Set<string> {
  const isTransfer = (label: string) => /\bvir(ement)?\b/i.test(label);

  // Debits by amount, each list sorted by date and then by row order: a credit takes the
  // nearest free debit of its amount on another account, the first row winning a tie.
  // One tree per amount finds it in log time, whatever the number of accounts, where a
  // walk over the accounts held the event loop seconds for a reader with thousands.
  const credits: { id: string; accountId: string; time: number; abs: string }[] = [];
  const debits = new Map<string, Leg[]>();
  rows.forEach((r, order) => {
    if (!isTransfer(r.label)) return;
    const amount = new Decimal(r.amount.toString());
    if (amount.isZero()) return;
    const time = r.date.getTime();
    const abs = amount.abs().toFixed(2);
    if (amount.gt(0)) {
      credits.push({ id: r.id, accountId: r.accountId, time, abs });
      return;
    }
    const list = debits.get(abs) ?? [];
    debits.set(abs, list);
    list.push({ id: r.id, accountId: r.accountId, time, order });
  });
  const trees = new Map([...debits].map(([abs, legs]) => [abs, new FreeLegs(legs)]));

  const internal = new Set<string>();
  for (const c of credits) {
    const tree = trees.get(c.abs);
    const at = tree?.closest(c.time, c.accountId, PAIRING_WINDOW_MS);
    if (tree && at !== undefined) {
      internal.add(c.id);
      internal.add(tree.take(at));
    }
  }
  return internal;
}

/** How far apart the two legs of one transfer may be dated. */
const PAIRING_WINDOW_MS = 4 * 86_400_000;

type Leg = { id: string; accountId: string; time: number; order: number };

/**
 * One amount's debits, sorted by date then row order, in a segment tree whose nodes hold
 * up to two distinct accounts among their free legs. A node holding two always holds a
 * leg on another account than the credit's, so the nearest such leg on either side is
 * one descent, and taking a leg updates one path.
 */
class FreeLegs {
  private readonly legs: Leg[];
  private readonly size: number;
  private readonly tree: (string | null)[][];

  constructor(legs: Leg[]) {
    this.legs = [...legs].sort((a, b) => a.time - b.time || a.order - b.order);
    this.size = 1 << Math.ceil(Math.log2(Math.max(1, this.legs.length)));
    this.tree = Array.from({ length: 2 * this.size }, () => []);
    this.legs.forEach((l, i) => (this.tree[this.size + i] = [l.accountId]));
    for (let n = this.size - 1; n > 0; n--) this.pull(n);
  }

  /** The free leg on another account than `accountId` closest to `time` within `window`;
   * the earlier row on a tie, and the first row of its date. */
  closest(time: number, accountId: string, window: number): number | undefined {
    const from = this.firstAtOrAfter(time);
    const after = this.first(1, 0, this.size, from, accountId);
    let before = this.last(1, 0, this.size, from, accountId);
    if (before !== undefined) {
      before = this.first(1, 0, this.size, this.firstAtOrAfter(this.legs[before]!.time), accountId);
    }
    let best: number | undefined;
    for (const at of [after, before]) {
      if (at === undefined) continue;
      const gap = Math.abs(this.legs[at]!.time - time);
      if (gap > window) continue;
      const bestGap = best === undefined ? Infinity : Math.abs(this.legs[best]!.time - time);
      if (gap < bestGap || (gap === bestGap && this.legs[at]!.order < this.legs[best!]!.order)) {
        best = at;
      }
    }
    return best;
  }

  take(at: number): string {
    let n = this.size + at;
    this.tree[n] = [];
    for (n >>= 1; n > 0; n >>= 1) this.pull(n);
    return this.legs[at]!.id;
  }

  private pull(n: number): void {
    const held = [...this.tree[2 * n]!];
    for (const a of this.tree[2 * n + 1]!) if (held.length < 2 && !held.includes(a)) held.push(a);
    this.tree[n] = held;
  }

  private other(n: number, accountId: string): boolean {
    return this.tree[n]!.some((a) => a !== accountId);
  }

  /** The first free leg at or past `from` on another account, in node `n` covering [lo, hi). */
  private first(
    n: number,
    lo: number,
    hi: number,
    from: number,
    accountId: string,
  ): number | undefined {
    if (hi <= from || !this.other(n, accountId)) return undefined;
    if (hi - lo === 1) return lo;
    const mid = (lo + hi) >> 1;
    return (
      this.first(2 * n, lo, mid, from, accountId) ?? this.first(2 * n + 1, mid, hi, from, accountId)
    );
  }

  /** The last free leg before `to` on another account, in node `n` covering [lo, hi). */
  private last(
    n: number,
    lo: number,
    hi: number,
    to: number,
    accountId: string,
  ): number | undefined {
    if (lo >= to || !this.other(n, accountId)) return undefined;
    if (hi - lo === 1) return lo;
    const mid = (lo + hi) >> 1;
    return this.last(2 * n + 1, mid, hi, to, accountId) ?? this.last(2 * n, lo, mid, to, accountId);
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
}
