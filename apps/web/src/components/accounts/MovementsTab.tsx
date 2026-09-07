import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { clsx } from 'clsx';
import type { BalanceChangeKind } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { LoadError } from '../LoadError';
import { formatEur, formatNumber, formatPct, signClass } from '../../lib/format';
import { formatDate } from '../../lib/prefs';
import { Money } from '../../lib/privacy';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import { holdsLines, LINE_FORM, type AccountRow } from '../../lib/accounts';
import type { PositionsData } from '../../lib/positions';
import {
  monthHeading,
  movementsQuery,
  MOVEMENTS_STEP,
  type BalanceMovement,
  type CashMovement,
  type LotMovement,
  type Movement,
  type MovementMonth,
  type MovementsAnswer,
} from '../../lib/movements';
import { Button, Card, Loading } from '../ui';
import { IconEdit, IconList, IconPlus, IconTrash } from '../icons';
import { ACCOUNTS_OPERATIONS_PATH } from './categories';
import { filtersToParams, NO_FILTERS, type TransactionFilters } from '../../lib/transactionFilters';
import { TransactionSearchBar } from '../TransactionSearchBar';
import { RecordCard, RecordFact, RecordList } from '../recordList';
import { RowIconButton } from '../rowActions';
import { ConfirmDeleteDialog } from '../ConfirmDeleteDialog';
import { TransactionDialog } from '../TransactionDialog';
import { LotDialog, lotDraft } from '../lotEditing';
import { AddLotDialog, type LineHome } from './AddLotDialog';

/** What the two dropdowns of the operation form need, and nothing more. */
interface AccountChoice {
  id: string;
  name: string;
  archived: boolean;
}
interface CategoryChoice {
  id: string;
  name: string;
  parentId: string | null;
}

/**
 * What a perimeter of accounts has moved, month by month, and the way to correct it.
 *
 * Separated by month -- Mai 2026, then Avril 2026 -- each line carrying its label, its
 * amount, its performance and the way to edit or delete it. One component for the two
 * levels, because a category and a compte differ only in how many accounts they name: the category of a PEA, a CTO and an assurance vie is
 * three ids, a compte is one, and both ask the same route the same question.
 *
 * Three decisions are settled here, and each one is visible on screen rather than only
 * in a comment:
 *
 * **What a movement is.** Both things the product records. A `Transaction` is a cash flow
 * on an account and a `Trade` is a dated order on a security; a current account brings back
 * the first, a PEA the second, and a category holding both brings back both in one
 * calendar. Which of the two a row is decides what the row says, so nothing is drawn as a
 * kind of thing it is not.
 *
 * **Which columns exist.** Not every column means something to every movement: a cash flow
 * has no quantity and no unit price, an order has no performance unless it is a purchase.
 * The answer is neither a column of blanks nor a different table per kind: the columns are
 * decided by what the perimeter actually holds. A current account draws four columns and
 * never a quantity; a PEA draws the quantity, the unit price and what the purchase has done
 * since; only a category holding both natures draws all of them, and there a cash flow
 * leaves the three order columns empty rather than filling them with a dash that would read
 * as a figure of zero. The table's own minimum width is the sum of the columns actually
 * drawn, so a list of four columns keeps its table down to where a list of eight cannot.
 *
 * **What this is not.** It is not the ledger of operations, which is `OperationsOverview`
 * at /patrimoine/operations: that one reads cash flows only, over every account at once, and
 * carries the search, the six filters, the category box on every row, the note written in
 * place and automatic categorisation. This one reads the three natures of one perimeter and
 * carries the two gestures that correct the other two. Measured on the seeded account: a
 * compte courant brings back the same 414 rows on both, a Livret A brings back 51 balance
 * steps here and nothing there, a PEA 127 dated orders here and nothing there. Which is why one
 * account links to the other view with its account filter set, below, and a category does
 * not: the ledger narrows to one account and there is no shape of that filter naming
 * several.
 *
 * **Where the correction happens.** Here, for both natures, and nowhere else. A cash flow
 * opens the dialog the operations page already uses -- the same component, so there is one
 * form and one set of rules about what an amount may be. An order opens the five fields of
 * a lot, from `lotEditing`, and so does the button above the list that records a new one:
 * three ways in and one idea of what a lot is.
 *
 * **And where a dated order is recorded.** Here too, since this is the tab an order is a
 * movement of. That button is the reason the thread of lots could leave the panel of a
 * line: recording an order was the one thing the product did nowhere else, so as long as it
 * lived inside that panel the panel had to exist. It is drawn above the list rather than at
 * the foot of it, because a compte bought into monthly for five years puts sixty months
 * between a reader and anything under them, and it is drawn on the strength of the accounts
 * this perimeter holds rather than of the movements already recorded: the emptiest
 * Mouvements tab in the product, a PEA whose one line was typed by hand, is exactly the
 * one whose first order matters most. See `AddLotDialog` for what the dialog asks and what
 * it reads back.
 */
export function MovementsTab({ accounts }: { accounts: AccountRow[] }) {
  const { t } = useTranslation('wealth');
  const { t: tPages } = useTranslation('pages');
  const qc = useQueryClient();

  // Sorted, so the perimeter of one category is one cache key however the list above it
  // happened to be ordered: the ids are the question, their sequence is not.
  const ids = useMemo(() => accounts.map((a) => a.id).sort(), [accounts]);
  /** The account this tab is about, when it is about one: what the ledger can filter on. */
  const onlyAccount = accounts.length === 1 ? accounts[0]!.id : null;
  const [limit, setLimit] = useState(MOVEMENTS_STEP);

  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: ['movements', ids, limit],
    queryFn: () => api.get<MovementsAnswer>(movementsQuery(ids, limit)),
    enabled: ids.length > 0,
  });

  /**
   * The accounts of this perimeter a dated order can even be about: a PEA, an assurance
   * vie, a CTO, a wallet. A livret carries a balance and never an order, so its Transactions
   * tab is offered nothing to record. A closed one is read and not written, like everywhere
   * else in this screen.
   */
  const lineAccounts = useMemo(
    () => accounts.filter((it) => holdsLines(it.type) && !it.archived),
    [accounts],
  );

  /**
   * The lines an order could land on, from the answer the Lignes tab of the same compte
   * already holds in the cache. Asked for only where an order is possible: a category of
   * livrets would be fetching a portfolio to draw nothing.
   */
  const { data: positions, isLoading: linesLoading } = useQuery({
    queryKey: ['positions'],
    queryFn: () => api.get<PositionsData>('/positions'),
    enabled: lineAccounts.length > 0,
  });
  const lines = useMemo(() => {
    const held = new Set(lineAccounts.map((it) => it.id));
    return (positions?.positions ?? []).filter((it) => held.has(it.accountId));
  }, [positions, lineAccounts]);

  // Where a line is created, for a perimeter that holds none yet: the form the Lignes tab
  // of that same account ends on, so there is one place in the product that creates a line.
  const homes = useMemo<LineHome[]>(
    () =>
      lineAccounts.map((it) => ({
        id: it.id,
        name: it.name,
        path: `/ajouter/${LINE_FORM[it.type]}?account=${it.id}`,
      })),
    [lineAccounts],
  );

  const allMonths = useMemo(() => data?.months ?? [], [data]);

  /**
   * What the ledger of operations carries and this tab did not: a search and the filters,
   * over the perimeter this tab is about.
   *
   * Narrowed here, over the months already loaded, rather than sent to the route: this
   * list is a calendar of three natures and the route answers it as a whole, so filtering
   * server-side would mean teaching it three filters it has no column for. What a reader
   * does with it is find a row among the ones on screen, and the count under the list
   * still says how many of the perimeter's movements are loaded at all.
   */
  const [filters, setFilters] = useState<TransactionFilters>(NO_FILTERS);
  const months = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const keep = (row: Movement) => {
      const label = row.kind === 'balance' ? row.accountName : (row.label ?? '');
      if (q && !label.toLowerCase().includes(q)) return false;
      if (filters.from && row.date < filters.from) return false;
      if (filters.to && row.date > filters.to) return false;
      if (filters.direction) {
        // A purchase is money leaving the pocket even though the column stores it
        // unsigned, which is why the side decides rather than the sign.
        const outgoing = row.kind === 'lot' ? row.side === 'buy' : Number(row.amount) < 0;
        if (filters.direction === 'in' && outgoing) return false;
        if (filters.direction === 'out' && !outgoing) return false;
      }
      return true;
    };
    return allMonths
      .map((m) => ({ ...m, movements: m.movements.filter(keep) }))
      .filter((m) => m.movements.length > 0);
  }, [allMonths, filters]);
  const shown = months.reduce((n, m) => n + m.movements.length, 0);

  /**
   * The columns this perimeter has anything to put in, and what they ask for in width.
   * Named on a row only when the perimeter holds more than one account: on a compte the
   * account column would repeat the heading of the page sixty times over.
   */
  const columns = useMemo(
    () =>
      presentColumns({
        account: accounts.length > 1,
        lot: months.some((m) => m.movements.some((it) => it.kind === 'lot')),
        perf: months.some((m) =>
          m.movements.some((it) => it.kind === 'lot' && it.perfSince !== null),
        ),
        balance: months.some((m) => m.movements.some((it) => it.kind === 'balance')),
      }),
    [accounts.length, months],
  );

  // Which of the two shapes the card has room for. Measured on the card and not on the
  // window: from `md` up the sidebar takes 248px of the window, so a 768px one leaves this
  // box narrower than a 767px one does.
  const { ref: cardRef, narrow } = useNarrowerThan(columns.minWidth);

  /**
   * The two lists the dropdowns are filled from: the operation form's, and the filter
   * bar's over the table.
   *
   * Asked for unconditionally since the bar arrived. It was fetched only once this tab
   * held a cash flow -- a PEA whose movements are all orders never opens the form -- but
   * the bar filters by account and by category on every perimeter, and a filter with an
   * empty list is a control that answers nothing.
   */
  const { data: accountChoices } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountChoice[]>('/accounts'),
  });
  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<CategoryChoice[]>('/categories'),
  });

  /**
   * Everything an edited or deleted operation moves. The movements of every perimeter, not
   * only this one: a category and each of its accounts are separate answers holding the
   * same row, so correcting it on one has to expire the others. The four beyond that are
   * the ones the operations page already invalidates, because they are the pages that sum
   * operations. An order goes through `invalidateLots` instead, from the same module its
   * form comes from, because a lot reaches totals a cash flow never touches.
   */
  const invalidate = () => {
    for (const key of [
      ['movements'],
      ['transactions'],
      ['categories'],
      ['categories', 'summary'],
      ['budget'],
      ['dashboard'],
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };

  const [addingOrder, setAddingOrder] = useState(false);
  const [editing, setEditing] = useState<CashMovement | null>(null);
  const [editingLot, setEditingLot] = useState<LotMovement | null>(null);
  const [toDelete, setToDelete] = useState<CashMovement | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /**
   * What a reader says a balance step was, written on the balance the step ends on.
   *
   * Through the route that repairs a balance, because that is what this is: the answer
   * is a column of that row, and a route of its own would have been a second way to
   * write to it. The route recomputes nothing when only this column moves, which is what
   * lets the answer land in one click rather than behind a rebuilt history.
   *
   * Only `movements` is expired. This is the one place a step is drawn, and the figure
   * the answer changes -- the month's interest -- is computed inside this very answer.
   * Nothing else in the application reads it yet, and invalidating pages that do not
   * would refetch a portfolio to redraw a word.
   */
  const [qualifyError, setQualifyError] = useState<string | null>(null);
  const qualify = useMutation({
    mutationFn: ({ row, kind }: { row: BalanceMovement; kind: BalanceChangeKind | null }) =>
      api.patch(`/accounts/${row.accountId}/balance/${row.id}`, { changeKind: kind }),
    onMutate: () => setQualifyError(null),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['movements'] }),
    onError: (e) =>
      setQualifyError(e instanceof ApiError ? e.message : t('accounts.movements.balance.failed')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/transactions/${id}`),
    onSuccess: () => {
      setToDelete(null);
      invalidate();
    },
    onError: (e) =>
      setDeleteError(e instanceof ApiError ? e.message : tPages('transactions.form.error')),
  });

  /**
   * The row of controls above the list, and the dialog one of them opens, around whatever the
   * list is doing.
   *
   * A frame rather than a line inside the list, because the list has four states -- refused,
   * loading, empty, and a run of months -- and neither control belongs to any of them: the
   * way out to the ledger is decided by the perimeter being one compte, and the way to record
   * an order by that compte being able to hold lines. Written inside the last state they
   * would have been missing from the three a reader needs them in most, an empty PEA first
   * among them.
   */
  const frame = (children: ReactNode) => (
    <div className="flex flex-col gap-4">
      {/* The ledger's own bar, on this perimeter: same component, same questions, minus
          the one the perimeter already answers. */}
      <TransactionSearchBar
        filters={filters}
        onChange={setFilters}
        accounts={accountChoices ?? []}
        categories={categories ?? []}
        withAccount={accounts.length > 1}
      />
      {(onlyAccount !== null || lineAccounts.length > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          {/* The same movements read the other way, for the one perimeter the ledger of
              operations can be narrowed to. Drawn on a compte and not on a category, because
              that list filters on one account and holds no shape for several: a link from a
              category would land on every operation the reader owns while promising the
              category's own, which is worse than no link. It is a way out and not a way in, so
              it is a link and never the tab's content: what is under it here is the three
              natures of this account, and what is over there is the one nature that can be
              searched, filtered and categorised. */}
          {onlyAccount && (
            <Link
              /* Through the codec that page reads its address with, rather than by spelling
                 the parameter here: a second copy of the slug is a second place for it to go
                 stale, and the ledger would answer an unfiltered list without saying so. */
              to={`${ACCOUNTS_OPERATIONS_PATH}?${filtersToParams(
                { ...NO_FILTERS, accountId: onlyAccount },
                new URLSearchParams(),
              )}`}
              className="inline-flex w-fit items-center gap-1.5 text-sm text-brand underline-offset-2 hover:underline pointer-coarse:min-h-11"
            >
              <IconList aria-hidden width={16} height={16} className="shrink-0" />
              {t('accounts.movements.allOperations')}
            </Link>
          )}
          {/* `ml-auto` and not a `justify-between` on the row: the way out beside it is drawn
              on a compte and not on a category, and a row of one control would otherwise put
              this button where the link is missing from. */}
          {lineAccounts.length > 0 && (
            <Button size="sm" className="ml-auto" onClick={() => setAddingOrder(true)}>
              <IconPlus width={16} height={16} />
              {t('accounts.movements.order.open')}
            </Button>
          )}
        </div>
      )}
      {children}
      {addingOrder && (
        <AddLotDialog
          lines={lines}
          homes={homes}
          loading={linesLoading}
          // The security alone tells two rows apart on a compte; across a category it does
          // not, and the account is what separates two lines of the same World fund.
          namesAccount={lineAccounts.length > 1}
          onClose={() => setAddingOrder(false)}
        />
      )}
    </div>
  );

  if (isError && !data) {
    return frame(
      <Card>
        <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
      </Card>,
    );
  }

  if (isLoading) {
    return frame(
      <Card>
        <Loading label={t('loading')} />
      </Card>,
    );
  }

  if (months.length === 0) {
    return frame(
      <Card>
        <p className="measure-line text-sm text-ink-soft">{t('accounts.movements.empty')}</p>
      </Card>,
    );
  }

  const actions: RowActions = {
    onEdit: setEditing,
    onEditLot: setEditingLot,
    onDelete: (row) => {
      setDeleteError(null);
      setToDelete(row);
    },
    onQualify: (row, kind) => qualify.mutate({ row, kind }),
    qualifying: qualify.isPending ? qualify.variables.row.id : null,
  };

  return frame(
    <>
      {/* What the percentage on an order means, said once. On screen and not only in a
          comment, because it is the one figure here a reader could take for something else:
          it is not the performance of the account, and it is not what the sale of those
          units earned. Drawn only where there is an order to explain. */}
      {columns.lot && (
        <p className="measure-note text-xs text-ink-faint">{t('accounts.movements.perfNote')}</p>
      )}

      {/* What a step is, and why it is not called anything yet. Drawn only where there is
          a step to explain, like the note above it: this is the one row on the page whose
          name is a question put to the reader rather than a fact read from the data. */}
      {columns.balance && (
        <p className="measure-note text-xs text-ink-faint">
          {t('accounts.movements.balance.note')}
        </p>
      )}

      {qualifyError && (
        <p role="alert" className="measure-line text-sm text-negative">
          {qualifyError}
        </p>
      )}

      {/* One card holding every month, not a card per month. A card per month was tried
          first and it is wrong on exactly the perimeter this tab matters most on: a PEA
          bought into once a month is sixty months of one line each, and sixty cards drew
          more frame than history. Inside one card the months are bands, the run reads as
          one continuous past, and a dense month looks the same as it did. */}
      {/* The window the ledger has and this tab did not. The argument for it is written
          in `OperationsOverview`: 200 records is 30 000px of page on a phone, and it puts
          "load more" three quarters of an hour of thumb away. This tab was the screen that
          argument condemned -- 12 721px at 390px on a category of securities. */}
      <Card className="max-h-[32rem] overflow-y-auto !p-0" ref={cardRef}>
        {narrow ? (
          months.map((month) => (
            <section key={month.month} className="border-t border-line first:border-t-0">
              <MonthBand month={month} />
              <RecordList label={monthHeading(month.month)}>
                {month.movements.map((row) => (
                  <MovementRecord
                    key={`${row.kind}-${row.id}`}
                    row={row}
                    namesAccount={columns.account}
                    actions={actions}
                  />
                ))}
              </RecordList>
            </section>
          ))
        ) : (
          /* One table for the whole card and a `tbody` per month, rather than a table per
             month: the column headers are written once at the top and the months stay the
             bands they were, each opening on its own name and its own figures. */
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: `${columns.minWidth}px` }}>
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                  <th className="py-2.5 pl-5 text-left font-medium">{t('positions.lotDate')}</th>
                  <th className="py-2.5 pl-3 text-left font-medium">
                    {t('accounts.movements.colLabel')}
                  </th>
                  {columns.account && (
                    <th className="py-2.5 pl-3 text-left font-medium">
                      {t('positions.movAccount')}
                    </th>
                  )}
                  {columns.lot && (
                    <>
                      <th className="py-2.5 pl-3 text-right font-medium">
                        {t('positions.lotQuantity')}
                      </th>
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
                  <th className="py-2.5 pr-5 pl-3 text-right font-medium">
                    {t('positions.lotEdit.actions')}
                  </th>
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
        )}
      </Card>

      {/* Outside every month, and only when history is missing. `total` comes from the
          database over the whole perimeter, so this says how many movements are not on
          screen rather than how many were read -- and it is what keeps the oldest month
          above from reading as a finished month. */}
      {data && shown < data.total && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-soft">
              {t('accounts.movements.partial', { shown, total: data.total })}
            </p>
            <Button variant="outline" onClick={() => setLimit((it) => it + MOVEMENTS_STEP)}>
              {t('accounts.movements.more')}
            </Button>
          </div>
        </Card>
      )}

      {editing && (
        <TransactionDialog
          tx={editing}
          accounts={accountChoices ?? []}
          categories={categories ?? []}
          onClose={() => setEditing(null)}
          onSaved={invalidate}
        />
      )}

      {editingLot?.holdingId && (
        <LotDialog
          holdingId={editingLot.holdingId}
          lotId={editingLot.id}
          name={editingLot.label ?? t('accounts.movements.unnamedLot')}
          draft={lotDraft(editingLot)}
          onClose={() => setEditingLot(null)}
        />
      )}

      {toDelete && (
        <ConfirmDeleteDialog
          title={tPages('transactions.deleteDialog.title')}
          name={toDelete.label}
          // The two figures that tell one "Virement" from the next one down the month, drawn
          // as the row drew them: the same date format, the same sign colour, and masked in
          // privacy mode like every other amount on the page.
          facts={
            <>
              <span className="tnum">{formatDate(toDelete.date)}</span>
              {' · '}
              <span className={`tnum font-medium ${signClass(Number(toDelete.amount))}`}>
                <Money>{formatEur(toDelete.amount)}</Money>
              </span>
            </>
          }
          bodySuffix={tPages('transactions.deleteDialog.bodySuffix')}
          confirmLabel={tPages('transactions.deleteDialog.confirm')}
          pendingLabel={tPages('transactions.deleteDialog.deleting')}
          error={deleteError}
          pending={remove.isPending}
          onCancel={() => setToDelete(null)}
          onConfirm={() => remove.mutate(toDelete.id)}
        />
      )}
    </>,
  );
}

/** What a row can be asked to do, passed down whole rather than as four props at a time. */
interface RowActions {
  onEdit: (row: CashMovement) => void;
  onEditLot: (row: LotMovement) => void;
  onDelete: (row: CashMovement) => void;
  /** Say what a step was, or take that back by naming what it already says. */
  onQualify: (row: BalanceMovement, kind: BalanceChangeKind | null) => void;
  /** The step whose answer is on its way to the server, so its two words stop taking clicks. */
  qualifying: string | null;
}

/** Which optional columns are drawn, how many there are, and what they ask for in width. */
interface Columns {
  account: boolean;
  lot: boolean;
  perf: boolean;
  /** Not a column of its own: what the last column has to hold room for. See COLUMN_REM. */
  balance: boolean;
  count: number;
  minWidth: number;
}

/**
 * The width each column asks for, in rem, and therefore the width the table asks for.
 *
 * A fixed minimum would be wrong at both ends. Sized for the eight columns a mixed category
 * draws, a current account of four columns would fall to the phone shape on a laptop it has
 * room on; sized for four, a PEA would keep a table that scrolls sideways with its amount
 * out of sight, which is the defect this threshold exists against. So it is the sum of
 * what is actually on screen, and it moves when the perimeter does.
 */
const COLUMN_REM = {
  date: 5.5,
  label: 12,
  account: 7,
  quantity: 5.5,
  unitPrice: 6,
  amount: 7,
  perf: 5,
  actions: 5.5,
  /**
   * What the last column asks for on top of its two icons when the perimeter holds a
   * balance step: two words a reader clicks, side by side. They are words and not icons
   * because there is no drawing of "interest" that a reader recognises without being
   * taught it, and this is the one control on the page whose whole job is to say which
   * of two things happened.
   */
  qualify: 9,
};

function presentColumns({
  account,
  lot,
  perf,
  balance,
}: {
  account: boolean;
  lot: boolean;
  perf: boolean;
  balance: boolean;
}): Columns {
  const rem =
    COLUMN_REM.date +
    COLUMN_REM.label +
    COLUMN_REM.amount +
    COLUMN_REM.actions +
    (account ? COLUMN_REM.account : 0) +
    (lot ? COLUMN_REM.quantity + COLUMN_REM.unitPrice : 0) +
    (perf ? COLUMN_REM.perf : 0) +
    (balance ? COLUMN_REM.qualify : 0);
  return {
    account,
    lot,
    perf,
    balance,
    count: 4 + (account ? 1 : 0) + (lot ? 2 : 0) + (perf ? 1 : 0),
    minWidth: rem * 16,
  };
}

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
function MonthBand({ month }: { month: MovementMonth }) {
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
function MovementName({ row }: { row: Movement }) {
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
function amountClass(row: Movement): string {
  // A cash flow and a balance step each carry their own sign and are coloured by it; an
  // order is gross and unsigned, because money moved into a position is not money gone.
  return row.kind === 'lot' ? '' : signClass(Number(row.amount));
}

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
      <td className="py-3 pr-5 pl-3 text-right whitespace-nowrap">
        <RowButtons row={row} actions={actions} />
      </td>
    </tr>
  );
}

/**
 * One movement where the table has no room to be a table.
 *
 * The record of `recordList`, the same one the operations list and the positions table fall
 * back to: the name and the amount share the first line, everything the columns said drops
 * underneath in the order the columns had, and each figure carries the name of its column
 * for a reader who hears the row rather than sees it.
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
        <RowButtons row={row} actions={actions} />
      </div>
    </RecordCard>
  );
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
function RowButtons({ row, actions }: { row: Movement; actions: RowActions }) {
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
              // in ui.tsx for why, and `touchFloor.test.ts` for what holds it there.
              'rounded-full border px-2.5 py-1 pointer-coarse:min-h-11 text-xs whitespace-nowrap transition-colors disabled:opacity-40',
              on
                ? 'border-brand bg-brand-soft font-medium text-brand'
                : 'border-line text-ink-soft hover:border-ink-faint hover:text-ink',
            )}
          >
            {word}
          </button>
        );
      })}
    </span>
  );
}
