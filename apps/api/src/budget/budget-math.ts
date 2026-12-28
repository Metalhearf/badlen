import { Decimal } from 'decimal.js';
import type { CountedTransaction } from '../transactions/counted-transactions';
import {
  addMonths,
  endOfUtcDay,
  firstOfMonthUtc,
  lastOfMonthUtc,
  startOfUtcDay,
  subMonths,
} from '../common/date-utc';
import type {
  BudgetAverageRow,
  BudgetAveraging,
  BudgetPeriod,
  BudgetWindow,
  ExpenseCategoryRow,
  IncomeSourceRow,
  SankeyLink,
  SankeyNode,
} from './dto';
import { normalizeRecurringKey } from './recurring';
import type { Locale } from '@badlen/shared';

/**
 * Everything `/budget` computes once its operations are read: the period, the totals, the
 * two breakdowns and the flow diagram.
 *
 * It was the pure half of `budget.service.ts` and it is here because that arithmetic now
 * has two callers. The service is one. The other is `tools/demo-series.mjs`, which freezes
 * the demonstration household into the JSON the front page of `docs/` draws, and which
 * cannot reach a Nest provider: Node strips the types off a `.ts` file on its own and
 * refuses a decorator. So the rules moved to a file that carries none.
 *
 * Nothing here reads a database. What it takes is counted operations -- which rows count is
 * `countedTransactions`, and that question is not asked twice either.
 */

const DAY_MS = 86_400_000;
const UNCATEGORIZED = 'Non catégorisé';
const OTHER_SOURCE = 'Autres';
const SALARY_SOURCE = 'Salaire';
const BUDGET_NODE = 'Budget';
const AVAILABLE_NODE = 'Disponible';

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

const REFUNDS_SEED_KEY = 'remboursements';

/**
 * The spending family a refund pays back, by the refund's own seed key. A refund with no
 * entry here (one between individuals) has no family to reduce and stays an inflow.
 */
const REFUND_FAMILY: Record<string, string> = {
  'remboursements/remboursement-de-sante': 'sante',
  'remboursements/remboursement-de-frais': 'frais-professionnels',
};

// Tokens that flag a salary inflow whatever the counterparty is.
const SALARY_RE = /salaire|salary|\bpaie\b|\bpaye\b|payroll|remuneration|rémunération/i;

/**
 * Readable income source from a label: "Salaire" for salary tokens, otherwise the
 * counterparty (leading type tokens and date fragments stripped, first 3 words, Title Cased).
 */
export function normalizeIncomeSource(label: string): string {
  if (SALARY_RE.test(label)) return SALARY_SOURCE;
  const picked = normalizeRecurringKey(label).split(' ').slice(0, 3).join(' ');
  return picked ? titleCase(picked) : OTHER_SOURCE;
}

function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Resolve [start, end] from the window relative to `now`. Custom uses start/end
 * (falling back to now / now-3m). monthAligned snaps to whole calendar months: a custom
 * range to the months it touches, a rolling window to its N calendar months ending with
 * the current one, so "1 mois" aligned is this month so far and not two.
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
    // The day after, or both inclusive bounds land on payday and count two salaries.
    rawStart = new Date(subMonths(now, months).getTime() + DAY_MS);
  }

  let start = startOfUtcDay(rawStart);
  let end = endOfUtcDay(rawEnd);

  if (opts.monthAligned) {
    if (window === 'custom') {
      start = firstOfMonthUtc(start);
      end = lastOfMonthUtc(end);
    } else {
      const months = window === '1m' ? 1 : window === '6m' ? 6 : window === '1y' ? 12 : 3;
      start = firstOfMonthUtc(subMonths(now, months - 1));
    }
  }

  return { start, end };
}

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
 * period starting on the 31st keeps its day: `addMonths` clamps, so one month after
 * 31 January is 28 February, and chaining a second step onto that answer would give
 * 28 March. Counted from `start`, two months after 31 January is 31 March, which is
 * the date the reader would name.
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
 * the one-month chip as well as a whole calendar month asked for by hand.
 */
export function averagingWindow(period: BudgetPeriod, now: Date): AveragingWindow | null {
  const today = endOfUtcDay(now);
  const end = period.end.getTime() < today.getTime() ? period.end : today;
  if (addMonths(period.start, 1).getTime() >= startOfUtcDay(end).getTime()) return null;
  const months = monthsBetween(period.start, new Date(end.getTime() + 1));
  if (months.lte(0)) return null;
  return {
    months,
    // A month back from the day after the end: a period ending 30 April compares against April.
    lastMonthStart: addMonths(new Date(startOfUtcDay(end).getTime() + DAY_MS), -1),
    end,
  };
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

/** The flow of a period: what the response carries, apart from its accounts and its charges. */
export interface BudgetFlow {
  income: string;
  expenses: string;
  available: string;
  savingsRate: number;
  averaging: BudgetAveraging | null;
  expensesByCategory: ExpenseCategoryRow[];
  incomeBySource: IncomeSourceRow[];
  sankey: { nodes: SankeyNode[]; links: SankeyLink[] };
}

/**
 * One pass over the counted operations, and everything the page reads off them.
 *
 * One function and not eight, because the eight are one walk: the totals, the per-month
 * reading, the two breakdowns and the diagram all come out of the same sum, and splitting
 * them would be eight chances to run the walk on a different set of rows.
 */
export function budgetFlow(
  txs: CountedTransaction[],
  period: BudgetPeriod,
  now: Date,
  locale: Locale,
): BudgetFlow {
  // The last month of the period, kept alongside the totals so the page can say
  // whether the smoothed rate sits above or below it. It is a slice of the same
  // rows, taken after the same exclusions, so no second query is needed.
  const avg = averagingWindow(period, now);
  const inLastMonth = (d: Date) =>
    avg != null && d.getTime() >= avg.lastMonthStart.getTime() && d.getTime() <= avg.end.getTime();
  let lastMonthIncome = new Decimal(0);
  let lastMonthExpenses = new Decimal(0);

  let income = new Decimal(0);
  let expenses = new Decimal(0);
  const byCategory = new Map<
    string,
    {
      top: CountedTransaction['top'];
      total: Decimal;
      kids: Map<string, { name: string; total: Decimal }>;
    }
  >();
  const bySource = new Map<string, Decimal>();
  // Refunds waiting to be netted against the family they pay back, once all of it is known.
  const refunds = new Map<string, { total: Decimal; lastMonth: Decimal; name: string }>();

  const addIncome = (tx: CountedTransaction, amount: Decimal) => {
    income = income.plus(amount);
    if (inLastMonth(tx.date)) lastMonthIncome = lastMonthIncome.plus(amount);
    // The reader's own category first, so filing an inflow differently changes this page;
    // the label is only the fallback for what is not filed.
    const src = tx.top?.name ?? normalizeIncomeSource(tx.label);
    bySource.set(src, (bySource.get(src) ?? new Decimal(0)).plus(amount));
  };

  for (const tx of txs) {
    const name = tx.top?.name ?? UNCATEGORIZED;
    const amount = tx.amount;

    if (amount.gt(0)) {
      const family =
        tx.top?.seedKey === REFUNDS_SEED_KEY && tx.leafSeedKey
          ? REFUND_FAMILY[tx.leafSeedKey]
          : undefined;
      if (family) {
        const row = refunds.get(family) ?? {
          total: new Decimal(0),
          lastMonth: new Decimal(0),
          name,
        };
        row.total = row.total.plus(amount);
        if (inLastMonth(tx.date)) row.lastMonth = row.lastMonth.plus(amount);
        refunds.set(family, row);
      } else {
        addIncome(tx, amount);
      }
      continue;
    }
    if (amount.lt(0)) {
      const out = amount.abs();
      expenses = expenses.plus(out);
      if (inLastMonth(tx.date)) lastMonthExpenses = lastMonthExpenses.plus(out);

      // Expense grouping at top-level category name.
      const row = byCategory.get(name) ?? {
        top: tx.top,
        total: new Decimal(0),
        kids: new Map<string, { name: string; total: Decimal }>(),
      };
      row.total = row.total.plus(out);
      if (tx.leaf) {
        const kid = row.kids.get(tx.leaf.id) ?? { name: tx.leaf.name, total: new Decimal(0) };
        kid.total = kid.total.plus(out);
        row.kids.set(tx.leaf.id, kid);
      }
      byCategory.set(name, row);
    }
  }

  // A refund pays spending back: it comes off its family, and only what the family never
  // spent in the period is left as an inflow, so a refund cannot inflate Entrées while the
  // spending it repays stays gross.
  for (const [family, refund] of refunds) {
    const row = [...byCategory.values()].find((r) => r.top?.seedKey === family);
    const used = row ? Decimal.min(refund.total, row.total) : new Decimal(0);
    if (row) row.total = row.total.minus(used);
    expenses = expenses.minus(used);
    lastMonthExpenses = lastMonthExpenses.minus(
      refund.total.isZero() ? 0 : refund.lastMonth.times(used).div(refund.total),
    );
    const rest = refund.total.minus(used);
    if (rest.gt(0)) {
      income = income.plus(rest);
      lastMonthIncome = lastMonthIncome.plus(refund.lastMonth.times(rest).div(refund.total));
      bySource.set(refund.name, (bySource.get(refund.name) ?? new Decimal(0)).plus(rest));
    }
  }

  const available = income.minus(expenses);
  const savingsRate = savingsRateOf(income, expenses);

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
    .filter(([, v]) => v.total.gt(0))
    .map(([category, v]) => ({
      category: syntheticLabel(category, locale),
      categoryId: v.top?.id ?? null,
      seedKey: v.top?.seedKey ?? null,
      amount: v.total.toFixed(2),
      children: [...v.kids.entries()]
        .map(([id, kid]) => ({ category: kid.name, categoryId: id, total: kid.total }))
        .sort((a, b) => b.total.comparedTo(a.total))
        .map(({ category, categoryId, total }) => ({
          category,
          categoryId,
          amount: total.toFixed(2),
        })),
    }))
    .sort((a, b) => new Decimal(b.amount).comparedTo(new Decimal(a.amount)));

  const incomeBySource = buildIncomeBySource(bySource, locale);

  const sankey = buildSankey(incomeBySource, expensesByCategory, available, locale);

  return {
    income: income.toFixed(2),
    expenses: expenses.toFixed(2),
    available: available.toFixed(2),
    savingsRate,
    averaging,
    expensesByCategory,
    incomeBySource,
    sankey,
  };
}

/** Whether an inflow filed under this seed key pays back spending rather than earning. */
export function isPaidBackSpending(leafSeedKey: string | null | undefined): boolean {
  return leafSeedKey != null && leafSeedKey in REFUND_FAMILY;
}

/** The share of income left over, in whole percent; the cards and the trend chart both ask here. */
export function savingsRateOf(income: Decimal, expenses: Decimal): number {
  return income.gt(0) ? Math.round(income.minus(expenses).div(income).mul(100).toNumber()) : 0;
}

function buildIncomeBySource(bySource: Map<string, Decimal>, locale: Locale): IncomeSourceRow[] {
  // A label naming no counterparty is already "Autres": it joins the tail rather than
  // standing as a second row of the same name.
  const sorted = [...bySource.entries()]
    .filter(([key, v]) => key !== OTHER_SOURCE && v.gt(0))
    .sort((a, b) => b[1].comparedTo(a[1]));

  const rows: IncomeSourceRow[] = sorted.slice(0, INCOME_TOP).map(([label, v]) => ({
    label: syntheticLabel(label, locale),
    amount: v.toFixed(2),
  }));
  const other = sorted
    .slice(INCOME_TOP)
    .reduce((s, [, v]) => s.plus(v), bySource.get(OTHER_SOURCE) ?? new Decimal(0));
  if (other.gt(0)) {
    rows.push({ label: syntheticLabel(OTHER_SOURCE, locale), amount: other.toFixed(2) });
  }
  return rows;
}

function buildSankey(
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
  for (const r of expenseNodes)
    nodes.push({ name: r.category, kind: 'expense', categoryId: r.categoryId, seedKey: r.seedKey });

  // 4) available node (only if positive)
  const hasAvailable = available.gt(0);
  const availableIndex = hasAvailable ? nodes.length : -1;
  if (hasAvailable) nodes.push({ name: syntheticLabel(AVAILABLE_NODE, locale), kind: 'available' });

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
