import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Card, TextField, Select, CardSkeleton } from '../components/ui';
import { usePersistentState } from '../lib/usePersistentState';
import { formatEur } from '../lib/format';
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from '../lib/assetClasses';
import type { AssetClass } from '@badlen/shared';

interface ProfileData {
  risk: { score: number; byClass: { assetClass: string; pct: number }[] };
  cash: number;
  monthlyExpenses: number;
  monthsCovered: number | null;
  loanMonthly: number;
}

interface Situation {
  birthDate: string;
  pro: string;
  owner: boolean;
  dependents: string;
  salary: string;
  fixedExpenses: string;
  taxRate: string;
}

const DEFAULT_SITUATION: Situation = {
  birthDate: '',
  pro: 'cdi',
  owner: false,
  dependents: '0',
  salary: '',
  fixedExpenses: '',
  taxRate: '',
};

const PRO_OPTIONS = ['cdi', 'cdd', 'interim', 'independant', 'sans_emploi', 'retraite', 'autre'];
// Baseline emergency-fund target (months) by employment stability.
const TARGET_BASE: Record<string, number> = {
  cdi: 4,
  cdd: 6,
  interim: 6,
  independant: 8,
  sans_emploi: 9,
  retraite: 5,
  autre: 5,
};

const num = (s: string): number => {
  const n = Number(String(s).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

function riskBand(score: number): { key: string; color: string } {
  if (score < 25) return { key: 'prudent', color: 'var(--c-cash)' };
  if (score < 50) return { key: 'equilibre', color: 'var(--positive)' };
  if (score < 75) return { key: 'dynamique', color: 'var(--c-bonds)' };
  return { key: 'offensif', color: 'var(--negative)' };
}

export function Profil() {
  const { t } = useTranslation('profile');
  const { data } = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileData>('/profile') });
  const [sit, setSit] = usePersistentState<Situation>('badlen:profile', DEFAULT_SITUATION);
  const set = (patch: Partial<Situation>) => setSit((s) => ({ ...s, ...patch }));

  const age = useMemo(() => {
    if (!sit.birthDate) return null;
    const b = new Date(sit.birthDate);
    if (Number.isNaN(b.getTime())) return null;
    const now = new Date();
    let a = now.getUTCFullYear() - b.getUTCFullYear();
    const m = now.getUTCMonth() - b.getUTCMonth();
    if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) a--;
    return a;
  }, [sit.birthDate]);

  const targetMonths = useMemo(() => {
    let target = TARGET_BASE[sit.pro] ?? 5;
    if (sit.owner) target += 1;
    target += Math.min(num(sit.dependents), 3) * 0.5;
    if (age !== null && age >= 55) target += 1;
    return Math.round(target);
  }, [sit.pro, sit.owner, sit.dependents, age]);

  const band = data ? riskBand(data.risk.score) : null;
  const fixed = num(sit.fixedExpenses);
  const loanMonthly = data?.loanMonthly ?? 0;
  // Monthly need = declared fixed charges + loan payments, else the transaction-derived spend.
  const monthlyNeed = fixed > 0 ? fixed + loanMonthly : (data?.monthlyExpenses ?? 0);
  const covered =
    fixed > 0 && data
      ? monthlyNeed > 0
        ? data.cash / monthlyNeed
        : null
      : (data?.monthsCovered ?? null);
  const matelasStatus =
    covered === null ? null : covered >= targetMonths ? 'good' : covered >= targetMonths * 0.6 ? 'ok' : 'low';
  const statusColor = { good: 'var(--positive)', ok: 'var(--c-cash)', low: 'var(--negative)' };

  const salary = num(sit.salary);
  const debtRatio = salary > 0 && loanMonthly > 0 ? (loanMonthly / salary) * 100 : null;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </header>

      {!data ? (
        <>
          <CardSkeleton lines={3} />
          <CardSkeleton lines={5} />
        </>
      ) : (
        <>
          {/* Risk profile */}
          <Card>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-display text-lg tracking-tight">{t('risk.title')}</h3>
              <span className="text-sm font-medium" style={{ color: band!.color }}>
                {t(`risk.${band!.key}`)} · {Math.round(data.risk.score)}/100
              </span>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full" style={{ width: `${data.risk.score}%`, background: band!.color }} />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
              {data.risk.byClass
                .filter((c) => c.pct >= 0.5)
                .map((c) => (
                  <span key={c.assetClass} className="flex items-center gap-1.5 text-xs text-ink-soft">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ background: ASSET_CLASS_COLOR[c.assetClass as AssetClass] ?? 'var(--c-other)' }}
                    />
                    {ASSET_CLASS_LABEL[c.assetClass as AssetClass] ?? c.assetClass} {c.pct.toFixed(0)} %
                  </span>
                ))}
            </div>
            <p className="mt-3 text-xs text-ink-faint">{t('risk.caption')}</p>
          </Card>

          {/* Situation questionnaire (local) */}
          <Card>
            <h3 className="font-display text-lg tracking-tight">{t('situation.title')}</h3>
            <p className="mt-1 text-xs text-ink-faint">{t('situation.hint')}</p>
            <div className="mt-4 grid grid-cols-2 gap-4 max-md:grid-cols-1">
              <TextField
                id="p-birth"
                type="date"
                label={t('situation.birthDate') + (age !== null ? ` · ${t('situation.age', { age })}` : '')}
                value={sit.birthDate}
                onChange={(e) => set({ birthDate: e.target.value })}
              />
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-ink-soft">{t('situation.pro')}</span>
                <Select
                  fullWidth
                  value={sit.pro}
                  onChange={(v) => set({ pro: v })}
                  options={PRO_OPTIONS.map((p) => ({ value: p, label: t(`situation.pro.${p}`) }))}
                />
              </label>
              <TextField
                id="p-salary"
                type="number"
                label={t('situation.salary')}
                value={sit.salary}
                onChange={(e) => set({ salary: e.target.value })}
              />
              <TextField
                id="p-fixed"
                type="number"
                label={t('situation.fixedExpenses')}
                value={sit.fixedExpenses}
                onChange={(e) => set({ fixedExpenses: e.target.value })}
                placeholder={t('situation.fixedExpensesHint')}
              />
              <TextField
                id="p-tax"
                type="number"
                label={t('situation.taxRate')}
                value={sit.taxRate}
                onChange={(e) => set({ taxRate: e.target.value })}
              />
              <TextField
                id="p-dep"
                type="number"
                label={t('situation.dependents')}
                value={sit.dependents}
                onChange={(e) => set({ dependents: e.target.value })}
              />
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                checked={sit.owner}
                onChange={(e) => set({ owner: e.target.checked })}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              {t('situation.owner')}
            </label>
          </Card>

          {/* Emergency fund */}
          <Card>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-display text-lg tracking-tight">{t('matelas.title')}</h3>
              {matelasStatus && (
                <span className="text-sm font-medium" style={{ color: statusColor[matelasStatus] }}>
                  {t(`matelas.${matelasStatus}`)}
                </span>
              )}
            </div>
            {covered === null ? (
              <p className="mt-2 text-sm text-ink-soft">{t('matelas.coveredUnknown')}</p>
            ) : (
              <>
                <p className="mt-2 font-display text-2xl tabular-nums">
                  {t('matelas.covered', { months: covered.toFixed(1) })}
                </p>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, (covered / targetMonths) * 100)}%`,
                      background: statusColor[matelasStatus!],
                    }}
                  />
                </div>
                <p className="mt-2 text-xs text-ink-faint">
                  {t('matelas.target', { months: targetMonths })} · {t('matelas.cash', { amount: formatEur(data.cash) })} ·{' '}
                  {t('matelas.need', { amount: formatEur(monthlyNeed) })}
                </p>
              </>
            )}
          </Card>

          {/* Debt-to-income */}
          {loanMonthly > 0 && (
            <Card>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-display text-lg tracking-tight">{t('debt.title')}</h3>
                {debtRatio !== null && (
                  <span
                    className="text-sm font-medium"
                    style={{ color: debtRatio <= 35 ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    {debtRatio <= 35 ? t('debt.ok') : t('debt.high')}
                  </span>
                )}
              </div>
              {debtRatio === null ? (
                <p className="mt-2 text-sm text-ink-soft">{t('debt.needIncome')}</p>
              ) : (
                <>
                  <p className="mt-2 font-display text-2xl tabular-nums">
                    {t('debt.ratio', { ratio: debtRatio.toFixed(1) })}
                  </p>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, (debtRatio / 35) * 100)}%`,
                        background: debtRatio <= 35 ? 'var(--positive)' : 'var(--negative)',
                      }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-ink-faint">
                    {t('debt.detail', { loan: formatEur(loanMonthly), income: formatEur(salary) })} {t('debt.ref')}
                  </p>
                </>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
