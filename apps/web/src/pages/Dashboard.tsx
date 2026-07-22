import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { clsx } from 'clsx';
import { CATEGORY_LABEL, TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Button, Card, Chip, Select } from '../components/ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import {
  perfPct,
  perfPctSigned,
  perfNum2,
  type PerformanceData,
} from '../lib/performance';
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

  const { data: perf } = useQuery({
    queryKey: ['analytics', 'performance'],
    queryFn: () => api.get<PerformanceData>('/analytics/performance'),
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
        {/* Allocation by asset / type / class (shared component) */}
        <AllocationCard accounts={data.accounts} />

        {/* Accounts */}
        <AccountsCard accounts={data.accounts} />
      </div>

      <PerformanceInvestmentsCard perf={perf} />
    </div>
  );
}

/**
 * Performance metrics for the invested portfolio (stocks and funds), not the
 * global net worth. Compact tile grid, null values shown as a dash.
 */
function PerformanceInvestmentsCard({ perf }: { perf: PerformanceData | undefined }) {
  const s = perf?.summary;
  const gainClass = s?.unrealizedGain != null ? signClass(s.unrealizedGain) : 'text-ink';

  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-lg tracking-tight">Performance des investissements</h3>
        <span className="text-xs uppercase tracking-wider text-ink-faint">
          Portefeuille investi (Actions &amp; Fonds)
        </span>
      </div>

      {!perf ? (
        <p className="py-6 text-sm text-ink-faint">Chargement des performances…</p>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
            <StatTile
              label="Investi"
              value={formatEur(s!.contributionsNet ?? 0)}
              info="Total net que vous avez placé (achats moins ventes), hors plus-values."
            />
            <StatTile
              label="Valeur investie"
              value={formatEur(s!.investedValue ?? 0)}
              info="Valeur de marché actuelle de vos titres (Actions & Fonds)."
            />
            <StatTile
              label="Plus-value latente"
              value={s!.unrealizedGain != null ? formatEur(s!.unrealizedGain) : '—'}
              valueClass={gainClass}
              sub={s!.unrealizedGainPct != null ? formatPct(s!.unrealizedGainPct) : undefined}
              info="Gain non réalisé: valeur actuelle moins le montant investi (tant que vous n'avez pas vendu)."
            />
            <StatTile
              label="TRI"
              value={perfPctSigned(s!.tri)}
              valueClass={s!.tri != null ? signClass(s!.tri) : 'text-ink'}
              info="Taux de rendement interne (pondéré par l'argent): rendement annualisé qui tient compte de la date et du montant de chaque apport. Répond à: combien mon argent m'a-t-il vraiment rapporté ?"
            />
            <StatTile
              label="TTWR"
              value={perfPctSigned(s!.ttwr)}
              valueClass={s!.ttwr != null ? signClass(s!.ttwr) : 'text-ink'}
              info="Rendement pondéré dans le temps: la performance pure du portefeuille, neutralisée des apports et retraits. Sert à se comparer à un indice."
            />
            <StatTile
              label="Volatilité"
              value={perfPct(s!.volatility)}
              info="Amplitude des variations mensuelles, annualisée. Plus c'est élevé, plus ça bouge (risque)."
            />
            <StatTile
              label="Sharpe"
              value={perfNum2(s!.sharpe)}
              info="Rendement au-delà du taux sans risque, rapporté au risque pris. Plus c'est haut, meilleur est le rapport rendement/risque (> 1 = bon)."
            />
          </div>
          {perf.note && <p className="mt-4 text-xs text-ink-faint">{perf.note}</p>}
        </>
      )}
    </Card>
  );
}

function StatTile({
  label,
  value,
  valueClass = 'text-ink',
  sub,
  info,
}: {
  label: string;
  value: string;
  valueClass?: string;
  sub?: string;
  info?: string;
}) {
  return (
    <div className="rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3.5">
      <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
        {info && (
          <span
            title={info}
            aria-label={info}
            className="grid h-3.5 w-3.5 cursor-help place-items-center rounded-full border border-line-strong text-[9px] font-semibold normal-case text-ink-faint"
          >
            i
          </span>
        )}
      </p>
      <p className={clsx('mt-1.5 font-display text-2xl tracking-tight tnum', valueClass)}>{value}</p>
      {sub && <p className={clsx('mt-0.5 text-xs tnum', valueClass)}>{sub}</p>}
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
