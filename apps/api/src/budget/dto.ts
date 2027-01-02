import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { says, saysLimit } from '../common/dto-message';
import { RealDay } from '../common/day-input';

/** @contract The set this module accepts; the `@IsIn` below reads it. */
export const BUDGET_WINDOWS = ['1m', '3m', '6m', '1y', 'custom'] as const;
export type BudgetWindow = (typeof BUDGET_WINDOWS)[number];

/**
 * How many monthly points GET /budget/series will return at most, and the span it falls
 * back to when the caller asks for nothing. Both are bounds, not a policy: how many
 * months make a readable trend is the reading surface's call, and the web app decides it
 * from its own period selector. Neither carries the contract tag `BUDGET_WINDOWS` above
 * has: both of these have an importer, so knip already sees them used, and the tag would
 * be reported as redundant.
 */
export const BUDGET_SERIES_MAX_MONTHS = 120;
export const BUDGET_SERIES_DEFAULT_MONTHS = 24;

/** Query params for GET /budget. All optional; strings because they arrive on the URL. */
export class BudgetQueryDto {
  @IsOptional()
  @IsIn(BUDGET_WINDOWS, saysLimit('budget.windowUnknown'))
  window?: BudgetWindow;

  @IsOptional()
  @RealDay('budget.startNotIso')
  start?: string;

  @IsOptional()
  @RealDay('budget.endNotIso')
  end?: string;

  @IsOptional()
  @IsString(says('budget.accountIdNotText'))
  accountId?: string;

  // Boolean-ish string: snap the period to whole calendar months when 'true'.
  @IsOptional()
  @IsIn(['true', 'false'], saysLimit('budget.monthAlignedUnknown'))
  monthAligned?: string;
}

/**
 * Query params for GET /budget/series. `months` is how many monthly points to return,
 * and `accountId` narrows them to one current account.
 *
 * That second one is the page's account selector, spelled exactly as GET /budget spells
 * it: the trend block sits under the cards on the same screen, and a chart that answered
 * for every account while the cards narrowed to one was contradicting them in the
 * reader's field of view.
 */
export class BudgetSeriesQueryDto {
  // Arrives as a string on the URL, so the conversion is declared rather than left to
  // implicit coercion, which the global pipe does not enable.
  @IsOptional()
  @Type(() => Number)
  @IsInt(says('budget.monthsNotInteger'))
  @Min(1, saysLimit('budget.monthsTooSmall'))
  @Max(BUDGET_SERIES_MAX_MONTHS, saysLimit('budget.monthsTooMany'))
  months?: number;

  @IsOptional()
  @IsString(says('budget.accountIdNotText'))
  accountId?: string;
}

export interface BudgetPeriod {
  start: Date;
  end: Date;
}

interface AccountRef {
  id: string;
  name: string;
  institution: string | null;
}

/** `categoryId` and `seedKey` say which category this is, so a screen colours it by that and not by its rank. */
export interface ExpenseCategoryRow {
  category: string;
  categoryId: string | null;
  seedKey: string | null;
  amount: string;
  /** What was filed under its sub-categories, largest first; the rest sits on the category itself. */
  children: { category: string; categoryId: string; amount: string }[];
}

export interface IncomeSourceRow {
  label: string;
  amount: string;
}

/**
 * One commitment, as `recurring.ts` decided it was one.
 *
 * `amount` is what the last charge cost: after a price change, the price the reader pays
 * now. `cycle` is how many months pass between two charges: 1, 2, 3, 4, 6 or 12, or 0 for a week.
 * `perYear` is how many charges a year really makes, fewer than `12 / cycle` (52 a week) when the
 * commitment pauses over the same months every year. `previous` is the price before a
 * change less than a year old, and `changedOn` the day the new one was first charged.
 * `dismissed` marks one the reader said is no commitment: it is
 * listed so it can be restored, and counted in no total.
 */
export interface RecurringRow {
  label: string;
  amount: string;
  cycle: number;
  perYear: number;
  previous?: string;
  changedOn?: string;
  dismissed?: true;
  kind: 'expense';
}

/** One charge or credit the recurring series say is due on the scoped accounts. */
export interface UpcomingRow {
  date: string;
  label: string;
  /** Signed: negative leaves the account. */
  amount: string;
  cycle: number;
}

type SankeyNodeKind = 'income' | 'budget' | 'expense' | 'available';

export interface SankeyNode {
  name: string;
  kind: SankeyNodeKind;
  /** On an expense node, the category it stands for. */
  categoryId?: string | null;
  seedKey?: string | null;
}

export interface SankeyLink {
  source: number;
  target: number;
  value: number;
}

/**
 * One side of the flow read per month instead of over the whole period.
 *
 * `delta` is `perMonth` minus the same side over the last month of the period, so
 * a positive delta means the smoothed rate sits above the month that just ended
 * and the reader is looking at a month that ran lighter than the period as a
 * whole. That subtraction happens here, in Decimal, rather than on the two strings
 * the reading surface receives.
 */
export interface BudgetAverageRow {
  perMonth: string;
  delta: string;
}

/**
 * The monthly reading of a period longer than a month: `null` on a shorter one,
 * where dividing a month by a month says nothing, and `null` again on a period
 * with no movement at all, where the answer would be zero per month.
 *
 * `months` is the divisor, as a decimal string, and it is meant to be shown: it
 * is the only way the reader can check the division.
 */
export interface BudgetAveraging {
  months: string;
  income: BudgetAverageRow | null;
  expenses: BudgetAverageRow | null;
}

export interface BudgetResponse {
  period: { start: string; end: string };
  accounts: AccountRef[];
  accountId: string | null;
  income: string;
  expenses: string;
  available: string;
  savingsRate: number;
  averaging: BudgetAveraging | null;
  expensesByCategory: ExpenseCategoryRow[];
  incomeBySource: IncomeSourceRow[];
  recurring: RecurringRow[];
  /** Every label the reader dismissed, on any account: what a change to the list starts from. */
  dismissedRecurring: string[];
  upcoming: UpcomingRow[];
  /** Average daily outflow over 90 days of the lines no recurring series covers. */
  dailyVariable: string;
  sankey: { nodes: SankeyNode[]; links: SankeyLink[] };
}
