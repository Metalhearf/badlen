import { useTranslation } from 'react-i18next';
import { formatEur, formatNumber, formatPct, signClass } from '../../../lib/format';
import { formatDate } from '../../../lib/preferences';
import { Money } from '../../../lib/privacy';
import { monthHeading, type Movement, type MovementMonth } from '../../../lib/movements';
import { RecordCard, RecordFact, RecordList } from '../../recordList';
import { MonthBand } from './MonthBand';
import {
  amountClass,
  MovementName,
  QualifyButtons,
  RowButtons,
  type RowActions,
} from './movementRow';

/**
 * One movement where the table has no room to be a table.
 *
 * The record of `recordList`, the same one the operations list and the positions table fall
 * back to: the name and the amount share the first line, everything the columns said drops
 * underneath in the order the columns had, and each figure carries the name of its column
 * for a reader who hears the row rather than sees it.
 *
 * A balance step carries the question in so many words, where the table writes it once in
 * the header of a column: there is no header here to carry it.
 */
function MovementRecord({
  row,
  namesAccount,
  actions,
}: {
  row: Movement;
  namesAccount: boolean;
  actions: RowActions;
}) {
  const { t } = useTranslation('wealth');
  return (
    <RecordCard
      title={
        <span className="text-sm">
          <MovementName row={row} />
        </span>
      }
      amount={
        <RecordFact
          label={t('positions.movAmount')}
          className={`tnum text-sm font-medium ${amountClass(row)}`}
        >
          <Money>{formatEur(row.amount)}</Money>
        </RecordFact>
      }
      meta={
        <>
          <span className="min-w-0 break-words">
            <RecordFact label={t('positions.lotDate')} className="tnum">
              {formatDate(row.date)}
            </RecordFact>
            {row.kind === 'transaction' && row.categoryName && (
              <>
                {' · '}
                <RecordFact label={t('accounts.movements.colCategory')}>
                  {row.categoryName}
                </RecordFact>
              </>
            )}
            {namesAccount && (
              <>
                {' · '}
                <RecordFact label={t('positions.movAccount')}>{row.accountName}</RecordFact>
              </>
            )}
          </span>
          {row.kind === 'lot' && (
            <span>
              <RecordFact label={t('positions.lotQuantity')} className="tnum">
                {formatNumber(Number(row.quantity), { maxDecimals: 8 })}
              </RecordFact>
              {' × '}
              <RecordFact label={t('positions.lotUnitPrice')} className="tnum">
                <Money>{formatEur(row.unitPrice)}</Money>
              </RecordFact>
              {row.perfSince !== null && (
                <>
                  {' · '}
                  <RecordFact
                    label={t('accounts.movements.colPerf')}
                    className={`tnum ${signClass(row.perfSince)}`}
                  >
                    {formatPct(row.perfSince)}
                  </RecordFact>
                </>
              )}
            </span>
          )}
        </>
      }
    >
      <div className="mt-2 flex justify-end">
        {row.kind === 'balance' ? (
          row.explained === null && <QualifyButtons row={row} actions={actions} question />
        ) : (
          <RowButtons row={row} actions={actions} />
        )}
      </div>
    </RecordCard>
  );
}

/** The same months as records, for the card that has no room to be a table. */
export function MovementRecords({
  months,
  namesAccount,
  actions,
}: {
  months: MovementMonth[];
  namesAccount: boolean;
  actions: RowActions;
}) {
  return (
    <>
      {months.map((month) => (
        <section key={month.month} className="border-t border-line first:border-t-0">
          <MonthBand month={month} />
          <RecordList label={monthHeading(month.month)}>
            {month.movements.map((row) => (
              <MovementRecord
                key={`${row.kind}-${row.id}`}
                row={row}
                namesAccount={namesAccount}
                actions={actions}
              />
            ))}
          </RecordList>
        </section>
      ))}
    </>
  );
}
