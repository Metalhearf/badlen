import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Button, Card, Chip } from '../components/ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from '../lib/assetClasses';

const WINDOW_LABELS: Record<TimeWindow, string> = {
  '24h': '24h',
  '7d': '7J',
  '1m': '1M',
  '3m': '3M',
  ytd: 'YTD',
  '1y': '1A',
  all: 'Tout',
};

interface DashboardData {
  window: TimeWindow;
  netWorth: { gross: string; liabilities: string; net: string };
  allocation: { assetClass: AssetClass; valueEur: string; pct: number }[];
  accounts: {
    id: string;
    name: string;
    type: string;
    institution: string | null;
    assetClass: AssetClass;
    valueEur: string;
    gainPct: number | null;
  }[];
  series: { date: string; net: string; gross: string }[];
  change: { startValue: string; endValue: string; abs: string; pct: number } | null;
}

export function Dashboard() {
  const [window, setWindow] = useState<TimeWindow>('1y');
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', window],
    queryFn: () => api.get<DashboardData>(`/dashboard?window=${window}`),
  });

  if (isLoading || !data) {
    return <p className="text-sm text-ink-faint">Chargement…</p>;
  }

  const hasData = data.accounts.length > 0;
  if (!hasData) {
    return (
      <div className="flex flex-col gap-6">
        <h2 className="font-display text-3xl tracking-tight">Tableau de bord</h2>
        <Card className="animate-rise">
          <div className="flex flex-col items-start gap-3 py-8">
            <p className="max-w-prose text-ink-soft">
              Aucun compte pour l'instant. Ajoutez un portefeuille crypto ou un compte manuel pour
              voir votre patrimoine.
            </p>
            <Link to="/comptes">
              <Button>Ajouter un compte</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const changePct = data.change?.pct ?? 0;
  const changeAbs = Number(data.change?.abs ?? 0);
  const chartData = data.series.map((s) => ({ date: s.date, value: Number(s.net) }));
  const donut = data.allocation;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
            Patrimoine net
          </p>
          <p className="tnum font-display text-5xl tracking-tight">
            {formatEur(data.netWorth.net)}
          </p>
          <p className={`mt-1 text-sm tnum ${signClass(changePct)}`}>
            {formatPct(changePct)} · {changeAbs >= 0 ? '+' : ''}
            {formatEur(changeAbs)} sur la période
          </p>
        </div>
        <div className="flex gap-1 rounded-full border border-line bg-surface p-1">
          {TIME_WINDOWS.map((w) => (
            <Chip key={w} active={w === window} onClick={() => setWindow(w)}>
              {WINDOW_LABELS[w]}
            </Chip>
          ))}
        </div>
      </header>

      {data.series.length < 2 && (
        <p className="-mt-3 text-xs text-ink-faint">
          L'historique se construit jour après jour. La courbe s'étoffera au fil des snapshots.
        </p>
      )}

      <Card className="animate-rise">
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="nw" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                minTickGap={24}
              />
              <YAxis
                width={48}
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                tickFormatter={(v: number) => formatEur(v, { compact: true })}
              />
              <Tooltip
                cursor={{ stroke: 'var(--line-strong)' }}
                contentStyle={{
                  background: 'var(--surface)',
                  border: '1px solid var(--line-strong)',
                  borderRadius: 8,
                  fontSize: 13,
                  color: 'var(--ink)',
                }}
                formatter={(v: number) => [formatEur(v), 'Patrimoine']}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke="var(--brand)"
                strokeWidth={2}
                fill="url(#nw)"
                dot={chartData.length < 3 ? { r: 3, fill: 'var(--brand)' } : false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid grid-cols-[340px_1fr] gap-6 max-lg:grid-cols-1">
        <Card className="animate-rise">
          <h3 className="mb-4 font-display text-lg tracking-tight">Répartition</h3>
          <div className="flex items-center gap-6">
            <div className="relative h-40 w-40 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donut}
                    dataKey="pct"
                    nameKey="assetClass"
                    innerRadius={52}
                    outerRadius={78}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {donut.map((d) => (
                      <Cell key={d.assetClass} fill={ASSET_CLASS_COLOR[d.assetClass]} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="flex-1 space-y-2">
              {donut.map((d) => (
                <li key={d.assetClass} className="flex items-center gap-2 text-sm">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: ASSET_CLASS_COLOR[d.assetClass] }}
                  />
                  <span className="flex-1 text-ink-soft">{ASSET_CLASS_LABEL[d.assetClass]}</span>
                  <span className="shrink-0 whitespace-nowrap tnum text-ink-faint">
                    {d.pct.toFixed(0)}&nbsp;%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card className="animate-rise overflow-hidden !p-0">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h3 className="font-display text-lg tracking-tight">Comptes</h3>
            <span className="text-xs text-ink-faint">{data.accounts.length} lignes</span>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {data.accounts.map((a) => (
                <tr key={a.id} className="border-b border-line last:border-0 hover:bg-surface-2">
                  <td className="py-3 pl-5">
                    <span
                      className="mr-3 inline-block h-2 w-2 rounded-full align-middle"
                      style={{ background: ASSET_CLASS_COLOR[a.assetClass] }}
                    />
                    <span className="font-medium">{a.name}</span>
                  </td>
                  <td className="py-3 text-ink-faint">{a.institution ?? '—'}</td>
                  <td className="py-3 pr-5 text-right tnum font-medium">{formatEur(a.valueEur)}</td>
                  <td
                    className={`w-20 py-3 pr-5 text-right tnum ${a.gainPct !== null ? signClass(a.gainPct) : 'text-ink-faint'}`}
                  >
                    {a.gainPct !== null ? formatPct(a.gainPct) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
