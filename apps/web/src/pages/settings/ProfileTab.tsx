import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { Card, TextField, DateField, Select, CardSkeleton } from '../../components/ui';
import { InfoDot } from '../../components/HoverCard';
import {
  PRO_OPTIONS,
  ageFrom,
  deriveProfile,
  targetWhy,
  type ProfileData,
  type Situation,
} from '../../lib/profile';

// The questionnaire form keeps strings for the inputs; parsed to a Situation on save.
interface Form {
  birthDate: string;
  pro: string;
  dependents: string;
  salary: string;
  fixedExpenses: string;
  taxRate: string;
  targetMonths: string;
}
const EMPTY_FORM: Form = {
  birthDate: '',
  pro: 'cdi',
  dependents: '0',
  salary: '',
  fixedExpenses: '',
  taxRate: '',
  targetMonths: '',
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
    targetMonths: str(s.targetMonthsOverride),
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
    // Empty means "derive it", which is `undefined` rather than 0: the DTO floors
    // this at 1, and 0 would assert that no emergency fund is fine.
    targetMonthsOverride: num(f.targetMonths),
  };
}

/** Settings > Profile: only the personal situation questionnaire (stored server-side).
 * The derived risk / emergency-fund / debt views live on the Dashboard. */
export function ProfileTab() {
  const { t } = useTranslation('profile');
  const qc = useQueryClient();
  const { user, refresh } = useAuth();
  const { data } = useQuery({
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

  const save = useMutation({
    mutationFn: (f: Form) => api.put<ProfileData>('/profile', toSituation(f)),
    onSuccess: (fresh) => qc.setQueryData(['profile'], fresh),
  });
  const commit = (next: Form) => save.mutate(next);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  // Names live on the user (not the questionnaire); saved via /auth/me on blur.
  const saveName = useMutation({
    mutationFn: (patch: { firstName: string; lastName: string }) => api.patch('/auth/me', patch),
    onSuccess: () => void refresh(),
  });
  const commitName = () => {
    if (firstName !== (user?.firstName ?? '') || lastName !== (user?.lastName ?? '')) {
      saveName.mutate({ firstName, lastName });
    }
  };

  if (!data) return <CardSkeleton lines={5} />;

  const age = ageFrom(form.birthDate);

  // The target this field falls back to when it is left empty. Computed here, from the
  // situation the form already holds, rather than asked of the server: `deriveProfile` is
  // the same function the dashboard tile calls, so the figure named under the field and
  // the figure acted upon cannot disagree, and it follows the inputs live as profession,
  // dependents or the birth date move it. `owner` is not one of those inputs: the server
  // derives it from owning a residence principale, so it is read off the loaded copy.
  // `targetMonthsOverride` is cleared on purpose, since what this line names is the
  // derived figure, including while the reader has replaced it with one of their own.
  const derivedSituation: Situation = {
    ...toSituation(form),
    owner: data.situation?.owner,
    targetMonthsOverride: undefined,
  };
  const derived = deriveProfile(data, derivedSituation);
  const derivedTargetMonths = derived.targetMonths;
  const targetIsStated = form.targetMonths.trim() !== '';

  return (
    <Card>
      <h2 className="font-display text-lg tracking-tight">{t('situation.title')}</h2>
      <p className="mt-1 text-xs text-ink-faint">{t('situation.serverHint')}</p>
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
        {/* The one field whose whole point is to be left empty, and the only one that
            never said what leaving it empty gets you. The figure now sits under it, in
            prose rather than as a placeholder: a placeholder holding a number would read
            as an entered value and make the field look filled, and it would also vanish
            the moment the reader types, which is exactly when knowing what is being
            replaced matters. Two wordings, so "empty, therefore computed" stays visibly
            different from "decided by me". */}
        <div>
          <TextField
            id="p-target-months"
            type="number"
            label={t('situation.targetMonths')}
            value={form.targetMonths}
            onChange={(e) => set({ targetMonths: e.target.value })}
            onBlur={() => commit(form)}
            aria-describedby="p-target-months-derived"
          />
          <p id="p-target-months-derived" className="mt-1.5 text-xs text-ink-faint">
            {t(`situation.targetMonths${targetIsStated ? 'Stated' : 'Derived'}Pre`)}
            {/* The one part of this sentence that came out of the reader's own answers,
                so it does not read as the generic help text around it: a step up in
                weight and the body ink instead of the faint ink. Not an accent colour:
                `--brand` here would read as a link and `--negative` as a warning, and
                this is neither. Deliberately not a `<strong>`: the emphasis is that the
                figure is computed, which is a visual cue and not one a screen reader
                should announce as importance. The sentence around it stays faint in both
                wordings, so "empty, therefore computed" still reads differently from
                "decided by me" and the field never looks filled when it is not. */}
            <span className="font-medium text-ink">
              {t('situation.targetMonthsValue', { months: derivedTargetMonths })}
            </span>
            {t(`situation.targetMonths${targetIsStated ? 'Stated' : 'Derived'}Post`)}{' '}
            {/* What moved it there, in the words the Synthèse tile already uses. An
                InfoDot rather than a second line: this is a form, and the mark sits
                inside the paragraph the field points at with `aria-describedby`, so its
                text is read out with the field as well as reachable on its own by tab. */}
            <InfoDot text={targetWhy(t, derivedSituation, derived)} />
          </p>
        </div>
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
