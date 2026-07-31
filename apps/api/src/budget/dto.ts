import { IsIn, IsISO8601, IsOptional, IsString } from 'class-validator';

/** @contract The set this module accepts; the `@IsIn` below reads it. */
export const BUDGET_WINDOWS = ['1m', '3m', '6m', '1y', 'custom'] as const;
export type BudgetWindow = (typeof BUDGET_WINDOWS)[number];

/** Query params for GET /budget. All optional; strings because they arrive on the URL. */
export class BudgetQueryDto {
  @IsOptional()
  @IsIn(BUDGET_WINDOWS)
  window?: BudgetWindow;

  @IsOptional()
  @IsISO8601()
  start?: string;

  @IsOptional()
  @IsISO8601()
  end?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  // Boolean-ish string: snap the period to whole calendar months when 'true'.
  @IsOptional()
  @IsIn(['true', 'false'])
  monthAligned?: string;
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

export interface ExpenseCategoryRow {
  category: string;
  amount: string;
}

export interface IncomeSourceRow {
  label: string;
  amount: string;
}

export interface RecurringRow {
  label: string;
  avgAmount: string;
  count: number;
  kind: 'expense';
}

type SankeyNodeKind = 'income' | 'budget' | 'expense' | 'available';

export interface SankeyNode {
  name: string;
  kind: SankeyNodeKind;
}

export interface SankeyLink {
  source: number;
  target: number;
  value: number;
}

export interface BudgetResponse {
  period: { start: string; end: string };
  accounts: AccountRef[];
  accountId: string | null;
  income: string;
  expenses: string;
  available: string;
  savingsRate: number;
  expensesByCategory: ExpenseCategoryRow[];
  incomeBySource: IncomeSourceRow[];
  recurring: RecurringRow[];
  sankey: { nodes: SankeyNode[]; links: SankeyLink[] };
}
