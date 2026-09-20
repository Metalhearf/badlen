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
import { LearnLink } from './LearnLink';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * The cushion once it has been stated: what it covers, and what that leaves.
 *
 * The heading is the sentence the owner asked for, months covered out of months
 * targeted, and the months covered are computed from what the linked accounts really
 * hold rather than from the number on the slider: the slider says what the reader
 * wants, the accounts say what they have, and confusing the two would turn a target
 * into a claim.
 */
export function CushionCard({
  cushion,
  accounts,
  onEdit,
  onDelete,
  deleting,
}: {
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
  // scale that is theirs. It used to read the target alone through `cushionBand`, against
  // the course's fixed three to nine: a reader who asked for twelve wore the "that is a
  // lot" colour while the bar beside it said underfunded, and one who asked for two wore
  // the exposed colour with their own target met. It says nothing at all when there is no
  // reserve to place -- no linked account, or a target of zero months, which is a reader
  // saying they hold nothing rather than a figure anything can be measured against.
  const status = covered === null || target <= 0 ? null : emergencyFundStatus(covered, target);

  return (
    <Card className="animate-rise">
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
            <h2 className="font-display text-lg tracking-tight">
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
              {' · '}
              <MoneyText>
                {t('cushion.filled.targetAmount', { amount: formatEur(funding.target) })}
              </MoneyText>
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

      {/* The bar, and under it the state with its figure. */}
      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-surface-2">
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
              ? t('cushion.filled.overText', { amount: formatEur(funding.gap.replace('-', '')) })
              : funding.state === 'met'
                ? t('cushion.filled.metText')
                : t('cushion.filled.underText', {
                    amount: formatEur(funding.gap.replace('-', '')),
                  })}
          </MoneyText>
        </span>
      </p>

      {/* The nudge under a cushion that is short. Brand-tinted throughout rather than
          ruled down one side: the tint is what says the app is speaking here, and it
          says it over the whole block instead of on one edge of it. */}
      {funding.state === 'under' && (
        <div className="mt-3 rounded-[var(--radius-sm)] border border-brand/25 bg-brand/[0.06] px-3 py-2.5">
          <p className="text-sm text-ink-soft">{t('cushion.filled.underMotivation')}</p>
          <LearnLink reference={CUSHION_RESERVE} className="mt-2.5" />
        </div>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('cushion.filled.accounts')}
        </p>
        {funding.accounts.length === 0 ? (
          // A cushion pointing at an account that has since been deleted says so, rather
          // than reading as one nobody ever linked: the reader chose an account, and what
          // changed is that it is gone.
          <p className="mt-1 text-sm text-ink-soft">
            {t(
              funding.missing > 0 ? 'cushion.filled.accountGone' : 'cushion.filled.coveredUnknown',
            )}
          </p>
        ) : (
          <ul className="mt-1.5 flex flex-col gap-1 text-sm text-ink-soft">
            {funding.accounts.map((a) => (
              <li key={a.id}>
                <MoneyText>
                  {a.institution
                    ? t('picker.value', {
                        name: a.name,
                        institution: a.institution,
                        amount: formatEur(a.valueEur),
                      })
                    : t('picker.valueNoInstitution', {
                        name: a.name,
                        amount: formatEur(a.valueEur),
                      })}
                </MoneyText>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-ink-faint">{t('rule.short')}</p>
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
