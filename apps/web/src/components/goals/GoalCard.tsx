import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { formatEur } from '../../lib/format';
import { MoneyText } from '../../lib/privacy';
import { formatMonthYear } from '../../lib/goalDates';
import {
  dueDate,
  horizonDate,
  monthsToReach,
  standingOf,
  type Funding,
  type Goal,
} from '../../lib/goals';
import { Button, Card } from '../ui';
import { IconEdit, IconTrash } from '../icons';
import { GoalBubble } from './goalIcons';
import { ConfirmDialog } from './ConfirmDialog';

/** The tone each standing is drawn in. Reached is positive, past its date is a warning
 * and never an error: a date that slipped is a plan to revise, not a fault. Which is
 * `--gold`, the warning token: `--c-cash` stood here and it is a chart hue, never tuned
 * to hold text, and it read as a link besides. */
const STANDING_CLASS = {
  reached: 'text-positive',
  overdue: 'text-gold',
  running: 'text-ink-soft',
  undated: 'text-ink-faint',
} as const;

export function GoalCard({
  goal,
  funding,
  onEdit,
  onDelete,
  deleting,
}: {
  goal: Goal;
  funding: Funding;
  onEdit: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const { t } = useTranslation('goals');
  const [confirm, setConfirm] = useState(false);
  const standing = standingOf(goal, funding, new Date());
  const due = dueDate(goal);
  const projection = monthsToReach(goal, funding);

  return (
    <Card className="flex animate-rise flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <GoalBubble icon={goal.icon} />
          <div className="min-w-0">
            <h3 className="font-display text-base tracking-tight break-words">{goal.name}</h3>
            <p className={clsx('mt-0.5 text-xs font-medium', STANDING_CLASS[standing])}>
              {t(`goal.card.standing.${standing}`)}
              {due && standing !== 'undated' && (
                <span className="ml-2 font-normal text-ink-faint">
                  {t('goal.card.due', { when: formatMonthYear(due) })}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            className="px-2.5"
            onClick={onEdit}
            aria-label={t('goal.card.edit')}
          >
            <IconEdit width={16} height={16} />
          </Button>
          <Button
            variant="ghost"
            className="px-2.5"
            onClick={() => setConfirm(true)}
            aria-label={t('goal.card.delete')}
          >
            <IconTrash width={16} height={16} />
          </Button>
        </div>
      </div>

      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{
            width: `${Math.round((funding.ratio ?? 0) * 100)}%`,
            background: funding.state === 'under' ? 'var(--brand)' : 'var(--positive)',
          }}
        />
      </div>

      <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
        <span className="text-ink">
          <MoneyText>{t('goal.card.held', { amount: formatEur(funding.funded) })}</MoneyText>
        </span>
        <span className="text-ink-faint">
          <MoneyText>{t('goal.card.target', { amount: formatEur(funding.target) })}</MoneyText>
        </span>
      </p>

      <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
        <span
          className={clsx(
            'font-medium',
            funding.state === 'under' ? 'text-ink-soft' : 'text-positive',
          )}
        >
          {t(`goal.card.state.${funding.state}`)}
        </span>
        {funding.state !== 'met' && (
          <span className="text-ink-soft">
            <MoneyText>
              {t(funding.state === 'over' ? 'goal.card.over' : 'goal.card.under', {
                amount: formatEur(funding.gap.replace('-', '')),
              })}
            </MoneyText>
          </span>
        )}
      </p>

      {standing === 'reached' && (
        <p className="mt-2 text-sm text-ink-soft">{t('goal.card.reachedText')}</p>
      )}
      {standing === 'overdue' && (
        <p className="mt-2 text-sm text-ink-soft">{t('goal.card.overdueText')}</p>
      )}

      {/* The projection, and immediately the assumption it rests on. The two are one
          statement: a date with no assumption beside it reads as a forecast, and this
          adds up contributions and supposes nothing at all about a market. */}
      {projection !== null && (
        <div className="mt-3 rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2">
          <p className="text-sm text-ink-soft">
            {t('goal.card.projection', {
              when: formatMonthYear(horizonDate(projection, new Date())),
            })}
          </p>
          <p className="mt-1 text-xs text-ink-faint">{t('goal.card.projectionAssumption')}</p>
        </div>
      )}

      <div className="mt-auto border-t border-line pt-3 text-sm">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('goal.card.accounts')}
        </p>
        {funding.accounts.length === 0 ? (
          <p className="mt-1 text-ink-faint">{t('goal.card.accountsNone')}</p>
        ) : (
          <ul className="mt-1.5 flex flex-col gap-1 text-ink-soft">
            {funding.accounts.map((a) => (
              <li key={a.id} className="break-words">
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
        {funding.missing > 0 && (
          <p className="mt-1 text-xs text-ink-faint">
            {t('goal.card.missing', { count: funding.missing })}
          </p>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          title={t('goal.card.deleteTitle', { name: goal.name })}
          body={t('goal.card.deleteBody')}
          confirmLabel={t('goal.card.deleteConfirm')}
          cancelLabel={t('goal.form.cancel')}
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
