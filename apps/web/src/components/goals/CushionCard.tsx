import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { formatEur, formatNumber } from '../../lib/format';
import { MoneyText } from '../../lib/privacy';
import type { AccountRow } from '../../lib/accounts';
import { emergencyFundStatus } from '@badlen/shared';
import { cushionCoverage, type Goal } from '../../lib/goals';
import { STATUS_COLOR } from '../../lib/profile';
import { Button, Card } from '../ui';
import { IconEdit, IconShieldCheck, IconTrash } from '../icons';
import { CUSHION_RESERVE } from '../learn/crossRefs';
import { accountNames } from './accountLabel';
import { LearnLink } from './LearnLink';
import { ConfirmDialog } from '../ConfirmDialog';

/**
 * The cushion once it has been stated: what it covers, and what that leaves.
 *
 * It sits at the head of the page rather than behind a tab of its own, because the
 * question it answers comes before the projects: the page says at the foot of every row
 * that an account funds one goal at a time, and that rule is about both ends at once.
 *
 * The heading is the sentence the owner asked for, months covered out of months
 * targeted, and the months covered are computed from what the linked accounts really
 * hold rather than from the number on the slider: the slider says what the reader
 * wants, the accounts say what they have, and confusing the two would turn a target
 * into a claim. The two figures below say the same thing in euros, side by side and
 * named, because a reader who wanted their own balance used to add a target and an
 * overshoot together to find it.
 */
export function CushionCard({
  id,
  cushion,
  accounts,
  onEdit,
  onDelete,
  deleting,
}: {
  /** The fragment `/objectifs/matelas` lands on, the address having become an anchor. */
  id?: string;
  cushion: Goal;
  accounts: AccountRow[];
  onEdit: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const { t } = useTranslation('goals');
  const [confirm, setConfirm] = useState(false);
  // Months the held amount really covers, read off what the linked accounts hold and
  // never off the slider, which says what the reader wants rather than what they have.
  // The Synthèse tile reads the same function, so the two screens cannot disagree.
  const {
    funding,
    monthlyExpenses: expenses,
    target,
    covered,
  } = cushionCoverage(cushion, accounts);
  // The mark reads the reserve against the months the reader asked for, which is the only
  // scale that is theirs: read against the course's fixed band instead, a reader who asked
  // for twelve months wears the "that is a lot" colour while the bar beside it says
  // underfunded. It says nothing at all when there is no reserve to place.
  const status = covered === null || target <= 0 ? null : emergencyFundStatus(covered, target);

  return (
    <Card id={id} className="animate-rise">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            style={{
              background: `color-mix(in srgb, ${status === null ? 'var(--ink-faint)' : STATUS_COLOR[status]} 15%, transparent)`,
            }}
          >
            <IconShieldCheck
              style={{ color: status === null ? 'var(--ink-faint)' : STATUS_COLOR[status] }}
            />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium tracking-wider text-ink-faint uppercase">
              {t('cushion.base')}
            </p>
            <h2 className="mt-0.5 font-display text-lg tracking-tight">
              {covered === null
                ? t('cushion.title')
                : t('cushion.filled.heading', {
                    // Through the app's own formatter, so a French reader reads 13,3
                    // and an English one 13.3: i18next left to itself prints the raw
                    // number and the page would carry one figure punctuated two ways.
                    covered: formatNumber(covered, { maxDecimals: 1 }),
                    target,
                  })}
            </h2>
            <p className="mt-0.5 text-sm text-ink-soft">
              <MoneyText>{t('cushion.filled.expenses', { amount: formatEur(expenses) })}</MoneyText>
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            className="px-2.5"
            onClick={onEdit}
            aria-label={t('cushion.filled.edit')}
          >
            <IconEdit width={16} height={16} />
          </Button>
          <Button
            variant="ghost"
            className="px-2.5"
            onClick={() => setConfirm(true)}
            aria-label={t('cushion.filled.delete')}
          >
            <IconTrash width={16} height={16} />
          </Button>
        </div>
      </div>

      {/* The band lies down rather than stacking: the bar and its verdict on one side,
          the two amounts they are made of on the other. */}
      <div className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${Math.round((funding.ratio ?? 0) * 100)}%`,
                background: funding.state === 'under' ? 'var(--negative)' : 'var(--positive)',
              }}
            />
          </div>

          <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
            <span
              className={clsx(
                'font-medium',
                funding.state === 'under' ? 'text-negative' : 'text-positive',
              )}
            >
              {t(`cushion.filled.state.${funding.state}`)}
            </span>
            <span className="text-ink-soft">
              <MoneyText>
                {funding.state === 'over'
                  ? t('cushion.filled.overText', {
                      amount: formatEur(funding.gap.replace('-', '')),
                    })
                  : funding.state === 'met'
                    ? t('cushion.filled.metText')
                    : t('cushion.filled.underText', {
                        amount: formatEur(funding.gap.replace('-', '')),
                      })}
              </MoneyText>
            </span>
          </p>
        </div>

        {/* What the accounts carry, facing what was asked for. Two amounts and two
            labels, because the card used to state a target and an overshoot and leave
            the reader to add them together to find their own balance. */}
        {/* `mt-auto` on both amounts, so they sit on one line when one of the two labels
            above them wraps and the other does not, which is what a phone does to them. */}
        <dl className="grid grid-cols-2 gap-4">
          <div className="flex flex-col">
            <dt className="text-xs font-medium tracking-wider text-ink-faint uppercase">
              {t('cushion.filled.heldLabel')}
            </dt>
            <dd className="mt-auto pt-1 text-lg tnum">
              <MoneyText>{formatEur(funding.funded)}</MoneyText>
            </dd>
          </div>
          <div className="flex flex-col">
            <dt className="text-xs font-medium tracking-wider text-ink-faint uppercase">
              {t('cushion.filled.aimLabel')}
            </dt>
            <dd className="mt-auto pt-1 text-lg tnum">
              <MoneyText>{formatEur(funding.target)}</MoneyText>
            </dd>
          </div>
        </dl>
      </div>

      {/* The nudge under a cushion that is short. Brand-tinted throughout rather than
          ruled down one side: the tint is what says the app is speaking here, and it
          says it over the whole block instead of on one edge of it. */}
      {funding.state === 'under' && (
        <div className="mt-4 rounded-[var(--radius-sm)] border bg-brand/[0.06] px-3 py-2.5">
          <p className="text-sm text-ink-soft">{t('cushion.filled.underMotivation')}</p>
          <LearnLink reference={CUSHION_RESERVE} className="mt-2.5" />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-line pt-3 text-sm">
        {funding.accounts.length === 0 ? (
          // A cushion pointing at an account that has since been deleted says so, rather
          // than reading as one nobody ever linked: the reader chose an account, and what
          // changed is that it is gone.
          <p className="text-ink-soft">
            {t(
              funding.missing > 0 ? 'cushion.filled.accountGone' : 'cushion.filled.coveredUnknown',
            )}
          </p>
        ) : (
          <p className="text-ink-soft">
            <span className="text-ink-faint">{t('cushion.filled.accounts')} : </span>
            {accountNames(t, funding.accounts)}
          </p>
        )}
        <p className="text-xs text-ink-faint">{t('rule.short')}</p>
      </div>

      {confirm && (
        <ConfirmDialog
          title={t('cushion.filled.deleteTitle')}
          body={t('cushion.filled.deleteBody')}
          confirmLabel={t('cushion.filled.deleteConfirm')}
          cancelLabel={t('cushion.form.cancel')}
          busy={deleting}
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            onDelete();
          }}
        />
      )}
    </Card>
  );
}
