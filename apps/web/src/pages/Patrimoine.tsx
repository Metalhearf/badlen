import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  ACCOUNT_CATEGORY,
  CATEGORY_LABEL,
  TIME_WINDOWS,
  type AccountType,
  type AssetClass,
  type TimeWindow,
} from '@badlen/shared';
import { api } from '../lib/api';
import { Card, Chip } from '../components/ui';
import { formatEur, signClass } from '../lib/format';
import { AllocationCard } from '../components/AllocationCard';
import { IconCaretUp } from '../components/icons';
import { readDefaultWindow } from '../lib/prefs';

const WINDOW_LABELS: Record<TimeWindow, string> = {
  '24h': '24h',
  '7d': '7J',
  '1m': '1M',
  '3m': '3M',
  ytd: 'YTD',
  '1y': '1A',
  all: 'Tout',
};
const CATEGORY_ORDER = ['investissement', 'courant', 'livret', 'crypto', 'crowdlending', 'autre'];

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
  const [showArchived, setShowArchived] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', window, 'all'],
    queryFn: () => api.get<DashboardData>(`/dashboard?window=${window}&category=all`),
  });

  const total = useMemo(
    () => (data ? data.accounts.reduce((s, a) => s + Number(a.valueEur), 0) : 0),
    [data],
  );
  const archivedCount = useMemo(
    () => (data ? data.accounts.filter((a) => a.archived).length : 0),
    [data],
  );
  const groups = useMemo(() => {
    if (!data) return [];
    const visible = showArchived ? data.accounts : data.accounts.filter((a) => !a.archived);
    const by = new Map<string, Account[]>();
    for (const a of visible) {
      const cat = ACCOUNT_CATEGORY[a.type as AccountType] ?? 'autre';
      (by.get(cat) ?? by.set(cat, []).get(cat)!).push(a);
    }
    return CATEGORY_ORDER.filter((c) => by.has(c)).map((cat) => {
      const accts = by.get(cat)!.sort((x, y) => Number(y.valueEur) - Number(x.valueEur));
      const subtotal = accts.reduce((s, a) => s + Number(a.valueEur), 0);
      return { cat, accts, subtotal };
    });
  }, [data, showArchived]);

  if (isLoading || !data) return <p className="text-sm text-ink-faint">Chargement…</p>;

  const changePct = data.change?.pct ?? 0;
  const changeAbs = Number(data.change?.abs ?? 0);
  const chartData = data.series.map((s) => ({ date: s.date, value: Number(s.net) }));

  return (
    <div className="flex flex-col gap-6">
      <Card className="animate-rise">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as 'net' | 'gross')}
            className="rounded-[var(--radius-sm)] bg-transparent py-1 pr-6 font-display text-lg tracking-tight text-ink focus:outline-none"
          >
            <option value="net">Patrimoine net</option>
            <option value="gross">Patrimoine brut</option>
          </select>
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
              <Area type="monotone" dataKey="value" stroke="var(--brand)" strokeWidth={2} fill="url(#pw)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid grid-cols-[360px_1fr] gap-6 max-lg:grid-cols-1">
        {/* Allocation: par actif / type / classe, camembert ou blocs */}
        <AllocationCard accounts={data.accounts} />

        {/* Décomposition groupée par catégorie */}
        <Card className="animate-rise overflow-hidden !p-0">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h3 className="font-display text-lg tracking-tight">Décomposition</h3>
            <div className="flex items-center gap-3">
              {archivedCount > 0 && (
                <button
                  onClick={() => setShowArchived((v) => !v)}
                  className="text-xs text-ink-faint hover:text-ink"
                >
                  {showArchived ? 'Masquer' : 'Afficher'} les archivés ({archivedCount})
                </button>
              )}
              <span className="tnum text-sm font-medium">{formatEur(total)}</span>
            </div>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2 pl-5 font-medium">Compte</th>
                <th className="py-2 text-right font-medium">Part</th>
                <th className="py-2 text-right font-medium">+/- value</th>
                <th className="py-2 pr-5 text-right font-medium">Valeur</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <GroupRows key={g.cat} group={g} total={total} />
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

function GroupRows({
  group,
  total,
}: {
  group: { cat: string; accts: Account[]; subtotal: number };
  total: number;
}) {
  return (
    <>
      <tr className="border-t border-line bg-surface-2/40">
        <td className="py-2.5 pl-5 font-medium">
          {CATEGORY_LABEL[group.cat] ?? group.cat}
          <span className="ml-2 text-xs text-ink-faint">{group.accts.length}</span>
        </td>
        <td className="py-2.5 text-right tnum text-ink-faint">
          {total > 0 ? ((group.subtotal / total) * 100).toFixed(0) : 0}&nbsp;%
        </td>
        <td className="py-2.5" />
        <td className="py-2.5 pr-5 text-right tnum font-semibold">{formatEur(group.subtotal)}</td>
      </tr>
      {group.accts.map((a) => (
        <tr
          key={a.id}
          className={`border-t border-line hover:bg-surface-2 ${a.archived ? 'opacity-55' : ''}`}
        >
          <td className="py-2.5 pl-9">
            <span className="font-medium">{a.name}</span>
            {a.institution && <span className="ml-2 text-xs text-ink-faint">{a.institution}</span>}
            {a.archived && (
              <span className="ml-2 rounded-full border border-line px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-ink-faint">
                Archivé
              </span>
            )}
          </td>
          <td className="py-2.5 text-right tnum text-ink-faint">
            {total > 0 ? ((Number(a.valueEur) / total) * 100).toFixed(1) : 0}&nbsp;%
          </td>
          <td
            className={`py-2.5 text-right tnum ${a.gainAbs !== null ? signClass(Number(a.gainAbs)) : 'text-ink-faint'}`}
          >
            {a.gainAbs !== null
              ? `${Number(a.gainAbs) >= 0 ? '+' : ''}${formatEur(a.gainAbs)}`
              : '—'}
          </td>
          <td className="py-2.5 pr-5 text-right tnum font-medium">{formatEur(a.valueEur)}</td>
        </tr>
      ))}
    </>
  );
}
