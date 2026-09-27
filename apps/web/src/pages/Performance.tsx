import { useState, type CSSProperties } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceDot,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router';
import {
  BENCHMARK_KEYS,
  BENCHMARKS,
  DEFAULT_BENCHMARK,
  benchmarkOf,
  type BenchmarkKey,
} from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { AXIS, BAR_CURSOR, eurAxis, GRID, IN_FRONT } from '../lib/chart';
import { Button, Card, Chip, EmptyState, SectionTitle, Select, StatTile } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { GhostPage } from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/performance.json';
import { InfoDot } from '../components/HoverCard';
import { formatEur, formatNumber, formatPct, signClass } from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { dateLocale, formatDate, readDateFormat, usePreference } from '../lib/preferences';
import {
  perfNum2,
  perfPct,
  perfPctSigned,
  type PerformanceAnnual,
  type PerformanceBenchmark,
  type PerformanceData,
  type PerformanceMonthly,
} from '../lib/portfolioPerformance';
import { SeriesGapNote } from '../components/PriceFreshness';
import { SeriesAssumptionNote } from '../components/SeriesAssumptionNote';
import type { SeriesAssumption } from '../lib/provenance';
import { LotCoverageNote } from '../components/LotCoverageNote';
import { RecordCard, RecordFact, RecordList } from '../components/recordList';
import { useNarrowerThan } from '../lib/useNarrowerThan';
import { useUiLocale } from '../lib/useUiLocale';
import {
  LegendItem,
  Row,
  TooltipShell,
  monthTint,
  oneDecimal,
  tintCell,
  useMonthTick,
} from '../components/analytics/chartKit';
import { ChartFrame } from '../components/ChartFrame';

interface DrawdownPoint {
  date: string;
  // Null on a point with no positive running peak to be below: a share of nothing is
  // not zero, and the gap in the area is the honest drawing of it.
  dd: number | null;
}

/**
 * The widths under which the two tables of this page stop being tables, measured on the box
 * the table sits in and never on the window, for the reason the hook's own comment gives.
 *
 * The monthly one is the width fourteen columns of compact euros actually take: a minimum
 * that lies is a minimum nothing can be decided from, and a table declaring less overflows
 * its own card. A window of 1280px is a little short of it, so at that width it is the
 * list that is drawn.
 */
const MONTHLY_MIN_WIDTH = 60 * 16;
const ANNUAL_MIN_WIDTH = 42 * 16;

/**
 * The month x-axis of the two charts that share a row, so the pair reads as one figure.
 *
 * The gap is wider than a full-width chart can afford, because half a row is little plot
 * for years of month-end points and a tick is not always the short locale format: the
 * date-format preference can set it half again as wide. Recharts measures the rendered
 * label before it thins, so one number covers both formats.
 */
const MONTH_AXIS = { dataKey: 'date', ...AXIS, minTickGap: 44 } as const;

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

/**
 * The current year's net-worth change and its two drivers, on one line.
 *
 * One line and not a card of its own: the split it states is the last row of « Apports
 * vs gains par année » below, and its four euro figures are the last row of the annual
 * table. On the demonstration account those are 205 653,84 €, 218 669,67 €, +12 381,21 €
 * and +634,62 €, and the table prints the same four in its 2026 row. Only the variation,
 * the sum of the two drivers, is written nowhere else, which is what this line is for.
 *
 * It sits under the invested-portfolio grid and not inside it: the scope is the whole net
 * worth, not the invested lines, so it names that scope and stands behind its own rule.
 */
function NetWorthBridge({ annual }: { annual: PerformanceAnnual[] }) {
  const { t } = useTranslation('analytics');
  const y = annual.at(-1);
  if (!y) return null;
  // Without the dated lots there is no split: every euro of the rise would be booked as a
  // market gain and the contributions would read zero. The notes above say why.
  if (y.gainEur === null || y.apports === null) return null;
  const gainEur = y.gainEur;
  const variation = y.end - y.start;
  const sign = (n: number) => `${n >= 0 ? '+' : '-'}${formatEur(Math.abs(n))}`;
  const figure = (label: string, value: number, color?: string) => (
    <span className="flex items-center gap-2">
      {color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />}
      <span className="text-ink-soft">{label}</span>
      <span className={clsx('tnum font-medium', signClass(value))}>
        <Money>{sign(value)}</Money>
      </span>
    </span>
  );
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-4 text-sm">
      <span className="text-xs uppercase tracking-wider text-ink-faint">
        {t('bridge.scope', { year: y.year })}
      </span>
      {figure(t('bridge.variation'), variation)}
      {/* The same two labels and the same two colours as the legend of the yearly chart
          further down, because these are that chart's last bar read out. */}
      {figure(t('evolution.contrib.netContributions'), y.apports, 'var(--c-other)')}
      {figure(
        t('evolution.contrib.gains'),
        gainEur,
        gainEur >= 0 ? 'var(--positive)' : 'var(--negative)',
      )}
    </div>
  );
}

/**
 * Performance metrics for the invested portfolio (stocks and funds), not the
 * global net worth. Compact tile grid, null values shown as a dash.
 */
function PerformanceInvestmentsCard({ perf }: { perf: PerformanceData | undefined }) {
  const { t } = useTranslation('wealth');

  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg tracking-tight">{t('perf.title')}</h2>
        <span className="text-xs uppercase tracking-wider text-ink-faint">
          {t('perf.subtitle')}
        </span>
      </div>

      {!perf ? (
        <p className="py-6 text-sm text-ink-faint">{t('perf.loading')}</p>
      ) : (
        <InvestmentsFigures perf={perf} />
      )}
    </Card>
  );
}

/**
 * The tiles and the notes of the card above, once there is an answer to draw them from.
 *
 * A component of its own and not a branch of that card, so the summary is read from an
 * answer the type carries rather than asserted on every tile.
 */
function InvestmentsFigures({ perf }: { perf: PerformanceData }) {
  const { t } = useTranslation('wealth');
  const s = perf.summary;
  const gainClass = s.unrealizedGain != null ? signClass(s.unrealizedGain) : 'text-ink';

  return (
    <>
      <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
        <StatTile
          label={t('perf.invested.label')}
          money={s.contributionsNet != null}
          value={s.contributionsNet != null ? formatEur(s.contributionsNet) : '—'}
          // Where this euro figure came from, on the figure itself, because the four
          // tiles below it are dashes on this path: the amounts typed on the lines
          // answer what went in, and nothing answers when. The note under the grid
          // carries the other half of the sentence.
          sub={s.contributionsSource === 'costBasis' ? t('perf.invested.fromCostBasis') : undefined}
          subClass="text-ink-faint"
          info={t('perf.invested.info')}
        />
        <StatTile
          label={t('perf.investedValue.label')}
          value={formatEur(s.investedValue ?? 0)}
          info={t('perf.investedValue.info')}
        />
        <StatTile
          label={t('perf.unrealizedGain.label')}
          money={s.unrealizedGain != null}
          value={s.unrealizedGain != null ? formatEur(s.unrealizedGain) : '—'}
          valueClass={gainClass}
          sub={s.unrealizedGainPct != null ? formatPct(s.unrealizedGainPct) : undefined}
          info={t('perf.unrealizedGain.info')}
        />
        <StatTile
          label={t('perf.tri.label')}
          value={perfPctSigned(s.tri)}
          valueClass={s.tri != null ? signClass(s.tri) : 'text-ink'}
          info={t('perf.tri.info')}
        />
        <StatTile
          label={t('perf.ttwr.label')}
          value={perfPctSigned(s.ttwr)}
          valueClass={s.ttwr != null ? signClass(s.ttwr) : 'text-ink'}
          info={t('perf.ttwr.info')}
        />
        <StatTile
          label={t('perf.volatility.label')}
          value={perfPct(s.volatility)}
          info={t('perf.volatility.info')}
        />
        <StatTile
          label={t('perf.sharpe.label')}
          value={perfNum2(s.sharpe)}
          info={t('perf.sharpe.info', {
            rate: formatNumber(s.riskFreePct, { maxDecimals: 2 }),
          })}
        />
      </div>
      {perf.note && <p className="mt-4 text-xs text-ink-faint">{perf.note}</p>}
      {/* The returns, the volatility and the Sharpe on this card are all
              chained from the month-end points, so the caveat belongs beside them
              and not under one chart further down. */}
      <SeriesGapNote gap={perf.seriesGap} />
      {/* What the figures above cover, in up to two sentences. Which lines first: a
              line nothing quotes weighs zero in the invested value, so its cost is left
              out with it and the tiles describe the quoted lines only -- said here and
              not by SeriesGapNote, which is about the freshness of the curve's points and
              not about the sign of a plus-value. Then what the dated lots do and do not
              cover: a book with none states its money-in off the amounts typed on its
              lines and leaves the returns blank, a book half covered by lots states
              neither. */}
      <LotCoverageNote
        coverage={perf.lotCoverage}
        contributionsSource={perf.summary.contributionsSource}
      />
      {/* Last, under the rule: the headline figures of the whole net worth, which the
              waterfall card used to carry on its own. Below the invested notes rather than
              between them and their grid, so nothing separates a caveat from what it
              qualifies. */}
      <NetWorthBridge annual={perf.annual} />
    </>
  );
}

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
  return new Intl.DateTimeFormat(dateLocale(), { month: 'long', year: 'numeric' }).format(
    new Date(`${monthKey}-01T00:00:00Z`),
  );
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
function BenchmarkCard({
  benchmark,
  formatTick,
  selected,
  onSelect,
}: {
  benchmark: PerformanceBenchmark;
  formatTick: (v: string) => string;
  selected: BenchmarkKey;
  onSelect: (key: BenchmarkKey) => void;
}) {
  const { t } = useTranslation('analytics');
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
      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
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
      <ChartFrame className="h-64" name={t('evolution.benchmark.title')}>
        <LineChart data={benchmark.series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...GRID} />
          <XAxis {...MONTH_AXIS} tickFormatter={formatTick} />
          <YAxis width={44} {...AXIS} tickFormatter={(v: number) => String(Math.round(v))} />
          <Tooltip content={<BenchmarkTooltip indexLabel={benchmark.label} />} />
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
    <TooltipShell title={formatDate(String(label))}>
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

/**
 * A drawdown figure, or a dash where there is none. Null is not zero here: a book whose
 * running peak has never been positive has no fall to express as a share of it, and a
 * 0,0 % would read as sitting on its high.
 */
function ddPct(value: number | null): string {
  return value === null ? '—' : `${oneDecimal(value)}\u00a0%`;
}

/* Drawdown: red area below the peak. */
function DrawdownCard({
  drawdown,
  formatTick,
}: {
  drawdown: { current: number | null; max: number | null; series: DrawdownPoint[] };
  formatTick: (v: string) => string;
}) {
  const { t } = useTranslation('analytics');
  // Deepest point of the drawdown series, marked on the chart. Only the points that
  // carry a ratio: a book still under its first peak has none, and the dot would be
  // planted on a month with nothing to say.
  const measured = drawdown.series.filter(
    (p): p is DrawdownPoint & { dd: number } => p.dd !== null,
  );
  const trough = measured.length ? measured.reduce((a, b) => (b.dd < a.dd ? b : a)) : null;
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SectionTitle title={t('evolution.drawdown.title')} info={t('evolution.drawdown.info')} />
        <div className="flex items-center gap-4 text-sm">
          <span className="text-ink-soft">
            {t('evolution.drawdown.current')}{' '}
            <span className="tnum font-medium text-negative">{ddPct(drawdown.current)}</span>
          </span>
          <span className="text-ink-soft">
            {t('evolution.drawdown.max')}{' '}
            <span className="tnum font-medium text-negative">{ddPct(drawdown.max)}</span>
          </span>
        </div>
      </div>
      <ChartFrame className="h-64" name={t('evolution.drawdown.title')}>
        <AreaChart data={drawdown.series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            <linearGradient id="ev-dd" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--negative)" stopOpacity={0.05} />
              <stop offset="100%" stopColor="var(--negative)" stopOpacity={0.32} />
            </linearGradient>
          </defs>
          <CartesianGrid {...GRID} />
          <XAxis {...MONTH_AXIS} tickFormatter={formatTick} />
          <YAxis
            width={44}
            domain={['dataMin', 0]}
            {...AXIS}
            // Non-breaking, like the two figures in the header above: recharts hands the
            // axis width to the label as a wrap width, and 44 px is narrow enough that a
            // plain space broke "-28 %" over two lines.
            tickFormatter={(v: number) => `${Math.round(v)}\u00a0%`}
          />
          <Tooltip content={<DrawdownTooltip />} />
          <Area
            type="monotone"
            dataKey="dd"
            stroke="var(--negative)"
            strokeWidth={2}
            fill="url(#ev-dd)"
            isAnimationActive={false}
          />
          {trough && (
            <ReferenceDot
              x={trough.date}
              y={trough.dd}
              r={4}
              fill="var(--negative)"
              stroke="var(--surface)"
              strokeWidth={2}
              {...IN_FRONT}
              // Above the dot, not below it: the trough is the lowest point of the series
              // and the domain starts there, so the dot sits on the floor of the plot and
              // a label under it landed in the band the x-axis writes into, swallowing a
              // tick whole. Above the dot it sits on the deep end of the area gradient
              // instead, where a terracotta figure on a terracotta wash drops under
              // 4.5:1, which is why it is drawn in ink.
              label={{
                value: `${oneDecimal(trough.dd)}\u00a0%`,
                position: 'top',
                // And nudged clear of the spike itself: the trough of a drawdown is the
                // point of a V, so anything centred over the dot gets a stroke through it.
                dx: 26,
                fill: 'var(--ink)',
                fontSize: 11,
              }}
            />
          )}
        </AreaChart>
      </ChartFrame>
      <p className="mt-3 text-xs text-ink-faint">{t('evolution.drawdown.note')}</p>
    </Card>
  );
}

function DrawdownTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: DrawdownPoint }>;
  label?: string;
}) {
  const { t } = useTranslation('analytics');
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <TooltipShell title={formatDate(String(label))}>
      <Row color="var(--negative)" label={t('evolution.drawdown.label')} value={ddPct(p.dd)} />
    </TooltipShell>
  );
}

/* Contributions vs gains per year: stacked bars. */
function ContributionsVsGainsCard({ annual }: { annual: PerformanceAnnual[] }) {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  // Years whose split is unknown are left out rather than drawn as a bar at zero,
  // which would read as a year with no contribution and no market move.
  const rows = annual.flatMap((a) =>
    a.apports === null || a.gainEur === null
      ? []
      : [{ year: a.year, apports: a.apports, gainEur: a.gainEur }],
  );
  if (rows.length === 0) return null;
  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('evolution.contrib.title')}</h2>
      <ChartFrame className="h-72" name={t('evolution.contrib.title')}>
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="year" {...AXIS} />
          <YAxis {...eurAxis(pf)} />
          <Tooltip content={<ContribGainTooltip />} cursor={BAR_CURSOR} />
          <Bar dataKey="apports" stackId="cg" fill="var(--c-other)" isAnimationActive={false} />
          <Bar dataKey="gainEur" stackId="cg" radius={[2, 2, 0, 0]} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.year} fill={r.gainEur >= 0 ? 'var(--positive)' : 'var(--negative)'} />
            ))}
          </Bar>
        </BarChart>
      </ChartFrame>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        <LegendItem color="var(--c-other)" label={t('evolution.contrib.netContributions')} />
        <LegendItem color="var(--brand)" label={t('evolution.contrib.gains')} />
      </ul>
    </Card>
  );
}

function ContribGainTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: { apports: number; gainEur: number } }>;
  label?: string | number;
}) {
  const { t } = useTranslation('analytics');
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <TooltipShell title={String(label)}>
      <Row
        color="var(--c-other)"
        label={t('evolution.contrib.netContributions')}
        value={formatEur(p.apports)}
      />
      <Row
        color={p.gainEur >= 0 ? 'var(--positive)' : 'var(--negative)'}
        label={t('evolution.contrib.gains')}
        value={formatEur(p.gainEur)}
      />
    </TooltipShell>
  );
}

/* Monthly performance: heatmap table (years x months). */
// Diverging tint for euro values, scaled to the dataset's biggest monthly move.
function tintEuro(v: number | null, maxAbs: number): CSSProperties {
  return tintCell(v == null ? null : Math.min(Math.abs(v) / maxAbs, 1), v != null && v >= 0);
}

/**
 * The twelve month names of the grid, read from the locale bundle.
 *
 * Twelve or nothing: a bundle answering a shorter list would head the table with fewer
 * columns than the rows carry cells, so the runtime's own short names take over rather
 * than leaving the calendar without its axis.
 */
function monthLabels(value: unknown): string[] {
  const list: unknown[] = Array.isArray(value) ? value : [];
  if (list.length === 12) return list.map((m) => String(m));
  const fmt = new Intl.DateTimeFormat(dateLocale(), { month: 'short' });
  return Array.from({ length: 12 }, (_, i) => fmt.format(new Date(Date.UTC(2000, i, 1))));
}

function MonthlyHeatmapCard({
  monthly,
  monthlyNet,
  assumption,
}: {
  monthly: PerformanceMonthly[];
  monthlyNet: PerformanceMonthly[];
  // Only the euro mode below is concerned: the percentage mode shows the chained
  // returns, which are withheld altogether unless every invested line carries lots.
  assumption: SeriesAssumption | null;
}) {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  const [mode, setMode] = useState<'invested' | 'net'>('net');
  const months = monthLabels(t('evolution.monthly.months', { returnObjects: true }));
  const rows = mode === 'net' ? monthlyNet : monthly;
  // Net mode shows euros (tint scaled to the biggest monthly move); invested
  // mode shows percentages (tint capped in monthTint).
  const maxAbs =
    mode === 'net'
      ? Math.max(
          ...rows.flatMap((r) => r.values.filter((v): v is number => v != null).map(Math.abs)),
          1,
        )
      : 1;
  const tint = (v: number | null) => (mode === 'net' ? tintEuro(v, maxAbs) : monthTint(v));
  const fmt = (v: number | null) =>
    v == null
      ? ''
      : mode === 'net'
        ? pf.hidden
          ? '•••'
          : formatEur(v, { compact: true })
        : `${oneDecimal(v)} %`;
  // Which of the two shapes there is room for. Measured on the box the grid lives in and
  // not on the card around it: this card carries `p-5`, so its content has 40px less than
  // it does, and comparing the outer figure left the table 18px over its scroller at
  // 1280px — a hidden column, arrived at by measuring the wrong box.
  const { ref: gridRef, narrow } = useNarrowerThan(MONTHLY_MIN_WIDTH);
  return (
    <Card className="animate-rise overflow-hidden">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SectionTitle title={t('evolution.monthly.title')} info={t('evolution.monthly.info')} />
        {/* The two chips were "Patrimoine" and "Investi": two nouns side by side in one
            selector, which reads as the same data in two units. They are not. They swap
            the scope (the whole net worth against the invested portfolio alone), the
            unit, and the method, which is why the same reader who wrote this page asked
            why one grid goes back to 2010 and the other does not. Each chip now names
            its scope and carries its unit, and the group says what is being chosen, so
            the answer is on the control rather than only in the note underneath. */}
        <div
          className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5"
          role="group"
          aria-label={t('evolution.monthly.modeLabel')}
        >
          <Chip active={mode === 'net'} onClick={() => setMode('net')}>
            {t('evolution.monthly.modeNet')}
          </Chip>
          <Chip active={mode === 'invested'} onClick={() => setMode('invested')}>
            {t('evolution.monthly.modeInvested')}
          </Chip>
        </div>
      </div>
      <div ref={gridRef}>
        {narrow ? (
          /* Twelve columns of euros do not fit a phone, and the card they sat in scrolled
           sideways with nothing saying so: at 390px 638px of this grid were off screen
           and thirteen figures were severed mid-character. So the grid turns: one record
           per year, its total on the first line beside the year, and the twelve months
           underneath in three columns, each still carrying the tint that is what makes
           this a calendar rather than a list of numbers. No month is dropped and no
           figure is abbreviated further; only the reading direction changes. */
          <RecordList label={t('evolution.monthly.title')}>
            {rows.map((row) => (
              <RecordCard
                key={row.year}
                title={<span className="text-sm font-medium">{row.year}</span>}
                amount={
                  <span
                    className="inline-block rounded-[var(--radius-sm)] px-2 py-0.5"
                    style={tint(row.annual)}
                  >
                    <RecordFact
                      label={t('evolution.monthly.annualTotal')}
                      className="text-sm font-medium tnum text-ink"
                    >
                      {fmt(row.annual)}
                    </RecordFact>
                  </span>
                }
              >
                <div className="mt-2 grid grid-cols-3 gap-1 text-xs">
                  {row.values.map((v, i) => (
                    <div
                      key={`${row.year}-${i}`}
                      className="rounded-[var(--radius-sm)] px-2 py-1.5"
                      style={tint(v)}
                    >
                      {/* The month is drawn, not hidden behind a label: it is the axis of
                        the grid, and a column of figures whose months are only audible
                        is a column nobody can read. It is `--ink` and not `--ink-faint`
                        because this is the one label in the app sitting on a tinted
                        ground: `--ink-faint` is already at exactly 4.5:1 on `--surface-2`,
                        so it has no room left for a tint of any strength, and it read
                        1.31:1 here on the twenty-four palettes. The month stays the
                        quieter of the two lines by weight instead of by ink. */}
                      <span className="block font-normal text-ink">{months[i]}</span>
                      <span className="block tnum font-medium text-ink">{fmt(v)}</span>
                    </div>
                  ))}
                </div>
              </RecordCard>
            ))}
          </RecordList>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[60rem] border-separate border-spacing-1 text-center text-xs tnum">
              <thead>
                <tr className="text-ink-faint">
                  <th className="px-2 py-1 text-left font-medium uppercase tracking-wider">
                    {t('evolution.monthly.year')}
                  </th>
                  {months.map((m) => (
                    <th key={m} className="px-1 py-1 font-medium">
                      {m}
                    </th>
                  ))}
                  <th className="px-2 py-1 font-medium uppercase tracking-wider">
                    {t('evolution.monthly.year')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.year}>
                    <td className="px-2 py-1 text-left font-medium text-ink-soft">{row.year}</td>
                    {row.values.map((v, i) => (
                      <td
                        key={`${row.year}-${i}`}
                        className="rounded-[var(--radius-sm)] px-1 py-1.5 text-ink"
                        style={tint(v)}
                      >
                        {fmt(v)}
                      </td>
                    ))}
                    <td
                      className="rounded-[var(--radius-sm)] px-2 py-1.5 font-medium text-ink"
                      style={tint(row.annual)}
                    >
                      {fmt(row.annual)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs text-ink-faint">
        <span>{t('evolution.monthly.scaleNeg')}</span>
        <span
          className="h-2.5 w-24 rounded-full"
          style={{
            background:
              'linear-gradient(90deg, var(--negative), var(--surface-2), var(--positive))',
          }}
        />
        <span>{t('evolution.monthly.scalePos')}</span>
        <span className="ml-3">
          {mode === 'net' ? t('evolution.monthly.noteNet') : t('evolution.monthly.note')}
        </span>
      </div>
      {/* The euro mode is the one drawn over the whole stored history, rebuilt part
          included; the percentage mode shows the chained returns, which are already
          withheld when the dated lots do not cover the invested lines. */}
      {mode === 'net' && <SeriesAssumptionNote assumption={assumption} />}
    </Card>
  );
}

/* Annual summary: invested portfolio table. */
function AnnualTableCard({ annual, note }: { annual: PerformanceAnnual[]; note: string }) {
  const { t } = useTranslation('analytics');
  const currentYear = new Date().getFullYear();
  const { ref: cardRef, narrow } = useNarrowerThan(ANNUAL_MIN_WIDTH);
  return (
    <Card className="animate-rise overflow-hidden !p-0" ref={cardRef}>
      <div className="border-b border-line px-5 py-4">
        <SectionTitle
          title={t('evolution.annual.title')}
          /* The perimeter sentence the API hands over is already printed under the tiles
             at the top of this page; here it is the same words a second time, so it
             joins the method behind the mark instead. */
          info={[t('evolution.annual.info'), note].filter(Boolean).join('\n\n')}
        />
      </div>
      {narrow ? (
        /* Five columns of euros in 342px put the last two off the card. As a record the
           year and the closing value share the first line, and the three columns that
           followed drop underneath in the order they had.
           Their names are drawn rather than hidden behind a screen-reader label, which is
           where this list departs from the accounts and positions ones: "Début" and "Gain
           marché" are not read off the figure the way a price or a quantity is, and two
           signed euro amounts side by side with no name on them say nothing at all. The
           two marks that explain what the columns mean come along for the same reason. */
        <RecordList label={t('evolution.annual.title')}>
          {annual.map((a) => (
            <RecordCard
              key={a.year}
              title={
                <span className="text-sm font-medium">
                  {a.year}
                  {a.year === currentYear && <span className="text-ink-faint">&nbsp;*</span>}
                </span>
              }
              amount={
                <RecordFact
                  label={t('evolution.annual.col.end')}
                  className="tnum text-sm font-medium"
                >
                  <Money>{formatEur(a.end)}</Money>
                </RecordFact>
              }
              meta={
                <span className="tnum">
                  {t('evolution.annual.col.start')} <Money>{formatEur(a.start)}</Money>
                </span>
              }
            >
              {/* The rhythm the record's own meta line already sets, `mt-1` over a
                  `0.5` gap, rather than a wider one of this card's own: four lines of
                  the same size read as one block when the steps between them are equal,
                  and the wider step made the record 111px where 107 says the same. */}
              <div className="mt-1 space-y-0.5 text-xs">
                <AnnualRecordLine
                  label={t('evolution.annual.col.gain')}
                  info={t('evolution.annual.col.gainInfo')}
                  amount={a.gainEur}
                  pct={a.perfPct}
                />
                <AnnualRecordLine
                  label={t('evolution.annual.col.netContributions')}
                  info={t('evolution.annual.col.netContributionsInfo')}
                  amount={a.apports}
                  pct={a.apports !== null && a.start > 0 ? (a.apports / a.start) * 100 : null}
                />
              </div>
            </RecordCard>
          ))}
        </RecordList>
      ) : (
        /* `overflow-x-auto` clips on both axes, and the two marks in the head sit close
           enough to the top of it that their tap squares were cut to 43px tall: four
           pixels of padding inside the scroller is where the missing three come from,
           since a scroller clips at its padding box and not at its content box. Under
           `pointer-coarse:` only, the squares being drawn nowhere for a mouse. */
        <div className="overflow-x-auto pointer-coarse:pt-1">
          <table className="w-full min-w-[42rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-3 pl-5 text-left font-medium">
                  {t('evolution.annual.col.year')}
                </th>
                <th className="py-3 text-right font-medium">{t('evolution.annual.col.start')}</th>
                <th className="py-3 text-right font-medium">{t('evolution.annual.col.end')}</th>
                <th className="py-3 text-right font-medium">
                  <span className="inline-flex items-center gap-1">
                    {t('evolution.annual.col.gain')}
                    <InfoDot
                      text={t('evolution.annual.col.gainInfo')}
                      title={t('evolution.annual.col.gain')}
                      align="right"
                    />
                  </span>
                </th>
                <th className="py-3 pr-5 text-right font-medium">
                  <span className="inline-flex items-center gap-1">
                    {t('evolution.annual.col.netContributions')}
                    <InfoDot
                      text={t('evolution.annual.col.netContributionsInfo')}
                      title={t('evolution.annual.col.netContributions')}
                      align="right"
                    />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {annual.map((a) => (
                <tr key={a.year} className="border-b border-line last:border-0 hover:bg-surface-2">
                  <td className="py-3 pl-5 font-medium">
                    {a.year}
                    {a.year === currentYear && <span className="text-ink-faint">&nbsp;*</span>}
                  </td>
                  <td className="py-3 text-right tnum text-ink-soft">
                    <Money>{formatEur(a.start)}</Money>
                  </td>
                  <td className="py-3 text-right tnum text-ink-soft">
                    <Money>{formatEur(a.end)}</Money>
                  </td>
                  <td
                    className={clsx(
                      'py-3 text-right tnum',
                      a.gainEur === null ? 'text-ink-soft' : signClass(a.gainEur),
                    )}
                  >
                    {/* A dash, not a zero: without the dated lots the year's rise
                      cannot be split between the market and what was paid in. */}
                    {a.gainEur === null ? '—' : <Money>{formatEur(a.gainEur)}</Money>}
                    {/* No opacity: the sign colours are tuned to 4.5:1 exactly in
                      every skin, so an 80% fade drops them under it. These two
                      cells were 42 of the contrast nodes on this page. */}
                    <AnnualShare pct={a.perfPct} />
                  </td>
                  <td
                    className={clsx(
                      'py-3 pr-5 text-right tnum',
                      a.apports === null ? 'text-ink-soft' : signClass(a.apports),
                    )}
                  >
                    {a.apports === null ? '—' : <Money>{formatEur(a.apports)}</Money>}
                    <AnnualShare
                      pct={a.apports !== null && a.start > 0 ? (a.apports / a.start) * 100 : null}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="border-t border-line px-5 py-3 text-xs text-ink-faint">
        <p>{t('evolution.annual.note')}</p>
      </div>
    </Card>
  );
}

/**
 * The share of the opening value one of the two signed amounts is, beside that amount
 * rather than under it.
 *
 * Under it costs the card a third of its height: a row is 58.5px at 1280 against the
 * 44.5px of the movements table, which carries the same `py-3` cells and the same
 * `text-sm`. The padding is never the difference; the second line is. Sixteen years at
 * 58.5px is a screen and a half, and a yearly summary is read by running an eye down one
 * column.
 *
 * The card's own phone form already writes the pair on one line (`AnnualRecordLine`), so
 * this is the table catching up with it rather than a new idea.
 *
 * `min-w-16` and not a plain gap: the percentages take a fixed slot at the right of the
 * cell, so the euro amounts still end on a common edge and stay a column to scan. It is a
 * floor and not a width, so an outsized share (a year opening near zero) pushes the
 * amount left instead of being clipped.
 */
function AnnualShare({ pct }: { pct: number | null }) {
  return (
    <span className="ml-2 inline-block min-w-16 text-right text-xs">{perfPctSigned(pct)}</span>
  );
}

/**
 * One of the two signed columns of the annual table, as a line of a record: its name,
 * its amount, and the share of the opening value that amount is.
 *
 * A dash and not a zero when it is null, for the reason the table's own cell gives:
 * without the dated lots the year's rise cannot be split between the market and what
 * was paid in, and saying zero would be a claim about neither.
 */
function AnnualRecordLine({
  label,
  info,
  amount,
  pct,
}: {
  label: string;
  info: string;
  amount: number | null;
  pct: number | null;
}) {
  return (
    /* The floor is on the line and not on the mark: `InfoDot` already carries its own 46
       square of tap, and two of these lines sitting 22px apart put the second mark's
       square over the first one's right-hand half, where it takes the tap for it. The
       mark measures 28px wide there, on the phone, once per year of the record. Two marks
       cannot both have 44px of tap in 44px of column; the space has to exist first.
       Under `pointer-coarse:` only, so a mouse reads the same four lines,
       and `items-center` with it so the line sits in the middle of the room it gained
       rather than at the top of it. */
    <div className="flex items-baseline justify-between gap-3 pointer-coarse:min-h-11 pointer-coarse:items-center">
      <span className="inline-flex min-w-0 items-center gap-1 text-ink-faint">
        <span className="break-words">{label}</span>
        <InfoDot text={info} title={label} />
      </span>
      <span
        className={clsx(
          'shrink-0 whitespace-nowrap text-right tnum',
          amount === null ? 'text-ink-soft' : signClass(amount),
        )}
      >
        {amount === null ? '—' : <Money>{formatEur(amount)}</Money>}
        <span className="ml-1.5">{perfPctSigned(pct)}</span>
      </span>
    </div>
  );
}
