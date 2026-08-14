import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import type { AccountRow } from '../lib/accounts';
import { Button, Card, Chip, EmptyState, Skeleton } from './ui';
import { LoadError } from './LoadError';
import { formatEur } from '../lib/format';
import { Money } from '../lib/privacy';
import { usePersistentState } from '../lib/usePersistentState';
import { IconPlus } from './icons';
import { useAccountSort, SortHeader, accountCategory } from './accountsTable';
import { AccountGroupRow, AccountTableRow, type AccountGroup } from './accountRows';
import { AccountCard, AccountGroupCards } from './accountCards';
import { RecordList, SortMenu } from './recordList';
import { AccountEditDialog } from './AccountEditDialog';
import { aggregatePricing, PriceFreshnessNote } from './PriceFreshness';
import { ArchivedTotalNote } from './ArchivedTotalNote';
import { useNarrowerThan } from '../lib/useNarrowerThan';

/** What the table needs to hold its six columns. Under it, it stops being a table. */
const TABLE_MIN_WIDTH = 42 * 16;

export function AccountsManager() {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['accounts'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const {
    data: accounts,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });

  const { sort, toggleSort, sortAccounts } = useAccountSort();
  const [toDelete, setToDelete] = useState<AccountRow | null>(null);
  const [toEdit, setToEdit] = useState<AccountRow | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  // A refresh whose external source is down answers 503 naming it. That answer was
  // being dropped on the floor: the button spun, nothing changed, and nothing said
  // why, which on a page of totals reads as "your figures are up to date".
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncMut = useMutation({
    mutationFn: (id: string) => {
      setSyncError(null);
      return api.post(`/accounts/${id}/sync`);
    },
    onSuccess: invalidate,
    onError: (e) => setSyncError(e instanceof ApiError ? e.message : t('manager.syncFailed')),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => api.del(`/accounts/${id}`),
    onSuccess: () => {
      setToDelete(null);
      invalidate();
    },
  });
  const archiveMut = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api.patch(`/accounts/${id}`, { archived }),
    onSuccess: invalidate,
  });

  const total = (accounts ?? []).reduce((s, a) => s + Number(a.valueEur), 0);
  const archivedCount = (accounts ?? []).filter((a) => a.archived).length;
  // The header figure sums every account, archived ones included, so its
  // freshness is rolled up over that same set and not over the visible rows.
  const pricing = aggregatePricing(accounts ?? []);

  const sortedAll = useMemo(() => sortAccounts(accounts ?? []), [accounts, sortAccounts]);
  const sorted = useMemo(
    () => (showArchived ? sortedAll : sortedAll.filter((a) => !a.archived)),
    [sortedAll, showArchived],
  );

  const [grouped, setGrouped] = usePersistentState('badlen:accounts:grouped', true);
  // Per-category collapse state in the grouped view (persisted).
  const [groupCollapsed, setGroupCollapsed] = usePersistentState<Record<string, boolean>>(
    'badlen:accounts:groupCollapsed',
    {},
  );

  // Groups by account category (for the grouped view + the category donut).
  //
  // Built from every account and not from the rows on screen. A subtotal made of the
  // visible rows moved each time the reader pressed "show archived" while the figure
  // above it, which counts everything, did not: a table whose head and body disagree.
  // The donut went with it, redistributing its shares on a display filter. What is
  // filtered is which rows are listed under a category, never what its total counts.
  const groups = useMemo(() => {
    const byCategory = new Map<string, AccountRow[]>();
    for (const a of sortedAll) {
      const { key } = accountCategory(a.type);
      const rows = byCategory.get(key);
      if (rows) rows.push(a);
      else byCategory.set(key, [a]);
    }
    return [...byCategory.values()]
      .map<AccountGroup>((all) => ({
        ...accountCategory(all[0]!.type),
        total: all.reduce((s, a) => s + Number(a.valueEur), 0),
        accounts: showArchived ? all : all.filter((a) => !a.archived),
        // Rolled up over the set the subtotal counts, like the header's own note.
        pricing: aggregatePricing(all),
      }))
      .sort((x, y) => y.total - x.total);
  }, [sortedAll, showArchived]);
  // Share denominator = positive (asset) categories only; debts are shown but not shared.
  const assetTotal = groups.reduce((s, g) => s + Math.max(0, g.total), 0);

  // The gestures a row offers, identical whichever of the two shapes draws it.
  const rowActions = (a: AccountRow) => ({
    onSync: () => syncMut.mutate(a.id),
    syncing: syncMut.isPending,
    onEdit: () => setToEdit(a),
    onArchive: () => archiveMut.mutate({ id: a.id, archived: !a.archived }),
    archiving: archiveMut.isPending,
    onDelete: () => setToDelete(a),
  });

  const renderRow = (a: AccountRow, inGroup = false): ReactNode => (
    <AccountTableRow key={a.id} account={a} inGroup={inGroup} {...rowActions(a)} />
  );
  const renderCard = (a: AccountRow, inGroup = false): ReactNode => (
    <AccountCard key={a.id} account={a} indented={inGroup} {...rowActions(a)} />
  );

  // Which of the two the card has room for. Measured on the card and not on the
  // window: the sidebar takes 248px of it from `md` up, so a 768px window leaves
  // this box narrower than a 700px one does.
  const { ref: cardRef, narrow } = useNarrowerThan(TABLE_MIN_WIDTH);

  /* Before the first account there is no table to head, so the header is not drawn
     either. It used to stand over the empty row carrying a 0,00 € total of nothing and
     a grouped/split switch with nothing to switch, above a line reading "add one above"
     while the only button on the page was below. One card instead, saying what the
     table will hold and carrying the way to fill it. */
  /* A request that failed is not an account list that is empty, and "Aucun compte
     pour l'instant" over a portfolio the server could not answer for is the worst
     sentence this screen can say. Asked before the blank card below, which is about a
     reader who has genuinely added nothing yet. */
  if (isError && !accounts) {
    return <LoadError onRetry={() => void refetch()} retrying={isFetching} />;
  }

  if (!isLoading && (accounts ?? []).length === 0) {
    return (
      <EmptyState
        title={t('manager.blank.title')}
        help={t('manager.blank.help')}
        action={
          <Link to="/ajouter">
            <Button>
              <IconPlus width={16} height={16} />
              {t('manager.addToggleShow')}
            </Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Card className="animate-rise overflow-hidden !p-0" ref={cardRef}>
        {/* Wrapping, because at 358px of card the four things in here cannot sit on
            one line: the subtitle was coming out one word tall and the total, which
            is the figure the page is opened for, was the item being squeezed. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg tracking-tight">{t('manager.title')}</h2>
            <p className="text-xs text-ink-faint">{t('manager.subtitle')}</p>
            <PriceFreshnessNote pricing={pricing} className="mt-1" />
            {/* The header figure sums the archived accounts the list leaves out, so
                the part of it that answers for no row on screen is named here. The
                category subtotals count the same set, and the grouped view says so
                once for the whole table rather than six times, once per category. */}
            <ArchivedTotalNote accounts={accounts ?? []} subtotals={grouped} className="mt-1" />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {archivedCount > 0 && (
              <button
                onClick={() => setShowArchived((v) => !v)}
                className="text-xs text-ink-faint hover:text-ink"
              >
                {showArchived
                  ? t('dashAccounts.hideArchived', { count: archivedCount })
                  : t('dashAccounts.showArchived', { count: archivedCount })}
              </button>
            )}
            <div className="flex gap-1 rounded-full border border-line bg-surface p-0.5">
              <Chip active={grouped} onClick={() => setGrouped(true)}>
                {t('manager.viewGrouped')}
              </Chip>
              <Chip active={!grouped} onClick={() => setGrouped(false)}>
                {t('manager.viewSplit')}
              </Chip>
            </div>
            <span className="tnum text-sm font-medium">
              <Money>{formatEur(total)}</Money>
            </span>
          </div>
        </div>
        {syncError && (
          <p role="alert" className="border-b border-line px-5 py-3 text-sm text-negative">
            {syncError}
          </p>
        )}
        {isLoading ? (
          <div className="flex flex-col gap-3 px-5 py-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : narrow ? (
          <>
            {/* The sort the column headers carry, for a list that has none. */}
            <div className="border-b border-line px-5 py-2.5">
              <SortMenu
                options={[
                  { value: 'name' as const, label: t('accountsCol.name') },
                  { value: 'category' as const, label: t('accountsCol.category') },
                  { value: 'institution' as const, label: t('accountsCol.institution') },
                  { value: 'valueEur' as const, label: t('accountsCol.value') },
                  { value: 'gainPct' as const, label: t('accountsCol.gain') },
                ]}
                value={sort.key}
                dir={sort.dir}
                // `toggleSort` on the key already held flips the direction, which is
                // exactly what the two controls each need and neither has to know.
                onChange={(key) => key !== sort.key && toggleSort(key)}
                onToggleDir={() => toggleSort(sort.key)}
              />
            </div>
            <RecordList label={t('manager.title')}>
              {grouped
                ? groups.map((g) => {
                    const open = !(groupCollapsed[g.key] ?? false);
                    return (
                      <AccountGroupCards
                        key={g.key}
                        group={g}
                        assetTotal={assetTotal}
                        open={open}
                        onToggle={() =>
                          setGroupCollapsed((p) => ({ ...p, [g.key]: !(p[g.key] ?? false) }))
                        }
                      >
                        {g.accounts.map((a) => renderCard(a, true))}
                      </AccountGroupCards>
                    );
                  })
                : sorted.map((a) => renderCard(a))}
            </RecordList>
          </>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[42rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                    <SortHeader
                      label={t('accountsCol.name')}
                      col="name"
                      sort={sort}
                      onClick={toggleSort}
                      className="pl-5 text-left"
                    />
                    <SortHeader
                      label={t('accountsCol.category')}
                      col="category"
                      sort={sort}
                      onClick={toggleSort}
                      className="text-left"
                    />
                    <SortHeader
                      label={t('accountsCol.institution')}
                      col="institution"
                      sort={sort}
                      onClick={toggleSort}
                      className="text-left"
                    />
                    <SortHeader
                      label={t('accountsCol.value')}
                      col="valueEur"
                      sort={sort}
                      onClick={toggleSort}
                      className="text-right"
                    />
                    <SortHeader
                      label={t('accountsCol.gain')}
                      col="gainPct"
                      sort={sort}
                      onClick={toggleSort}
                      className="text-right"
                    />
                    <th className="py-2.5 pr-5 pl-4 text-right font-medium">
                      {t('accountsCol.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {grouped
                    ? groups.map((g) => {
                        const open = !(groupCollapsed[g.key] ?? false);
                        return (
                          <Fragment key={g.key}>
                            <AccountGroupRow
                              group={g}
                              assetTotal={assetTotal}
                              open={open}
                              onToggle={() =>
                                setGroupCollapsed((p) => ({ ...p, [g.key]: !(p[g.key] ?? false) }))
                              }
                            />
                            {open && g.accounts.map((a) => renderRow(a, true))}
                          </Fragment>
                        );
                      })
                    : sorted.map((a) => renderRow(a))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Link
        to="/ajouter"
        className="inline-flex items-center gap-2 self-start rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 text-sm font-medium text-ink-soft hover:bg-surface-2 hover:text-ink"
      >
        <IconPlus width={16} height={16} />
        {t('manager.addToggleShow')}
      </Link>

      {toEdit && (
        <AccountEditDialog account={toEdit} onClose={() => setToEdit(null)} onSaved={invalidate} />
      )}

      {toDelete && (
        <ConfirmDialog
          title={t('deleteDialog.title')}
          body={
            <>
              <b className="text-ink">{toDelete.name}</b> {t('deleteDialog.bodySuffix')}
            </>
          }
          confirmLabel={
            deleteMut.isPending ? t('deleteDialog.deleting') : t('deleteDialog.confirm')
          }
          onCancel={() => setToDelete(null)}
          onConfirm={() => deleteMut.mutate(toDelete.id)}
          pending={deleteMut.isPending}
        />
      )}
    </div>
  );
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  onCancel,
  onConfirm,
  pending,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  pending?: boolean;
}) {
  const { t } = useTranslation('wealth');
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onCancel}>
      <div
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display text-lg tracking-tight">{title}</h2>
        <p className="mt-2 text-sm text-ink-soft">{body}</p>
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {t('cancel')}
          </Button>
          <button
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:brightness-110 disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
