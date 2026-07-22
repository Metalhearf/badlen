import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type AssetClass, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Chip } from '../components/ui';
import { AllocationCard } from '../components/AllocationCard';
import { AccountsManager } from '../components/AccountsManager';
import { NetWorthChartCard } from '../components/NetWorthChartCard';
import { readDefaultWindow } from '../lib/prefs';
import { WINDOW_LABELS_SHORT } from '../lib/windows';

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
  const { t } = useTranslation('wealth');
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);
  const [mode, setMode] = useState<'net' | 'gross'>('net');
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', window, 'all'],
    queryFn: () => api.get<DashboardData>(`/dashboard?window=${window}&category=all`),
  });

  if (isLoading || !data) return <p className="text-sm text-ink-faint">{t('loading')}</p>;

  const changePct = data.change?.pct ?? 0;
  const changeAbs = Number(data.change?.abs ?? 0);
  const chartData = data.series.map((s) => ({ date: s.date, value: Number(s.net) }));

  return (
    <div className="flex flex-col gap-6">
      {/* Top row: net worth chart (70%) beside allocation (30%) on wide screens */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-10">
        <div className="lg:col-span-7">
          <NetWorthChartCard
            mode={mode}
            onModeChange={setMode}
            netWorthValue={data.netWorth[mode]}
            changeAbs={changeAbs}
            changePct={changePct}
            window={window}
            chartData={chartData}
            gradientId="pw"
            chartHeightClass="h-64"
            controls={
              <div className="flex gap-1 rounded-full border border-line bg-surface p-1">
                {TIME_WINDOWS.map((w) => (
                  <Chip key={w} active={w === window} onClick={() => setWindow(w)}>
                    {WINDOW_LABELS_SHORT[w]}
                  </Chip>
                ))}
              </div>
            }
          />
        </div>
        <div className="lg:col-span-3">
          <AllocationCard accounts={data.accounts} />
        </div>
      </div>

      {/* Account management (edit, add, archive) */}
      <AccountsManager />
    </div>
  );
}
