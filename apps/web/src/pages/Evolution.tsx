import { useMemo } from 'react';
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
} from 'recharts';
import { api } from '../lib/api';
import { Link } from 'react-router';
import { Button, Card, EmptyState, StatTile } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { GhostPage } from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/evolution.json';
import { formatEur, formatPct, signClass } from '../lib/format';
import { usePrivacyFormat } from '../lib/privacy';
import { formatDate } from '../lib/prefs';
import { CATEGORY_COLOR } from '../lib/assetClasses';
import { useUiLocale } from '../lib/useUiLocale';
import { SeriesGapNote, type SeriesGap } from '../components/PriceFreshness';
import { SeriesAssumptionNote, type SeriesAssumption } from '../components/SeriesAssumptionNote';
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
import { AXIS, eurAxis, GRID } from '../lib/chart';
import { ChartFrame } from '../components/ChartFrame';

// Field names mirror the /analytics DTO (titres = invested, liquidites = cash,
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
    queryKey: ['analytics', 'evolution', lang],
    queryFn: () => api.get<AnalyticsResponse>(`/analytics?lang=${lang}`),
  });

  const formatTick = useMonthTick();

  // Everything on this page comes from that one request, so a failure left the
  // route drawing a bare "Chargement…" and nothing else: no heading, no way back.
  if (isError && !data) return <LoadError onRetry={() => void refetch()} retrying={isFetching} />;
  // The page itself, rendered against sample answers with its ink taken away, rather
  // than a spinning ring alone on an empty screen. It renders *this* component, which is
  // the point: a skeleton that cannot drift from the page it stands for. Nothing is
  // drawn for the first 200 ms, and the nested copy meets `GhostContext` before it can
  // ask for a skeleton of its own.
  if (isLoading || !data)
    return (
      <GhostPage fixture={ghostFixture} label={t('loading')}>
        <Evolution />
      </GhostPage>
    );

  const hasData = data.series.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('evolution.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('evolution.subtitle')}</p>
      </div>

      {!hasData ? (
        /* The line it replaces said the points arrive "au fil des snapshots mensuels",
           which names the mechanism and not the condition: a snapshot of nothing is
           still nothing, so what a reader with no account has to do first is add one.
           The mechanism keeps its place, as the footnote, because it is the honest
           answer to "and then how long". */
        <EmptyState
          title={t('evolution.blank.title')}
          help={t('evolution.blank.help')}
          action={
            <Link to="/ajouter">
              <Button>{t('evolution.blank.cta')}</Button>
            </Link>
          }
          footnote={t('evolution.blank.footnote')}
        />
      ) : (
        <>
          <SummaryRow series={data.series} drawdownMax={data.drawdown.max} />
          <PortfolioCard
            series={data.series}
            gap={data.seriesGap}
            assumption={data.seriesAssumption}
            formatTick={formatTick}
          />
          <DriftCard drift={data.drift} categories={data.categories} formatTick={formatTick} />
        </>
      )}
    </div>
  );
}

/* Compact headline: net worth now, change over the whole series, largest drawdown. */
function SummaryRow({
  series,
  drawdownMax,
}: {
  series: SeriesPoint[];
  drawdownMax: number | null;
}) {
  const { t } = useTranslation('analytics');
  const now = series[series.length - 1]?.total ?? 0;
  const start = series[0]?.total ?? 0;
  const changeAbs = now - start;
  // A percentage of a starting point at or below zero is not zero, it is nothing: the
  // reader who began this history owing more than they owned has grown by euros that no
  // ratio describes, and a 0,0 % under a six-figure rise reads as a flat decade.
  const changePct = start > 0 ? (changeAbs / start) * 100 : null;
  return (
    <div className="grid grid-cols-3 gap-5 max-md:grid-cols-1">
      <StatTile card large money label={t('evolution.summaryNow')} value={formatEur(now)} />
      <StatTile
        card
        large
        money
        label={t('evolution.summaryChange')}
        value={`${changeAbs >= 0 ? '+' : ''}${formatEur(changeAbs)}`}
        valueClass={signClass(changeAbs)}
        sub={changePct === null ? '—' : formatPct(changePct)}
        subClass={signClass(changeAbs)}
      />
      <StatTile
        card
        large
        label={t('evolution.summaryDrawdown')}
        value={drawdownMax === null ? '—' : formatPct(drawdownMax)}
        valueClass={drawdownMax !== null && drawdownMax < 0 ? 'text-negative' : 'text-ink'}
        info={t('evolution.summaryDrawdownInfo')}
      />
    </div>
  );
}

/* 1. Portfolio evolution: stacked assets, securities + cash, with the net-worth
   line over them. ComposedChart because that is what this is, a mix of areas and
   a line. It started as a workaround: recharts 2 only treated the children of its
   declared graphical type as layers, so a Line inside an AreaChart was silently
   dropped and the legend advertised a curve with no layer in the SVG. recharts 3
   removed that gate, so the workaround is no longer load-bearing; it stays because
   ComposedChart is the honest declaration either way. */
function PortfolioCard({
  series,
  gap,
  assumption,
  formatTick,
}: {
  series: SeriesPoint[];
  gap: SeriesGap | null;
  assumption: SeriesAssumption | null;
  formatTick: (v: string) => string;
}) {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  // The net line is drawn twice, from the same numbers: the stretches whose two ends
  // were both complete, and the stretches that touch a point taken during an outage.
  // Splitting it is what lets the second one carry a dash and a hollow point.
  const rows = useMemo(() => outageSplit(series, (p) => p.total), [series]);
  const marked = hasOutagePoint(series);
  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('evolution.portfolio.title')}</h2>
      <ChartFrame className="h-72" name={t('evolution.portfolio.title')}>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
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
          <XAxis dataKey="date" {...AXIS} minTickGap={40} tickFormatter={formatTick} />
          <YAxis {...eurAxis(pf)} />
          <Tooltip content={<PortfolioTooltip />} />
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
        </ComposedChart>
      </ChartFrame>
      <SeriesGapNote gap={gap} />
      <SeriesAssumptionNote assumption={assumption} />
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        <LegendItem color="var(--ink-faint)" label={t('evolution.portfolio.total')} />
        <LegendItem color="var(--c-equities)" label={t('evolution.portfolio.securities')} />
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
    <TooltipShell title={formatDate(String(label))}>
      <Row
        color="var(--ink-faint)"
        label={t('evolution.portfolio.total')}
        money
        value={formatEur(p.total)}
      />
      <Row
        color="var(--c-equities)"
        label={t('evolution.portfolio.securities')}
        money
        value={formatEur(p.titres)}
      />
      <Row
        color="var(--c-cash)"
        label={t('evolution.portfolio.cash')}
        money
        value={formatEur(p.liquidites)}
      />
      {/* Only when there is one, and shown negative: the two bands minus this is
          the net line, which is why the stack tops out above it. */}
      {p.dettes > 0 && (
        <Row
          color="var(--negative)"
          label={t('evolution.portfolio.debts')}
          money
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

/* 2. Allocation drift: 100% stacked areas. */
function DriftCard({
  drift,
  categories,
  formatTick,
}: {
  drift: DriftPoint[];
  categories: { key: string; label: string }[];
  formatTick: (v: string) => string;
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
      <ChartFrame className="h-72" name={t('evolution.drift.title')}>
        <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="date" {...AXIS} minTickGap={40} tickFormatter={formatTick} />
          <YAxis
            width={40}
            domain={[0, 100]}
            allowDataOverflow
            ticks={[0, 25, 50, 75, 100]}
            {...AXIS}
            tickFormatter={(v: number) => `${v} %`}
          />
          <Tooltip content={<DriftTooltip categories={categories} />} />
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
    <TooltipShell title={formatDate(String(label))}>
      {categories.map((c) => (
        <Row
          key={c.key}
          color={CATEGORY_COLOR[c.key] ?? 'var(--c-other)'}
          label={c.label}
          value={`${oneDecimal(Number(row[c.key] ?? 0))} %`}
        />
      ))}
    </TooltipShell>
  );
}
