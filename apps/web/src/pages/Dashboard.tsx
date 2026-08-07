import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Button, Card, Chip, Loading, Select } from '../components/ui';
import { readDefaultWindow } from '../lib/prefs';
import { windowLabelsShort } from '../lib/windows';
import { categoryLabel } from '../lib/assetClasses';
import { AllocationCard } from '../components/AllocationCard';
import { ExpensesDonutCard } from '../components/ExpensesDonutCard';
import { NetWorthChartCard } from '../components/NetWorthChartCard';
import { InsightsGrid } from '../components/InsightsGrid';
import { OnboardingCard } from '../components/progress/OnboardingCard';
import {
  PriceFreshnessNote,
  SeriesGapNote,
  type Pricing,
  type SeriesGap,
} from '../components/PriceFreshness';
import { SeriesAssumptionNote, type SeriesAssumption } from '../components/SeriesAssumptionNote';

// Order of the category filter dropdown. Values are the API's account categories
// (ACCOUNT_CATEGORY in @badlen/shared), so they keep its spelling.
const CATEGORIES = [
  'all',
  'investissement',
  'courant',
  'livret',
  'crypto',
  'crowdlending',
  'autre',
];

interface DashboardData {
  window: TimeWindow;
  category: string;
  netWorth: { gross: string; liabilities: string; net: string };
  // What that figure rests on: lines it could not value, and the age of the
  // oldest price behind it. The headline number says neither on its own.
  pricing: Pricing;
  // The payload also carries `allocation`, the same split by asset class that the
  // risk and dominant-class tiles read. The card is not fed from it: it needs three
  // groupings, only one of which is by asset class, so it applies the shared rule
  // (`splitAllocation`) to `accounts` instead. Same rule, same denominator.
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

export function Dashboard() {
  const { t } = useTranslation('wealth');
  const windowLabels = windowLabelsShort();
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);
  const [category, setCategory] = useState('all');
  const [mode, setMode] = useState<'net' | 'gross'>('net');

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', window, category],
    queryFn: () => api.get<DashboardData>(`/dashboard?window=${window}&category=${category}`),
    placeholderData: keepPreviousData,
  });

  if (isLoading || !data) return <Loading label={t('loading')} />;

  if (data.accounts.length === 0 && category === 'all') {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="font-display text-3xl tracking-tight">{t('dashboard.title')}</h1>
        <OnboardingCard />
        <Card className="animate-rise">
          <div className="flex flex-col items-start gap-3 py-8">
            <p className="text-ink-soft">{t('dashboard.empty')}</p>
            <Link to="/comptes">
              <Button>{t('dashboard.addAccount')}</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const change = mode === 'gross' ? data.changeGross : data.change;
  const changePct = change?.pct ?? 0;
  const changeAbs = Number(change?.abs ?? 0);
  const changeContributions = Number(change?.contributions ?? 0);
  const chartData = data.series.map((s) => ({
    date: s.date,
    value: Number(s[mode]),
    incomplete: s.incomplete,
  }));

  return (
    <div className="flex flex-col gap-6">
      {/* The page's heading, announced but not drawn. Unlike every other page this one
          shows no title of its own — the design leads with the net-worth figure — so
          the only h1 lived in the empty-state branch above and the populated dashboard
          had no heading at all. The key is the one that branch already displays, so
          nothing new is worded and nothing on screen moves. */}
      <h1 className="sr-only">{t('dashboard.title')}</h1>
      {/* First-run guide, gone on its own once the first tier is complete */}
      <OnboardingCard />

      {/* Top row: net-worth chart (70%) beside allocation (30%), equal height */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-10">
        {/* Net-worth card: gross/net + category + window all live here */}
        <NetWorthChartCard
          mode={mode}
          onModeChange={setMode}
          netWorthValue={data.netWorth[mode]}
          changeAbs={changeAbs}
          changePct={changePct}
          changeContributions={changeContributions}
          window={window}
          chartData={chartData}
          gradientId="nw"
          chartHeightClass="h-72"
          showDots
          className="h-full lg:col-span-7"
          controls={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={category}
                onChange={setCategory}
                options={CATEGORIES.map((c) => ({
                  value: c,
                  label: c === 'all' ? t('dashboard.allCategories') : categoryLabel(c),
                }))}
              />
              <div className="flex gap-1 rounded-full border border-line bg-surface p-1">
                {TIME_WINDOWS.map((w) => (
                  <Chip key={w} active={w === window} onClick={() => setWindow(w)}>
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

        {/* Allocation by asset / type / class (shared component) */}
        <AllocationCard
          accounts={data.accounts}
          netWorth={data.netWorth}
          className="h-full lg:col-span-3"
        />
      </div>

      {/* Where the money went, over the same window the row above is set to.
          A row of its own rather than a third card beside the allocation: the two
          rings answer different questions on different denominators, one a stock of
          what is owned today and the other a flow over a period, and side by side
          they read as two halves of one split. The window selector on the net-worth
          card drives both, which is why this sits directly under it. */}
      <ExpensesDonutCard window={window} />

      {/* Investor profile + headline figures (one personalizable grid) */}
      <InsightsGrid title={t('dashboard.insightsTitle')} />
    </div>
  );
}
