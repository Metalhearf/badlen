import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { BalanceChangeKind } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { invalidateLots, invalidateOperation } from '../../lib/invalidate';
import { LoadError } from '../LoadError';
import { formatEur, formatNumber, signClass } from '../../lib/format';
import { formatDate } from '../../lib/preferences';
import { Money } from '../../lib/privacy';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import { type AccountRow } from '../../lib/accounts';
import {
  movementsQuery,
  MOVEMENTS_STEP,
  type BalanceMovement,
  type CashMovement,
  type LotMovement,
  type MovementsAnswer,
} from '../../lib/movements';
import { Button, Card, Loading } from '../ui';
import { InfoDot } from '../HoverCard';
import { TransactionDialog } from '../TransactionDialog';
import { ConfirmDeleteDialog } from '../ConfirmDeleteDialog';
import { LotDialog, lotDraft } from '../lotEditing';
import { MovementsFrame } from './movements/MovementsFrame';
import { MovementRecords } from './movements/MovementRecords';
import { MovementsTable } from './movements/MovementsTable';
import { presentColumns } from './movements/movementColumns';
import { useMovementFilter } from './movements/useMovementFilter';
import type { RowActions } from './movements/movementRow';
import { useOperationDeletion } from './useOperationDeletion';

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
 * One component for the two levels, because a category and a compte differ only in how
 * many accounts they name and both ask the same route the same question.
 *
 * **What a movement is.** A `Transaction` is a cash flow on an account and a `Trade` is a
 * dated order on a security; a category holding both brings back both in one calendar, and
 * which of the two a row is decides what the row says.
 *
 * **Which columns exist** is decided by what the perimeter actually holds, rather than by
 * a column of blanks or a different table per kind. A category holding both natures draws
 * all of them, and there a cash flow leaves the order columns empty rather than filling
 * them with a dash that would read as a figure of zero. The table's minimum width is the
 * sum of the columns actually drawn, so a short list keeps its table where a long one
 * cannot.
 *
 * **What this is not.** Not the ledger of operations (`OperationsOverview` at
 * /operations), which reads cash flows only, over every account at once, and carries the
 * search, the filters and automatic categorisation. This one reads the three natures of
 * one perimeter and carries the gestures that correct the other two. One account links to
 * that view with its account filter set; a category does not, there being no shape of that
 * filter naming several.
 *
 * **Where the correction happens.** Here, for both natures, and nowhere else. A cash flow
 * opens the dialog the operations page already uses, and an order opens the five fields of
 * a lot from `lotEditing`, as does the button above the list that records a new one.
 *
 * That button is drawn above the list rather than at its foot, because a compte bought into
 * monthly for years puts many months between a reader and anything below, and it is drawn
 * on the strength of the accounts this perimeter holds rather than of the movements already
 * recorded: the emptiest Mouvements tab is the one whose first order matters most.
 */
export function MovementsTab({ accounts }: { accounts: AccountRow[] }) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();

  // Sorted, so the perimeter of one category is one cache key however the list above it
  // happened to be ordered: the ids are the question, their sequence is not.
  const ids = useMemo(() => accounts.map((a) => a.id).sort(), [accounts]);
  const [limit, setLimit] = useState(MOVEMENTS_STEP);

  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.movements(ids, limit),
    queryFn: () => api.get<MovementsAnswer>(movementsQuery(ids, limit)),
    enabled: ids.length > 0,
  });

  const allMonths = useMemo(() => data?.months ?? [], [data]);
  const { filters, setFilters, months, shown } = useMovementFilter(allMonths);

  /**
   * The columns this perimeter has anything to put in, and what they ask for in width.
   * Named on a row only when the perimeter holds more than one account: on a compte the
   * account column would repeat the heading of the page sixty times over.
   *
   * The category is drawn on the same rule, and it is a column here for the reason it is
   * one in the ledger of operations: the bar above this list filters on it, and a value
   * rows are picked by is a value rows are compared by. Under the label it read as part
   * of the shop's name.
   */
  const columns = useMemo(
    () =>
      presentColumns({
        account: accounts.length > 1,
        category: months.some((m) =>
          m.movements.some((it) => it.kind === 'transaction' && it.categoryName !== null),
        ),
        lot: months.some((m) => m.movements.some((it) => it.kind === 'lot')),
        perf: months.some((m) =>
          m.movements.some((it) => it.kind === 'lot' && it.perfSince !== null),
        ),
        balance: months.some((m) => m.movements.some((it) => it.kind === 'balance')),
        actions: months.some((m) => m.movements.some((it) => it.kind !== 'balance')),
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
   * held a cash flow, a PEA whose movements are all orders never opens the form, but
   * the bar filters by account and by category on every perimeter, and a filter with an
   * empty list is a control that answers nothing.
   */
  const { data: accountChoices } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountChoice[]>('/accounts'),
  });
  const { data: categories } = useQuery({
    queryKey: qk.categories(),
    queryFn: () => api.get<CategoryChoice[]>('/categories'),
  });

  // An order goes through `invalidateLots` instead, because a lot reaches totals a cash
  // flow never touches.
  const invalidate = () => invalidateOperation(qc);

  const [editing, setEditing] = useState<CashMovement | null>(null);
  const [editingLot, setEditingLot] = useState<LotMovement | null>(null);
  // The two figures that tell one "Virement" from the next one down the month, drawn as
  // the row drew them: the same date format, the same sign colour, and masked in privacy
  // mode like every other amount on the page.
  const deletion = useOperationDeletion<CashMovement>((row) => (
    <>
      <span className="tnum">{formatDate(row.date)}</span>
      {' · '}
      <span className={`tnum font-medium ${signClass(Number(row.amount))}`}>
        <Money>{formatEur(row.amount)}</Money>
      </span>
    </>
  ));

  // An order whose line was deleted, confirmed against its day and its figures.
  const [orphan, setOrphan] = useState<LotMovement | null>(null);
  const [orphanError, setOrphanError] = useState<string | null>(null);
  const removeOrphan = useMutation({
    mutationFn: (row: LotMovement) => api.del(`/accounts/${row.accountId}/lots/${row.id}`),
    onSuccess: () => {
      setOrphan(null);
      invalidateLots(qc, null);
    },
    onError: (e) => setOrphanError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  /**
   * What a reader says a balance step was, written on the balance the step ends on.
   *
   * Through the route that repairs a balance, because that is what this is: the answer
   * is a column of that row, and a route of its own would have been a second way to
   * write to it. The route recomputes nothing when only this column moves, which is what
   * lets the answer land in one click rather than behind a rebuilt history.
   *
   * Only `movements` is expired. This is the one place a step is drawn, and the figure
   * the answer changes, the month's interest, is computed inside this very answer.
   * Nothing else in the application reads it yet, and invalidating pages that do not
   * would refetch a portfolio to redraw a word.
   */
  const [qualifyError, setQualifyError] = useState<string | null>(null);
  const qualify = useMutation({
    mutationFn: ({ row, kind }: { row: BalanceMovement; kind: BalanceChangeKind | null }) =>
      api.patch(`/accounts/${row.accountId}/balance/${row.id}`, { changeKind: kind }),
    onMutate: () => setQualifyError(null),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.movements() }),
    onError: (e) => setQualifyError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  const frame = (children: ReactNode) => (
    <MovementsFrame
      accounts={accounts}
      filters={filters}
      onFilters={setFilters}
      accountChoices={accountChoices ?? []}
      categories={categories ?? []}
    >
      {children}
    </MovementsFrame>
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
    onDelete: deletion.request,
    onDeleteLot: (row) => {
      setOrphanError(null);
      setOrphan(row);
    },
    onQualify: (row, kind) => qualify.mutate({ row, kind }),
    qualifying: qualify.isPending ? qualify.variables.row.id : null,
  };

  return frame(
    <>
      {/* The one line a reader has to act on stays on screen: a balance change is not an
          operation and they are the only one who can say what it was. What the percentage
          on an order means, and what the application cannot know on its own, are behind
          the mark. Drawn only where there is something of the kind to explain. */}
      {(columns.lot || columns.balance) && (
        <p className="measure-note flex items-baseline gap-1 text-xs text-ink-faint">
          {columns.balance ? t('accounts.movements.balance.hint') : null}
          <InfoDot
            text={[
              columns.balance ? t('accounts.movements.balance.note') : null,
              columns.lot ? t('accounts.movements.perfNote') : null,
            ]
              .filter(Boolean)
              .join('\n\n')}
          />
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
          argument condemned, 12 721px at 390px on a category of securities. */}
      <Card className="max-h-[32rem] overflow-y-auto !p-0" ref={cardRef}>
        {narrow ? (
          <MovementRecords months={months} namesAccount={columns.account} actions={actions} />
        ) : (
          <MovementsTable months={months} columns={columns} actions={actions} />
        )}
      </Card>

      {/* Outside every month, and only when history is missing. `total` comes from the
          database over the whole perimeter, so this says how many movements are not on
          screen rather than how many were read, and it is what keeps the oldest month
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
          amount={editingLot.amount}
          draft={lotDraft(editingLot)}
          onClose={() => setEditingLot(null)}
        />
      )}

      {deletion.dialog}

      {orphan && (
        <ConfirmDeleteDialog
          title={t('accounts.movements.deleteLotDialog.title')}
          name={t('accounts.movements.deleteLotDialog.name', {
            name: orphan.label ?? t('accounts.movements.unnamedLot'),
          })}
          facts={
            <>
              {t(orphan.side === 'sell' ? 'accounts.movements.sell' : 'accounts.movements.buy')}
              {' · '}
              <span className="tnum">{formatDate(orphan.date)}</span>
              {' · '}
              <span className="tnum">
                {formatNumber(Number(orphan.quantity), { maxDecimals: 8 })} ×{' '}
                <Money>{formatEur(orphan.unitPrice)}</Money>
              </span>
              {' · '}
              <span className="tnum font-medium">
                <Money>{formatEur(orphan.amount)}</Money>
              </span>
            </>
          }
          bodySuffix={t('accounts.movements.deleteLotDialog.bodySuffix')}
          confirmLabel={t('accounts.movements.deleteLotDialog.confirm')}
          pendingLabel={t('accounts.movements.deleteLotDialog.deleting')}
          error={orphanError}
          pending={removeOrphan.isPending}
          onCancel={() => setOrphan(null)}
          onConfirm={() => removeOrphan.mutate(orphan)}
        />
      )}
    </>,
  );
}
