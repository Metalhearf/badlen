import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { CONTRIBUTION_FREQUENCIES, type ContributionFrequency } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { decimalInput } from '../../lib/decimal';
import type { AccountRow } from '../../lib/accounts';
import {
  HORIZON_STEPS,
  horizonMonthsAt,
  horizonPositionOf,
  horizonDate,
  type Goal,
} from '../../lib/goals';
import { formatMonthYear, formatYear } from '../../lib/goalDates';
import { Button, Select, TextField } from '../ui';
import { AccountPicker } from './AccountPicker';
import { GOAL_ICONS, GoalGlyph, type GoalIcon } from './goalIcons';

/** What the page hands the form: a blank goal, prefilled or not, or one to correct. */
export type GoalDraft =
  | { mode: 'create'; name: string; icon: GoalIcon | null; targetAmount: string }
  | { mode: 'edit'; goal: Goal };

const DEFAULT_HORIZON_MONTHS = 12;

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
  const [position, setPosition] = useState(
    horizonPositionOf(existing?.horizonMonths ?? DEFAULT_HORIZON_MONTHS),
  );
  const [contribution, setContribution] = useState(existing?.contributionAmount ?? '');
  const [frequency, setFrequency] = useState<ContributionFrequency | ''>(
    existing?.contributionFrequency ?? '',
  );
  const [accountIds, setAccountIds] = useState<string[]>(existing?.accountIds ?? []);
  const [error, setError] = useState<string | null>(null);

  const months = horizonMonthsAt(position);
  const targetAmount = decimalInput(target);
  const contributionAmount = decimalInput(contribution);

  // Both halves of the optional effort, or neither: an amount with no rhythm cannot be
  // projected and a rhythm with no amount says nothing, so the API refuses the half and
  // the form does not offer it. Clearing the amount clears the rhythm with it.
  const effort =
    contributionAmount !== undefined && frequency !== ''
      ? { contributionAmount, contributionFrequency: frequency }
      : { contributionAmount: null, contributionFrequency: null };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        icon: icon ?? undefined,
        targetAmount,
        horizonMonths: months,
        ...effort,
        accountIds,
      };
      return existing ? api.patch(`/goals/${existing.id}`, body) : api.post('/goals', body);
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const when = horizonDate(months, new Date());
  const horizonLabel =
    months < 24
      ? t('goal.form.horizonMonths', { count: months, when: formatMonthYear(when) })
      : t('goal.form.horizonYears', { count: Math.round(months / 12), when: formatYear(when) });

  const titleId = 'goal-dialog-title';
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="mb-4 font-display text-lg tracking-tight">
          {t(existing ? 'goal.form.editTitle' : 'goal.form.createTitle')}
        </h2>

        <div className="flex flex-col gap-4">
          <TextField
            id="goal-name"
            label={t('goal.form.name')}
            placeholder={t('goal.form.namePlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          {/* Five by four, the shape the marks were asked for. A radio group rather
              than twenty buttons, so arrow keys walk it and a screen reader announces
              one control with a chosen value instead of twenty unrelated toggles. */}
          <fieldset>
            <legend className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('goal.form.icon')}
            </legend>
            <div className="grid grid-cols-5 gap-1.5">
              {GOAL_ICONS.map((name_) => (
                <label
                  key={name_}
                  title={t(`icons.${name_}`)}
                  className={clsx(
                    'flex aspect-square cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border transition-colors',
                    icon === name_
                      ? 'border-brand bg-brand-soft text-brand'
                      : 'border-line text-ink-soft hover:border-line-strong hover:bg-surface-2',
                  )}
                >
                  <input
                    type="radio"
                    name="goal-icon"
                    className="sr-only"
                    value={name_}
                    checked={icon === name_}
                    onChange={() => setIcon(name_)}
                    aria-label={t(`icons.${name_}`)}
                  />
                  <GoalGlyph icon={name_ as GoalIcon} />
                </label>
              ))}
            </div>
          </fieldset>

          <TextField
            id="goal-target"
            inputMode="decimal"
            label={t('goal.form.target')}
            placeholder={t('goal.form.targetPlaceholder')}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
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
              onChange={(e) => setPosition(Number(e.target.value))}
              className="w-full accent-[var(--brand)]"
            />
            <p aria-live="polite" className="mt-1 font-display text-lg tracking-tight tnum">
              {horizonLabel}
            </p>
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
                placeholder="200"
                value={contribution}
                onChange={(e) => setContribution(e.target.value)}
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
                    { value: '', label: t('goal.form.frequencyNone') },
                    ...CONTRIBUTION_FREQUENCIES.map((f) => ({
                      value: f,
                      label: t(`goal.frequency.${f}`),
                    })),
                  ]}
                />
              </label>
            </div>
            <p className="mt-1.5 text-xs text-ink-faint">{t('goal.form.contributionHint')}</p>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('goal.form.accounts')}
            </span>
            <p className="mb-2 text-xs text-ink-faint">{t('goal.form.accountsHint')}</p>
            <AccountPicker
              filter="project"
              accounts={accounts}
              selected={accountIds}
              onChange={setAccountIds}
              otherGoals={otherGoals}
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-negative">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('goal.form.cancel')}
            </Button>
            <Button
              onClick={() => save.mutate()}
              disabled={name.trim() === '' || targetAmount === undefined || save.isPending}
            >
              {t('goal.form.save')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
