import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import type { BalanceChangeKind } from '@badlen/shared';
import { formatEur, signClass } from '../../../lib/format';
import { formatDate } from '../../../lib/preferences';
import { Money } from '../../../lib/privacy';
import type { BalanceMovement, CashMovement, LotMovement, Movement } from '../../../lib/movements';
import { IconEdit, IconTrash } from '../../icons';
import { RowIconButton } from '../../RowIconButton';

/** What a row can be asked to do, passed down whole rather than as four props at a time. */
export interface RowActions {
  onEdit: (row: CashMovement) => void;
  onEditLot: (row: LotMovement) => void;
  onDelete: (row: CashMovement) => void;
  /** Say what a step was, or take that back by naming what it already says. */
  onQualify: (row: BalanceMovement, kind: BalanceChangeKind | null) => void;
  /** The step whose answer is on its way to the server, so its two words stop taking clicks. */
  qualifying: string | null;
}

/** Which way an order went, in a word rather than in a sign on its amount. */
function SideBadge({ side }: { side: 'buy' | 'sell' }) {
  const { t } = useTranslation('wealth');
  return (
    <span
      className={clsx(
        'ml-2 rounded-full px-2 py-0.5 align-middle text-[10px] max-md:text-xs uppercase tracking-wide',
        side === 'sell' ? 'bg-surface-2 text-negative' : 'bg-brand-soft text-brand',
      )}
    >
      {t(side === 'sell' ? 'accounts.movements.sell' : 'accounts.movements.buy')}
    </span>
  );
}

/**
 * What a step between two typed balances is called, in the reader's language.
 *
 * Four words for two stored answers, because the direction of the step is already in its
 * amount: earnings on a balance that rose is interest and on one that fell is fees, and
 * a transfer in or out is a deposit or a withdrawal. Nothing stores that word, and a
 * server that sent one would send it in one language.
 *
 * The fifth answer is the one nobody gave, and it is the reason this exists at all: the
 * step reads "balance change" until a reader says what it was, never interest by default.
 */
function stepKindKey(kind: BalanceChangeKind | null, amount: string): string {
  if (kind === null) return 'accounts.movements.balance.unqualified';
  const up = !amount.startsWith('-');
  if (kind === 'earnings')
    return up ? 'accounts.movements.balance.earningsUp' : 'accounts.movements.balance.earningsDown';
  return up ? 'accounts.movements.balance.transferUp' : 'accounts.movements.balance.transferDown';
}

/** The label of a movement, with what qualifies it: its side, its category, its note. */
export function MovementName({ row }: { row: Movement }) {
  const { t } = useTranslation('wealth');
  if (row.kind === 'balance') {
    return (
      <>
        <span className="font-medium break-words">
          {t(stepKindKey(row.changeKind, row.amount))}
        </span>
        {/* The subtraction, shown rather than asserted. A reader meeting "+500 EUR" on a
            livret has one question -- five hundred from what to what -- and the two
            figures it came from are the answer, on the day the earlier one was typed. */}
        <span className="mt-0.5 block text-xs break-words text-ink-faint">
          <span className="tnum">
            <Money>{formatEur(row.from)}</Money>
          </span>
          {' → '}
          <span className="tnum">
            <Money>{formatEur(row.to)}</Money>
          </span>
          {' · '}
          {t('accounts.movements.balance.since', { date: formatDate(row.fromDate) })}
        </span>
      </>
    );
  }
  return (
    <>
      <span className="font-medium break-words">
        {row.label ?? t('accounts.movements.unnamedLot')}
        {row.kind === 'lot' && <SideBadge side={row.side} />}
      </span>
      {/* Under the label rather than in a column of its own: it exists on a cash flow and
          on nothing else, so a column would be empty on every order beside it. */}
      {row.kind === 'transaction' && row.categoryName && (
        <span className="mt-0.5 block text-xs break-words text-ink-faint">{row.categoryName}</span>
      )}
      {row.kind === 'transaction' && row.note && (
        <span className="mt-0.5 block text-xs whitespace-pre-line text-ink-soft">{row.note}</span>
      )}
    </>
  );
}

/** The amount, coloured by its own sign on a cash flow and on a step, bare on an order. */
export function amountClass(row: Movement): string {
  // A cash flow and a balance step each carry their own sign and are coloured by it; an
  // order is gross and unsigned, because money moved into a position is not money gone.
  return row.kind === 'lot' ? '' : signClass(Number(row.amount));
}

/**
 * What a movement lets the reader do, each control named after the movement it acts on: two
 * unlabelled pencils repeated sixty times name nothing a screen reader can tell apart. The
 * drawing and the thumb-sized target come from `RowIconButton`, which every list of this
 * app shares.
 *
 * A cash flow carries two: the pencil opens the operation's own form, the bin asks the
 * question this app asks before any deletion. An order carries the pencil alone, and its
 * deletion lives inside the form it opens: a lot is deleted against the five figures it is
 * made of, not against its name in a list, and a second icon here would be a bin that
 * opened the same dialog as the pencil beside it.
 *
 * An order that resolved to no security is on no line, so there is nothing to write a
 * correction against: it says so instead of offering a control that would not know where to
 * send it.
 */
export function RowButtons({ row, actions }: { row: Movement; actions: RowActions }) {
  const { t } = useTranslation('wealth');

  if (row.kind === 'balance') return <QualifyButtons row={row} actions={actions} />;

  if (row.kind === 'lot') {
    if (row.holdingId === null) {
      return (
        <span className="px-2 text-xs text-ink-faint">{t('accounts.movements.orphanLot')}</span>
      );
    }
    return (
      <RowIconButton
        // Dated, because a line carries several orders and this control names one.
        label={t('accounts.movements.correctLotOf', {
          name: row.label ?? t('accounts.movements.unnamedLot'),
          date: formatDate(row.date),
        })}
        title={t('accounts.movements.correctLot')}
        onClick={() => actions.onEditLot(row)}
      >
        <IconEdit width={16} height={16} />
      </RowIconButton>
    );
  }

  return (
    // Tight between the two, whatever the row around them spaces its parts by: a pair of
    // icons for one movement reads as one control when they sit together.
    <span className="flex items-center gap-0.5">
      <RowIconButton
        label={t('accounts.movements.editOf', { label: row.label })}
        title={t('accounts.movements.edit')}
        onClick={() => actions.onEdit(row)}
      >
        <IconEdit width={16} height={16} />
      </RowIconButton>
      <RowIconButton
        label={t('accounts.movements.deleteOf', { label: row.label })}
        title={t('accounts.movements.delete')}
        danger
        onClick={() => actions.onDelete(row)}
      >
        <IconTrash width={16} height={16} />
      </RowIconButton>
    </span>
  );
}

/**
 * The two words a reader answers a balance step with.
 *
 * Both are always drawn, and the one that is true is pressed. Two visible words are what
 * makes the question askable at all: a menu would hide that there is anything to say, and
 * a single toggle would have to be labelled with one of the two answers and would read as
 * a claim rather than as a choice.
 *
 * Which two depends on which way the balance went, because the same stored answer is a
 * different word: what a livret produced is interest when it rose and fees when it fell.
 * The reader is never offered a word that cannot be true of the figure beside it.
 *
 * Clicking the pressed word takes the answer back. That is the reversibility the whole
 * feature rests on: this is the reader stating something about their own money from
 * memory, and an answer that could be given and never withdrawn would make the first
 * mistake permanent. The note above the list is where that is said in words, because a
 * pressed button does not announce that pressing it again undoes it.
 *
 * The name of each button says what the step was, dated and named after its account, and
 * it says the same thing pressed or not: the state belongs to `aria-pressed`, and putting
 * it in the name as well makes the two disagree about what the control is for and leaves
 * a button that stops answering to the name a walk found it by.
 */
function QualifyButtons({ row, actions }: { row: BalanceMovement; actions: RowActions }) {
  const { t } = useTranslation('wealth');
  const busy = actions.qualifying === row.id;
  return (
    // `group` and not `radiogroup`: a radio group is a choice one of whose options is
    // always taken, and the state this starts in -- nobody has said -- is neither of the
    // two. Two pressable buttons say that; two radios would have to pretend one was on.
    <span
      role="group"
      aria-label={t('accounts.movements.balance.unqualified')}
      className="inline-flex gap-1"
    >
      {(['earnings', 'transfer'] as const).map((kind) => {
        const word = t(stepKindKey(kind, row.amount));
        const on = row.changeKind === kind;
        return (
          <button
            key={kind}
            type="button"
            aria-pressed={on}
            aria-label={t('accounts.movements.balance.say', {
              date: formatDate(row.date),
              account: row.accountName,
              kind: word,
            })}
            disabled={busy}
            onClick={() => actions.onQualify(row, on ? null : kind)}
            className={clsx(
              // The 44px floor, asked of the pointer and not of the window: see `railTab`
              // in ui.tsx for why, and `touchFloor.test.tsx` for what holds it there.
              'rounded-full border px-2.5 py-1 pointer-coarse:min-h-11 text-xs whitespace-nowrap transition-colors disabled:opacity-40',
              on
                ? 'bg-brand-soft font-medium text-brand'
                : 'border-line text-ink-soft hover:text-ink',
            )}
          >
            {word}
          </button>
        );
      })}
    </span>
  );
}
