import { useMemo, useState } from 'react';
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
  Treemap,
  XAxis,
  YAxis,
} from 'recharts';
import { CATEGORY_LABEL, TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Button, Card, Chip } from '../components/ui';
import { IconPie, IconGrid, IconArrowUp, IconArrowDown } from '../components/icons';
import { formatEur, formatPct, signClass } from '../lib/format';
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from '../lib/assetClasses';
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

// Order of the category filter dropdown.
const CATEGORIES = [
  'all',
  'investissement',
  'courant',
  'livret',
  'crypto',
  'crowdlending',
  'autre',
];

interface DashboardData {
  window: TimeWindow;
  category: string;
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
    archived: boolean;
  }[];
  series: { date: string; net: string; gross: string }[];
  change: { startValue: string; endValue: string; abs: string; pct: number } | null;
}

export function Dashboard() {
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);
  const [category, setCategory] = useState('all');
  const [mode, setMode] = useState<'net' | 'gross'>('net');
  const [allocView, setAllocView] = useState<'pie' | 'treemap'>('pie');

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', window, category],
    queryFn: () => api.get<DashboardData>(`/dashboard?window=${window}&category=${category}`),
  });

  if (isLoading || !data) return <p className="text-sm text-ink-faint">Chargement…</p>;

  if (data.accounts.length === 0 && category === 'all') {
    return (
      <div className="flex flex-col gap-6">
        <h2 className="font-display text-3xl tracking-tight">Tableau de bord</h2>
        <Card className="animate-rise">
          <div className="flex flex-col items-start gap-3 py-8">
            <p className="max-w-prose text-ink-soft">
              Aucun compte pour l'instant. Ajoutez un portefeuille crypto ou un compte manuel.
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
  const chartData = data.series.map((s) => ({ date: s.date, value: Number(s[mode]) }));
  const donut = data.allocation;

  return (
    <div className="flex flex-col gap-6">
      {/* Net-worth card: gross/net + category + window all live here */}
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
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-1.5 text-xs text-ink-soft"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c === 'all' ? 'Toutes les catégories' : CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
            <div className="flex gap-1 rounded-full border border-line bg-surface p-1">
              {TIME_WINDOWS.map((w) => (
                <Chip key={w} active={w === window} onClick={() => setWindow(w)}>
                  {WINDOW_LABELS[w]}
                </Chip>
              ))}
            </div>
          </div>
        </div>

        <p className="tnum font-display text-5xl tracking-tight">
          {formatEur(data.netWorth[mode])}
        </p>
        <p className={`mt-1 text-sm tnum ${signClass(changePct)}`}>
          {formatPct(changePct)} · {changeAbs >= 0 ? '+' : ''}
          {formatEur(changeAbs)} sur la période
        </p>

        {data.series.length < 2 && (
          <p className="mt-2 text-xs text-ink-faint">
            L'historique s'étoffe au fil des snapshots quotidiens.
          </p>
        )}

        <div className="mt-4 h-72">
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
        {/* Allocation with pie / treemap toggle */}
        <Card className="animate-rise">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-display text-lg tracking-tight">Allocation</h3>
            <div className="flex gap-1 rounded-[var(--radius-sm)] border border-line p-0.5">
              <button
                onClick={() => setAllocView('pie')}
                aria-label="Camembert"
                className={`rounded p-1.5 ${allocView === 'pie' ? 'bg-surface-2 text-ink' : 'text-ink-faint'}`}
              >
                <IconPie width={16} height={16} />
              </button>
              <button
                onClick={() => setAllocView('treemap')}
                aria-label="Blocs"
                className={`rounded p-1.5 ${allocView === 'treemap' ? 'bg-surface-2 text-ink' : 'text-ink-faint'}`}
              >
                <IconGrid width={16} height={16} />
              </button>
            </div>
          </div>

          {allocView === 'pie' ? (
            <div className="flex items-center gap-6">
              <div className="h-40 w-40 shrink-0">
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
              <AllocLegend donut={donut} />
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <Treemap
                  data={donut.map((d) => ({
                    name: ASSET_CLASS_LABEL[d.assetClass],
                    size: Number(d.valueEur),
                    pct: d.pct,
                    fill: ASSET_CLASS_COLOR[d.assetClass],
                  }))}
                  dataKey="size"
                  stroke="var(--surface)"
                  isAnimationActive={false}
                  content={<TreeCell />}
                />
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* Accounts */}
        <AccountsCard accounts={data.accounts} />
      </div>
    </div>
  );
}

type AcctSortKey = 'name' | 'institution' | 'valueEur' | 'gainPct';

function AccountsCard({ accounts }: { accounts: DashboardData['accounts'] }) {
  const [sort, setSort] = useState<{ key: AcctSortKey; dir: 'asc' | 'desc' }>({
    key: 'valueEur',
    dir: 'desc',
  });
  const [showArchived, setShowArchived] = useState(false);
  const archivedCount = accounts.filter((a) => a.archived).length;

  const rows = useMemo(() => {
    const list = showArchived ? accounts : accounts.filter((a) => !a.archived);
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sort.key === 'name') cmp = a.name.localeCompare(b.name);
      else if (sort.key === 'institution')
        cmp = (a.institution ?? '').localeCompare(b.institution ?? '');
      else if (sort.key === 'valueEur') cmp = Number(a.valueEur) - Number(b.valueEur);
      else cmp = (a.gainPct ?? -Infinity) - (b.gainPct ?? -Infinity);
      return cmp * dir;
    });
  }, [accounts, sort, showArchived]);

  const toggleSort = (key: AcctSortKey) =>
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' },
    );
  const Th = ({ label, col, align = 'left' }: { label: string; col: AcctSortKey; align?: 'left' | 'right' }) => (
    <th className={`py-2.5 font-medium ${align === 'right' ? 'text-right' : 'text-left'} ${col === 'name' ? 'pl-5' : ''} ${col === 'gainPct' ? 'pr-5' : ''}`}>
      <button
        onClick={() => toggleSort(col)}
        className={`inline-flex items-center gap-1 hover:text-ink ${sort.key === col ? 'text-ink' : ''}`}
      >
        {label}
        {sort.key === col &&
          (sort.dir === 'asc' ? (
            <IconArrowUp width={12} height={12} />
          ) : (
            <IconArrowDown width={12} height={12} />
          ))}
      </button>
    </th>
  );

  return (
    <Card className="animate-rise overflow-hidden !p-0">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h3 className="font-display text-lg tracking-tight">Comptes</h3>
        {archivedCount > 0 && (
          <button
            onClick={() => setShowArchived((v) => !v)}
            className="text-xs text-ink-faint hover:text-ink"
          >
            {showArchived ? 'Masquer' : 'Afficher'} les archivés ({archivedCount})
          </button>
        )}
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
            <Th label="Compte" col="name" />
            <Th label="Établissement" col="institution" />
            <Th label="Valeur" col="valueEur" align="right" />
            <Th label="+/- value" col="gainPct" align="right" />
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr
              key={a.id}
              className={`border-b border-line last:border-0 hover:bg-surface-2 ${a.archived ? 'opacity-55' : ''}`}
            >
              <td className="py-3 pl-5">
                <span
                  className="mr-3 inline-block h-2 w-2 rounded-full align-middle"
                  style={{ background: ASSET_CLASS_COLOR[a.assetClass] }}
                />
                <span className="font-medium">{a.name}</span>
                {a.archived && (
                  <span className="ml-2 rounded-full border border-line px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-ink-faint">
                    Archivé
                  </span>
                )}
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
  );
}

function AllocLegend({ donut }: { donut: DashboardData['allocation'] }) {
  return (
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
  );
}

interface TreeCellProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  pct?: number;
  fill?: string;
}

function TreeCell({ x = 0, y = 0, width = 0, height = 0, name, pct, fill }: TreeCellProps) {
  const show = width > 54 && height > 26;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill={fill} rx={4} />
      {show && (
        <>
          <text x={x + 8} y={y + 18} fill="var(--paper)" fontSize={12} fontWeight={600}>
            {name}
          </text>
          <text x={x + 8} y={y + 34} fill="var(--paper)" fontSize={11} opacity={0.85}>
            {pct?.toFixed(0)} %
          </text>
        </>
      )}
    </g>
  );
}
