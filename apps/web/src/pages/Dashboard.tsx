import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation('wealth');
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

  if (isLoading || !data) return <p className="text-sm text-ink-faint">{t('loading')}</p>;

  if (data.accounts.length === 0 && category === 'all') {
    return (
      <div className="flex flex-col gap-6">
        <h2 className="font-display text-3xl tracking-tight">{t('dashboard.title')}</h2>
        <Card className="animate-rise">
          <div className="flex flex-col items-start gap-3 py-8">
            <p className="max-w-prose text-ink-soft">{t('dashboard.empty')}</p>
            <Link to="/comptes">
              <Button>{t('dashboard.addAccount')}</Button>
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
      {/* Top row: net-worth chart (70%) beside allocation (30%), equal height */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-10">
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
          className="h-full lg:col-span-7"
          controls={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={category}
                onChange={setCategory}
                options={CATEGORIES.map((c) => ({
                  value: c,
                  label: c === 'all' ? t('dashboard.allCategories') : (CATEGORY_LABEL[c] ?? c),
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
              <p className="mt-2 text-xs text-ink-faint">{t('dashboard.snapshotNote')}</p>
            ) : null
          }
        />

        {/* Allocation by asset / type / class (shared component) */}
        <AllocationCard accounts={data.accounts} className="h-full lg:col-span-3" />
      </div>

      {/* Accounts (full width) */}
      <AccountsCard accounts={data.accounts} />

      <PerformanceInvestmentsCard perf={perf} />
    </div>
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
  const { t } = useTranslation('wealth');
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
        <h3 className="font-display text-lg tracking-tight">{t('dashAccounts.title')}</h3>
        {archivedCount > 0 && (
          <button
            onClick={() => setShowArchived((v) => !v)}
            className="text-xs text-ink-faint hover:text-ink"
          >
            {showArchived
              ? t('dashAccounts.hideArchived', { count: archivedCount })
              : t('dashAccounts.showArchived', { count: archivedCount })}
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] text-sm">
        <thead>
          <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
            <SortHeader label={t('accountsCol.name')} col="name" sort={sort} onClick={toggleSort} className="text-left pl-5" />
            <SortHeader label={t('accountsCol.institution')} col="institution" sort={sort} onClick={toggleSort} className="text-left" />
            <SortHeader label={t('accountsCol.value')} col="valueEur" sort={sort} onClick={toggleSort} className="text-right" />
            <SortHeader label={t('accountsCol.gain')} col="gainPct" sort={sort} onClick={toggleSort} className="text-right pr-5" />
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
