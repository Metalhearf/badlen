import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { multiplyToCents } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { decimalInput } from '../../lib/decimal';
import { formatEur } from '../../lib/format';
import type { AccountRow } from '../../lib/accounts';
import { deriveProfile, targetWhy, type ProfileData } from '../../lib/profile';
import {
  BAND_COLOR,
  CUSHION_MAX_MONTHS,
  CUSHION_MIN_MONTHS,
  cushionBand,
  type Goal,
} from '../../lib/goals';
import { Button, TextField } from '../ui';
import { CUSHION_INFLATION } from '../learn/crossRefs';
import { LearnLink } from './LearnLink';
import { AccountPicker } from './AccountPicker';
import { useDialogFocus } from '../../lib/useDialogFocus';

/**
 * The two figures the cushion is made of, and nothing else.
 *
 * The target is not a field: it is the product of the two, shown live under the slider
 * so the reader watches it move rather than being told afterwards. The band message
 * changes with the handle for the same reason, and the top band carries the link out to
 * the passage that says why a guaranteed capital still loses ground.
 *
 * Both figures open on what the profile already knows, and both stay the reader's to
 * change. The months start on the estimate `lib/profile` derives from the situation,
 * which is the same number the Synthèse tile targets and the same sentence it explains
 * it with; the monthly cost starts on the questionnaire's own answer. Nothing here
 * computes either one: a second scale beside the one in `lib/profile` is exactly how the
 * app would come to show two targets for one cushion, which is what it used to do.
 */
export function CushionDialog({
  cushion,
  accounts,
  otherGoals,
  profile,
  onClose,
  onSaved,
}: {
  cushion: Goal | null;
  accounts: AccountRow[];
  otherGoals: Goal[];
  profile: ProfileData;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('goals');
  const { t: tp } = useTranslation('profile');

  const situation = profile.situation ?? {};
  const derived = deriveProfile(profile, situation);
  // The estimate explains itself by the factors that produced it, so it is asked for
  // the derived figure rather than for whichever figure won: see targetWhy.
  const why = targetWhy(tp, situation, { age: derived.age, targetIsCustom: false });
  // An estimate only means something once the reader has said something. With no
  // employment status on file the scale falls back to its own "autre", and printing
  // "based on your situation" over that would be the app quoting a situation it was
  // never told.
  const estimated = situation.pro !== undefined;

  const [expenses, setExpenses] = useState(
    cushion?.monthlyExpenses ?? (derived.monthlyNeed > 0 ? String(derived.monthlyNeed) : ''),
  );
  const [months, setMonths] = useState(cushion?.monthsCovered ?? derived.derivedMonths);
  // The cushion is funded by one account, so the form opens on one. `slice` is the same
  // rule the migration applied to the rows that predate it, keep the first: a cushion
  // that still carries several here is one the migration never saw, and it is corrected
  // the same way rather than a second way.
  const [accountIds, setAccountIds] = useState<string[]>((cushion?.accountIds ?? []).slice(0, 1));
  const [error, setError] = useState<string | null>(null);

  const amount = decimalInput(expenses);
  const target = amount === undefined ? null : multiplyToCents(amount, String(months));
  const band = cushionBand(months);

  const save = useMutation({
    mutationFn: () =>
      api.put('/goals/cushion', {
        monthlyExpenses: amount,
        monthsCovered: months,
        accountIds,
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const titleId = 'cushion-dialog-title';
  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="mb-4 font-display text-lg tracking-tight">
          {t(cushion ? 'cushion.form.editTitle' : 'cushion.form.createTitle')}
        </h2>

        <div className="flex flex-col gap-4">
          <div>
            <TextField
              id="cushion-expenses"
              inputMode="decimal"
              label={t('cushion.form.expenses')}
              placeholder="1500"
              value={expenses}
              onChange={(e) => setExpenses(e.target.value)}
            />
            <p className="mt-1.5 text-xs text-ink-faint">{t('cushion.form.expensesHint')}</p>
          </div>

          <div>
            <label htmlFor="cushion-months" className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('cushion.form.months')}
              </span>
            </label>

            {/* What the app would have suggested, and why, above the handle that is free
                to disagree with it. Read straight off lib/profile so the figure and the
                sentence are the ones the Synthèse tile shows, and said to be indicative
                because the number the reader leaves below is the one that counts. */}
            <div className="mb-3 rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2.5">
              {estimated ? (
                <>
                  <p className="text-sm font-medium">
                    {t('cushion.form.estimate', { count: derived.derivedMonths })}
                  </p>
                  <p className="mt-1 text-sm text-ink-soft">{why}</p>
                </>
              ) : (
                <p className="text-sm text-ink-soft">{t('cushion.form.estimateUnknown')}</p>
              )}
              <p className="mt-1.5 text-xs text-ink-faint">{t('cushion.form.estimateAdvisory')}</p>
            </div>

            <input
              id="cushion-months"
              type="range"
              min={CUSHION_MIN_MONTHS}
              max={CUSHION_MAX_MONTHS}
              step={1}
              value={months}
              onChange={(e) => setMonths(Number(e.target.value))}
              className="w-full pointer-coarse:min-h-11"
              style={{ accentColor: BAND_COLOR[band] }}
            />
            <div className="mt-1 flex items-baseline justify-between gap-3">
              <span className="font-display text-lg tracking-tight tnum">
                {months === 0
                  ? t('cushion.form.monthsZero')
                  : t('cushion.form.monthsValue', { count: months })}
              </span>
              {target !== null && (
                <span className="text-sm text-ink-soft tnum">
                  {t('cushion.form.targetPreview', { amount: formatEur(target) })}
                </span>
              )}
            </div>

            {/* The band message. A live region because the handle changes it without
                moving focus, so a reader listening rather than looking would otherwise
                drag the slider through three different pieces of advice in silence. */}
            {/* The band's colour is spent on a dot in front of its label, and on nothing
                else. It used to tint this block as well, at 10% of the band's colour over
                `--surface-2`, and that ground cannot carry the two pieces of text on it:
                measured on the twenty-four palettes, the label lands at 3.80:1 and the
                sentence under it at 3.86:1, and no share of the colour clears 4.5:1 either
                (the largest that does is 0.2% on seven palettes, which is no tint at all).
                Two of the three bands write their own accent here, so the ground is a tint
                of the ink standing on it: the case `--tint-max` cannot solve, since the
                accents sit at their own floor against this exact surface.
                The dot is an inline style rather than a class because the value is one of
                three read from a table, and a generated class per band would be three
                strings a build could not see. */}
            <div
              aria-live="polite"
              className="mt-3 rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2.5"
            >
              {/* The colour is carried by the dot, not by the words. `--c-cash` is a
                  chart colour, mid luminance and never tuned to hold text, which
                  AppLayout already learned the hard way; the two bands that do have a
                  semantic token use it, and the third stays body ink beside a coloured
                  dot rather than being drawn in a blue that reads as a link. */}
              <p
                className={clsx(
                  'flex items-center gap-2 text-sm font-medium',
                  band === 'exposed' && 'text-negative',
                  band === 'serene' && 'text-positive',
                  band === 'ample' && 'text-ink',
                )}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ background: BAND_COLOR[band] }}
                />
                {t(`cushion.band.${band}.label`)}
              </p>
              <p className="mt-1 text-sm text-ink-soft">{t(`cushion.band.${band}.text`)}</p>
              {band === 'ample' && <LearnLink reference={CUSHION_INFLATION} className="mt-2.5" />}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('cushion.form.accounts')}
            </span>
            <p className="mb-2 text-xs text-ink-faint">{t('cushion.form.accountsHint')}</p>
            <AccountPicker
              filter="cushion"
              mode="single"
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
              {t('cushion.form.cancel')}
            </Button>
            <Button onClick={() => save.mutate()} disabled={amount === undefined || save.isPending}>
              {t('cushion.form.save')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
