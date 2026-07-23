import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { Card, TextField, Select, CardSkeleton } from '../../components/ui';
import { formatEur } from '../../lib/format';
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from '../../lib/assetClasses';
import { PRO_OPTIONS, riskBand, deriveProfile, STATUS_COLOR, type ProfileData, type Situation } from '../../lib/profile';
import type { AssetClass } from '@badlen/shared';

// The questionnaire form keeps strings for the inputs; parsed to a Situation on save.
interface Form {
  birthDate: string;
  pro: string;
  owner: boolean;
  dependents: string;
  salary: string;
  fixedExpenses: string;
  taxRate: string;
}
const EMPTY_FORM: Form = {
  birthDate: '',
  pro: 'cdi',
  owner: false,
  dependents: '0',
  salary: '',
  fixedExpenses: '',
  taxRate: '',
};
const num = (s: string): number | undefined => {
  const t = s.trim();
  if (!t) return undefined;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};
function toForm(s: Situation | null): Form {
  if (!s) return EMPTY_FORM;
  const str = (v: number | undefined) => (v === undefined || v === null ? '' : String(v));
  return {
    birthDate: s.birthDate ?? '',
    pro: s.pro ?? 'cdi',
    owner: Boolean(s.owner),
    dependents: str(s.dependents),
    salary: str(s.salary),
    fixedExpenses: str(s.fixedExpenses),
    taxRate: str(s.taxRate),
  };
}
function toSituation(f: Form): Situation {
  return {
    birthDate: f.birthDate || undefined,
    pro: f.pro,
    owner: f.owner,
    dependents: num(f.dependents),
    salary: num(f.salary),
    fixedExpenses: num(f.fixedExpenses),
    taxRate: num(f.taxRate),
  };
}

export function ProfilTab() {
  const { t } = useTranslation('profile');
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileData>('/profile') });
  const [form, setForm] = useState<Form>(EMPTY_FORM);

  // Seed the form once from the server-stored situation.
  useEffect(() => {
    if (data) setForm(toForm(data.situation));
  }, [data]);

  const save = useMutation({
    mutationFn: (f: Form) => api.put<ProfileData>('/profile', toSituation(f)),
    onSuccess: (fresh) => qc.setQueryData(['profile'], fresh),
  });
  // Persist on field blur / immediate for select+checkbox.
  const commit = (next: Form) => save.mutate(next);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  if (!data) {
    return (
      <div className="flex flex-col gap-4">
        <CardSkeleton lines={3} />
        <CardSkeleton lines={5} />
      </div>
    );
  }

  const band = riskBand(data.risk.score);
  const sit = toSituation(form);
  const d = deriveProfile(data, sit);

  return (
    <div className="flex flex-col gap-4">
      {/* Risk profile */}
      <Card>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-display text-lg tracking-tight">{t('risk.title')}</h3>
          <span className="text-sm font-medium" style={{ color: band.color }}>
            {t(`risk.${band.key}`)} · {Math.round(data.risk.score)}/100
          </span>
        </div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full" style={{ width: `${data.risk.score}%`, background: band.color }} />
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

      {/* Situation questionnaire (stored server-side) */}
      <Card>
        <h3 className="font-display text-lg tracking-tight">{t('situation.title')}</h3>
        <p className="mt-1 text-xs text-ink-faint">{t('situation.serverHint')}</p>
        <div className="mt-4 grid grid-cols-2 gap-4 max-md:grid-cols-1">
          <TextField
            id="p-birth"
            type="date"
            label={t('situation.birthDate') + (d.age !== null ? ` · ${t('situation.age', { age: d.age })}` : '')}
            value={form.birthDate}
            onChange={(e) => set({ birthDate: e.target.value })}
            onBlur={() => commit(form)}
          />
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-ink-soft">{t('situation.pro')}</span>
            <Select
              fullWidth
              value={form.pro}
              onChange={(v) => {
                const next = { ...form, pro: v };
                setForm(next);
                commit(next);
              }}
              options={PRO_OPTIONS.map((p) => ({ value: p, label: t(`situation.pro.${p}`) }))}
            />
          </label>
          <TextField
            id="p-salary"
            type="number"
            label={t('situation.salary')}
            value={form.salary}
            onChange={(e) => set({ salary: e.target.value })}
            onBlur={() => commit(form)}
          />
          <TextField
            id="p-fixed"
            type="number"
            label={t('situation.fixedExpenses')}
            value={form.fixedExpenses}
            onChange={(e) => set({ fixedExpenses: e.target.value })}
            onBlur={() => commit(form)}
            placeholder={t('situation.fixedExpensesHint')}
          />
          <TextField
            id="p-tax"
            type="number"
            label={t('situation.taxRate')}
            value={form.taxRate}
            onChange={(e) => set({ taxRate: e.target.value })}
            onBlur={() => commit(form)}
          />
          <TextField
            id="p-dep"
            type="number"
            label={t('situation.dependents')}
            value={form.dependents}
            onChange={(e) => set({ dependents: e.target.value })}
            onBlur={() => commit(form)}
          />
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
          <input
            type="checkbox"
            checked={form.owner}
            onChange={(e) => {
              const next = { ...form, owner: e.target.checked };
              setForm(next);
              commit(next);
            }}
            className="h-4 w-4 accent-[var(--brand)]"
          />
          {t('situation.owner')}
        </label>
      </Card>

      {/* Emergency fund */}
      <Card>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-display text-lg tracking-tight">{t('matelas.title')}</h3>
          {d.matelasStatus && (
            <span className="text-sm font-medium" style={{ color: STATUS_COLOR[d.matelasStatus] }}>
              {t(`matelas.${d.matelasStatus}`)}
            </span>
          )}
        </div>
        {d.covered === null ? (
          <p className="mt-2 text-sm text-ink-soft">{t('matelas.coveredUnknown')}</p>
        ) : (
          <>
            <p className="mt-2 font-display text-2xl tabular-nums">
              {t('matelas.covered', { months: d.covered.toFixed(1) })}
            </p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.min(100, (d.covered / d.targetMonths) * 100)}%`, background: STATUS_COLOR[d.matelasStatus!] }}
              />
            </div>
            <p className="mt-2 text-xs text-ink-faint">
              {t('matelas.target', { months: d.targetMonths })} · {t('matelas.cash', { amount: formatEur(data.cash) })} ·{' '}
              {t('matelas.need', { amount: formatEur(d.monthlyNeed) })}
            </p>
          </>
        )}
      </Card>

      {/* Debt-to-income */}
      {data.loanMonthly > 0 && (
        <Card>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-display text-lg tracking-tight">{t('debt.title')}</h3>
            {d.debtRatio !== null && (
              <span className="text-sm font-medium" style={{ color: d.debtRatio <= 35 ? 'var(--positive)' : 'var(--negative)' }}>
                {d.debtRatio <= 35 ? t('debt.ok') : t('debt.high')}
              </span>
            )}
          </div>
          {d.debtRatio === null ? (
            <p className="mt-2 text-sm text-ink-soft">{t('debt.needIncome')}</p>
          ) : (
            <>
              <p className="mt-2 font-display text-2xl tabular-nums">{t('debt.ratio', { ratio: d.debtRatio.toFixed(1) })}</p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.min(100, (d.debtRatio / 35) * 100)}%`, background: d.debtRatio <= 35 ? 'var(--positive)' : 'var(--negative)' }}
                />
              </div>
              <p className="mt-2 text-xs text-ink-faint">
                {t('debt.detail', { loan: formatEur(data.loanMonthly), income: formatEur(sit.salary ?? 0) })} {t('debt.ref')}
              </p>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
