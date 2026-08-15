import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { Card, TextField, DateField, Select, CardSkeleton } from '../../components/ui';
import { LoadError } from '../../components/LoadError';
import { PRO_OPTIONS, ageFrom, type ProfileData, type Situation } from '../../lib/profile';

// The questionnaire form keeps strings for the inputs; parsed to a Situation on save.
interface Form {
  birthDate: string;
  pro: string;
  dependents: string;
  salary: string;
  fixedExpenses: string;
  taxRate: string;
}
const EMPTY_FORM: Form = {
  birthDate: '',
  pro: 'cdi',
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
    dependents: num(f.dependents),
    salary: num(f.salary),
    fixedExpenses: num(f.fixedExpenses),
    taxRate: num(f.taxRate),
  };
}

/**
 * Settings > You: only the personal situation questionnaire, stored server-side.
 *
 * The safety cushion used to be asked here, as a number of months, and it left whole:
 * it is a goal now, and it lives on /objectifs with its own two figures, its funding
 * account and its states. What it used to write, `targetMonthsOverride`, is still what
 * the Synthèse tile reads, and the cushion writes it from there, so this form has one
 * fewer field and the tile lost nothing. The derived risk, emergency-fund and debt
 * views stay on the Dashboard.
 */
export function ProfileTab() {
  const { t } = useTranslation('profile');
  const qc = useQueryClient();
  const { user, refresh } = useAuth();
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['profile'],
    queryFn: () => api.get<ProfileData>('/profile'),
  });
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');

  useEffect(() => {
    if (data) setForm(toForm(data.situation));
  }, [data]);
  useEffect(() => {
    setFirstName(user?.firstName ?? '');
    setLastName(user?.lastName ?? '');
  }, [user?.firstName, user?.lastName]);

  /**
   * Every field of this card saves on blur, with nothing to click and nothing to
   * confirm, so a refusal that says nothing leaves a reader believing a value was
   * kept. Which is what the demonstration account meets on all of them.
   */
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveFailed = (e: unknown) =>
    setSaveError(e instanceof ApiError ? e.message : t('situation.saveFailed'));

  const save = useMutation({
    mutationFn: (f: Form) => api.put<ProfileData>('/profile', toSituation(f)),
    onSuccess: (fresh) => {
      setSaveError(null);
      qc.setQueryData(['profile'], fresh);
    },
    onError: saveFailed,
  });
  const commit = (next: Form) => save.mutate(next);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  // Names live on the user (not the questionnaire); saved via /auth/me on blur.
  const saveName = useMutation({
    mutationFn: (patch: { firstName: string; lastName: string }) => api.patch('/auth/me', patch),
    onSuccess: () => {
      setSaveError(null);
      void refresh();
    },
    onError: saveFailed,
  });
  const commitName = () => {
    if (firstName !== (user?.firstName ?? '') || lastName !== (user?.lastName ?? '')) {
      saveName.mutate({ firstName, lastName });
    }
  };

  // A skeleton that will never be filled is a promise this card cannot keep.
  if (isError && !data)
    return (
      <Card>
        <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
      </Card>
    );
  if (!data) return <CardSkeleton lines={5} />;

  const age = ageFrom(form.birthDate);

  return (
    <Card>
      <h2 className="font-display text-lg tracking-tight">{t('situation.title')}</h2>
      {/* What these fields are for, before where they are kept. On a new account this
          card is eight empty boxes asking for a salary and a birth date, and the only
          line above them answered a question nobody had yet: which device they sync to.
          The reason to fill them is the one a reader needs first. */}
      <p className="mt-1 text-sm text-ink-soft">{t('situation.purpose')}</p>
      <p className="mt-1 text-xs text-ink-faint">{t('situation.serverHint')}</p>
      {saveError && (
        <p role="alert" className="mt-2 text-sm text-negative">
          {saveError}
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-4 max-md:grid-cols-1">
        <TextField
          id="p-first"
          label={t('situation.firstName')}
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          onBlur={commitName}
          autoComplete="given-name"
        />
        <TextField
          id="p-last"
          label={t('situation.lastName')}
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          onBlur={commitName}
          autoComplete="family-name"
        />
        <DateField
          id="p-birth"
          label={
            t('situation.birthDate') + (age !== null ? ` · ${t('situation.age', { age })}` : '')
          }
          value={form.birthDate}
          onChange={(iso) => set({ birthDate: iso })}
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
    </Card>
  );
}
