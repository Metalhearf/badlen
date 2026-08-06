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
 * The sentence under the accounts table, whose total sums rows the table hides.
 *
 * Archiving does not destroy value: the header figure and the net worth both keep
 * counting an archived account, which is the right answer, because a wealth that
 * drops the day an account is archived is not what archiving means. The defect was
 * the silence around it. The accounts list hides those rows by default, so the
 * reader adds up what is on screen, lands short, and has nothing to tell them why.
 *
 * The accounts table and nowhere else. The dashboard carried the same sentence and
 * no longer does: it lists no account at all, so there is no sum on that page for a
 * reader to fall short of, and on a portfolio whose archived accounts come to 0,44
 * the line spent a paragraph of the reader's attention on a rounding error.
 *
 * Written whatever the list is currently showing, and not only while the rows are
 * hidden: what the total is made of does not change when the reader presses "show
 * archived", and a sentence that comes and goes with that button would read as
 * though the figure above it had changed too.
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
  subtotals = false,
  className,
}: {
  accounts: ArchivableRow[];
  subtotals?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  const share = archivedShare(accounts);
  if (!share) return null;
  return (
    <p role="status" className={clsx('mt-2 text-xs text-ink-soft', className)}>
      <MoneyText>
        {t(subtotals ? 'archived.inTotalAndSubtotals' : 'archived.inTotal', {
          count: share.count,
          amount: formatEur(share.net),
        })}
      </MoneyText>
    </p>
  );
}
