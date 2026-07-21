import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Card, Chip, Select } from '../components/ui';
import { formatEur, signClass } from '../lib/format';
import { AllocationCard } from '../components/AllocationCard';
import { AccountsManager } from '../components/AccountsManager';
import { IconCaretUp } from '../components/icons';
import { readDefaultWindow, readDateFormat, formatDate } from '../lib/prefs';

const WINDOW_LABELS: Record<TimeWindow, string> = {
  '24h': '24h',
  '7d': '7J',
  '1m': '1M',
  '3m': '3M',
  ytd: 'YTD',
  '1y': '1A',
  all: 'Tout',
};

interface Account {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  assetClass: AssetClass;
  valueEur: string;
  gainAbs: string | null;
  gainPct: number | null;
  archived: boolean;
}
interface DashboardData {
  netWorth: { gross: string; net: string };
  accounts: Account[];
  series: { date: string; net: string }[];
  change: { abs: string; pct: number } | null;
}

export function Patrimoine() {
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);
  const [mode, setMode] = useState<'net' | 'gross'>('net');
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', window, 'all'],
    queryFn: () => api.get<DashboardData>(`/dashboard?window=${window}&category=all`),
  });

  if (isLoading || !data) return <p className="text-sm text-ink-faint">Chargement…</p>;

  const changePct = data.change?.pct ?? 0;
  const changeAbs = Number(data.change?.abs ?? 0);
  const chartData = data.series.map((s) => ({ date: s.date, value: Number(s.net) }));
  const dateFmt = readDateFormat();
  // Ticks compacts: "jj mois" pour le format local, sinon le format préféré.
  const formatTick = (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short' }).format(new Date(v))
      : formatDate(v, dateFmt);

  return (
    <div className="flex flex-col gap-6">
      <Card className="animate-rise">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <Select
            value={mode}
            onChange={setMode}
            options={[
              { value: 'net', label: 'Patrimoine net' },
              { value: 'gross', label: 'Patrimoine brut' },
            ]}
            buttonClassName="inline-flex items-center gap-1.5 font-display text-lg tracking-tight text-ink"
          />
          <div className="flex gap-1 rounded-full border border-line bg-surface p-1">
            {TIME_WINDOWS.map((w) => (
              <Chip key={w} active={w === window} onClick={() => setWindow(w)}>
                {WINDOW_LABELS[w]}
              </Chip>
            ))}
          </div>
        </div>
        <p className="tnum font-display text-5xl tracking-tight">{formatEur(data.netWorth[mode])}</p>
        <div className="mt-2 flex items-center gap-2.5 text-sm">
          <span className={`tnum font-medium ${signClass(changeAbs)}`}>
            {changeAbs >= 0 ? '+' : ''}
            {formatEur(changeAbs)}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tnum ${
              changePct >= 0 ? 'bg-positive/10 text-positive' : 'bg-negative/10 text-negative'
            }`}
          >
            <IconCaretUp className={changePct >= 0 ? '' : 'rotate-180'} />
            {Math.abs(changePct).toFixed(2).replace('.', ',')}&nbsp;%
          </span>
          <span className="text-ink-faint">
            Variation {window === 'all' ? 'depuis le début' : 'sur la période'}
          </span>
        </div>
        <div className="mt-4 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="pw" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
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
              <Tooltip
                cursor={{ stroke: 'var(--line-strong)' }}
                contentStyle={{
                  background: 'var(--surface)',
                  border: '1px solid var(--line-strong)',
                  borderRadius: 8,
                  fontSize: 13,
                  color: 'var(--ink)',
                }}
                labelFormatter={(label) => formatDate(String(label))}
                formatter={(v: number) => [formatEur(v), 'Patrimoine']}
              />
              <Area type="monotone" dataKey="value" stroke="var(--brand)" strokeWidth={2} fill="url(#pw)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Allocation par actif / type / classe */}
      <AllocationCard accounts={data.accounts} />

      {/* Gestion des comptes (édition, ajout, archivage) */}
      <AccountsManager />
    </div>
  );
}
