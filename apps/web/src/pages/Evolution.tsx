import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  Tooltip,
  XAxis,
  YAxis,
  useActiveTooltipDataPoints,
} from 'recharts';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { Link } from 'react-router';
import { Button, Card, EmptyState, StatTile } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { GhostPage } from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/evolution.json';
import { formatEur, formatPercent, pctSign } from '../lib/format';
import {
  signedEurClass,
  signedEurText,
  signedPctClass,
  signedPctText,
} from '../components/SignedFigure';
import {
  changeRate,
  useDashboardData,
  type WindowChange,
} from '../components/NetWorthOverviewCard';
import { overWindow } from '../lib/period';
import { DEFAULT_BENCHMARK, benchmarkOf } from '@badlen/shared';
import type { PerformanceAnnual, PerformanceData } from '../lib/portfolioPerformance';
import { AnnualTableCard } from './performance/AnnualTableCard';
import { ContributionsVsGainsCard } from './performance/ContributionsVsGainsCard';
import { MonthlyHeatmapCard } from './performance/MonthlyHeatmapCard';
import { usePrivacyFormat } from '../lib/privacy';
import { formatDate, usePreference } from '../lib/preferences';
import { CATEGORY_COLOR } from '../lib/assetClasses';
import { useUiLocale } from '../lib/useUiLocale';
import { SeriesGapNote } from '../components/PriceFreshness';
import { HistoryBackfill } from '../components/HistoryBackfill';
import { SeriesAssumptionNote } from '../components/SeriesAssumptionNote';
import type { SeriesAssumption, SeriesGap } from '../lib/provenance';
import {
  OutageDot,
  OutageLegendItem,
  hasOutagePoint,
  outageDash,
  outageSplit,
} from '../components/OutageMark';
import {
  LegendItem,
  Row,
  TooltipShell,
  oneDecimal,
  useMonthTick,
} from '../components/analytics/chartKit';
import { AXIS, eurAxis, GRID, TIME_AXIS, timeTicks } from '../lib/chart';
import {
  ChartMarkers,
  MarkersFilter,
  MarkersToggle,
  MarkerTrack,
  useChartMarkers,
} from '../components/timeline/ChartMarkers';
import { formatPrecise, jumpAt } from '../lib/timeline';
import { AddMarkerHere, draftEvent } from '../components/timeline/AddMarkerHere';
import { ChartFrame } from '../components/ChartFrame';
import { BY_DATE, seriesData, wholeEur } from '../lib/chartData';

// Field names mirror the /analytics DTO (titres = every non-cash category, liquidites = cash,
// dettes = debts), so the front speaks the same words as the API.
interface SeriesPoint {
  date: string;
  total: number;
  titres: number;
  liquidites: number;
  dettes: number;
  // Taken while at least one line had no price: the figure is understated for good.
  // `seriesGap` says how many; this says which, which is what a drawing needs.
  incomplete: boolean;
}
interface DriftPoint {
  date: string;
  byCat: Record<string, number>;
}
interface DrawdownPoint {
  date: string;
  dd: number | null;
}
interface AnalyticsResponse {
  rate: number;
  categories: { key: string; label: string }[];
  series: SeriesPoint[];
  drift: DriftPoint[];
  drawdown: { current: number | null; max: number | null; series: DrawdownPoint[] };
  milestones: unknown[];
  // Month-end points taken while a line had no price. Every chart here rests on
  // the same sampled points, so the caveat is stated once, under the main curve.
  seriesGap: SeriesGap | null;
  // Sampled month ends rebuilt at today's quantity for want of a dated lot: the
  // oldest part of the curve may describe a portfolio not yet owned.
  seriesAssumption: SeriesAssumption | null;
}

export function Evolution() {
  const { t } = useTranslation('analytics');
  // The drift chart's category names are composed server side, so the request has
  // to carry the language, as /analytics/performance already does. Without it the
  // legend of an English page read "Comptes courants".
  const lang = useUiLocale();
  const { data, isError, isLoading, isFetching, refetch } = useQuery({
    queryKey: qk.analytics('evolution', lang),
    queryFn: () => api.get<AnalyticsResponse>(`/analytics?lang=${lang}`),
  });
  /* The wealth curve's own answer, over the whole history, and the summary above this
     page's chart is drawn from it rather than from the series below.

     What it replaces: `(last.total - first.total) / first.total`, computed here. That is
     the gross move of the value, the reader's own deposits counted as growth, where
     /patrimoine states the gain net of them over the capital that was really at work
     (`computeWindowChange`, and the note at the top of `account-performance.service.ts`:
     there is one definition of performance in this application). With the window chip on
     "Tout" the two screens covered the same period and the same wealth and printed two
     different percentages, in two pills drawn alike, with nothing on either to say which
     was which.

     Only the first point of the curve: this page reads the figures and the day the history
     starts, and a daily history of sixteen years is a megabyte of JSON for three numbers. */
  const wealth = useDashboardData(overWindow('all'), 'all', true, false, true);
  // Only its yearly rows are read, to say how much of the change is savings. The key is
  // Performance's own, so a reader who walks between the pages pays for one answer, and
  // the split is left out rather than awaited when it is late.
  const [storedBenchmark] = usePreference('benchmark', DEFAULT_BENCHMARK);
  const benchmarkKey = benchmarkOf(storedBenchmark).key;
  const { data: perf } = useQuery({
    queryKey: qk.analytics('performance', lang, benchmarkKey),
    queryFn: () =>
      api.get<PerformanceData>(`/analytics/performance?lang=${lang}&benchmark=${benchmarkKey}`),
  });

  const formatTick = useMonthTick();

  // A failure on either used to leave the route drawing a bare "Chargement…" and nothing
  // else: no heading, no way back. Both are gated now, because the page reads both: a
  // summary that fell back to arithmetic of its own while the wealth answer was late
  // would be the very second definition of performance this page stopped holding.
  const failed = (isError && !data) || (wealth.isError && !wealth.data);
  const retry = () => {
    void refetch();
    void wealth.refetch();
  };
  if (failed) return <LoadError onRetry={retry} retrying={isFetching || wealth.isFetching} />;
  // The page itself, rendered against sample answers with its ink taken away, rather
  // than a spinning ring alone on an empty screen. It renders *this* component, which is
  // the point: a skeleton that cannot drift from the page it stands for. Nothing is
  // drawn for the first 200 ms, and the nested copy meets `GhostContext` before it can
  // ask for a skeleton of its own.
  if (isLoading || !data || wealth.isLoading || !wealth.data)
    return (
      <GhostPage fixture={ghostFixture} label={t('loading')}>
        <Evolution />
      </GhostPage>
    );

  /* What this page draws is a movement, and one point is not one: a reader who added
     their first account yesterday was handed "variation sur la période 0,00 € / 0,00 %",
     a largest drawdown of 0,00 % and a curve of a single dot, which is four figures all
     saying the same nothing. Two points is the first history there is anything to read
     in. */
  const hasHistory = data.series.length > 1;
  // Which of the two silences this is: nothing recorded at all, or the first point
  // recorded and the second not yet due. The second reader owns an account already, so
  // the way out is not to add one, and the wait is a day rather than a decision.
  const waitingForSecond = data.series.length === 1;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('evolution.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('evolution.subtitle')}</p>
      </div>

      {!hasHistory ? (
        /* The line it replaces said the points arrive "au fil des snapshots mensuels",
           which names the mechanism and not the condition: a snapshot of nothing is
           still nothing, so what a reader with no account has to do first is add one.
           The mechanism keeps its place, as the footnote, because it is the honest
           answer to "and then how long". With one point already recorded there is
           nothing left to do, so the button goes and the footnote says what is being
           waited for. */
        <EmptyState
          title={t('evolution.blank.title')}
          help={t('evolution.blank.help')}
          action={
            waitingForSecond ? undefined : (
              <Link to="/ajouter">
                <Button>{t('evolution.blank.cta')}</Button>
              </Link>
            )
          }
          footnote={t(waitingForSecond ? 'evolution.blank.waiting' : 'evolution.blank.footnote')}
        />
      ) : (
        <>
          <SummaryRow
            netWorth={wealth.data.netWorth.net}
            change={wealth.data.change}
            // The summary asks for the whole history, so it starts at the first point.
            since={wealth.data.series[0]?.date ?? null}
            annual={Array.isArray(perf?.annual) ? perf.annual : undefined}
          />
          <DriftCard drift={data.drift} categories={data.categories} formatTick={formatTick} />
          <PortfolioCard
            series={data.series}
            gap={data.seriesGap}
            assumption={data.seriesAssumption}
            formatTick={formatTick}
          />
          {/* The yearly and monthly moves of the whole net worth, savings included. They are
              read off the performance answer but they are not performance: the invested
              portfolio's own returns stay on that page. */}
          {perf && Array.isArray(perf.annual) && perf.annual.length > 0 && (
            <>
              <ContributionsVsGainsCard annual={perf.annual} />
              <MonthlyHeatmapCard
                scope="net"
                rows={perf.monthlyNet ?? []}
                assumption={perf.seriesAssumption}
              />
              <AnnualTableCard annual={perf.annual} note={perf.note} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Compact headline: net worth now and change over the whole history, both the wealth
 * screen's own and handed down whole. "Patrimoine actuel" means today on both screens or
 * it means nothing on either. The euros and the percentage are `WindowChange`, modified
 * Dietz over the capital that was really at work.
 *
 * That change counts the savings paid into the accounts, because the whole-history answer
 * carries no flows. The split beneath says how much of it they are, from the yearly rows
 * Performance prints, so the market's share is the remainder and never a second figure.
 *
 * The worst drawdown of the whole net worth is not shown: on the demo it was a 2 177 €
 * dip, taken as having lost half of everything. Performance measures it on returns.
 *
 * One guard is kept: no percentage where there is no capital to take it over.
 */
function SummaryRow({
  netWorth,
  change,
  since,
  annual,
}: {
  netWorth: string;
  change: WindowChange | null;
  /** The first day the figures cover, and null while the curve has none to name. */
  since: string | null;
  /** Performance's yearly rows, whose savings column splits the change; absent while they load. */
  annual: PerformanceAnnual[] | undefined;
}) {
  const { t } = useTranslation('analytics');
  const { t: tWealth } = useTranslation('wealth');
  const changeAbs = change ? Number(change.abs) : null;
  const changePct = changeRate(change);
  const savings = annual?.every((a) => a.apports !== null)
    ? annual.reduce((sum, a) => sum + (a.apports ?? 0), 0)
    : null;
  const split =
    changeAbs === null || savings === null
      ? undefined
      : t('evolution.summaryChangeSplit', {
          savings: formatEur(savings),
          market: formatEur(changeAbs - savings),
        });
  return (
    <div className="grid grid-cols-2 gap-5 max-md:grid-cols-1">
      <StatTile card large money label={t('evolution.summaryNow')} value={formatEur(netWorth)} />
      {/* The day in the label and not behind the mark: "depuis le début" read as the age
          of the oldest account, and a date nobody hovers would leave that reading
          standing. The sentence is the wealth screen's own, for the same measure. */}
      <StatTile
        card
        large
        money
        label={
          since
            ? tWealth('netWorth.variationSince', { date: formatDate(since) })
            : t('evolution.summaryChange')
        }
        info={t('evolution.summaryChangeInfo')}
        value={signedEurText(changeAbs)}
        valueClass={signedEurClass(changeAbs)}
        sub={changePct === null ? undefined : signedPctText(changePct)}
        subClass={signedPctClass(changePct)}
        note={split}
      />
    </div>
  );
}

/** The point recharts holds active, picked while `armed`: its arrow keys never fire onClick. */
function ActivePick({
  armed,
  onPick,
}: {
  armed: RefObject<boolean>;
  onPick: (date: string) => void;
}) {
  const date = useActiveTooltipDataPoints<SeriesPoint>()?.[0]?.date;
  useEffect(() => {
    if (date && armed.current) onPick(date);
  }, [date, armed, onPick]);
  return null;
}

/* Portfolio evolution: stacked assets, cash + everything else, with the net-worth
   line over them. ComposedChart because that is what this is, a mix of areas and
   a line, and a chart declared as one graphical type is free to treat a child of
   another as no layer at all: a Line inside an AreaChart then leaves the legend
   advertising a curve with no layer in the SVG. */
function PortfolioCard({
  series,
  gap,
  assumption,
  formatTick,
}: {
  series: SeriesPoint[];
  gap: SeriesGap | null;
  assumption: SeriesAssumption | null;
  formatTick: (v: number) => string;
}) {
  const { t } = useTranslation('analytics');
  const { t: tTimeline } = useTranslation('timeline');
  const { t: tWealth } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  // The net line is drawn twice, from the same numbers: the stretches whose two ends
  // were both complete, and the stretches that touch a point taken during an outage.
  // Splitting it is what lets the second one carry a dash and a hollow point.
  const rows = useMemo(() => outageSplit(series, (p) => p.total), [series]);
  const marked = hasOutagePoint(series);
  const markers = useChartMarkers();
  // The point the reader last clicked or reached with the arrows, offered as a new event's date.
  const [picked, setPicked] = useState<string | null>(null);
  // Armed by a key or a click, disarmed by the next pointer move: the arrows pick, and so does
  // a tap, whose point recharts only takes a frame after the click reported the previous one.
  const armed = useRef(false);
  // The jump a marker explains: what the gross wealth and the debts did that month.
  const reading = (time: number) => {
    const jump = jumpAt(series, time, (p) => ({
      gross: p.total + p.dettes,
      debt: p.dettes,
      net: p.total,
    }));
    return (
      jump && [
        { label: tWealth('netWorth.gross'), value: signedEurText(jump.gross!) },
        { label: t('evolution.portfolio.debts'), value: signedEurText(jump.debt!) },
        { label: t('evolution.portfolio.total'), value: signedEurText(jump.net!) },
      ]
    );
  };
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg tracking-tight">{t('evolution.portfolio.title')}</h2>
        <MarkersToggle m={markers} id="ev-markers" />
      </div>
      <MarkersFilter m={markers} id="ev-markers" />
      <ChartFrame
        className="h-72"
        name={t('evolution.portfolio.title')}
        data={seriesData(series, BY_DATE, [
          {
            name: t('evolution.portfolio.total'),
            value: (p) => p.total,
            format: wholeEur,
            relative: true,
          },
          { name: t('evolution.portfolio.otherAssets'), value: (p) => p.titres, format: wholeEur },
          { name: t('evolution.portfolio.cash'), value: (p) => p.liquidites, format: wholeEur },
          ...(series.some((p) => p.dettes > 0)
            ? [
                {
                  name: t('evolution.portfolio.debts'),
                  value: (p: SeriesPoint) => -p.dettes,
                  format: wholeEur,
                },
              ]
            : []),
        ])}
        onKeyDown={() => (armed.current = true)}
        onPointerMove={() => (armed.current = false)}
        // A pointer has no use for focus here, and focus moves recharts' point to the first month.
        onMouseDown={(e) => e.preventDefault()}
      >
        <ComposedChart
          data={rows}
          margin={{ top: 8, right: 8, bottom: 0, left: 8 }}
          onClick={(state) => {
            armed.current = true;
            if (state.activeTooltipIndex != null) {
              setPicked(rows[Number(state.activeTooltipIndex)]?.date ?? null);
            }
          }}
        >
          <defs>
            {/* Securities take the equities series colour, not `--brand`: the
                brand is an identity colour, and several skins set it to the very
                same hue as `--c-cash` (Tokyo Night uses the identical hex), which
                made the two bands indistinguishable. */}
            <linearGradient id="ev-titres" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--c-equities)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--c-equities)" stopOpacity={0.04} />
            </linearGradient>
            <linearGradient id="ev-liq" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--c-cash)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--c-cash)" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid {...GRID} />
          <XAxis
            {...TIME_AXIS}
            {...AXIS}
            ticks={timeTicks(rows)}
            minTickGap={40}
            tickFormatter={formatTick}
          />
          <YAxis {...eurAxis(pf)} />
          <Tooltip isAnimationActive={false} content={<PortfolioTooltip />} />
          <Area
            type="monotone"
            dataKey="liquidites"
            stackId="pf"
            stroke="var(--c-cash)"
            strokeWidth={2}
            fill="url(#ev-liq)"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="titres"
            stackId="pf"
            stroke="var(--c-equities)"
            strokeWidth={2}
            fill="url(#ev-titres)"
            isAnimationActive={false}
          />
          {/* The net line, in two layers over the same points. `solidValue` drops
              the marked points and `outageValue` keeps them with their neighbours,
              so with `connectNulls` off each segment is drawn once, by the layer
              that owns it: solid between two complete points, dashed as soon as one
              end was taken while a source was down. */}
          <Line
            type="monotone"
            dataKey="solidValue"
            stroke="var(--ink-faint)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="outageValue"
            stroke="var(--ink)"
            strokeWidth={2}
            strokeDasharray={outageDash}
            dot={<OutageDot stroke="var(--ink)" />}
            activeDot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
          <ChartMarkers m={markers} reading={reading} />
          <ActivePick armed={armed} onPick={setPicked} />
        </ComposedChart>
      </ChartFrame>
      {/* The button comes first in the DOM, so Tab goes from the curve to it before the pills. */}
      <div className="flex flex-col">
        {picked && (
          <div className="order-last">
            <AddMarkerHere
              key={picked}
              draft={draftEvent({
                type: 'other.other',
                date: picked.slice(0, 7) + '-01',
                precision: 'month',
              })}
              label={tTimeline('markers.addHere', { date: formatPrecise(picked, 'month') })}
            />
          </div>
        )}
        <MarkerTrack m={markers} />
      </div>
      <SeriesGapNote gap={gap} />
      <HistoryBackfill gap={gap} />
      <SeriesAssumptionNote assumption={assumption} />
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        <LegendItem color="var(--ink-faint)" label={t('evolution.portfolio.total')} />
        <LegendItem color="var(--c-equities)" label={t('evolution.portfolio.otherAssets')} />
        <LegendItem color="var(--c-cash)" label={t('evolution.portfolio.cash')} />
        {/* Only when the curve carries one. A legend for a mark nobody can see is the
            permanent caveat this codebase keeps refusing to write. */}
        {marked && <OutageLegendItem color="var(--ink)" />}
      </ul>
    </Card>
  );
}

function PortfolioTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: SeriesPoint }>;
  label?: string;
}) {
  const { t } = useTranslation('analytics');
  const { t: tWealth } = useTranslation('wealth');
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <TooltipShell
      title={formatDate(Number(label))}
      total={{ label: t('evolution.portfolio.total'), value: formatEur(p.total) }}
    >
      <Row
        color="var(--c-equities)"
        label={t('evolution.portfolio.otherAssets')}
        value={formatEur(p.titres)}
      />
      <Row
        color="var(--c-cash)"
        label={t('evolution.portfolio.cash')}
        value={formatEur(p.liquidites)}
      />
      {/* Only when there is one, and shown negative: the two bands minus this is
          the net line, which is why the stack tops out above it. */}
      {p.dettes > 0 && (
        <Row
          color="var(--negative)"
          label={t('evolution.portfolio.debts')}
          value={formatEur(-p.dettes)}
        />
      )}
      {/* The third voice of the mark, after the dash and the ring: the reader who
          stops on the point is told in words why it is drawn apart. */}
      {p.incomplete && (
        <p className="mt-1 max-w-56 text-ink-soft">{tWealth('freshness.outagePoint')}</p>
      )}
    </TooltipShell>
  );
}

/* Allocation drift: 100% stacked areas. */
function DriftCard({
  drift,
  categories,
  formatTick,
}: {
  drift: DriftPoint[];
  categories: { key: string; label: string }[];
  formatTick: (v: number) => string;
}) {
  const { t } = useTranslation('analytics');
  const rows = useMemo(
    () =>
      drift.map((d) => ({
        date: d.date,
        ...Object.fromEntries(categories.map((c) => [c.key, d.byCat[c.key] ?? 0])),
      })),
    [drift, categories],
  );
  const colorOf = (key: string) => CATEGORY_COLOR[key] ?? 'var(--c-other)';

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('evolution.drift.title')}</h2>
      <ChartFrame
        className="h-72"
        name={t('evolution.drift.title')}
        data={seriesData(
          drift,
          BY_DATE,
          categories.map((c) => ({
            name: c.label,
            value: (d: DriftPoint) => d.byCat[c.key] ?? 0,
            format: (v: number) => formatPercent(v),
          })),
        )}
      >
        <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...GRID} />
          <XAxis
            {...TIME_AXIS}
            {...AXIS}
            ticks={timeTicks(rows)}
            minTickGap={40}
            tickFormatter={formatTick}
          />
          <YAxis
            width={40}
            domain={[0, 100]}
            allowDataOverflow
            ticks={[0, 25, 50, 75, 100]}
            {...AXIS}
            tickFormatter={(v: number) => `${v}${pctSign()}`}
          />
          <Tooltip isAnimationActive={false} content={<DriftTooltip categories={categories} />} />
          {categories.map((c) => (
            <Area
              key={c.key}
              type="monotone"
              dataKey={c.key}
              stackId="drift"
              stroke={colorOf(c.key)}
              strokeWidth={1}
              fill={colorOf(c.key)}
              fillOpacity={0.55}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ChartFrame>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        {categories.map((c) => (
          <LegendItem key={c.key} color={colorOf(c.key)} label={c.label} />
        ))}
      </ul>
    </Card>
  );
}

function DriftTooltip({
  active,
  payload,
  label,
  categories,
}: {
  active?: boolean;
  payload?: Array<{ payload: Record<string, number | string> }>;
  label?: string;
  categories: { key: string; label: string }[];
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]!.payload;
  return (
    <TooltipShell title={formatDate(Number(label))}>
      {categories.map((c) => (
        <Row
          key={c.key}
          color={CATEGORY_COLOR[c.key] ?? 'var(--c-other)'}
          label={c.label}
          value={`${oneDecimal(Number(row[c.key] ?? 0))}${pctSign()}`}
        />
      ))}
    </TooltipShell>
  );
}
