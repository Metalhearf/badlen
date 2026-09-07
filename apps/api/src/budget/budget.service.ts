import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { isNonExpense } from '../categories/categories.service';
import {
  addMonths,
  endOfUtcDay,
  firstOfMonthUtc,
  lastOfMonthUtc,
  monthKey,
  startOfUtcDay,
  subMonths,
  ymd,
} from '../common/date-utc';
import type {
  BudgetAverageRow,
  BudgetAveraging,
  BudgetPeriod,
  BudgetQueryDto,
  BudgetResponse,
  BudgetWindow,
  ExpenseCategoryRow,
  IncomeSourceRow,
  RecurringRow,
  SankeyLink,
  SankeyNode,
} from './dto';
import {
  LOOKBACK_MONTHS,
  TYPE_TOKENS,
  detectRecurring,
  isNumberish,
  titleCase,
  tokenize,
  type RecurringCharge,
} from './recurring';
import type { Locale } from '@badlen/shared';

const UNCATEGORIZED = 'Non catégorisé';
const OTHER_SOURCE = 'Autres';
const SALARY_SOURCE = 'Salaire';
const BUDGET_NODE = 'Budget';
const AVAILABLE_NODE = 'Disponible';

/** The category tree of one account, by id: what the grouping and the exclusion read. */
type CategoryById = Map<
  string,
  { id: string; name: string; parentId: string | null; seedKey: string | null }
>;

/**
 * One operation that counts, as `countedTransactions` hands it over: the row, with the
 * amount already a Decimal and the top-level category already resolved.
 *
 * `top` is the row the exclusion was asked about, not just its name, because the two
 * questions asked of it want different halves — see `topLevelCategory`. It is `null`
 * when the reader filed the operation nowhere.
 */
interface CountedTransaction {
  id: string;
  date: Date;
  amount: Decimal;
  label: string;
  top: { name: string; seedKey: string | null } | null;
}

/** The checking accounts of a reader, and the scope one selection resolves to. */
interface CheckingScope {
  accounts: { id: string; name: string; institution: string | null }[];
  selected: string | null;
  scopedIds: string[];
}

/**
 * The five labels the budget invents instead of reading them from the reader's
 * data: the catch-all for uncategorised spending, the tail of the income sources,
 * the salary bucket, and the two nodes of the cash-flow diagram. Everything else
 * on this page is a category or a counterparty the reader named, so it stays in
 * whatever language they wrote it in.
 *
 * The French wording doubles as the internal grouping key, because a map keyed by the
 * reader's language would group differently from one request to the next. Translation
 * happens on the way out, never on the key. These five are the product's own words; a
 * category is the reader's, and `isNonExpense` is what tells one of *those* apart, by
 * the seed key that no rename touches.
 */
const SYNTHETIC_LABELS: Record<Locale, Record<string, string>> = {
  fr: {
    [UNCATEGORIZED]: 'Non catégorisé',
    [OTHER_SOURCE]: 'Autres',
    [SALARY_SOURCE]: 'Salaire',
    [BUDGET_NODE]: 'Budget',
    [AVAILABLE_NODE]: 'Disponible',
  },
  en: {
    [UNCATEGORIZED]: 'Uncategorized',
    [OTHER_SOURCE]: 'Other',
    [SALARY_SOURCE]: 'Salary',
    [BUDGET_NODE]: 'Budget',
    [AVAILABLE_NODE]: 'Available',
  },
};

/** A synthetic bucket in the reader's language; anything else is passed through. */
function syntheticLabel(name: string, locale: Locale): string {
  return SYNTHETIC_LABELS[locale][name] ?? name;
}

const INCOME_TOP = 8;

// Tokens that flag a salary inflow whatever the counterparty is.
const SALARY_RE = /salaire|salary|\bpaie\b|\bpaye\b|payroll|remuneration|rémunération/i;

/**
 * Readable income source from a label: "Salaire" for salary tokens, otherwise the
 * counterparty (leading type tokens and date fragments stripped, first 3 words, Title Cased).
 */
export function normalizeIncomeSource(label: string): string {
  if (SALARY_RE.test(label)) return SALARY_SOURCE;
  const tokens = tokenize(label);
  let i = 0;
  while (
    i < tokens.length &&
    (TYPE_TOKENS.has(tokens[i]!.toUpperCase()) || isNumberish(tokens[i]!))
  ) {
    i++;
  }
  const rest = tokens.slice(i).filter((t) => !isNumberish(t) && t.length > 1);
  const picked = rest.slice(0, 3).join(' ').trim();
  return picked ? titleCase(picked) : OTHER_SOURCE;
}

/**
 * Resolve [start, end] from the window relative to `now`. Custom uses start/end
 * (falling back to now / now-3m). monthAligned snaps to whole calendar months.
 */
export function computePeriod(
  window: BudgetWindow,
  now: Date,
  opts: { start?: string; end?: string; monthAligned?: boolean } = {},
): BudgetPeriod {
  let rawStart: Date;
  let rawEnd: Date;

  if (window === 'custom') {
    rawEnd = opts.end ? new Date(opts.end) : now;
    rawStart = opts.start ? new Date(opts.start) : subMonths(rawEnd, 3);
  } else {
    rawEnd = now;
    const months = window === '1m' ? 1 : window === '6m' ? 6 : window === '1y' ? 12 : 3;
    rawStart = subMonths(now, months);
  }

  let start = startOfUtcDay(rawStart);
  let end = endOfUtcDay(rawEnd);

  if (opts.monthAligned) {
    start = firstOfMonthUtc(start);
    end = lastOfMonthUtc(end);
  }

  return { start, end };
}

const DAY_MS = 86_400_000;

/**
 * How long a period is, expressed in months: the whole months first, then the days
 * left over as a fraction of the month they fall in.
 *
 * `endExclusive` is the instant the period stops covering, so a period running to
 * the end of 15 August is passed 16 August at midnight. Measured from 1 August that
 * is 15 of the 31 days between 1 August and 1 September, and measured from 1 May it
 * is three whole months plus that same fraction: 3.4839.
 *
 * Each whole step is counted from `start` rather than from the step before it, so a
 * period starting on the 31st does not walk itself forward: 31 January plus one
 * month is 3 March for the Date constructor, but plus two months is 31 March rather
 * than the 3 April that chaining would give.
 */
export function monthsBetween(start: Date, endExclusive: Date): Decimal {
  if (endExclusive.getTime() <= start.getTime()) return new Decimal(0);
  let whole = 0;
  while (addMonths(start, whole + 1).getTime() <= endExclusive.getTime()) whole += 1;
  const stepStart = addMonths(start, whole);
  const stepEnd = addMonths(start, whole + 1);
  // Day counts, not money: plain arithmetic on whole UTC days is exact here, and
  // only the division that turns them into a fraction of a month is a Decimal.
  const stepDays = (stepEnd.getTime() - stepStart.getTime()) / DAY_MS;
  const restDays = (endExclusive.getTime() - stepStart.getTime()) / DAY_MS;
  return new Decimal(whole).plus(new Decimal(restDays).div(stepDays));
}

/** What the monthly reading divides by, and the last month it compares against. */
export interface AveragingWindow {
  months: Decimal;
  lastMonthStart: Date;
  end: Date;
}

/**
 * The window the per-month figures are computed over, or `null` when there is
 * nothing worth dividing.
 *
 * Two rules decide it, and the page states both rather than leaving them to be
 * guessed:
 *
 * The period stops at today even when it was asked to run to the end of the current
 * month, which is what the month-alignment switch does. The days that have not
 * happened yet hold no transaction, so counting them would divide a real total by a
 * denominator half of which is in the future, and every average on a month-aligned
 * period would read low by the remaining tail of the month. Stopping at today makes
 * the month in progress count for exactly the days it has run.
 *
 * And the reading only exists once the period covers more than one month from its
 * start: a month divided by a month is the number already on screen. That silences
 * the one-month chip, whose period is a month and a day because both bounds are
 * inclusive, as well as a whole calendar month asked for by hand.
 */
export function averagingWindow(period: BudgetPeriod, now: Date): AveragingWindow | null {
  const today = endOfUtcDay(now);
  const end = period.end.getTime() < today.getTime() ? period.end : today;
  if (addMonths(period.start, 1).getTime() >= startOfUtcDay(end).getTime()) return null;
  const months = monthsBetween(period.start, new Date(end.getTime() + 1));
  if (months.lte(0)) return null;
  return { months, lastMonthStart: startOfUtcDay(addMonths(end, -1)), end };
}

/**
 * One side of the flow per month, or `null` when that side never moved: a total of
 * zero divided by three months is zero a month, which is an answer to a question
 * nobody asked. Silence is the honest output.
 */
function averageRow(total: Decimal, months: Decimal, lastMonth: Decimal): BudgetAverageRow | null {
  if (total.isZero()) return null;
  const perMonth = total.div(months);
  return { perMonth: perMonth.toFixed(2), delta: perMonth.minus(lastMonth).toFixed(2) };
}

@Injectable()
export class BudgetService {
  constructor(private readonly prisma: PrismaService) {}

  async build(
    userId: string,
    query: BudgetQueryDto,
    now: Date,
    locale: Locale = 'fr',
  ): Promise<BudgetResponse> {
    const window: BudgetWindow = query.window ?? '3m';
    const period = computePeriod(window, now, {
      start: query.start,
      end: query.end,
      monthAligned: query.monthAligned === 'true',
    });

    const {
      accounts: checking,
      selected,
      scopedIds,
    } = await this.checkingScope(userId, query.accountId);
    const catById = await this.categoryTree(userId);
    const txs = await this.countedTransactions(userId, scopedIds, catById, period);

    // The last month of the period, kept alongside the totals so the page can say
    // whether the smoothed rate sits above or below it. It is a slice of the same
    // rows, taken after the same exclusions, so no second query is needed.
    const avg = averagingWindow(period, now);
    const inLastMonth = (d: Date) =>
      avg != null &&
      d.getTime() >= avg.lastMonthStart.getTime() &&
      d.getTime() <= avg.end.getTime();
    let lastMonthIncome = new Decimal(0);
    let lastMonthExpenses = new Decimal(0);

    let income = new Decimal(0);
    let expenses = new Decimal(0);
    const byCategory = new Map<string, Decimal>();
    const bySource = new Map<string, Decimal>();

    for (const tx of txs) {
      const name = tx.top?.name ?? UNCATEGORIZED;
      const amount = tx.amount;

      if (amount.gt(0)) {
        income = income.plus(amount);
        if (inLastMonth(tx.date)) lastMonthIncome = lastMonthIncome.plus(amount);
        const src = normalizeIncomeSource(tx.label);
        bySource.set(src, (bySource.get(src) ?? new Decimal(0)).plus(amount));
        continue;
      }
      if (amount.lt(0)) {
        const out = amount.abs();
        expenses = expenses.plus(out);
        if (inLastMonth(tx.date)) lastMonthExpenses = lastMonthExpenses.plus(out);

        // Expense grouping at top-level category name.
        byCategory.set(name, (byCategory.get(name) ?? new Decimal(0)).plus(out));
      }
    }

    const available = income.minus(expenses);
    const savingsRate = income.gt(0) ? Math.round(available.div(income).mul(100).toNumber()) : 0;

    // A period nothing happened in gets no monthly reading at all: zero a month on
    // both sides is a row of noughts, not a finding.
    const averaging: BudgetAveraging | null =
      avg == null || (income.isZero() && expenses.isZero())
        ? null
        : {
            months: avg.months.toFixed(2),
            income: averageRow(income, avg.months, lastMonthIncome),
            expenses: averageRow(expenses, avg.months, lastMonthExpenses),
          };

    const expensesByCategory: ExpenseCategoryRow[] = [...byCategory.entries()]
      .filter(([, v]) => v.gt(0))
      .map(([category, v]) => ({
        category: syntheticLabel(category, locale),
        amount: v.toFixed(2),
      }))
      .sort((a, b) => new Decimal(b.amount).comparedTo(new Decimal(a.amount)));

    const incomeBySource = this.buildIncomeBySource(bySource, locale);

    const recurring = await this.findRecurring(userId, scopedIds, catById, period, now);

    const sankey = this.buildSankey(incomeBySource, expensesByCategory, available, locale);

    return {
      period: { start: ymd(period.start), end: ymd(period.end) },
      accounts: checking.map((a) => ({ id: a.id, name: a.name, institution: a.institution })),
      accountId: selected,
      income: income.toFixed(2),
      expenses: expenses.toFixed(2),
      available: available.toFixed(2),
      savingsRate,
      averaging,
      expensesByCategory,
      incomeBySource,
      recurring,
      sankey,
    };
  }

  /**
   * The monthly commitments on the scoped accounts, read over their own window.
   *
   * That window is `LOOKBACK_MONTHS` back from the end of the displayed period rather
   * than the displayed period itself, and it is the whole point of this method existing:
   * the web app opens `/budget` on the one-month chip, a month cannot show a monthly
   * cadence, and reading recurrence off the chart's window is what made the card say
   * "no recurring expense detected" to an account holding eighteen months of them. What
   * the reader is looking at decides what the totals cover; it does not decide what a
   * subscription is.
   *
   * The end is clamped to today for the reason `averagingWindow` clamps it: a
   * month-aligned period runs to the end of the current month, and a charge cannot be
   * called stale for not having happened yet.
   *
   * The exclusions are the ones the totals use, applied again over this wider window: a
   * standing order between the reader's own accounts is not an expense here either,
   * whether it was caught by its category or by the pairing heuristic.
   */
  private async findRecurring(
    userId: string,
    scopedIds: string[],
    catById: CategoryById,
    period: BudgetPeriod,
    now: Date,
  ): Promise<RecurringRow[]> {
    if (scopedIds.length === 0) return [];
    const today = endOfUtcDay(now);
    const end = period.end.getTime() < today.getTime() ? period.end : today;
    const lookback: BudgetPeriod = { start: startOfUtcDay(subMonths(end, LOOKBACK_MONTHS)), end };

    const rows = await this.countedTransactions(userId, scopedIds, catById, lookback, {
      outflowsOnly: true,
    });
    const charges: RecurringCharge[] = rows.map((tx) => ({
      date: tx.date,
      amount: tx.amount.abs(),
      label: tx.label,
    }));
    return detectRecurring(charges, end);
  }

  /**
   * The checking accounts of a reader, and what one selection on the page resolves to.
   *
   * A specific `accountId` only counts if it is one of those accounts; anything else —
   * absent, because the page is showing every account, or an id that is stale or another
   * reader's — falls back to all of them rather than to none, so a parameter nobody can
   * make sense of never empties the page.
   */
  private async checkingScope(userId: string, accountId?: string): Promise<CheckingScope> {
    const accounts = await this.prisma.account.findMany({
      where: { userId, type: 'checking' },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, institution: true },
    });
    const selected = accountId && accounts.some((a) => a.id === accountId) ? accountId : null;
    return { accounts, selected, scopedIds: selected ? [selected] : accounts.map((a) => a.id) };
  }

  /** The reader's category tree by id, which the grouping and the exclusion both read. */
  private async categoryTree(userId: string): Promise<CategoryById> {
    const cats = await this.prisma.category.findMany({
      where: { userId },
      select: { id: true, name: true, parentId: true, seedKey: true },
    });
    return new Map(cats.map((c) => [c.id, c]));
  }

  /**
   * The one answer to "which operations count for this reader, on this scope, over this
   * period" — and the only place on this page that is allowed to answer it.
   *
   * Three readings sit on that one set: `build` (the cards, the two breakdowns and the
   * cash-flow diagram), `findRecurring` (the monthly commitments) and `series` (the trend
   * chart). They used to ask the question separately, and the chart answered it
   * differently: it applied one of the two exclusions and ignored the account selector,
   * so a €500 transfer between the reader's own two current accounts counted twice — once
   * as income on the receiving side, once as spending on the sending side. One and the
   * same month then read 2 600 / 1 320 on the cards and 3 100 / 1 820 on the chart, two
   * blocks one under the other and eight points apart on the savings rate. Both rules
   * live here now, so a fourth reading added tomorrow inherits them without anyone
   * remembering to copy them:
   *
   * A transfer between two of the reader's own accounts is not cashflow. `build` and the
   * chart both net the pair out, which is what the pairing heuristic below finds.
   *
   * A category-tagged transfer or savings move is not spending and not income either.
   * That catches the ones the pairing misses — a transfer whose counterpart account was
   * never imported has only one leg, so there is nothing to pair it with.
   *
   * `outflowsOnly` is a narrowing of the query, not a sixth rule: the recurring-charge
   * detector reads spending only, and asking the database for it is cheaper than reading
   * every inflow to drop it here.
   */
  private async countedTransactions(
    userId: string,
    scopedIds: string[],
    catById: CategoryById,
    period: BudgetPeriod,
    opts: { outflowsOnly?: boolean } = {},
  ): Promise<CountedTransaction[]> {
    if (scopedIds.length === 0) return [];
    const internalIds = await this.findInternalTransferIds(userId, period);
    const rows = await this.prisma.transaction.findMany({
      where: {
        accountId: { in: scopedIds },
        date: { gte: period.start, lte: period.end },
        ...(opts.outflowsOnly ? { amount: { lt: 0 } } : {}),
      },
      select: { id: true, date: true, amount: true, label: true, categoryId: true },
    });

    const counted: CountedTransaction[] = [];
    for (const tx of rows) {
      if (internalIds.has(tx.id)) continue;
      const top = this.topLevelCategory(tx.categoryId, catById);
      if (isNonExpense(top)) continue;
      counted.push({
        id: tx.id,
        date: tx.date,
        amount: new Decimal(tx.amount.toString()),
        label: tx.label,
        top,
      });
    }
    return counted;
  }

  /**
   * Identify transactions that are internal transfers between the user's own accounts:
   * a transfer-like outflow on one account paired with an equal inflow on another
   * account within a few days. Both legs are returned so the caller can exclude them.
   */
  private async findInternalTransferIds(
    userId: string,
    period: BudgetPeriod,
  ): Promise<Set<string>> {
    const rows = await this.prisma.transaction.findMany({
      where: { account: { userId }, date: { gte: period.start, lte: period.end } },
      select: { id: true, accountId: true, date: true, amount: true, label: true },
    });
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

  /**
   * Monthly cashflow trend over the last `months` months: income, expenses and savings
   * rate per month, on the same accounts and under the same exclusions as the cards
   * above it — both read `countedTransactions`, which is where that is decided.
   *
   * `accountId` is the page's account selector, and it is passed through for the reason
   * the exclusions are shared: the cards and the chart sit one under the other on the
   * same screen, so a chart that kept answering for every account while the cards
   * narrowed to one was contradicting them in the reader's field of view.
   *
   * The period runs to the end of the current month rather than being left open. Nothing
   * is dropped by that — a point beyond the current month has no bucket to land in — and
   * a bounded period is what the transfer pairing needs to be asked over.
   */
  async series(
    userId: string,
    months = 24,
    now: Date = new Date(),
    accountId?: string,
  ): Promise<{ month: string; income: number; expenses: number; savingsRate: number }[]> {
    const { scopedIds } = await this.checkingScope(userId, accountId);
    if (scopedIds.length === 0) return [];
    const period: BudgetPeriod = {
      start: firstOfMonthUtc(subMonths(now, months - 1)),
      end: lastOfMonthUtc(now),
    };
    const catById = await this.categoryTree(userId);
    const txs = await this.countedTransactions(userId, scopedIds, catById, period);
    const agg = new Map<string, { income: Decimal; expenses: Decimal }>();
    for (let i = 0; i < months; i++) {
      agg.set(monthKey(firstOfMonthUtc(subMonths(now, months - 1 - i))), {
        income: new Decimal(0),
        expenses: new Decimal(0),
      });
    }
    for (const tx of txs) {
      const bucket = agg.get(monthKey(tx.date));
      if (!bucket) continue;
      if (tx.amount.gt(0)) bucket.income = bucket.income.plus(tx.amount);
      else bucket.expenses = bucket.expenses.plus(tx.amount.abs());
    }
    return [...agg.entries()].map(([month, v]) => {
      const income = Number(v.income.toFixed(2));
      const expenses = Number(v.expenses.toFixed(2));
      return {
        month,
        income,
        expenses,
        savingsRate: income > 0 ? Math.round(((income - expenses) / income) * 100) : 0,
      };
    });
  }

  /**
   * The category an operation is grouped under: itself when it is top-level, its parent
   * when it is not. Answers the row and not just its name, because the two questions
   * asked of it want different halves — the display wants the name the reader gave it,
   * the non-expense exclusion wants the seed key no rename touches.
   */
  private topLevelCategory(
    categoryId: string | null,
    catById: CategoryById,
  ): { name: string; seedKey: string | null } | null {
    if (!categoryId) return null;
    const cat = catById.get(categoryId);
    if (!cat) return null;
    if (cat.parentId) {
      const parent = catById.get(cat.parentId);
      if (parent) return parent;
    }
    return cat;
  }

  private buildIncomeBySource(bySource: Map<string, Decimal>, locale: Locale): IncomeSourceRow[] {
    const sorted = [...bySource.entries()]
      .filter(([, v]) => v.gt(0))
      .sort((a, b) => b[1].comparedTo(a[1]));

    const top = sorted.slice(0, INCOME_TOP);
    const rest = sorted.slice(INCOME_TOP);

    const rows: IncomeSourceRow[] = top.map(([label, v]) => ({
      label: syntheticLabel(label, locale),
      amount: v.toFixed(2),
    }));
    if (rest.length > 0) {
      const other = rest.reduce((s, [, v]) => s.plus(v), new Decimal(0));
      if (other.gt(0)) {
        rows.push({ label: syntheticLabel(OTHER_SOURCE, locale), amount: other.toFixed(2) });
      }
    }
    return rows;
  }

  private buildSankey(
    incomeBySource: IncomeSourceRow[],
    expensesByCategory: ExpenseCategoryRow[],
    available: Decimal,
    locale: Locale,
  ): { nodes: SankeyNode[]; links: SankeyLink[] } {
    const nodes: SankeyNode[] = [];
    const links: SankeyLink[] = [];

    // 1) income source nodes
    const incomeNodes = incomeBySource.filter((r) => new Decimal(r.amount).gt(0));
    for (const r of incomeNodes) nodes.push({ name: r.label, kind: 'income' });

    // 2) budget node
    const budgetIndex = nodes.length;
    nodes.push({ name: syntheticLabel(BUDGET_NODE, locale), kind: 'budget' });

    // 3) expense category nodes
    const expenseNodes = expensesByCategory.filter((r) => new Decimal(r.amount).gt(0));
    const expenseStart = nodes.length;
    for (const r of expenseNodes) nodes.push({ name: r.category, kind: 'expense' });

    // 4) available node (only if positive)
    const hasAvailable = available.gt(0);
    const availableIndex = hasAvailable ? nodes.length : -1;
    if (hasAvailable)
      nodes.push({ name: syntheticLabel(AVAILABLE_NODE, locale), kind: 'available' });

    // income -> Budget
    incomeNodes.forEach((r, i) => {
      const value = new Decimal(r.amount).toNumber();
      if (value > 0) links.push({ source: i, target: budgetIndex, value });
    });

    // Budget -> expense categories
    expenseNodes.forEach((r, i) => {
      const value = new Decimal(r.amount).toNumber();
      if (value > 0) links.push({ source: budgetIndex, target: expenseStart + i, value });
    });

    // Budget -> Disponible
    if (hasAvailable) {
      links.push({ source: budgetIndex, target: availableIndex, value: available.toNumber() });
    }

    return { nodes, links };
  }
}
