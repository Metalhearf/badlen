import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import {
  filtersFromParams,
  filtersToParams,
  hasFilters,
  NO_FILTERS,
  periodReversed,
  type TransactionFilters,
} from '../../lib/transactionFilters';
import { Button, Card, Loading } from '../ui';
import { InfoDot } from '../HoverCard';
import { TransactionDialog } from '../TransactionDialog';
import { ConfirmDeleteDialog } from '../ConfirmDeleteDialog';
import { LotDialog, lotDraft } from '../lotEditing';
import { MovementsFrame } from './movements/MovementsFrame';
import { MovementRecords } from './movements/MovementRecords';
import { MovementsTable } from './movements/MovementsTable';
import { presentColumns } from './movements/movementColumns';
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
 * A perimeter's cash flows, orders and balance steps, month by month, and where they are
 * corrected. Columns follow what the perimeter holds.
 *
 * It asks what the /operations ledger asks, in the same words: the search and the filters
 * are the ledger's, kept in the address, and the server cuts the answer from every
 * movement the perimeter holds, so a month's net is the net of what matches. What this
 * adds to the ledger are the orders and the balance steps; what it lacks is the category
 * dropdown on each row, the note and the automatic pass, which stay on the ledger.
 */
export function MovementsTab({ accounts }: { accounts: AccountRow[] }) {
  const { t } = useTranslation('wealth');
  const { t: tPages } = useTranslation('pages');
  const qc = useQueryClient();

  // Sorted, so a perimeter is one cache key whatever the order.
  const ids = useMemo(() => accounts.map((a) => a.id).sort(), [accounts]);
  const [limit, setLimit] = useState(MOVEMENTS_STEP);

  // In the address and nowhere else, as on the ledger: a filtered tab can be bookmarked,
  // left and come back to, and `replace` keeps Back from walking through every keystroke.
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const setFilters = useCallback(
    (next: TransactionFilters) => {
      setParams(filtersToParams(next, params), { replace: true });
      setLimit(MOVEMENTS_STEP);
    },
    [params, setParams],
  );
  const searching = hasFilters(filters);
  const reversed = periodReversed(filters);
  // One account of the perimeter, when the reader narrowed to it; an id outside it matches nothing.
  const asked = useMemo(
    () => (filters.accountId ? ids.filter((id) => id === filters.accountId) : ids),
    [ids, filters.accountId],
  );

  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.movements(asked, limit, filters),
    queryFn: () => api.get<MovementsAnswer>(movementsQuery(asked, limit, filters)),
    enabled: asked.length > 0 && !reversed,
    // The previous answer stays while the next is fetched, so typing does not blank the list.
    placeholderData: keepPreviousData,
  });

  // Always fetched: the filter bar needs them on every perimeter.
  const { data: accountChoices } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountChoice[]>('/accounts'),
  });
  const { data: categories } = useQuery({
    queryKey: qk.categories(),
    queryFn: () => api.get<CategoryChoice[]>('/categories'),
  });
  // The bar offers this perimeter's accounts only: another one can match no row here.
  const scopeAccounts = useMemo(
    () => (accountChoices ?? []).filter((a) => ids.includes(a.id)),
    [accountChoices, ids],
  );

  const months = useMemo(() => (reversed ? [] : (data?.months ?? [])), [data, reversed]);
  const shown = months.reduce((n, m) => n + m.movements.length, 0);

  // The account column only for several accounts; the category is filterable, so a column.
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
        balance: months.some((m) =>
          m.movements.some((it) => it.kind === 'balance' && it.explained === null),
        ),
        actions: months.some((m) => m.movements.some((it) => it.kind !== 'balance')),
      }),
    [accounts.length, months],
  );

  const anyExplained = months.some((m) =>
    m.movements.some(
      (it) => it.kind === 'balance' && it.explained !== null && Number(it.explained) !== 0,
    ),
  );

  // The card, not the window: the sidebar appears at `md`.
  const { ref: cardRef, narrow } = useNarrowerThan(columns.minWidth);

  // Orders use `invalidateLots`, which reaches more totals.
  const invalidate = () => invalidateOperation(qc);

  const [editing, setEditing] = useState<CashMovement | null>(null);
  const [editingLot, setEditingLot] = useState<LotMovement | null>(null);
  // Date and amount tell two "Virement" apart in the confirmation.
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

  // The qualification is a column of the closing balance, so through its repair route;
  // only `movements` reads it.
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
      accountChoices={scopeAccounts}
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

  if (reversed) {
    return frame(
      <Card>
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="text-ink">{tPages('transactions.filters.periodReversed')}</p>
          <Button variant="outline" onClick={() => setFilters({ ...filters, from: '', to: '' })}>
            {tPages('transactions.filters.periodClear')}
          </Button>
        </div>
      </Card>,
    );
  }

  if (months.length === 0) {
    return frame(
      <Card>
        {searching ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="text-ink">{t('accounts.movements.noMatch.title')}</p>
            <p className="max-w-md text-sm text-ink-soft">{t('accounts.movements.noMatch.body')}</p>
            <Button variant="outline" onClick={() => setFilters(NO_FILTERS)}>
              {tPages('transactions.noMatch.clear')}
            </Button>
          </div>
        ) : (
          <p className="measure-line text-sm text-ink-soft">{t('accounts.movements.empty')}</p>
        )}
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
      {(columns.lot || columns.balance || anyExplained) && (
        <p className="measure-note flex items-baseline gap-1 text-xs text-ink-faint">
          {columns.balance
            ? t('accounts.movements.balance.hint')
            : columns.lot
              ? null
              : t('accounts.movements.balance.explainedNote')}
          {(columns.balance || columns.lot) && (
            <InfoDot
              text={[
                columns.balance ? t('accounts.movements.balance.note') : null,
                anyExplained ? t('accounts.movements.balance.explainedNote') : null,
                columns.lot ? t('accounts.movements.perfNote') : null,
              ]
                .filter(Boolean)
                .join('\n\n')}
            />
          )}
        </p>
      )}

      {qualifyError && (
        <p role="alert" className="measure-line text-sm text-negative">
          {qualifyError}
        </p>
      )}

      {/* One scrolling card for every month, as in the ledger. */}
      {/* The window the ledger has and this tab did not. The argument for it is written
          in `OperationsOverview`: 200 records is 30 000px of page on a phone, and it puts
          "load more" three quarters of an hour of thumb away. This tab was the screen that
          argument condemned, 12 721px at 390px on a category of securities. */}
      <Card className="relative max-h-[32rem] overflow-y-auto !p-0" ref={cardRef}>
        {narrow ? (
          <MovementRecords months={months} namesAccount={columns.account} actions={actions} />
        ) : (
          <MovementsTable months={months} columns={columns} actions={actions} />
        )}
      </Card>

      {/* `total` counts the whole perimeter, so a partial oldest month is said to be one. */}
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
