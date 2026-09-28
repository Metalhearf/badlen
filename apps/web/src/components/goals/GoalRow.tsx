import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { formatEur, formatPercent } from '../../lib/format';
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
import { Button } from '../ui';
import { IconEdit, IconTrash } from '../icons';
import { accountNames } from './accountLabel';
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

/**
 * The same four tones on the mark in front of the name, which wore `--brand` whatever the
 * goal was doing: reached and overdue were one colour, and the list had no shape at all.
 *
 * The mark sits on `--surface-2` rather than on a wash of its own tone, which is the one
 * ground `accentsAsInk.test.ts` holds every accent above the floor on.
 */
const STANDING_TOKEN = {
  reached: 'var(--positive)',
  overdue: 'var(--gold)',
  running: 'var(--brand)',
  undated: 'var(--ink-faint)',
} as const;

/**
 * One project, on one line: its mark, its name, where it stands, its share, and the two
 * amounts that share comes from.
 *
 * A row rather than a card because two columns of cards forced every pair to the height
 * of the taller one, and the projection of one goal added sixty pixels of white to its
 * neighbour. Rows stack their bars under one another, which is also the only way two
 * shares can be compared without reading two numbers.
 */
export function GoalRow({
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
    <li className="animate-rise border-t border-line first:border-t-0">
      <div className="flex items-start gap-3 px-4 py-3.5 max-sm:px-3.5">
        <GoalBubble
          icon={goal.icon}
          size={18}
          tone={STANDING_TOKEN[standing]}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <h3 className="font-medium break-words">{goal.name}</h3>
              <p className={clsx('text-xs font-medium', STANDING_CLASS[standing])}>
                {t(`goal.card.standing.${standing}`)}
                {due && standing !== 'undated' && (
                  <span className="ml-2 font-normal text-ink-faint">
                    {t('goal.card.due', { when: formatMonthYear(due) })}
                  </span>
                )}
              </p>
            </div>
            {/* The share as a figure, which nothing on this page used to write down: it
                existed only as the width of the bar below, and a width is the one reading
                a list of goals cannot be scanned for. On the name's line rather than on
                the bar's, where it would give every row a line of its own height. */}
            <span className="shrink-0 text-sm font-medium tnum">
              {funding.ratio === null ? '-' : formatPercent(funding.ratio * 100, 0)}
            </span>
          </div>

          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${Math.round((funding.ratio ?? 0) * 100)}%`,
                background: funding.state === 'under' ? 'var(--brand)' : 'var(--positive)',
              }}
            />
          </div>

          <p className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
            <span className="text-ink-soft">
              <MoneyText>{t('goal.card.held', { amount: formatEur(funding.funded) })}</MoneyText>
              <span className="ml-2 text-ink-faint">
                {funding.accounts.length === 0
                  ? t('goal.card.accountsNone')
                  : accountNames(t, funding.accounts)}
                {funding.missing > 0 && ` · ${t('goal.card.missing', { count: funding.missing })}`}
              </span>
            </span>
            <span className="text-ink-faint">
              <MoneyText>{t('goal.card.target', { amount: formatEur(funding.target) })}</MoneyText>
            </span>
          </p>

          {/* What the row still owes the reader once the figures are read: the sentence
              that says a passed date is revisable, and the projection with the assumption
              it rests on. The two are one statement: a date with no assumption beside it
              reads as a forecast, and this adds up contributions and supposes nothing at
              all about a market. Nothing is written under a goal that is done: the
              standing beside its name, the full bar and the hundred percent already say
              it three times. */}
          {(standing === 'overdue' || projection !== null) && (
            <p className="mt-1 text-xs text-ink-faint">
              {standing === 'overdue' && t('goal.card.overdueText')}
              {projection !== null && (
                <>
                  {standing === 'overdue' && ' '}
                  {t('goal.card.projection', {
                    when: formatMonthYear(horizonDate(projection, new Date())),
                  })}{' '}
                  {t('goal.card.projectionAssumption')}
                </>
              )}
            </p>
          )}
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
    </li>
  );
}
