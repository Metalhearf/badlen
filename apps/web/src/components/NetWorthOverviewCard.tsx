import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Chip } from './ui';
import { windowLabelsShort } from '../lib/windows';
import { NetWorthChartCard } from './NetWorthChartCard';
import { PriceFreshnessNote, SeriesGapNote, type Pricing, type SeriesGap } from './PriceFreshness';
import { SeriesAssumptionNote, type SeriesAssumption } from './SeriesAssumptionNote';

/** What GET /dashboard answers. Read by every page that draws the wealth curve. */
export interface DashboardData {
  window: TimeWindow;
  category: string;
  netWorth: { gross: string; liabilities: string; net: string };
  // What that figure rests on: lines it could not value, and the age of the
  // oldest price behind it. The headline number says neither on its own.
  pricing: Pricing;
  // The payload also carries `allocation`, the same split by asset class that the
  // risk and dominant-class tiles read. The allocation card is not fed from it: it
  // needs three groupings, only one of which is by asset class, so it applies the
  // shared rule (`splitAllocation`) to `accounts` instead. Same rule, same denominator.
  accounts: {
    id: string;
    name: string;
    type: string;
    institution: string | null;
    assetClass: AssetClass;
    valueEur: string;
    gainPct: number | null;
  }[];
  // `incomplete` is what that point recorded about the day it was taken: false when
  // every line had a price, true when at least one did not and the figure is
  // understated for good. `seriesGap` counts them; this names which ones, which is
  // what the drawing needs to set them apart.
  series: { date: string; net: string; gross: string; incomplete: boolean }[];
  // What the drawn curve rests on: points taken while a source was down are
  // understated for good. Null when every drawn point was complete.
  seriesGap: SeriesGap | null;
  // What the drawn curve was never really made of: its rebuilt stretch values a
  // line with no dated lot at the quantity held today, so the pill below can read
  // years of price rise on shares bought last month as growth of the wealth.
  seriesAssumption: SeriesAssumption | null;
  // One change per curve: the pill has to describe the curve on screen.
  change: WindowChange | null;
  changeGross: WindowChange | null;
}

interface WindowChange {
  startValue: string;
  endValue: string;
  /** What the reader paid in over the window, already out of `abs` and `pct`. */
  contributions: string;
  abs: string;
  pct: number;
}

/**
 * The one query behind the wealth curve, so that two pages drawing the same curve
 * ask for it the same way and share one cache entry rather than each holding their
 * own copy of the key.
 */
export function useDashboardData(window: TimeWindow, category = 'all') {
  return useQuery({
    queryKey: ['dashboard', window, category],
    queryFn: () => api.get<DashboardData>(`/dashboard?window=${window}&category=${category}`),
    placeholderData: keepPreviousData,
  });
}

/**
 * Gross/net wealth over a window: the curve, the figure, the variation pill, the
 * notes that qualify all three, and the window chips that drive them.
 *
 * `NetWorthChartCard` one level down is the drawing; this is the whole block as a
 * reader meets it, wired to the answer above. It exists because a second page now
 * shows the same block: written twice, the day one of them learns to say something
 * about the figure it shows would be the day the two stop agreeing, and a reader
 * moving between them would have no way to tell which one to believe.
 *
 * `controls` is for what a page adds to the left of the chips (the dashboard's
 * category filter); the chips themselves are not negotiable, they are the block.
 */
export function NetWorthOverviewCard({
  data,
  window,
  onWindowChange,
  chartHeightClass,
  className,
  controls,
}: {
  data: DashboardData;
  window: TimeWindow;
  onWindowChange: (w: TimeWindow) => void;
  chartHeightClass: string;
  className?: string;
  controls?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const windowLabels = windowLabelsShort();
  const [mode, setMode] = useState<'net' | 'gross'>('net');

  const change = mode === 'gross' ? data.changeGross : data.change;
  const chartData = data.series.map((s) => ({
    date: s.date,
    value: Number(s[mode]),
    incomplete: s.incomplete,
  }));

  return (
    <NetWorthChartCard
      mode={mode}
      onModeChange={setMode}
      netWorthValue={data.netWorth[mode]}
      changeAbs={Number(change?.abs ?? 0)}
      changePct={change?.pct ?? 0}
      changeContributions={Number(change?.contributions ?? 0)}
      window={window}
      chartData={chartData}
      // One such card per page by construction, so the gradient it points at can
      // carry a fixed id: two on one page would share one definition.
      gradientId="nw"
      chartHeightClass={chartHeightClass}
      showDots
      className={className}
      controls={
        <div className="flex flex-wrap items-center gap-2">
          {controls}
          {/* Seven windows is the longest chip row in the app, and the only one that
              cannot simply take a 44px minimum on each: seven of them are 308px, and
              308px is the whole card at 390px, before this pill's own border, padding
              and six gaps. So below `lg` the row is given the card's full width and
              the padding is paid back to the chips, which then share it evenly and
              land on 44 square. The pill keeps its border and its shape; what goes is
              the 4px of inset that was never doing anything a thumb could use.

              Above `lg` it is the pill it always was: `w-auto`, `p-1`, `gap-1`, chips
              sized by their labels. */}
          <div className="flex gap-1 rounded-full border border-line bg-surface p-1 max-lg:w-full max-lg:gap-0 max-lg:p-0">
            {TIME_WINDOWS.map((w) => (
              <Chip
                key={w}
                active={w === window}
                onClick={() => onWindowChange(w)}
                // `flex-1` is `flex: 1 1 0%`, so the seven share the row evenly rather
                // than by label length: "24h" and "Tout" get the same 44px. The chip's
                // own `min-w-11` is the floor under that share, not a second opinion
                // about it, and it is what the two of them agree on here.
                className="max-lg:flex-1"
              >
                {windowLabels[w]}
              </Chip>
            ))}
          </div>
        </div>
      }
      note={
        <>
          {data.series.length < 2 && (
            <p className="mt-2 text-xs text-ink-faint">{t('dashboard.snapshotNote')}</p>
          )}
          <PriceFreshnessNote pricing={data.pricing} />
          <SeriesGapNote gap={data.seriesGap} />
          <SeriesAssumptionNote assumption={data.seriesAssumption} />
        </>
      }
    />
  );
}
