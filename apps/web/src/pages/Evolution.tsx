import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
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
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { Card } from '../components/ui';
import { formatEur, signClass } from '../lib/format';
import { readDateFormat, formatDate } from '../lib/prefs';
import { CATEGORY_COLOR } from '../lib/assetClasses';
import {
  perfPctSigned,
  type PerformanceAnnual,
  type PerformanceBenchmark,
  type PerformanceData,
  type PerformanceMonthly,
} from '../lib/performance';

interface SeriesPoint {
  date: string;
  total: number;
  titres: number;
  liquidites: number;
}
interface DriftPoint {
  date: string;
  byCat: Record<string, number>;
}
interface DrawdownPoint {
  date: string;
  dd: number;
}
interface AnalyticsResponse {
  rate: number;
  categories: { key: string; label: string }[];
  series: SeriesPoint[];
  drift: DriftPoint[];
  drawdown: { current: number; max: number; series: DrawdownPoint[] };
  milestones: unknown[];
}

// Compact ticks (month + year) respecting the date format preference.
function useMonthTick() {
  const dateFmt = readDateFormat();
  return (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' }).format(new Date(v))
      : formatDate(v, dateFmt);
}

const oneDecimal = (n: number) => n.toFixed(1).replace('.', ',');

export function Evolution() {
  const { t } = useTranslation('analytics');
  const { data, isLoading } = useQuery({
    queryKey: ['analytics', 'evolution'],
    queryFn: () => api.get<AnalyticsResponse>('/analytics'),
  });

  const { data: perf } = useQuery({
    queryKey: ['analytics', 'performance'],
    queryFn: () => api.get<PerformanceData>('/analytics/performance'),
  });

  const formatTick = useMonthTick();

  if (isLoading || !data) return <p className="text-sm text-ink-faint">{t('loading')}</p>;

  const hasData = data.series.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('evolution.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('evolution.subtitle')}</p>
      </div>

      {!hasData ? (
        <Card className="animate-rise">
          <p className="max-w-prose py-8 text-ink-soft">{t('evolution.empty')}</p>
        </Card>
      ) : (
        <>
          <PortfolioCard series={data.series} formatTick={formatTick} />
          <DriftCard drift={data.drift} categories={data.categories} formatTick={formatTick} />
          {perf ? (
            <>
              {perf.benchmark && (
                <BenchmarkCard benchmark={perf.benchmark} formatTick={formatTick} />
              )}
              <DrawdownCard drawdown={perf.drawdownPerf} formatTick={formatTick} />
              <ContributionsVsGainsCard annual={perf.annual} />
              <MonthlyHeatmapCard monthly={perf.monthly} />
              <AnnualTableCard annual={perf.annual} note={perf.note} />
            </>
          ) : (
            <Card className="animate-rise">
              <p className="py-6 text-sm text-ink-faint">{t('evolution.loadingPerf')}</p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/* 1. Portfolio evolution: stacked areas, securities + cash. */
function PortfolioCard({
  series,
  formatTick,
}: {
  series: SeriesPoint[];
  formatTick: (v: string) => string;
}) {
  const { t } = useTranslation('analytics');
  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('evolution.portfolio.title')}</h3>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="ev-titres" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} />
                <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.04} />
              </linearGradient>
              <linearGradient id="ev-liq" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--c-other)" stopOpacity={0.28} />
                <stop offset="100%" stopColor="var(--c-other)" stopOpacity={0.04} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              minTickGap={40}
              tickFormatter={formatTick}
            />
            <YAxis
              width={48}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              tickFormatter={(v: number) => formatEur(v, { compact: true })}
            />
            <Tooltip content={<PortfolioTooltip />} />
            <Area
              type="monotone"
              dataKey="liquidites"
              stackId="pf"
              stroke="var(--c-other)"
              strokeWidth={2}
              fill="url(#ev-liq)"
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="titres"
              stackId="pf"
              stroke="var(--brand)"
              strokeWidth={2}
              fill="url(#ev-titres)"
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="total"
              stroke="var(--ink-faint)"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              dot={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        <LegendItem color="var(--ink-faint)" label={t('evolution.portfolio.total')} />
        <LegendItem color="var(--brand)" label={t('evolution.portfolio.securities')} />
        <LegendItem color="var(--c-other)" label={t('evolution.portfolio.cash')} />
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
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <TooltipShell title={formatDate(String(label))}>
      <Row color="var(--ink-faint)" label={t('evolution.portfolio.total')} value={formatEur(p.total)} />
      <Row color="var(--brand)" label={t('evolution.portfolio.securities')} value={formatEur(p.titres)} />
      <Row color="var(--c-other)" label={t('evolution.portfolio.cash')} value={formatEur(p.liquidites)} />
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
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('evolution.drift.title')}</h3>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              minTickGap={40}
              tickFormatter={formatTick}
            />
            <YAxis
              width={40}
              domain={[0, 100]}
              allowDataOverflow
              ticks={[0, 25, 50, 75, 100]}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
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
        </ResponsiveContainer>
      </div>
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

/* Benchmark: portfolio TWR index vs a world equity index, both rebased to 100. */
function BenchmarkCard({
  benchmark,
  formatTick,
}: {
  benchmark: PerformanceBenchmark;
  formatTick: (v: string) => string;
}) {
  const { t } = useTranslation('analytics');
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg tracking-tight">{t('evolution.benchmark.title')}</h3>
        <div className="flex items-center gap-4 text-sm">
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
      </div>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={benchmark.series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              minTickGap={40}
              tickFormatter={formatTick}
            />
            <YAxis
              width={44}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              tickFormatter={(v: number) => String(Math.round(v))}
            />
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
        </ResponsiveContainer>
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        <LegendItem color="var(--brand)" label={t('evolution.benchmark.yourPortfolio')} />
        <LegendItem color="var(--ink-faint)" label={benchmark.label} />
      </ul>
      <p className="mt-3 text-xs text-ink-faint">
        {t('evolution.benchmark.note', { label: benchmark.label, proxy: BENCHMARK_PROXY })}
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
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <TooltipShell title={formatDate(String(label))}>
      <Row color="var(--brand)" label={t('evolution.benchmark.yourPortfolio')} value={oneDecimal(p.portfolio)} />
      <Row
        color="var(--ink-faint)"
        label={indexLabel ?? t('evolution.benchmark.index')}
        value={oneDecimal(p.index)}
      />
    </TooltipShell>
  );
}

// Human note about which ETF proxies the world index (kept in sync with the API).
const BENCHMARK_PROXY = 'CW8.PA';

/* 3. Drawdown: red area below the peak. */
function DrawdownCard({
  drawdown,
  formatTick,
}: {
  drawdown: { current: number; max: number; series: DrawdownPoint[] };
  formatTick: (v: string) => string;
}) {
  const { t } = useTranslation('analytics');
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg tracking-tight">{t('evolution.drawdown.title')}</h3>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-ink-soft">
            {t('evolution.drawdown.current')}{' '}
            <span className="tnum font-medium text-negative">
              {oneDecimal(drawdown.current)}&nbsp;%
            </span>
          </span>
          <span className="text-ink-soft">
            {t('evolution.drawdown.max')}{' '}
            <span className="tnum font-medium text-negative">
              {oneDecimal(drawdown.max)}&nbsp;%
            </span>
          </span>
        </div>
      </div>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={drawdown.series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="ev-dd" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--negative)" stopOpacity={0.05} />
                <stop offset="100%" stopColor="var(--negative)" stopOpacity={0.32} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              minTickGap={40}
              tickFormatter={formatTick}
            />
            <YAxis
              width={44}
              domain={['dataMin', 0]}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              tickFormatter={(v: number) => `${Math.round(v)} %`}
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
          </AreaChart>
        </ResponsiveContainer>
      </div>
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
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <TooltipShell title={formatDate(String(label))}>
      <Row color="var(--negative)" label={t('evolution.drawdown.label')} value={`${oneDecimal(p.dd)} %`} />
    </TooltipShell>
  );
}

/* 4. Contributions vs gains per year: stacked bars. */
function ContributionsVsGainsCard({ annual }: { annual: PerformanceAnnual[] }) {
  const { t } = useTranslation('analytics');
  const rows = annual.map((a) => ({
    year: a.year,
    apports: a.apports,
    gainEur: a.gainEur,
  }));
  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('evolution.contrib.title')}</h3>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="year"
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
            />
            <YAxis
              width={48}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              tickFormatter={(v: number) => formatEur(v, { compact: true })}
            />
            <Tooltip content={<ContribGainTooltip />} cursor={{ fill: 'var(--surface-2)' }} />
            <Bar dataKey="apports" stackId="cg" fill="var(--c-other)" isAnimationActive={false} />
            <Bar dataKey="gainEur" stackId="cg" radius={[2, 2, 0, 0]} isAnimationActive={false}>
              {rows.map((r) => (
                <Cell key={r.year} fill={r.gainEur >= 0 ? 'var(--positive)' : 'var(--negative)'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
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
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <TooltipShell title={String(label)}>
      <Row color="var(--c-other)" label={t('evolution.contrib.netContributions')} value={formatEur(p.apports)} />
      <Row
        color={p.gainEur >= 0 ? 'var(--positive)' : 'var(--negative)'}
        label={t('evolution.contrib.gains')}
        value={formatEur(p.gainEur)}
      />
    </TooltipShell>
  );
}

// Cell background tint: green for a positive return, terracotta for a
// negative one; opacity (0 -> ~0.5) is proportional to |value| capped at 8%.
function monthTint(v: number | null): React.CSSProperties {
  if (v == null) return {};
  const intensity = Math.round(Math.min(Math.abs(v) / 8, 1) * 50);
  const color = v >= 0 ? 'var(--positive)' : 'var(--negative)';
  return { backgroundColor: `color-mix(in srgb, ${color} ${intensity}%, transparent)` };
}

/* 5. Monthly performance: heatmap table (years x months). */
function MonthlyHeatmapCard({ monthly }: { monthly: PerformanceMonthly[] }) {
  const { t } = useTranslation('analytics');
  const months = t('evolution.monthly.months', { returnObjects: true }) as string[];
  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('evolution.monthly.title')}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] border-separate border-spacing-1 text-center text-xs tnum">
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
            {monthly.map((row) => (
              <tr key={row.year}>
                <td className="px-2 py-1 text-left font-medium text-ink-soft">{row.year}</td>
                {row.values.map((v, i) => (
                  <td
                    key={`${row.year}-${i}`}
                    className="rounded-[var(--radius-sm)] px-1 py-1.5 text-ink"
                    style={monthTint(v)}
                  >
                    {v == null ? '' : oneDecimal(v)}
                  </td>
                ))}
                <td
                  className="rounded-[var(--radius-sm)] px-2 py-1.5 font-medium text-ink"
                  style={monthTint(row.annual)}
                >
                  {row.annual == null ? '' : oneDecimal(row.annual)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-ink-faint">{t('evolution.monthly.note')}</p>
    </Card>
  );
}

/* 6. Annual summary: invested portfolio table. */
function AnnualTableCard({ annual, note }: { annual: PerformanceAnnual[]; note: string }) {
  const { t } = useTranslation('analytics');
  const currentYear = new Date().getFullYear();
  return (
    <Card className="animate-rise overflow-hidden !p-0">
      <div className="border-b border-line px-5 py-4">
        <h3 className="font-display text-lg tracking-tight">{t('evolution.annual.title')}</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[42rem] text-sm">
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
              <th className="py-3 pl-5 text-left font-medium">{t('evolution.annual.col.year')}</th>
              <th className="py-3 text-right font-medium">{t('evolution.annual.col.start')}</th>
              <th className="py-3 text-right font-medium">{t('evolution.annual.col.end')}</th>
              <th className="py-3 text-right font-medium">{t('evolution.annual.col.perf')}</th>
              <th className="py-3 text-right font-medium">{t('evolution.annual.col.gain')}</th>
              <th className="py-3 text-right font-medium">
                {t('evolution.annual.col.netContributions')}
              </th>
              <th className="py-3 pr-5 text-right font-medium">{t('evolution.annual.col.fees')}</th>
            </tr>
          </thead>
          <tbody>
            {annual.map((a) => (
              <tr key={a.year} className="border-b border-line last:border-0 hover:bg-surface-2">
                <td className="py-3 pl-5 font-medium">
                  {a.year}
                  {a.year === currentYear && <span className="text-ink-faint">&nbsp;*</span>}
                </td>
                <td className="py-3 text-right tnum text-ink-soft">{formatEur(a.start)}</td>
                <td className="py-3 text-right tnum text-ink-soft">{formatEur(a.end)}</td>
                <td className={clsx('py-3 text-right tnum', signClass(a.perfPct))}>
                  {perfPctSigned(a.perfPct)}
                </td>
                <td className={clsx('py-3 text-right tnum', signClass(a.gainEur))}>
                  {formatEur(a.gainEur)}
                </td>
                <td className="py-3 text-right tnum text-ink-soft">{formatEur(a.apports)}</td>
                <td className="py-3 pr-5 text-right tnum text-ink-soft">{formatEur(a.fees)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-line px-5 py-3 text-xs text-ink-faint">
        <p>{t('evolution.annual.note')}</p>
        {note && <p className="mt-1">{note}</p>}
      </div>
    </Card>
  );
}

/* Shared elements. */
function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      <span>{label}</span>
    </li>
  );
}

function TooltipShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="mb-1 font-medium text-ink">{title}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function Row({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="flex-1 text-ink-soft">{label}</span>
      <span className="tnum text-ink">{value}</span>
    </div>
  );
}
