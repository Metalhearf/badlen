import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { Card } from '../components/ui';
import { formatEur } from '../lib/format';
import { readDateFormat, formatDate } from '../lib/prefs';
import { CATEGORY_COLOR } from '../lib/assetClasses';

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

// Ticks compacts (mois + année) respectant la préférence de format de date.
function useMonthTick() {
  const dateFmt = readDateFormat();
  return (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' }).format(new Date(v))
      : formatDate(v, dateFmt);
}

const oneDecimal = (n: number) => n.toFixed(1).replace('.', ',');

export function Evolution() {
  const { data, isLoading } = useQuery({
    queryKey: ['analytics', 'evolution'],
    queryFn: () => api.get<AnalyticsResponse>('/analytics'),
  });

  const formatTick = useMonthTick();

  if (isLoading || !data) return <p className="text-sm text-ink-faint">Chargement…</p>;

  const hasData = data.series.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Évolution</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Historique du portefeuille, dérive d'allocation et drawdown mois par mois.
        </p>
      </div>

      {!hasData ? (
        <Card className="animate-rise">
          <p className="max-w-prose py-8 text-ink-soft">
            Pas encore d'historique. Les points apparaissent au fil des snapshots mensuels.
          </p>
        </Card>
      ) : (
        <>
          <PortfolioCard series={data.series} formatTick={formatTick} />
          <DriftCard drift={data.drift} categories={data.categories} formatTick={formatTick} />
          <DrawdownCard drawdown={data.drawdown} formatTick={formatTick} />
        </>
      )}
    </div>
  );
}

/* 1. Évolution du portefeuille : aires empilées titres + liquidités. */
function PortfolioCard({
  series,
  formatTick,
}: {
  series: SeriesPoint[];
  formatTick: (v: string) => string;
}) {
  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">Évolution du portefeuille</h3>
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
        <LegendItem color="var(--ink-faint)" label="Valeur totale" />
        <LegendItem color="var(--brand)" label="Titres" />
        <LegendItem color="var(--c-other)" label="Liquidités" />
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
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <TooltipShell title={formatDate(String(label))}>
      <Row color="var(--ink-faint)" label="Valeur totale" value={formatEur(p.total)} />
      <Row color="var(--brand)" label="Titres" value={formatEur(p.titres)} />
      <Row color="var(--c-other)" label="Liquidités" value={formatEur(p.liquidites)} />
    </TooltipShell>
  );
}

/* 2. Dérive d'allocation : aires empilées 100 %. */
function DriftCard({
  drift,
  categories,
  formatTick,
}: {
  drift: DriftPoint[];
  categories: { key: string; label: string }[];
  formatTick: (v: string) => string;
}) {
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
      <h3 className="mb-4 font-display text-lg tracking-tight">Dérive d'allocation</h3>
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

/* 3. Drawdown : aire rouge sous le plus-haut. */
function DrawdownCard({
  drawdown,
  formatTick,
}: {
  drawdown: { current: number; max: number; series: DrawdownPoint[] };
  formatTick: (v: string) => string;
}) {
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg tracking-tight">Drawdown (sous le plus-haut)</h3>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-ink-soft">
            Actuel{' '}
            <span className="tnum font-medium text-negative">
              {oneDecimal(drawdown.current)}&nbsp;%
            </span>
          </span>
          <span className="text-ink-soft">
            Max{' '}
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
      <p className="mt-3 text-xs text-ink-faint">
        Il s'agit du drawdown du patrimoine net, apports inclus (ce n'est pas un drawdown de
        performance pure).
      </p>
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
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <TooltipShell title={formatDate(String(label))}>
      <Row color="var(--negative)" label="Drawdown" value={`${oneDecimal(p.dd)} %`} />
    </TooltipShell>
  );
}

/* Éléments partagés. */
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
