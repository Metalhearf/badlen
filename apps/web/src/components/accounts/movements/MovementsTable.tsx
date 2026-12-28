import { useTranslation } from 'react-i18next';
import { formatEur, formatNumber, formatPct, signClass } from '../../../lib/format';
import { formatDate } from '../../../lib/preferences';
import { Money } from '../../../lib/privacy';
import type { Movement, MovementMonth } from '../../../lib/movements';
import { MonthBand } from './MonthBand';
import {
  amountClass,
  MovementName,
  QualifyButtons,
  RowButtons,
  type RowActions,
} from './movementRow';
import type { Columns } from './movementColumns';

/** One movement as a row of the table, saying nothing in the columns it cannot answer. */
function MovementRow({
  row,
  columns,
  actions,
}: {
  row: Movement;
  columns: Columns;
  actions: RowActions;
}) {
  const { t } = useTranslation('wealth');
  return (
    <tr className="border-b border-line last:border-0 hover:bg-surface-2">
      <td className="py-3 pl-5 tnum whitespace-nowrap text-ink-soft">{formatDate(row.date)}</td>
      <td className="py-3 pl-3">
        <MovementName row={row} />
      </td>
      {columns.category && (
        <td className="py-3 pl-3 break-words text-ink-soft">
          {row.kind === 'transaction' && row.categoryName}
        </td>
      )}
      {columns.account && (
        <td className="py-3 pl-3 break-words text-ink-soft">{row.accountName}</td>
      )}
      {columns.lot && (
        <>
          {/* Empty and not dashed on a cash flow: a payment has no quantity at all, and a
              dash in a column of figures is read as a figure. */}
          <td className="py-3 pl-3 text-right tnum">
            {row.kind === 'lot' && formatNumber(Number(row.quantity), { maxDecimals: 8 })}
          </td>
          <td className="py-3 pl-3 text-right tnum">
            {row.kind === 'lot' && <Money>{formatEur(row.unitPrice)}</Money>}
          </td>
        </>
      )}
      <td className={`py-3 pl-3 text-right tnum font-medium ${amountClass(row)}`}>
        <Money>{formatEur(row.amount)}</Money>
      </td>
      {columns.perf && (
        <td className="py-3 pl-3 text-right tnum">
          {row.kind === 'lot' && row.perfSince !== null && (
            // The percentage bare, and what it compares said once above the list rather than
            // on every row. `title` keeps the sentence within reach of a pointer.
            <span className={signClass(row.perfSince)} title={t('accounts.movements.since')}>
              {formatPct(row.perfSince)}
            </span>
          )}
        </td>
      )}
      {columns.balance && (
        // The gutter of the last column, taken by whichever of the two is actually drawn.
        <td className={`py-3 pl-3 text-right ${columns.actions ? '' : 'pr-5'}`}>
          {row.kind === 'balance' && row.explained === null && (
            <QualifyButtons row={row} actions={actions} />
          )}
        </td>
      )}
      {columns.actions && (
        <td className="py-3 pr-5 pl-3 text-right whitespace-nowrap">
          <RowButtons row={row} actions={actions} />
        </td>
      )}
    </tr>
  );
}

/**
 * One table for the whole card and a `tbody` per month, rather than a table per month: the
 * column headers are written once at the top and the months stay the bands they were, each
 * opening on its own name and its own figures.
 *
 * The last two columns are both commands, and they are two columns because they are two
 * different things. The pencil and the bin correct what is written down. The two words
 * beside them answer a question the application cannot answer itself, and the header over
 * them asks it in so many words: the one header of this table that is a question rather
 * than the name of a value, which is what tells a reader those words are for pressing.
 *
 * Either of the two is absent where the perimeter has nothing for it, like every other
 * column here: a livret stores none of its rows and draws no gestures column, and a
 * perimeter of orders and payments is asked no question.
 */
export function MovementsTable({
  months,
  columns,
  actions,
}: {
  months: MovementMonth[];
  columns: Columns;
  actions: RowActions;
}) {
  const { t } = useTranslation('wealth');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" style={{ minWidth: `${columns.minWidth}px` }}>
        <thead>
          <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
            <th className="py-2.5 pl-5 text-left font-medium">{t('positions.lotDate')}</th>
            <th className="py-2.5 pl-3 text-left font-medium">
              {t('accounts.movements.colLabel')}
            </th>
            {columns.category && (
              <th className="py-2.5 pl-3 text-left font-medium">
                {t('accounts.movements.colCategory')}
              </th>
            )}
            {columns.account && (
              <th className="py-2.5 pl-3 text-left font-medium">{t('positions.movAccount')}</th>
            )}
            {columns.lot && (
              <>
                <th className="py-2.5 pl-3 text-right font-medium">{t('positions.lotQuantity')}</th>
                <th className="py-2.5 pl-3 text-right font-medium">
                  {t('positions.lotUnitPrice')}
                </th>
              </>
            )}
            <th className="py-2.5 pl-3 text-right font-medium">{t('positions.movAmount')}</th>
            {columns.perf && (
              <th className="py-2.5 pl-3 text-right font-medium">
                {t('accounts.movements.colPerf')}
              </th>
            )}
            {columns.balance && (
              // The one header of this table that is a question rather than the name of a
              // value, and lower case for the same reason: it is what tells a reader the
              // two words under it are pressed rather than read.
              <th
                className={`py-2.5 pl-3 text-right font-medium normal-case ${
                  columns.actions ? '' : 'pr-5'
                }`}
              >
                {t('accounts.movements.balance.question')}
              </th>
            )}
            {columns.actions && (
              <th className="py-2.5 pr-5 pl-3 text-right font-medium">
                {t('positions.lotEdit.actions')}
              </th>
            )}
          </tr>
        </thead>
        {months.map((month) => (
          <tbody key={month.month}>
            <tr>
              {/* `rowgroup` and not `colgroup`: the band heads the rows below it, and
                  a screen reader walking this table is told which month it entered. */}
              <th
                scope="rowgroup"
                colSpan={columns.count}
                className="border-y border-line bg-surface-2 p-0 text-left font-normal"
              >
                <MonthBand month={month} />
              </th>
            </tr>
            {month.movements.map((row) => (
              <MovementRow
                key={`${row.kind}-${row.id}`}
                row={row}
                columns={columns}
                actions={actions}
              />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
