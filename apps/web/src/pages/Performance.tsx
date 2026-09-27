import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Link } from 'react-router';
import { DEFAULT_BENCHMARK, benchmarkOf } from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { Button, EmptyState } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { GhostPage } from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/performance.json';
import { usePreference } from '../lib/preferences';
import type { PerformanceData } from '../lib/portfolioPerformance';
import { useUiLocale } from '../lib/useUiLocale';
import { useMonthTick } from '../components/analytics/chartKit';
import { AnnualTableCard } from './performance/AnnualTableCard';
import { BenchmarkCard } from './performance/BenchmarkCard';
import { ContributionsVsGainsCard } from './performance/ContributionsVsGainsCard';
import { DrawdownCard } from './performance/DrawdownCard';
import { PerformanceInvestmentsCard } from './performance/InvestmentsCard';
import { MonthlyHeatmapCard } from './performance/MonthlyHeatmapCard';

/**
 * Whether this page has literally nothing to draw. Every card below rests on a month-end
 * series, and on a book that owns nothing there is none: three empty frames and a metric
 * grid of dashes is not an answer to "what is this page", so one card answers it instead.
 */
function hasNothingToShow(perf: PerformanceData): boolean {
  return (
    perf.annual.length === 0 &&
    perf.monthly.length === 0 &&
    perf.monthlyNet.length === 0 &&
    perf.drawdownPerf.series.length === 0 &&
    !perf.summary.investedValue
  );
}

export function Performance() {
  const { t } = useTranslation('analytics');
  // The invested-portfolio caveat note is localized server side.
  const lang = useUiLocale();
  // The reference index this reader chose, kept with their other preferences. Normalized
  // through the shared catalogue rather than trusted: the value is cached in this browser,
  // and a key from another build would be sent to an API that refuses it.
  const [storedBenchmark, chooseBenchmark] = usePreference('benchmark', DEFAULT_BENCHMARK);
  const benchmarkKey = benchmarkOf(storedBenchmark).key;
  const {
    data: perf,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    // `lang` stays the first parameter: errors.test.ts finds the calls that carry it by
    // matching `?lang=` right after the path. The index rides beside it so a reader who
    // changes it is answered the matching curve without waiting on the preference write.
    queryKey: qk.analytics('performance', lang, benchmarkKey),
    queryFn: () =>
      api.get<PerformanceData>(`/analytics/performance?lang=${lang}&benchmark=${benchmarkKey}`),
    // Without it the whole page drops to its skeleton on every index the reader picks,
    // when the only thing that moves is one curve inside one card.
    placeholderData: keepPreviousData,
  });

  const formatTick = useMonthTick();

  // The page itself, rendered against sample answers with its ink taken away, rather
  // than a spinning ring alone on an empty screen for the 2,4 s this wait lasts under
  // Slow 3G, the longest of the app. It renders *this* component, which is the point: a
  // skeleton that cannot drift from the page it stands for. It stands in for the whole
  // page, heading included, so it cannot sit inside the layout the way the ring did.
  // Nothing is drawn for the first 200 ms.
  if (!perf && !isError)
    return (
      <GhostPage fixture={ghostFixture} label={t('loading')}>
        <Performance />
      </GhostPage>
    );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('performance.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('performance.subtitle')}</p>
      </div>

      {/* No answer left here means the request failed: the branch above took the wait. */}
      {!perf ? (
        <LoadError onRetry={() => void refetch()} retrying={isFetching} />
      ) : hasNothingToShow(perf) ? (
        <EmptyState
          title={t('performance.empty.title')}
          help={t('performance.empty.help')}
          action={
            <Link to="/ajouter">
              <Button>{t('performance.empty.cta')}</Button>
            </Link>
          }
          footnote={t('performance.empty.footnote')}
        />
      ) : (
        <>
          <PerformanceInvestmentsCard perf={perf} />
          {/* Return and risk on one row, and second on the page rather than third and
              fourth: whether the portfolio beat the index is the question a reader of
              this page came with, and how far it fell is what that answer cost. Two
              columns wide, one column narrow; the grid collapses to nothing when the
              benchmark is missing, so the drawdown then keeps the full width. */}
          <div className={clsx('grid gap-6', perf.benchmark && 'grid-cols-2 max-lg:grid-cols-1')}>
            {perf.benchmark && (
              <BenchmarkCard
                benchmark={perf.benchmark}
                formatTick={formatTick}
                selected={benchmarkKey}
                onSelect={chooseBenchmark}
              />
            )}
            <DrawdownCard drawdown={perf.drawdownPerf} formatTick={formatTick} />
          </div>
          <ContributionsVsGainsCard annual={perf.annual} />
          <MonthlyHeatmapCard
            monthly={perf.monthly}
            monthlyNet={perf.monthlyNet}
            assumption={perf.seriesAssumption}
          />
          <AnnualTableCard annual={perf.annual} note={perf.note} />
        </>
      )}
    </div>
  );
}
