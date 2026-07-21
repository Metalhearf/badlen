import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CATEGORY_LABEL, TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Button, Card, Chip, Select } from '../components/ui';
import { IconArrowUp, IconArrowDown, IconCaretUp } from '../components/icons';
import { formatEur, formatPct, signClass } from '../lib/format';
import { ASSET_CLASS_COLOR } from '../lib/assetClasses';
import { readDefaultWindow, readDateFormat, formatDate } from '../lib/prefs';
import { AllocationCard } from '../components/AllocationCard';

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
  const dateFmt = readDateFormat();
  // Ticks compacts: "jj mois" pour le format local, sinon le format préféré.
  const formatTick = (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short' }).format(new Date(v))
      : formatDate(v, dateFmt);

  return (
    <div className="flex flex-col gap-6">
      {/* Net-worth card: gross/net + category + window all live here */}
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
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={category}
              onChange={setCategory}
              options={CATEGORIES.map((c) => ({
                value: c,
                label: c === 'all' ? 'Toutes les catégories' : (CATEGORY_LABEL[c] ?? c),
              }))}
            />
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

      <div className="grid grid-cols-[360px_1fr] gap-6 max-lg:grid-cols-1">
        {/* Allocation par actif / type / classe (composant partagé) */}
        <AllocationCard accounts={data.accounts} />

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
      <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] text-sm">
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
      </div>
    </Card>
  );
}
