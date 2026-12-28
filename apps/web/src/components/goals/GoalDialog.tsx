import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CONTRIBUTION_FREQUENCIES, horizonDate, type ContributionFrequency } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { decimalInput } from '../../lib/decimal';
import { activeLocale } from '../../lib/format';
import type { AccountRow } from '../../lib/accounts';
import {
  HORIZON_STEPS,
  horizonMonthsAt,
  horizonPositionOf,
  horizonIsOffScale,
  monthsElapsed,
  type Goal,
} from '../../lib/goals';
import { formatMonthYear, formatYear } from '../../lib/goalDates';
import { Button, DialogShell, Refusal, Select, TextField } from '../ui';
import { AccountPicker } from './AccountPicker';
import { IconPicker } from './IconPicker';
import type { GoalIcon } from './goalIcons';
import { useRefusalFocus } from '../../lib/useRefusalFocus';

/** What the page hands the form: a blank goal, prefilled or not, or one to correct. */
export type GoalDraft =
  | { mode: 'create'; name: string; icon: GoalIcon | null; targetAmount: string }
  | { mode: 'edit'; goal: Goal };

const DEFAULT_HORIZON_MONTHS = 12;
const MAX_HORIZON_MONTHS = horizonMonthsAt(HORIZON_STEPS - 1);

export function GoalDialog({
  draft,
  accounts,
  otherGoals,
  onClose,
  onSaved,
}: {
  draft: GoalDraft;
  accounts: AccountRow[];
  otherGoals: Goal[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('goals');
  const existing = draft.mode === 'edit' ? draft.goal : null;

  const [name, setName] = useState(existing?.name ?? (draft.mode === 'create' ? draft.name : ''));
  const [icon, setIcon] = useState<string | null>(
    existing?.icon ?? (draft.mode === 'create' ? draft.icon : null),
  );
  const [target, setTarget] = useState(
    existing?.targetAmount ?? (draft.mode === 'create' ? draft.targetAmount : ''),
  );
  // One base for the date: the dialog counts the horizon from today, the row from the
  // day the goal was created. The slider therefore opens on the months left, and a
  // moved slider saves those months plus the ones already elapsed.
  const elapsed = existing ? monthsElapsed(existing, new Date()) : 0;
  const monthsLeft =
    existing?.horizonMonths != null
      ? Math.max(1, existing.horizonMonths - elapsed)
      : DEFAULT_HORIZON_MONTHS;
  const startPosition = horizonPositionOf(monthsLeft);
  const [position, setPosition] = useState(startPosition);
  const [undated, setUndated] = useState(existing !== null && existing.horizonMonths === null);
  const [contribution, setContribution] = useState(existing?.contributionAmount ?? '');
  const [frequency, setFrequency] = useState<ContributionFrequency | ''>(
    existing?.contributionFrequency ?? '',
  );
  const [accountIds, setAccountIds] = useState<string[]>(existing?.accountIds ?? []);
  const [error, setError] = useState<string | null>(null);

  const months = horizonMonthsAt(position);
  const targetAmount = decimalInput(target, activeLocale());
  const contributionAmount = decimalInput(contribution, activeLocale());

  // Both halves of the optional effort, or neither: an amount with no rhythm cannot be
  // projected and a rhythm with no amount says nothing, so the API refuses the half and
  // the form does not offer it. Clearing the amount clears the rhythm with it.
  const effort =
    contributionAmount !== undefined && frequency !== ''
      ? { contributionAmount, contributionFrequency: frequency }
      : { contributionAmount: null, contributionFrequency: null };

  // On a correction the stored horizon is sent only when the reader moved it: the slider
  // cannot show an undated goal or a figure off its scale, and sending what it shows would
  // overwrite both.
  const horizon: { horizonMonths?: number | null } = undated
    ? existing && existing.horizonMonths !== null
      ? { horizonMonths: null }
      : {}
    : !existing || existing.horizonMonths === null || position !== startPosition
      ? { horizonMonths: Math.min(MAX_HORIZON_MONTHS, months + elapsed) }
      : {};

  const [form, refused] = useRefusalFocus();
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        icon: icon ?? undefined,
        targetAmount,
        ...horizon,
        ...effort,
        accountIds,
      };
      return existing ? api.patch(`/goals/${existing.id}`, body) : api.post('/goals', body);
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  // A horizon the slider cannot land on, which is what a goal dated under the older
  // fifty-year scale holds. The handle sits at the nearest position it has, and the note
  // under it names the stored figure so that no one loses it without having read it.
  const storedHorizon = existing?.horizonMonths ?? null;
  const horizonOffScale = storedHorizon !== null && horizonIsOffScale(monthsLeft);

  const when = horizonDate(months, new Date());
  const horizonLabel =
    months < 24
      ? t('goal.form.horizonMonths', { count: months, when: formatMonthYear(when) })
      : t('goal.form.horizonYears', { count: Math.round(months / 12), when: formatYear(when) });

  const titleId = 'goal-dialog-title';
  return (
    <DialogShell onClose={onClose} aria-labelledby={titleId}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        <h2 id={titleId} className="mb-4 font-display text-lg tracking-tight">
          {t(existing ? 'goal.form.editTitle' : 'goal.form.createTitle')}
        </h2>

        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (save.isPending) return;
            setError(null);
            save.mutate();
          }}
          className="flex flex-col gap-4"
        >
          {/* The mark and the name on one line, in that order, which is how the card
              will show them. The picker holds the twenty choices behind a square the
              height of the field beside it, so the form opens on the two things a goal
              cannot do without rather than on a grid. */}
          <div className="flex items-end gap-3">
            <IconPicker value={icon} onChange={setIcon} />
            <div className="min-w-0 flex-1">
              <TextField
                id="goal-name"
                label={t('goal.form.name')}
                placeholder={t('goal.form.namePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          </div>

          <TextField
            id="goal-target"
            inputMode="decimal"
            label={t('goal.form.target')}
            placeholder={t('goal.form.targetPlaceholder')}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            required
          />

          <div>
            <label htmlFor="goal-horizon" className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('goal.form.horizon')}
              </span>
            </label>
            <input
              id="goal-horizon"
              type="range"
              min={0}
              max={HORIZON_STEPS - 1}
              step={1}
              value={position}
              disabled={undated}
              onChange={(e) => setPosition(Number(e.target.value))}
              className="w-full accent-[var(--brand)] pointer-coarse:min-h-9"
            />
            <p aria-live="polite" className="mt-1 font-display text-lg tracking-tight tnum">
              {undated ? t('goal.form.noDeadline') : horizonLabel}
            </p>
            <label className="mt-2 flex items-center gap-2 text-sm text-ink-soft pointer-coarse:min-h-9">
              <input
                type="checkbox"
                className="accent-[var(--brand)]"
                checked={undated}
                onChange={(e) => setUndated(e.target.checked)}
              />
              {t('goal.form.noDeadline')}
            </label>
            {horizonOffScale && !undated && (
              <p role="status" className="mt-1 text-xs text-negative">
                {t('goal.form.horizonOffScale', { count: storedHorizon })}
              </p>
            )}
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('goal.form.contribution')}
            </span>
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <TextField
                id="goal-contribution"
                inputMode="decimal"
                label={t('goal.form.contributionAmount')}
                placeholder={t('goal.form.contributionPlaceholder')}
                value={contribution}
                onChange={(e) => {
                  setContribution(e.target.value);
                  // An amount with no rhythm would be dropped on save, so it gets one.
                  if (e.target.value.trim() !== '' && frequency === '') setFrequency('month');
                }}
              />
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                  {t('goal.form.frequency')}
                </span>
                <Select
                  fullWidth
                  value={frequency}
                  onChange={(v) => setFrequency(v as ContributionFrequency | '')}
                  ariaLabel={t('goal.form.frequency')}
                  options={[
                    ...(contribution.trim() === ''
                      ? [{ value: '', label: t('goal.form.frequencyNone') }]
                      : []),
                    ...CONTRIBUTION_FREQUENCIES.map((f) => ({
                      value: f,
                      label: t(`goal.frequency.${f}`),
                    })),
                  ]}
                />
              </label>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('goal.form.accounts')}
            </span>
            <p className="mb-2 text-xs text-ink-faint">{t('goal.form.accountsHint')}</p>
            <AccountPicker
              filter="project"
              mode="multiple"
              accounts={accounts}
              selected={accountIds}
              onChange={setAccountIds}
              otherGoals={otherGoals}
            />
          </div>

          {error && <Refusal>{error}</Refusal>}

          <div className="dialog-actions flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('goal.form.cancel')}
            </Button>
            <Button type="submit" busy={save.isPending}>
              {t('goal.form.save')}
            </Button>
          </div>
        </form>
      </div>
    </DialogShell>
  );
}
