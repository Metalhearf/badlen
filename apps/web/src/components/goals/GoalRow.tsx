import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { horizonDate } from '@badlen/shared';
import { formatEur, formatPercent } from '../../lib/format';
import { MoneyText } from '../../lib/privacy';
import { formatMonthYear } from '../../lib/goalDates';
import {
  dueDate,
  monthsToReach,
  standingOf,
  trajectoryOf,
  type Funding,
  type Goal,
} from '../../lib/goals';
import { Button } from '../ui';
import { IconEdit, IconMore, IconTrash } from '../icons';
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
 * The three tones a running goal's trajectory is drawn in, which take the place of the
 * plain `running` pair above whenever the goal states both a date and a rhythm.
 *
 * On time keeps the running pair exactly: body ink for the words, `--brand` for the
 * mark. A plan that holds asks for nothing, and a colour would have announced something
 * it does not have to say. Green was tried there and is the one tone this row cannot
 * lend: `--positive` is already "Objectif atteint", `--brand` is a green of the same
 * family on every palette, and two greens a shade apart meaning "done" and "not done
 * yet" is worse than no colour at all.
 *
 * `--gold` is the warning token, the same one a passed date wears, because a margin this
 * thin is the state just before that one. `--negative` for a projection landing after
 * the date is not a verdict on the reader: the words beside it state a measured gap and
 * name the two figures that close it, and the tone only puts the row where the eye goes
 * first, which is where the one goal still worth changing belongs. The passed date keeps
 * `--gold` above it rather than being promoted with it: that goal has already been
 * answered and only asks for a new date, while this one is still running and still has
 * both levers.
 */
const TRAJECTORY_CLASS = {
  onTime: STANDING_CLASS.running,
  close: 'text-gold',
  behind: 'text-negative',
} as const;

const TRAJECTORY_TOKEN = {
  onTime: STANDING_TOKEN.running,
  close: 'var(--gold)',
  behind: 'var(--negative)',
} as const;

const MENU_ITEM =
  'flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9';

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
  const [menu, setMenu] = useState(false);
  const today = new Date();
  const standing = standingOf(goal, funding, today);
  const trajectory = trajectoryOf(goal, funding, today);
  const due = dueDate(goal);
  const projection = monthsToReach(goal, funding);
  const share = funding.ratio === null ? '-' : formatPercent(funding.ratio * 100, 0);

  return (
    <li className="animate-rise border-t border-line first:border-t-0">
      <div className="flex items-start gap-3 px-4 py-3.5 max-sm:px-3.5">
        <GoalBubble
          icon={goal.icon}
          size={18}
          tone={trajectory ? TRAJECTORY_TOKEN[trajectory] : STANDING_TOKEN[standing]}
          className="inline-flex h-11 w-11 shrink-0 max-sm:h-8 max-sm:w-8 items-center justify-center rounded-full bg-surface-2"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <h3 className="font-medium break-words">{goal.name}</h3>
              {/* The trajectory speaks in place of the standing rather than beside it:
                  "Dans les temps" already says the goal is running, and a second chip
                  saying so would cost a line of every row to repeat one word. Where there
                  is no trajectory - no rhythm stated, no date, or a goal whose own
                  standing is the answer - the standing is what there is to say. */}
              <p
                className={clsx(
                  'text-xs font-medium',
                  trajectory ? TRAJECTORY_CLASS[trajectory] : STANDING_CLASS[standing],
                )}
              >
                {trajectory
                  ? t(`goal.card.trajectory.${trajectory}`)
                  : t(`goal.card.standing.${standing}`)}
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
            <span className="shrink-0 text-sm font-medium tnum max-sm:hidden">{share}</span>
          </div>

          {/* On a phone the share moves to the end of its bar, giving the name the full width. */}
          <div className="mt-2 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${Math.round((funding.ratio ?? 0) * 100)}%`,
                  background: funding.state === 'under' ? 'var(--brand)' : 'var(--positive)',
                }}
              />
            </div>
            <span className="shrink-0 text-xs font-medium tnum sm:hidden">{share}</span>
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
                    when: formatMonthYear(horizonDate(projection, today)),
                  })}{' '}
                  {t('goal.card.projectionAssumption')}
                  {/* What would close the gap, and nothing past it: a larger contribution
                      and a later date are the only two figures this arithmetic is made
                      of, so they are the only two the page can name without advising. */}
                  {trajectory === 'behind' && ` ${t('goal.card.behindLevers')}`}
                </>
              )}
            </p>
          )}
        </div>

        <div className="flex shrink-0 gap-1 max-sm:hidden">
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

        {/* Below `sm` two icons took a column the name needed: one button opens both. */}
        <div
          className="relative shrink-0 sm:hidden"
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !menu) return;
            setMenu(false);
            e.currentTarget.querySelector('button')?.focus();
          }}
        >
          <Button
            variant="ghost"
            className="px-2 pointer-coarse:min-w-9"
            onClick={() => setMenu((v) => !v)}
            aria-expanded={menu}
            aria-label={t('goal.card.actions')}
          >
            <IconMore width={16} height={16} />
          </Button>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div className="absolute top-full right-0 z-20 mt-1 w-40 rounded-card border border-line bg-surface p-1 shadow-[var(--shadow-card)]">
                <button
                  type="button"
                  onClick={() => {
                    setMenu(false);
                    onEdit();
                  }}
                  className={MENU_ITEM}
                >
                  <IconEdit width={16} height={16} />
                  {t('goal.card.edit')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenu(false);
                    setConfirm(true);
                  }}
                  className={clsx(MENU_ITEM, 'hover:text-negative')}
                >
                  <IconTrash width={16} height={16} />
                  {t('goal.card.delete')}
                </button>
              </div>
            </>
          )}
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
