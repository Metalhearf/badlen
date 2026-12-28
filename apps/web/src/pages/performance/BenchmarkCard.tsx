import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { BENCHMARK_KEYS, BENCHMARKS, type BenchmarkKey } from '@badlen/shared';
import { Card, SectionTitle, Select } from '../../components/ui';
import { ChartFrame } from '../../components/ChartFrame';
import { LegendItem, Row, TooltipShell, oneDecimal } from '../../components/analytics/chartKit';
import { AXIS, GRID, timeTicks } from '../../lib/chart';
import { formatNumber, signClass } from '../../lib/format';
import { dateFormatter, dateLocale, formatDate, readDateFormat } from '../../lib/preferences';
import { perfPctSigned, type PerformanceBenchmark } from '../../lib/portfolioPerformance';
import { MONTH_AXIS } from './monthAxis';
import { BY_DATE, seriesData } from '../../lib/chartData';

/**
 * A `YYYY-MM` as the month a reader would say it, « août 2016 ».
 *
 * The base month of the comparison is a month and not a day, so it is not `formatDate`'s
 * to print: that one would date it to the 1st, which is not what the two curves are
 * rebased on. The date-format preference still decides between the spelled month and the
 * ISO shape a reader who asked for ISO everywhere expects.
 */
function monthName(monthKey: string): string {
  if (readDateFormat() === 'iso') return monthKey;
  return dateFormatter(dateLocale(), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${monthKey}-01T00:00:00Z`));
}

/**
 * Benchmark: the portfolio TWR index against the reference index the reader chose, both
 * rebased to 100 on the first month they share.
 *
 * The selector sits here and not in the settings, because this is the one screen where
 * the choice means anything and the answer to it is on the same card. What it changes is
 * the dashed curve and the figure beside it; the reader's own return is computed from
 * their lots and their month ends, so it reads the same under every index that reaches
 * back to the base month.
 *
 * The note under the chart is where the honest sentence lives: the series is a
 * euro-quoted tracker's price, the label is the index it replicates, and those are two
 * different numbers.
 */
export function BenchmarkCard({
  benchmark,
  formatTick,
  selected,
  onSelect,
}: {
  benchmark: PerformanceBenchmark;
  formatTick: (v: number) => string;
  selected: BenchmarkKey;
  onSelect: (key: BenchmarkKey) => void;
}) {
  const { t } = useTranslation('analytics');
  const gap = benchmark.portfolioReturnPct - benchmark.indexReturnPct;
  return (
    <Card className="animate-rise">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <SectionTitle
          title={t('evolution.benchmark.title')}
          info={t('evolution.benchmark.info', {
            label: benchmark.label,
            proxy: benchmark.proxy,
            ticker: benchmark.proxyTicker,
          })}
        />
        <Select
          value={selected}
          onChange={onSelect}
          options={BENCHMARK_KEYS.map((key) => ({ value: key, label: BENCHMARKS[key].label }))}
          ariaLabel={t('evolution.benchmark.pick')}
          align="right"
        />
      </div>
      <p className="mb-1 text-xs text-ink-faint">
        {t('evolution.benchmark.since', { month: monthName(benchmark.baseMonth) })}
      </p>
      <div className="mb-1 flex flex-wrap items-center gap-4 text-sm">
        <span className="text-ink-soft">
          {t('evolution.benchmark.you')}{' '}
          <span className={clsx('tnum font-medium', signClass(benchmark.portfolioReturnPct))}>
            {perfPctSigned(benchmark.portfolioReturnPct)}
          </span>
        </span>
        <span className="text-ink-soft">
          {benchmark.label}{' '}
          <span className={clsx('tnum font-medium', signClass(benchmark.indexReturnPct))}>
            {perfPctSigned(benchmark.indexReturnPct)}
          </span>
        </span>
      </div>
      <p className="mb-4 text-sm text-ink-soft">
        {t(gap >= 0 ? 'evolution.benchmark.gapAhead' : 'evolution.benchmark.gapBehind', {
          points: formatNumber(Math.abs(gap), { decimals: 0 }),
        })}
      </p>
      <ChartFrame
        className="h-64"
        name={t('evolution.benchmark.title')}
        data={seriesData(benchmark.series, BY_DATE, [
          {
            name: t('evolution.benchmark.yourPortfolio'),
            value: (p) => p.portfolio,
            format: oneDecimal,
            relative: true,
          },
          { name: benchmark.label, value: (p) => p.index, format: oneDecimal, relative: true },
        ])}
      >
        <LineChart data={benchmark.series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...GRID} />
          <XAxis {...MONTH_AXIS} ticks={timeTicks(benchmark.series)} tickFormatter={formatTick} />
          <YAxis width={44} {...AXIS} tickFormatter={(v: number) => String(Math.round(v))} />
          <Tooltip
            isAnimationActive={false}
            content={<BenchmarkTooltip indexLabel={benchmark.label} />}
          />
          <Line
            type="monotone"
            dataKey="portfolio"
            stroke="var(--brand)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="index"
            stroke="var(--ink-faint)"
            strokeWidth={2}
            strokeDasharray="4 3"
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartFrame>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        <LegendItem color="var(--brand)" label={t('evolution.benchmark.yourPortfolio')} />
        {/* The drawn line, named by what is drawn: the index it follows and the symbol
            of the fund the closes come from. */}
        <LegendItem
          color="var(--ink-faint)"
          label={`${benchmark.label} (${benchmark.proxyTicker})`}
        />
      </ul>
      <p className="mt-3 text-xs text-ink-faint">
        {t('evolution.benchmark.note', {
          month: monthName(benchmark.baseMonth),
          label: benchmark.label,
          proxy: benchmark.proxy,
          ticker: benchmark.proxyTicker,
        })}
      </p>
    </Card>
  );
}

function BenchmarkTooltip({
  active,
  payload,
  label,
  indexLabel,
}: {
  active?: boolean;
  payload?: Array<{ payload: { index: number; portfolio: number } }>;
  label?: string;
  indexLabel?: string;
}) {
  const { t } = useTranslation('analytics');
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <TooltipShell title={formatDate(Number(label))}>
      <Row
        color="var(--brand)"
        label={t('evolution.benchmark.yourPortfolio')}
        value={oneDecimal(p.portfolio)}
      />
      <Row
        color="var(--ink-faint)"
        label={indexLabel ?? t('evolution.benchmark.index')}
        value={oneDecimal(p.index)}
      />
    </TooltipShell>
  );
}
