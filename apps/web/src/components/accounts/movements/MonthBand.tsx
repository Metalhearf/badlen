import { useTranslation } from 'react-i18next';
import { formatEur, signClass } from '../../../lib/format';
import { Money } from '../../../lib/privacy';
import { monthHeading, type MovementMonth } from '../../../lib/movements';

/**
 * The name of a month and what it did, above its rows in both shapes.
 *
 * Two figures at most, each named, and never one sum of both: the net of what came in and
 * went out, and what the month's orders put into positions. Adding a purchase into a net of
 * salaries and bills would answer nothing, so the two are stated apart and each appears only
 * when the month holds that kind of movement.
 *
 * The name is a heading and not a row of the list, because the shape asked for has the month
 * above its lines and because a screen reader walking the headings of this tab then hears
 * the months.
 */
export function MonthBand({ month }: { month: MovementMonth }) {
  const { t } = useTranslation('wealth');
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 bg-surface-2 px-4 py-2">
      <h2 className="font-display text-base tracking-tight">{monthHeading(month.month)}</h2>
      <p className="flex flex-wrap items-baseline gap-x-3 text-xs text-ink-faint">
        {month.cashNet !== null && (
          <span>
            {t('accounts.movements.net')}{' '}
            <span className={`tnum ${signClass(Number(month.cashNet))}`}>
              <Money>{formatEur(month.cashNet)}</Money>
            </span>
          </span>
        )}
        {month.invested !== null && (
          <span>
            {t('accounts.movements.invested')}{' '}
            <span className="tnum text-ink">
              <Money>{formatEur(month.invested)}</Money>
            </span>
          </span>
        )}
        {month.onDeletedLines !== null && (
          <span>
            {t('accounts.movements.onDeletedLines')}{' '}
            <span className="tnum text-ink">
              <Money>{formatEur(month.onDeletedLines)}</Money>
            </span>
          </span>
        )}
        {/* A third figure and not a third term of a sum: what the month's balances earned
            is money the accounts produced, which is neither what the reader moved nor
            what they put into positions. Only the steps somebody qualified are in it, so
            a month of unanswered steps shows nothing here rather than a total that would
            credit the accounts with a transfer. */}
        {month.earned !== null && (
          <span>
            {t('accounts.movements.earned')}{' '}
            <span className={`tnum ${signClass(Number(month.earned))}`}>
              <Money>{formatEur(month.earned)}</Money>
            </span>
          </span>
        )}
      </p>
    </div>
  );
}
