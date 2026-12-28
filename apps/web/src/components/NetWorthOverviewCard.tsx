import type { Markers } from './timeline/ChartMarkers';
import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { AssetClass, TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { periodKey, periodQuery, type Period } from '../lib/period';
import { WindowSelect } from './WindowSelect';
import { thinSeries } from '../lib/thinSeries';
import { NetWorthChartCard, readingsOf, type Reading } from './NetWorthChartCard';
import { PriceFreshnessNote, SeriesGapNote } from './PriceFreshness';
import { SeriesAssumptionNote } from './SeriesAssumptionNote';
import type { Pricing, SeriesAssumption, SeriesGap } from '../lib/provenance';

/** What GET /dashboard answers. Read by every page that draws the wealth curve. */
export interface DashboardData {
  /** The shortcut that was asked for, and null when two days were named instead. */
  window: TimeWindow | null;
  /** The filter as it was asked for: the ticked categories joined, or `all`. */
  category: string;
  /**
   * The same as a set, null for the whole wealth: on a part of it, a transfer can come in
   * from outside the curve.
   */
  categories: string[] | null;
  netWorth: { gross: string; liabilities: string; net: string };
  // What that figure rests on: unvalued lines, the oldest price behind it.
  pricing: Pricing;
  // `allocation` (also in the payload) groups positions by what each security is; the
  // allocation card applies `splitAllocation` to `accounts`, by what the account is. A coin
  // in a securities account is equities on the ring, crypto in `allocation`: "where" and
  // "what of".
  accounts: {
    id: string;
    name: string;
    type: string;
    institution: string | null;
    assetClass: AssetClass;
    valueEur: string;
    gainPct: number | null;
    /* Walls or paper real estate, which the ring files apart (`accountCategoryOf`). */
    realEstateKind: string | null;
  }[];
  // `incomplete`: the point was taken with a line unpriced (`seriesGap` counts them; this
  // marks which). `byCat`: gross assets per category, absent under a one-category filter.
  // `byAccount`: one level finer, only with `composition=accounts`.
  series: {
    date: string;
    net: string;
    gross: string;
    incomplete: boolean;
    byCat?: Record<string, string>;
    byAccount?: Record<string, string>;
    /** What the properties owed that day on the loans linked to them, when any. */
    secured?: string;
  }[];
  /** Asset categories the drawn points hold something under, in stacking order. */
  stackCategories: string[] | null;
  /**
   * The accounts the drawn points come apart into, with `composition=accounts` and at least
   * two holding something; folded to `MAX_STACK_BANDS` by the API.
   */
  stackAccounts: StackAccount[] | null;
  /** How far those bands miss the curve, or null (`mismatchOf` in the API). */
  stackMismatch: { points: number; of: number; worstEur: string } | null;
  // Points taken while a source was down; null when every drawn point was complete.
  seriesGap: SeriesGap | null;
  // Rebuilt points valued at today's quantity for want of a dated lot.
  seriesAssumption: SeriesAssumption | null;
  // One change per curve: the pill has to describe the curve on screen.
  change: WindowChange | null;
  changeGross: WindowChange | null;
  /**
   * Whether every movement of the period was handed to that change: false on a filter with
   * typed balances, where the figures are the value's move rather than a gain.
   */
  flowsKnown: boolean;
}

/**
 * One band of a category's composition. `name` is null on the fold; the institution
 * travels apart, since two accounts of one name are ordinary.
 */
export interface StackAccount {
  /** The account's id, or `autres` for the band standing for the folded rest. */
  key: string;
  name: string | null;
  institution: string | null;
  /** How many accounts the band stands for: one, except on the fold. */
  accounts: number;
  archived: boolean;
  /** The first drawn day from which the band rests on a figure nothing will update. */
  staleFrom: string | null;
}

/** A value's move over a window, net of the flows the reader themselves made. */
export interface WindowChange {
  startValue: string;
  endValue: string;
  /** The day really measured from, when the history starts after the window; else null. */
  from: string | null;
  /** What the reader paid in over the window, already out of `abs` and `pct`. */
  contributions: string;
  abs: string;
  /**
   * The capital `pct` divides `abs` by: a column of returns totals as the sum of gains over
   * the sum of this, never an average of percentages.
   */
  invested: string;
  pct: number;
}

/**
 * The rate beside a change, or null where it says nothing: no capital to divide by, or one
 * under a twentieth of the end value, whose thousands of percent only say the start was small.
 */
export function changeRate(change: WindowChange | null): number | null {
  const invested = Math.abs(Number(change?.invested ?? 0));
  if (!change || invested === 0 || invested * 20 < Math.abs(Number(change.endValue))) return null;
  return change.pct;
}

/**
 * The one query behind the wealth curve, one cache entry for every page drawing it.
 * `enabled` lets a caller with two sources leave one idle.
 */
export function useDashboardData(
  period: Period,
  category = 'all',
  enabled = true,
  /** Ask for the per-account decomposition of the drawn points as well. See `stackAccounts`. */
  composition = false,
  /** Only the first point of the curve: for a screen that reads the figures and when the history starts. */
  firstPointOnly = false,
) {
  return useQuery({
    // The flags are part of the key: same period, different answers.
    queryKey: firstPointOnly
      ? qk.dashboard(periodKey(period), category, composition, true)
      : qk.dashboard(periodKey(period), category, composition),
    queryFn: () =>
      api.get<DashboardData>(
        `/dashboard?${periodQuery(period)}&category=${category}${composition ? '&composition=accounts' : ''}${firstPointOnly ? '&series=first' : ''}`,
      ),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/**
 * Gross/net wealth over a window: the curve, the figure, the variation pill, their notes
 * and the window chips, as one block shared by the pages showing it, so they cannot
 * disagree. `controls` goes left of the chips; the chips are the block.
 */
export function NetWorthOverviewCard({
  data,
  period,
  onPeriodChange,
  chartHeightClass,
  className,
  controls,
  markers,
  busy,
}: {
  /** The answer is the previous window's while the new one loads. */
  busy?: boolean;
  /** The reader's markers, from the page: the card itself asks no server anything. */
  markers?: Markers;
  data: DashboardData;
  period: Period;
  onPeriodChange: (p: Period) => void;
  chartHeightClass: string;
  className?: string;
  controls?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  /* The reader's pick; a filter may show the other reading for a while (`readingsOf`), and
     must not rewrite the choice. */
  const [chosen, setChosen] = useState<Reading>('net');

  /* Asked of the drawn window as well as today: a loan repaid in March was a liability on
     half the points. Half a euro is what rounding alone can make two readings differ by. */
  const owed = data.series.some((s) => Math.abs(Number(s.gross) - Number(s.net)) >= 0.5);
  const owned = data.series.some((s) => Number(s.gross) >= 0.5);
  const { reading, readings } = readingsOf(chosen, {
    assets: owned || Number(data.netWorth.gross) >= 0.5,
    debts: owed || Number(data.netWorth.liabilities) >= 0.5,
    filtered: data.categories !== null,
  });

  const change = reading === 'gross' ? data.changeGross : data.change;
  const chartData = thinSeries(data.series).map((s) => ({
    date: s.date,
    value: Number(s[reading]),
    incomplete: s.incomplete,
    // Chart coordinates: the one place a decimal string becomes a number.
    byCat: s.byCat && Object.fromEntries(Object.entries(s.byCat).map(([k, v]) => [k, Number(v)])),
    // A debt only the net reading subtracts: the gross one draws the properties whole.
    secured: reading === 'net' && s.secured ? Number(s.secured) : 0,
  }));

  return (
    <NetWorthChartCard
      busy={busy}
      markers={markers}
      mode={reading}
      onModeChange={setChosen}
      readings={readings}
      netWorthValue={data.netWorth[reading]}
      changeAbs={change ? Number(change.abs) : null}
      changePct={changeRate(change)}
      changeContributions={Number(change?.contributions ?? 0)}
      changeFrom={change?.from ?? null}
      period={period}
      chartData={chartData}
      stackCategories={data.stackCategories}
      /* Read off the answer, not the page's filter state, so the view arrives with its
         curve; `all` (the wealth screen) gives null and the reader's choice stands. */
      selectedCategories={data.categories}
      // One such card per page, so its gradient can carry a fixed id.
      gradientId="nw"
      chartHeightClass={chartHeightClass}
      showDots
      className={className}
      // A fragment: the card lays its header controls out in one wrapping row.
      controls={
        <>
          {controls}
          <WindowSelect period={period} onChange={onPeriodChange} />
        </>
      }
      note={
        <>
          {data.series.length < 2 && (
            <p className="mt-2 text-xs text-ink-faint">{t('dashboard.snapshotNote')}</p>
          )}
          {/* Only under a filter: on the whole wealth a transfer is internal. Across the
              edge of a filtered pot, with no dated movements, an arrival cannot be told
              from a gain, and the pill must not read as a return. */}
          {data.categories && !data.flowsKnown && (
            <p className="mt-2 text-xs text-ink-soft">{t('netWorth.flowsUnknown')}</p>
          )}
          <PriceFreshnessNote pricing={data.pricing} />
          <SeriesGapNote gap={data.seriesGap} />
          <SeriesAssumptionNote assumption={data.seriesAssumption} />
        </>
      }
    />
  );
}
