import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { Card, TextField, Select, CardSkeleton } from '../../components/ui';
import { PRO_OPTIONS, ageFrom, type ProfileData, type Situation } from '../../lib/profile';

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
// Birth date is displayed/typed as DD/MM/YYYY (native date inputs follow the
// browser locale, which can be MM/DD); stored internally as ISO YYYY-MM-DD.
const isoToFr = (iso?: string): string => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : '';
};
const frToIso = (fr: string): string | undefined => {
  const m = fr.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (!m) return undefined;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? undefined : iso;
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

/** Reglages > Profil: only the personal situation questionnaire (stored server-side).
 * The derived risk / emergency-fund / debt views live on Synthese. */
export function ProfilTab() {
  const { t } = useTranslation('profile');
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileData>('/profile') });
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [birthText, setBirthText] = useState('');

  useEffect(() => {
    if (data) {
      const f = toForm(data.situation);
      setForm(f);
      setBirthText(isoToFr(f.birthDate));
    }
  }, [data]);

  const save = useMutation({
    mutationFn: (f: Form) => api.put<ProfileData>('/profile', toSituation(f)),
    onSuccess: (fresh) => qc.setQueryData(['profile'], fresh),
  });
  const commit = (next: Form) => save.mutate(next);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  if (!data) return <CardSkeleton lines={5} />;

  const age = ageFrom(form.birthDate);

  return (
    <Card>
      <h3 className="font-display text-lg tracking-tight">{t('situation.title')}</h3>
      <p className="mt-1 text-xs text-ink-faint">{t('situation.serverHint')}</p>
      <div className="mt-4 grid grid-cols-2 gap-4 max-md:grid-cols-1">
        <TextField
          id="p-birth"
          inputMode="numeric"
          placeholder={t('situation.birthDatePlaceholder')}
          label={t('situation.birthDate') + (age !== null ? ` · ${t('situation.age', { age })}` : '')}
          value={birthText}
          onChange={(e) => {
            setBirthText(e.target.value);
            set({ birthDate: frToIso(e.target.value) ?? '' });
          }}
          onBlur={() => commit({ ...form, birthDate: frToIso(birthText) ?? '' })}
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
  );
}
