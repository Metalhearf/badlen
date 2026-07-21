import { Injectable } from '@nestjs/common';
import { CATEGORY_LABEL } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  ANALYTICS_CATEGORIES,
  CASH_CATEGORIES,
  INVESTED_CATEGORIES,
  MILESTONE_THRESHOLDS,
  type AnalyticsCategory,
  type AnalyticsResponse,
  type DriftPoint,
  type Drawdown,
  type DrawdownPoint,
  type Milestone,
  type SeriesPoint,
} from './dto';

const DEFAULT_RATE = 5;

// Minimal shape we read from a NetWorthSnapshot row.
interface SnapshotRow {
  date: Date;
  net: { toString(): string };
  breakdown: unknown;
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async build(userId: string, rate?: number): Promise<AnalyticsResponse> {
    const effectiveRate = rate === undefined || Number.isNaN(rate) ? DEFAULT_RATE : rate;

    const snapshots = (await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, breakdown: true },
    })) as SnapshotRow[];

    // Downsample daily snapshots to the last one of each calendar month.
    const monthly = lastPerMonth(snapshots);

    // Which categories ever appear across the whole series.
    const seen = new Set<AnalyticsCategory>();
    for (const s of monthly) {
      const byCat = readByCat(s.breakdown);
      for (const key of ANALYTICS_CATEGORIES) {
        if (byCat[key] !== undefined) seen.add(key);
      }
    }
    const categories = ANALYTICS_CATEGORIES.filter((k) => seen.has(k)).map((key) => ({
      key,
      label: CATEGORY_LABEL[key] ?? key,
    }));

    const series: SeriesPoint[] = [];
    const drift: DriftPoint[] = [];
    for (const s of monthly) {
      const date = ymd(s.date);
      const byCat = readByCat(s.breakdown);
      const total = Number(s.net.toString());
      const titres = sumCats(byCat, INVESTED_CATEGORIES);
      const liquidites = sumCats(byCat, CASH_CATEGORIES);
      series.push({
        date,
        total: round2(total),
        titres: round2(titres),
        liquidites: round2(liquidites),
      });

      // Allocation percentages of the month total (sum of present categories).
      const catTotal = ANALYTICS_CATEGORIES.reduce((acc, k) => acc + (byCat[k] ?? 0), 0);
      const byCatPct: DriftPoint['byCat'] = {};
      for (const key of categories) {
        const value = byCat[key.key] ?? 0;
        byCatPct[key.key] = catTotal > 0 ? round2((value / catTotal) * 100) : 0;
      }
      drift.push({ date, byCat: byCatPct });
    }

    const drawdown = computeDrawdown(series);
    const milestones = computeMilestones(snapshots, effectiveRate);

    return { rate: effectiveRate, categories, series, drift, drawdown, milestones };
  }
}

// Keep only the last snapshot of each YYYY-MM (input must be ascending by date).
function lastPerMonth(rows: SnapshotRow[]): SnapshotRow[] {
  const byMonth = new Map<string, SnapshotRow>();
  for (const row of rows) {
    byMonth.set(row.date.toISOString().slice(0, 7), row);
  }
  return [...byMonth.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
}

// breakdown.byCat maps category key -> value string. Missing keys are absent.
function readByCat(breakdown: unknown): Partial<Record<AnalyticsCategory, number>> {
  const out: Partial<Record<AnalyticsCategory, number>> = {};
  if (!breakdown || typeof breakdown !== 'object') return out;
  const byCat = (breakdown as { byCat?: unknown }).byCat;
  if (!byCat || typeof byCat !== 'object') return out;
  for (const key of ANALYTICS_CATEGORIES) {
    const raw = (byCat as Record<string, unknown>)[key];
    if (raw === undefined || raw === null) continue;
    const num = Number(typeof raw === 'string' ? raw : String(raw));
    if (!Number.isNaN(num)) out[key] = num;
  }
  return out;
}

function sumCats(
  byCat: Partial<Record<AnalyticsCategory, number>>,
  keys: AnalyticsCategory[],
): number {
  return keys.reduce((acc, k) => acc + (byCat[k] ?? 0), 0);
}

// Percentage below the running peak of the net series (dd <= 0).
function computeDrawdown(series: SeriesPoint[]): Drawdown {
  const points: DrawdownPoint[] = [];
  let peak = -Infinity;
  for (const p of series) {
    if (p.total > peak) peak = p.total;
    const dd = peak > 0 ? ((p.total - peak) / peak) * 100 : 0;
    points.push({ date: p.date, dd: round2(dd) });
  }
  const current = points.length > 0 ? points[points.length - 1]!.dd : 0;
  const max = points.length > 0 ? Math.min(...points.map((p) => p.dd)) : 0;
  return { current, max, series: points };
}

function computeMilestones(snapshots: SnapshotRow[], rate: number): Milestone[] {
  const latestNet = snapshots.length > 0 ? Number(snapshots[snapshots.length - 1]!.net.toString()) : 0;
  const latestDate = snapshots.length > 0 ? snapshots[snapshots.length - 1]!.date : new Date();

  return MILESTONE_THRESHOLDS.map((threshold) => {
    // reached = month of the first snapshot at or above the threshold.
    const first = snapshots.find((s) => Number(s.net.toString()) >= threshold);
    if (first) {
      return { threshold, reached: ym(first.date), projected: null };
    }
    // Project forward from the latest net at a continuous annual growth rate.
    let projected: string | null = null;
    if (latestNet > 0 && rate > 0) {
      const tYears = Math.log(threshold / latestNet) / Math.log(1 + rate / 100);
      if (Number.isFinite(tYears) && tYears >= 0) {
        projected = ym(addMonthsUtc(latestDate, Math.round(tYears * 12)));
      }
    }
    return { threshold, reached: null, projected };
  });
}

function addMonthsUtc(date: Date, months: number): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  return d;
}

function ymd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function ym(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
