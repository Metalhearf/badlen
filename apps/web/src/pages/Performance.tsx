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
  LabelList,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { Card, StatTile } from '../components/ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import { formatDate } from '../lib/prefs';
import {
  perfNum2,
  perfPct,
  perfPctSigned,
  type PerformanceAnnual,
  type PerformanceBenchmark,
  type PerformanceData,
  type PerformanceMonthly,
} from '../lib/performance';
import {
  BENCHMARK_PROXY,
  LegendItem,
  Row,
  TooltipShell,
  monthTint,
  oneDecimal,
  useMonthTick,
} from '../components/analytics/chartKit';

interface DrawdownPoint {
  date: string;
  dd: number;
}

export function Performance() {
  const { t } = useTranslation('analytics');
  const { data: perf } = useQuery({
    queryKey: ['analytics', 'performance'],
    queryFn: () => api.get<PerformanceData>('/analytics/performance'),
  });

  const formatTick = useMonthTick();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('performance.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('performance.subtitle')}</p>
      </div>

      {!perf ? (
        <p className="text-sm text-ink-faint">{t('loading')}</p>
      ) : (
        <>
          <PerformanceInvestmentsCard perf={perf} />
          <div className="grid grid-cols-2 gap-6 max-lg:grid-cols-1">
            <CascadeCard annual={perf.annual} />
            <FeesCard feesTotal={perf.summary.feesTotal} investedValue={perf.summary.investedValue} />
          </div>
          {perf.benchmark && <BenchmarkCard benchmark={perf.benchmark} formatTick={formatTick} />}
          <DrawdownCard drawdown={perf.drawdownPerf} formatTick={formatTick} />
          <ContributionsVsGainsCard annual={perf.annual} />
          <MonthlyHeatmapCard monthly={perf.monthly} />
          <AnnualTableCard annual={perf.annual} note={perf.note} />
        </>
      )}
    </div>
  );
}

/* Waterfall: how the latest year's net worth moved (start -> contributions -> gains -> end). */
function CascadeCard({ annual }: { annual: PerformanceAnnual[] }) {
  const { t } = useTranslation('analytics');
  if (annual.length === 0) return null;
  const y = annual[annual.length - 1]!;
  const afterApports = y.start + y.apports;
  const sign = (n: number) => `${n >= 0 ? '+' : '-'}${formatEur(Math.abs(n))}`;
  const rows = [
    { label: t('cascade.start'), base: 0, val: y.start, fill: 'var(--ink-soft)', amountLabel: formatEur(y.start) },
    {
      label: t('cascade.contrib'),
      base: y.apports >= 0 ? y.start : afterApports,
      val: Math.abs(y.apports),
      fill: 'var(--c-cash)',
      amountLabel: sign(y.apports),
    },
    {
      label: t('cascade.gains'),
      base: y.gainEur >= 0 ? afterApports : afterApports + y.gainEur,
      val: Math.abs(y.gainEur),
      fill: y.gainEur >= 0 ? 'var(--positive)' : 'var(--negative)',
      amountLabel: sign(y.gainEur),
    },
    { label: t('cascade.end'), base: 0, val: y.end, fill: 'var(--brand)', amountLabel: formatEur(y.end) },
  ];
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex items-baseline justify-between">
        <h3 className="font-display text-lg tracking-tight">{t('cascade.title')}</h3>
        <span className="text-xs uppercase tracking-wider text-ink-faint">{y.year}</span>
      </div>
      <div className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 20, right: 8, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'var(--ink-faint)', fontSize: 11 }} />
            <YAxis
              width={48}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              tickFormatter={(v: number) => formatEur(v, { compact: true })}
            />
            <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
            <Bar dataKey="val" stackId="w" radius={[2, 2, 0, 0]} isAnimationActive={false}>
              {rows.map((r, i) => (
                <Cell key={i} fill={r.fill} />
              ))}
              <LabelList dataKey="amountLabel" position="top" fill="var(--ink-soft)" fontSize={11} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-3 text-xs text-ink-faint">{t('cascade.note')}</p>
    </Card>
  );
}

// Ongoing charge of the world ETFs held (Amundi MSCI World ~0.20%/yr), used to
// project the forward fee drag; the fees paid so far come from the API.
const FEE_RATE = 0.002;

/* Cost of ownership: total fees paid, share of the portfolio, projected drag. */
function FeesCard({ feesTotal, investedValue }: { feesTotal: number | null; investedValue: number | null }) {
  const { t } = useTranslation('analytics');
  const totalFees = feesTotal ?? 0;
  const iv = investedValue ?? 0;
  const pct = iv > 0 ? (totalFees / iv) * 100 : 0;
  const projected20 = Math.round(iv * FEE_RATE * 20);
  const num2 = (n: number) => n.toFixed(2).replace('.', ',');
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex items-baseline justify-between">
        <h3 className="font-display text-lg tracking-tight">{t('fees.title')}</h3>
        <span className="text-xs uppercase tracking-wider text-ink-faint">{t('fees.subtitle')}</span>
      </div>
      <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
        <StatTile label={t('fees.paid')} value={formatEur(totalFees)} />
        <StatTile label={t('fees.pct')} value={`${num2(pct)} %`} />
        <StatTile label={t('fees.projected')} value={formatEur(projected20)} info={t('fees.projectedInfo')} />
      </div>
      <p className="mt-4 text-xs text-ink-faint">{t('fees.note')}</p>
    </Card>
  );
}

/**
 * Performance metrics for the invested portfolio (stocks and funds), not the
 * global net worth. Compact tile grid, null values shown as a dash.
 */
function PerformanceInvestmentsCard({ perf }: { perf: PerformanceData | undefined }) {
  const { t } = useTranslation('wealth');
  const s = perf?.summary;
  const gainClass = s?.unrealizedGain != null ? signClass(s.unrealizedGain) : 'text-ink';

  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-lg tracking-tight">{t('perf.title')}</h3>
        <span className="text-xs uppercase tracking-wider text-ink-faint">
          {t('perf.subtitle')}
        </span>
      </div>

      {!perf ? (
        <p className="py-6 text-sm text-ink-faint">{t('perf.loading')}</p>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
            <StatTile
              label={t('perf.invested.label')}
              value={formatEur(s!.contributionsNet ?? 0)}
              info={t('perf.invested.info')}
            />
            <StatTile
              label={t('perf.investedValue.label')}
              value={formatEur(s!.investedValue ?? 0)}
              info={t('perf.investedValue.info')}
            />
            <StatTile
              label={t('perf.unrealizedGain.label')}
              value={s!.unrealizedGain != null ? formatEur(s!.unrealizedGain) : '—'}
              valueClass={gainClass}
              sub={s!.unrealizedGainPct != null ? formatPct(s!.unrealizedGainPct) : undefined}
              info={t('perf.unrealizedGain.info')}
            />
            <StatTile
              label={t('perf.tri.label')}
              value={perfPctSigned(s!.tri)}
              valueClass={s!.tri != null ? signClass(s!.tri) : 'text-ink'}
              info={t('perf.tri.info')}
            />
            <StatTile
              label={t('perf.ttwr.label')}
              value={perfPctSigned(s!.ttwr)}
              valueClass={s!.ttwr != null ? signClass(s!.ttwr) : 'text-ink'}
              info={t('perf.ttwr.info')}
            />
            <StatTile
              label={t('perf.volatility.label')}
              value={perfPct(s!.volatility)}
              info={t('perf.volatility.info')}
            />
            <StatTile
              label={t('perf.sharpe.label')}
              value={perfNum2(s!.sharpe)}
              info={t('perf.sharpe.info')}
            />
          </div>
          {perf.note && <p className="mt-4 text-xs text-ink-faint">{perf.note}</p>}
        </>
      )}
    </Card>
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

/* Drawdown: red area below the peak. */
function DrawdownCard({
  drawdown,
  formatTick,
}: {
  drawdown: { current: number; max: number; series: DrawdownPoint[] };
  formatTick: (v: string) => string;
}) {
  const { t } = useTranslation('analytics');
  // Deepest point of the drawdown series, marked on the chart.
  const trough = drawdown.series.length
    ? drawdown.series.reduce((a, b) => (b.dd < a.dd ? b : a))
    : null;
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
            {trough && (
              <ReferenceDot
                x={trough.date}
                y={trough.dd}
                r={4}
                fill="var(--negative)"
                stroke="var(--surface)"
                strokeWidth={2}
                isFront
                label={{
                  value: `${oneDecimal(trough.dd)} %`,
                  position: 'bottom',
                  fill: 'var(--negative)',
                  fontSize: 11,
                }}
              />
            )}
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

/* Contributions vs gains per year: stacked bars. */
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

/* Monthly performance: heatmap table (years x months). */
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
        <span className="ml-3">{t('evolution.monthly.note')}</span>
      </div>
    </Card>
  );
}

/* Annual summary: invested portfolio table. */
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
