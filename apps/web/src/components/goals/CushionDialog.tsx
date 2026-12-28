import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { amountRatio, cushionBand, multiplyToCents } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { decimalInput } from '../../lib/decimal';
import { activeLocale, formatEur, formatNumber } from '../../lib/format';
import type { AccountRow } from '../../lib/accounts';
import { deriveProfile, targetWhy, type ProfileData } from '../../lib/profile';
import { BAND_COLOR, CUSHION_MAX_MONTHS, CUSHION_MIN_MONTHS, type Goal } from '../../lib/goals';
import { Button, DialogShell, Refusal, TextField } from '../ui';
import { CUSHION_INFLATION } from '../learn/crossRefs';
import { LearnLink } from './LearnLink';
import { AccountPicker } from './AccountPicker';
import { MoneyText, useMaskedValue } from '../../lib/privacy';
import { useRefusalFocus } from '../../lib/useRefusalFocus';

/**
 * The two figures the cushion is made of, and nothing else.
 *
 * The target is not a field: it is the product of the two, shown live under the slider so
 * the reader watches it move rather than being told afterwards. The band message changes
 * with the handle for the same reason.
 *
 * Both figures open on what the profile already knows and both stay the reader's to
 * change. Nothing here computes either one: a second scale beside the one in `lib/profile`
 * is how the app would come to show two targets for one cushion.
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
  const why = targetWhy((key, params = {}) => tp(key, params), situation, {
    age: derived.age,
    targetIsCustom: false,
  });
  // An estimate only means something once the reader has said something: with no
  // employment status on file the scale falls back to its own default, and "based on your
  // situation" over that would be the app quoting a situation it was never told.
  const estimated = situation.pro !== undefined;

  const [expenses, setExpenses] = useState(
    cushion?.monthlyExpenses ?? (derived.monthlyNeed > 0 ? String(derived.monthlyNeed) : ''),
  );
  const expensesMask = useMaskedValue(expenses);
  const [months, setMonths] = useState(cushion?.monthsCovered ?? derived.derivedMonths);
  // The cushion is funded by one account, so the form opens on one. `slice` keeps the
  // first, the same rule the migration applied to the rows that predate it.
  const [accountIds, setAccountIds] = useState<string[]>((cushion?.accountIds ?? []).slice(0, 1));
  const [error, setError] = useState<string | null>(null);

  const amount = decimalInput(expenses, activeLocale());
  const target = amount === undefined ? null : multiplyToCents(amount, String(months));
  const band = cushionBand(months);
  // The band judges the target on the slider; what the chosen account holds today is a
  // separate fact, so an empty account is never told it is covered.
  const chosen = accounts.find((a) => a.id === accountIds[0]);
  const heldMonths = chosen && amount !== undefined ? amountRatio(chosen.valueEur, amount) : null;

  const [form, refused] = useRefusalFocus();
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
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const titleId = 'cushion-dialog-title';
  return (
    <DialogShell onClose={onClose} aria-labelledby={titleId}>
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        <h2 id={titleId} className="mb-4 font-display text-lg tracking-tight">
          {t(cushion ? 'cushion.form.editTitle' : 'cushion.form.createTitle')}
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
          <div>
            <TextField
              id="cushion-expenses"
              inputMode="decimal"
              label={t('cushion.form.expenses')}
              placeholder={t('cushion.form.expensesPlaceholder')}
              {...expensesMask}
              onChange={(e) => setExpenses(e.target.value)}
              required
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
                to disagree with it. Read straight off lib/profile, so the figure and the
                sentence are the ones the Synthèse tile shows. */}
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
              className="w-full pointer-coarse:min-h-9"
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
                  <MoneyText>
                    {t('cushion.form.targetPreview', { amount: formatEur(target) })}
                  </MoneyText>
                </span>
              )}
            </div>

            {/* The band message. A live region because the handle changes it without
                moving focus, so a reader listening rather than looking would otherwise
                drag the slider through three pieces of advice in silence.

                The band's colour is spent on a dot in front of its label and on nothing
                else: a tint of it behind this block cannot carry the two pieces of text,
                since two of the three bands write their own accent here and the ground
                would be a tint of the ink standing on it, the case `--tint-max` cannot
                solve. The dot is an inline style because a generated class per band would
                be three strings a build could not see. */}
            <div
              aria-live="polite"
              className="mt-3 rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2.5"
            >
              {/* The colour is carried by the dot, not by the words: a chart colour is
                  mid luminance and never tuned to hold text. The two bands with a semantic
                  token use it, and the third stays body ink beside a coloured dot. */}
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
              {chosen && heldMonths !== null && (
                <p className="mt-2 border-t border-line pt-2 text-sm text-ink-soft">
                  {t('cushion.form.heldToday', {
                    account: chosen.name,
                    count: heldMonths,
                    months: formatNumber(heldMonths, { maxDecimals: 1 }),
                  })}
                </p>
              )}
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

          {error && <Refusal>{error}</Refusal>}

          <div className="dialog-actions flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('cushion.form.cancel')}
            </Button>
            <Button type="submit" busy={save.isPending}>
              {t('cushion.form.save')}
            </Button>
          </div>
        </form>
      </div>
    </DialogShell>
  );
}
