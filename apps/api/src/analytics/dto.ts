import { Type } from 'class-transformer';
import { IsNumber, IsOptional, Max, Min } from 'class-validator';

// Known net-worth categories, in display order. Keys match breakdown.byCat and
// packages/shared CATEGORY_LABEL; labels are resolved from CATEGORY_LABEL.
export const ANALYTICS_CATEGORIES = [
  'courant',
  'livret',
  'investissement',
  'crypto',
  'crowdlending',
] as const;
export type AnalyticsCategory = (typeof ANALYTICS_CATEGORIES)[number];

// Cash side (liquidites) vs invested side (titres) of the net worth.
export const CASH_CATEGORIES: AnalyticsCategory[] = ['courant', 'livret'];
export const INVESTED_CATEGORIES: AnalyticsCategory[] = [
  'investissement',
  'crypto',
  'crowdlending',
];

// Net worth thresholds we track (reached in the past, projected otherwise).
export const MILESTONE_THRESHOLDS = [
  1000, 10000, 50000, 100000, 250000, 500000, 750000, 1000000, 1500000, 2000000, 3000000,
] as const;

/** Query params for GET /analytics. rate is the annual growth rate in %. */
export class AnalyticsQueryDto {
  // Only used for milestone projection. Defaults to 5 in the service.
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-100)
  @Max(1000)
  rate?: number;
}

export interface SeriesPoint {
  date: string; // YYYY-MM-DD (month end)
  total: number;
  titres: number;
  liquidites: number;
}

export interface DriftPoint {
  date: string; // YYYY-MM-DD (month end)
  byCat: Partial<Record<AnalyticsCategory, number>>; // percentages 0-100
}

export interface DrawdownPoint {
  date: string; // YYYY-MM-DD (month end)
  dd: number; // percentage below running peak, <= 0
}

export interface Drawdown {
  current: number;
  max: number;
  series: DrawdownPoint[];
}

export interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
}

export interface AnalyticsResponse {
  rate: number;
  categories: { key: AnalyticsCategory; label: string }[];
  series: SeriesPoint[];
  drift: DriftPoint[];
  drawdown: Drawdown;
  milestones: Milestone[];
}
