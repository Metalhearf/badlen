import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CATEGORY_LABEL, TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Button, Card, Chip, Select } from '../components/ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import { readDefaultWindow } from '../lib/prefs';
import { WINDOW_LABELS_SHORT } from '../lib/windows';
import { AllocationCard } from '../components/AllocationCard';
import { NetWorthChartCard } from '../components/NetWorthChartCard';
import {
  useAccountSort,
  SortHeader,
  AccountColorDot,
  ArchivedBadge,
} from '../components/accountsTable';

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

  return (
    <div className="flex flex-col gap-6">
      {/* Net-worth card: gross/net + category + window all live here */}
      <NetWorthChartCard
        mode={mode}
        onModeChange={setMode}
        netWorthValue={data.netWorth[mode]}
        changeAbs={changeAbs}
        changePct={changePct}
        window={window}
        chartData={chartData}
        gradientId="nw"
        chartHeightClass="h-72"
        showDots
        controls={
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
                  {WINDOW_LABELS_SHORT[w]}
                </Chip>
              ))}
            </div>
          </div>
        }
        note={
          data.series.length < 2 ? (
            <p className="mt-2 text-xs text-ink-faint">
              L'historique s'étoffe au fil des snapshots quotidiens.
            </p>
          ) : null
        }
      />

      <div className="grid grid-cols-[360px_1fr] gap-6 max-lg:grid-cols-1">
        {/* Allocation par actif / type / classe (composant partagé) */}
        <AllocationCard accounts={data.accounts} />

        {/* Accounts */}
        <AccountsCard accounts={data.accounts} />
      </div>
    </div>
  );
}

function AccountsCard({ accounts }: { accounts: DashboardData['accounts'] }) {
  const { sort, toggleSort, sortAccounts } = useAccountSort();
  const [showArchived, setShowArchived] = useState(false);
  const archivedCount = accounts.filter((a) => a.archived).length;

  const rows = useMemo(() => {
    const list = showArchived ? accounts : accounts.filter((a) => !a.archived);
    return sortAccounts(list);
  }, [accounts, sortAccounts, showArchived]);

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
            <SortHeader label="Compte" col="name" sort={sort} onClick={toggleSort} className="text-left pl-5" />
            <SortHeader label="Établissement" col="institution" sort={sort} onClick={toggleSort} className="text-left" />
            <SortHeader label="Valeur" col="valueEur" sort={sort} onClick={toggleSort} className="text-right" />
            <SortHeader label="+/- value" col="gainPct" sort={sort} onClick={toggleSort} className="text-right pr-5" />
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr
              key={a.id}
              className={`border-b border-line last:border-0 hover:bg-surface-2 ${a.archived ? 'opacity-55' : ''}`}
            >
              <td className="py-3 pl-5">
                <AccountColorDot assetClass={a.assetClass} />
                <span className="font-medium">{a.name}</span>
                {a.archived && <ArchivedBadge />}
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
