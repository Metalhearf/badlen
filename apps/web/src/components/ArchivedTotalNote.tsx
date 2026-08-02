import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { archivedShare } from '@badlen/shared';
import { formatEur } from '../lib/format';
import { MoneyText } from '../lib/privacy';

/** The one thing this note needs of an account: whether it is archived, and what it is worth. */
interface ArchivableRow {
  archived: boolean;
  valueEur: string;
}

/**
 * The sentence under a total that sums accounts no row on the page shows.
 *
 * Archiving does not destroy value: the header figure and the net worth both keep
 * counting an archived account, which is the right answer, because a wealth that
 * drops the day an account is archived is not what archiving means. The defect was
 * the silence around it. The accounts list hides those rows by default and the
 * dashboard shows no rows at all, so the reader adds up what is on screen, lands
 * short, and has nothing to tell them why.
 *
 * Written whatever the list is currently showing, and not only while the rows are
 * hidden: what the total is made of does not change when the reader presses "show
 * archived", and a sentence that comes and goes with that button would read as
 * though the figure above it had changed too.
 *
 * `basis` names which of the two figures it sits under. An archived loan is
 * subtracted from the net one and absent from the gross one, so the amount named
 * has to follow the figure rather than the accounts.
 *
 * `subtotals` is for a table that breaks the figure down by category. Those
 * subtotals count the archived accounts too, so that they never contradict the
 * figure above them, and the price of that is a subtotal larger than the rows
 * drawn beneath it. This note is where the table admits it, once: the same reserve
 * repeated on each of six category headers is noise, and would drown the one
 * sentence that carries it.
 *
 * In the quiet ink, like the freshness note it sits beside: the total is complete
 * and correct, so this is a caveat about where to look, never an alarm.
 */
export function ArchivedTotalNote({
  accounts,
  basis = 'net',
  subtotals = false,
  className,
}: {
  accounts: ArchivableRow[];
  basis?: 'net' | 'gross';
  subtotals?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  const share = archivedShare(accounts);
  if (!share) return null;
  const amount = basis === 'gross' ? share.gross : share.net;
  return (
    <p role="status" className={clsx('mt-2 text-xs text-ink-soft', className)}>
      <MoneyText>
        {t(subtotals ? 'archived.inTotalAndSubtotals' : 'archived.inTotal', {
          count: share.count,
          amount: formatEur(amount),
        })}
      </MoneyText>
    </p>
  );
}
