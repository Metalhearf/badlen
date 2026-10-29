import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Trans, useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useAuth } from '../../auth/AuthProvider';
import {
  Button,
  Card,
  TextField,
  DateField,
  Refusal,
  Select,
  CardSkeleton,
} from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { LoadError } from '../../components/LoadError';
import { DemoLock } from '../../components/DemoLock';
import { PRO_OPTIONS, ageFrom, type ProfileData, type Situation } from '../../lib/profile';
import { countInput, decimalNumber } from '../../lib/decimal';
import { legalRetirementAge } from '@badlen/shared';
import { activeLocale } from '../../lib/format';

// The questionnaire form keeps strings for the inputs; parsed to a Situation on save.
interface Form {
  birthDate: string;
  pro: string;
  dependents: string;
  salary: string;
  fixedExpenses: string;
  taxRate: string;
  retirementAge: string;
}
const EMPTY_FORM: Form = {
  birthDate: '',
  pro: '',
  dependents: '',
  salary: '',
  fixedExpenses: '',
  taxRate: '',
  retirementAge: '',
};
// In the order they sit on the card, so a refusal names the first one the reader meets;
// `true` marks a whole count.
const NUMBER_FIELDS = [
  ['salary', false],
  ['fixedExpenses', false],
  ['taxRate', false],
  ['dependents', true],
  ['retirementAge', true],
] as const;
function toForm(s: Situation | null): Form {
  if (!s) return EMPTY_FORM;
  const str = (v: number | undefined) => (v === undefined || v === null ? '' : String(v));
  return {
    birthDate: s.birthDate ?? '',
    pro: s.pro ?? '',
    dependents: str(s.dependents),
    salary: str(s.salary),
    fixedExpenses: str(s.fixedExpenses),
    taxRate: str(s.taxRate),
    retirementAge: str(s.retirementAge),
  };
}
function toSituation(f: Form): Situation {
  return {
    birthDate: f.birthDate || undefined,
    pro: f.pro || undefined,
    dependents: countInput(f.dependents),
    salary: decimalNumber(f.salary, activeLocale()),
    fixedExpenses: decimalNumber(f.fixedExpenses, activeLocale()),
    taxRate: decimalNumber(f.taxRate, activeLocale()),
    retirementAge: countInput(f.retirementAge),
  };
}
const sameForm = (a: Form, b: Form) =>
  (Object.keys(EMPTY_FORM) as (keyof Form)[]).every((k) => a[k] === b[k]);

/**
 * Which figures read this field, and where each one can be seen at work.
 *
 * The shape says which figure and the colour never does. `--brand` is the one
 * verdict-free accent clearing 3:1 on all twenty-four appearances; the asset-class ramp
 * fails that floor on up to eleven of them, and `--positive`, `--negative` and `--gold`
 * are this app's three bands of a verdict, which a form field has not earned. So a second
 * figure gets a second shape rather than a second hue, which also tells the two apart for
 * a reader who cannot separate two tints.
 *
 * Ten pixels and not the eight the rest of the app spends on a dot: measured in Chromium,
 * a square of 8px keeps one fully opaque pixel per corner against the disc it has to
 * differ from, which is antialiasing rather than a corner, and 10px keeps three.
 * `usageMarks.test.ts` holds the colour, the shapes and the size.
 */
const FIGURES = {
  cushion: { shape: 'rounded-full' },
  debt: { shape: '' },
} as const;
type Figure = keyof typeof FIGURES;

/** Where a legend sentence leads, keyed by the tag it wraps the screen's name in. */
const SCREENS = {
  dashboard: { to: '/', name: 'common:nav.dashboard' },
  goals: { to: '/objectifs#matelas', name: 'common:nav.goals' },
} as const;
const MARK = 'inline-block h-2.5 w-2.5 bg-brand';

function UsageMarks({ figures }: { figures: Figure[] }) {
  const { t } = useTranslation('profile');
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5">
      {figures.map((f) => {
        const name = t(`situation.uses.${f}`);
        return (
          <span
            key={f}
            role="img"
            aria-label={name}
            title={name}
            className={clsx(MARK, FIGURES[f].shape)}
          />
        );
      })}
    </span>
  );
}

/** What the reader typed and has not sent yet. */
interface Draft {
  form: Form;
  firstName: string;
  lastName: string;
}
const DRAFT_KEY = qk.profileDraft();

/**
 * Settings > You: only the personal situation questionnaire, stored server-side.
 *
 * The safety cushion is not asked here as a number of months: it is a goal, and it lives
 * on /objectifs with its own figures and its funding account. What it writes,
 * `targetMonthsOverride`, is what the Synthèse tile reads, so this form carries no field
 * for it and the tile still has its number.
 */
export function ProfileTab() {
  const { t } = useTranslation('profile');
  const qc = useQueryClient();
  const { user, refresh } = useAuth();
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: qk.profile(),
    queryFn: () => api.get<ProfileData>('/profile'),
  });
  /**
   * The typing that has not been saved yet, kept for as long as the session lasts.
   *
   * Saving on click rather than on blur protects the stored value from a mistyped figure,
   * and this closes the hole that opens: a reader who types and walks away to another
   * settings tab. The query cache is the store because it lives exactly as long as it
   * should, emptied on logout, so a second reader on the same browser never inherits the
   * first one's unsaved figures. `beforeunload` below covers the tab going away entirely.
   */
  const restored = qc.getQueryData<Draft>(DRAFT_KEY) ?? null;
  const [form, setForm] = useState<Form>(restored?.form ?? EMPTY_FORM);
  const [firstName, setFirstName] = useState(restored?.firstName ?? user?.firstName ?? '');
  const [lastName, setLastName] = useState(restored?.lastName ?? user?.lastName ?? '');
  // What the server last confirmed, which is what "modified" is measured against.
  const [saved, setSaved] = useState<Form>(EMPTY_FORM);
  const hasDraft = useRef(restored !== null);

  useEffect(() => {
    if (!data) return;
    const fresh = toForm(data.situation);
    setSaved(fresh);
    // A draft is the reader's own typing and outranks what the fetch brings back.
    if (hasDraft.current) return;
    setForm(fresh);
  }, [data]);
  useEffect(() => {
    if (hasDraft.current) return;
    setFirstName(user?.firstName ?? '');
    setLastName(user?.lastName ?? '');
  }, [user?.firstName, user?.lastName]);

  const dirty =
    !sameForm(form, saved) ||
    firstName !== (user?.firstName ?? '') ||
    lastName !== (user?.lastName ?? '');

  // Kept in step with every keystroke, so the draft is already there whichever way the
  // reader leaves: an unmount runs no cleanup we could rely on for this.
  useEffect(() => {
    // No expiry on it: a draft nobody is watching is still the reader's own typing, and
    // the default five minutes would drop it while they read another tab.
    qc.setQueryDefaults(DRAFT_KEY, { gcTime: Infinity });
    if (dirty) qc.setQueryData<Draft>(DRAFT_KEY, { form, firstName, lastName });
    else qc.removeQueries({ queryKey: DRAFT_KEY });
    hasDraft.current = dirty;
  }, [qc, dirty, form, firstName, lastName]);

  // The one departure the cache cannot survive.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  /** A refusal stops on the card next to the button, in the state the reader typed: saved
   * on blur, a refusal that says nothing leaves them believing the value was kept. */
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);
  /** The figure the last save could not read, and the sentence said under it. */
  const [unreadable, setUnreadable] = useState<{ key: string; text: string } | null>(null);
  const [formRef, refused] = useRefusalFocus();

  // The names live on the user and the questionnaire on the profile, so one click is two
  // requests. They are sent together and reported together: a reader who edits a first
  // name and a salary and presses one button has made one change, whatever the routes.
  const save = useMutation({
    mutationFn: async () => {
      if (firstName !== (user?.firstName ?? '') || lastName !== (user?.lastName ?? '')) {
        await api.patch('/auth/me', { firstName, lastName });
        await refresh();
      }
      if (!sameForm(form, saved)) {
        const fresh = await api.put<ProfileData>('/profile', toSituation(form));
        qc.setQueryData(['profile'], fresh);
      }
    },
    onSuccess: () => {
      setSaveError(null);
      setSavedMsg(true);
      setSaved(form);
    },
    onError: (e: unknown) => {
      setSavedMsg(false);
      setSaveError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });
  const submit = () => {
    const refusedField = NUMBER_FIELDS.find(([key, count]) =>
      Number.isNaN(count ? countInput(form[key]) : decimalNumber(form[key], activeLocale())),
    );
    if (!refusedField) return save.mutate();
    const [key, count] = refusedField;
    setSavedMsg(false);
    setUnreadable({
      key,
      text: t(count ? 'common:field.notACount' : 'common:field.notANumber', {
        field: t(`situation.${key}`),
      }),
    });
    refused();
  };
  const unreadableOn = (key: string) => (unreadable?.key === key ? unreadable.text : undefined);
  // Any edit puts the card back in the "holding something" state: an answer to the
  // previous click, whether a refusal or a confirmation, no longer describes what is on
  // screen once a figure has moved.
  const touched = () => {
    setSavedMsg(false);
    setSaveError(null);
    setUnreadable(null);
  };
  const set = (patch: Partial<Form>) => {
    touched();
    setForm((f) => ({ ...f, ...patch }));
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
  const legal = age === null ? null : legalRetirementAge(Number(form.birthDate.slice(0, 4)));
  // Said on the field rather than once over the card: a single sentence covering eight
  // boxes was what the employment status quietly contradicted.
  const optional = <span className="ml-auto shrink-0">{t('situation.optional')}</span>;
  /* A screen's name inside a sentence says nothing about what opens it once it is read
     out alone, so each link's accessible name carries the figure too, as LearnLink does. */
  const screenLinks = (f: Figure) =>
    Object.fromEntries(
      Object.entries(SCREENS).map(([tag, screen]) => [
        tag,
        <Link
          to={screen.to}
          className="font-medium text-brand underline underline-offset-2"
          aria-label={t('situation.uses.open', {
            figure: t(`situation.uses.${f}`),
            screen: t(screen.name),
          })}
        />,
      ]),
    );

  return (
    <Card>
      <h2 className="font-display text-lg tracking-tight">{t('situation.title')}</h2>
      {/* What these fields are for: on a new account this card is a row of empty boxes
          asking for a salary and a birth date, and the reason to fill them is what a
          reader needs first. Where they are kept used to be said here too, and is not
          any more: an account that syncs is what a reader already expects. */}
      <p className="mt-1 text-sm text-ink-soft">{t('situation.purpose')}</p>
      {/* The title and the sentence stay outside the veil: `inert` would take them
          out of the accessibility tree along with the fields. What is locked is the
          figures and the button, which are the demonstration's own numbers. */}
      <DemoLock className="mt-4" local>
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty && !save.isPending) submit();
          }}
        >
          <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
            <TextField
              id="p-first"
              label={t('situation.firstName')}
              value={firstName}
              onChange={(e) => {
                touched();
                setFirstName(e.target.value);
              }}
              autoComplete="given-name"
              mark={optional}
            />
            <TextField
              id="p-last"
              label={t('situation.lastName')}
              value={lastName}
              onChange={(e) => {
                touched();
                setLastName(e.target.value);
              }}
              autoComplete="family-name"
              mark={optional}
            />
            <DateField
              id="p-birth"
              label={
                t('situation.birthDate') + (age !== null ? ` · ${t('situation.age', { age })}` : '')
              }
              value={form.birthDate}
              onChange={(iso) => set({ birthDate: iso })}
              mark={<UsageMarks figures={['cushion']} />}
            />
            {/* Its own label row because the control is not an `<input>` with an `htmlFor`
              to point at, written in the type `TextField` gives the rest of the grid. */}
            <label className="block">
              <span className="mb-1.5 flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('situation.pro')}
                <UsageMarks figures={['cushion']} />
              </span>
              <Select
                fullWidth
                /* The mark is inside the label, which has no `htmlFor` to leave it out of:
                 named here, the control announces the field and not the figure too. */
                ariaLabel={t('situation.pro')}
                value={form.pro}
                onChange={(v) => set({ pro: v })}
                /* An answer for the reader who has none, and the one the list opens on: a
                 silent 'cdi' cut a month off their cushion target and had the app quote
                 a contract they never claimed. */
                options={[
                  { value: '', label: t('situation.pro.unset') },
                  ...PRO_OPTIONS.map((p) => ({ value: p, label: t(`situation.pro.${p}`) })),
                ]}
              />
            </label>
            <TextField
              id="p-salary"
              inputMode="decimal"
              label={t('situation.salary')}
              value={form.salary}
              onChange={(e) => set({ salary: e.target.value })}
              error={unreadableOn('salary')}
              mark={<UsageMarks figures={['debt']} />}
            />
            <TextField
              id="p-fixed"
              inputMode="decimal"
              label={t('situation.fixedExpenses')}
              value={form.fixedExpenses}
              onChange={(e) => set({ fixedExpenses: e.target.value })}
              error={unreadableOn('fixedExpenses')}
              placeholder={t('situation.fixedExpensesHint')}
              mark={<UsageMarks figures={['cushion']} />}
            />
            <TextField
              id="p-tax"
              inputMode="decimal"
              label={t('situation.taxRate')}
              value={form.taxRate}
              onChange={(e) => set({ taxRate: e.target.value })}
              error={unreadableOn('taxRate')}
              mark={optional}
            />
            <TextField
              id="p-dep"
              inputMode="numeric"
              label={t('situation.dependents')}
              value={form.dependents}
              onChange={(e) => set({ dependents: e.target.value })}
              error={unreadableOn('dependents')}
              placeholder="0"
              mark={<UsageMarks figures={['cushion']} />}
            />
            <TextField
              id="p-retirement"
              inputMode="numeric"
              label={t('situation.retirementAge')}
              value={form.retirementAge}
              onChange={(e) => set({ retirementAge: e.target.value })}
              error={unreadableOn('retirementAge')}
              placeholder={legal === null ? undefined : String(legal)}
              info={
                t('situation.retirementAgeInfo') +
                (legal === null ? '' : ` ${t('situation.retirementAgeLegal', { age: legal })}`)
              }
              mark={optional}
            />
          </div>
          {/* The state of the card, then the button, both at the right edge: a form that
          saves on click has to say out loud whether it is holding anything, or the
          button becomes the opposite trap: the reader typed, saw no complaint, and
          believes it went. A refusal takes that place rather than the head of the card,
          because it answers the click and the click happened here; it replaces the
          unsaved mark rather than joining it, the two saying the same thing. */}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
            {saveError ? (
              <Refusal>{saveError}</Refusal>
            ) : dirty ? (
              <span role="status" className="text-sm text-ink-soft">
                {t('situation.unsaved')}
              </span>
            ) : (
              savedMsg && (
                <span role="status" className="text-sm text-positive">
                  {t('situation.saved')}
                </span>
              )
            )}
            <Button type="submit" disabled={!dirty} busy={save.isPending}>
              {t('situation.save')}
            </Button>
          </div>
        </form>
      </DemoLock>
      <div className="mt-5 border-t border-line pt-4 text-xs text-ink-soft">
        <p className="font-medium text-ink">{t('situation.uses.title')}</p>
        {/* Each entry names its figure, and the screen names already written in the
            sentence are what opens them: a reader asking what an answer is for gets to go
            and see it rather than be told, and a figure read on two screens says so
            twice. Underlined and not only tinted, so the link is a link without colour. */}
        <ul className="mt-2 flex flex-col gap-2">
          {(Object.keys(FIGURES) as Figure[]).map((f) => (
            <li key={f} className="flex gap-2">
              <span aria-hidden="true" className={clsx(MARK, 'mt-1 shrink-0', FIGURES[f].shape)} />
              <span>
                <Trans t={t} i18nKey={`situation.uses.${f}Why`} components={screenLinks(f)} />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
