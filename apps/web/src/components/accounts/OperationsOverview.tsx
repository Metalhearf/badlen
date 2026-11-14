import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { invalidateOperation } from '../../lib/invalidate';
import { Button, Card, EmptyState } from '../ui';
import { LoadError } from '../LoadError';
import { GhostPage } from '../ghost/GhostPage';
import ghostFixture from '../ghost/fixtures/transactions.json';
import { IconPlus } from '../icons';
import { TransactionDialog } from '../TransactionDialog';
import type { TxRow } from '../../lib/movements';
import type { CategoryNode } from '../../lib/categoryTree';
import { TransactionSearchBar } from '../TransactionSearchBar';
import {
  filtersFromParams,
  filtersToParams,
  hasFilters,
  NO_FILTERS,
  periodReversed,
  transactionsQuery,
  type TransactionFilters,
} from '../../lib/transactionFilters';
import { OperationsListCard } from './operations/OperationsListCard';
import { useOperationDeletion } from './useOperationDeletion';
import type { OperationActions } from './operations/operationControls';

interface AccountChoice {
  id: string;
  name: string;
  archived: boolean;
}
/** What `GET /transactions` answers: one page, and the size of the set it came from. */
interface TransactionPage {
  rows: TxRow[];
  total: number;
}

/** One empty list for every render, or a memoised row would see a new one each time. */
const NO_CATEGORIES: CategoryNode[] = [];

/** Every operation the reader owns, whichever account it moved through: read,
 * categorized, entered, edited and deleted.
 *
 * It sits in the Patrimoine section, at `/operations`. An operation is a movement on an
 * account, so it belongs in the section that holds the accounts, beside the other reading
 * that crosses the envelopes, every held line at once, `HeldLinesOverview`. A filtered
 * list is kept in the query string (see `transactionFilters.ts`).
 *
 * This is the one ledger of operations in the product, and it is not the same report as
 * the Mouvements tab of an account or of a category. That one is `MovementsTab`, a
 * month-by-month calendar of the three things a perimeter records: cash flows, dated
 * orders on a security, and steps between two typed balances. On a compte courant the
 * two answer the same rows; on a Livret A the tab holds balance steps and this ledger
 * nothing, and on a PEA dated orders and nothing.
 *
 * What is here and cannot be there is the search, the six filters, the category dropdown
 * on every row, the note written in place, and automatic categorisation. What is there
 * and cannot be here is the other two natures and the two gestures that correct them.
 * `MovementsTab` links here for one account, which is this list with its account filter
 * set.
 *
 * There is no Import page and no route to one: batch ingestion is not a browser gesture,
 * and the "Complete your wealth" hub says so in as many words (`add.importNote` in
 * wealth.json). It goes through the MCP server and `POST /v1/import` instead, so this
 * view owns every gesture a reader has on an operation.
 *
 * The list this page holds is a slice, never the whole table: `GET /transactions` reads
 * `TRANSACTIONS_PAGE_SIZE` rows at a time. That slice reaches nothing but this screen:
 *
 * - Nothing else in the browser fetches `/transactions`. Categories.tsx only invalidates
 *   the query key; achievements.ts only links to the route.
 * - Every figure that sums operations asks the database for it and never this array. The
 *   category totals go through `transaction.groupBy`, the budget and the fees page each
 *   run their own `findMany` over the window they cover, the dashboard reads no
 *   transaction at all, and the two categorization ratios (insights, achievements) are
 *   `transaction.count`. The one `take` among them is the insights card that shows the
 *   three biggest expenses, where three is the card.
 *
 * So a truncated slice cannot make a money figure wrong. It can make this page's own
 * count wrong, which is why the count says both numbers and the reader can ask for the
 * rest. */
export function OperationsOverview() {
  const { t } = useTranslation('pages');
  // The two strings naming this view live beside the tab that reaches it, in
  // `wealth`, so the entry and the heading under it cannot come to say two things.
  const { t: tWealth } = useTranslation('wealth');
  const qc = useQueryClient();

  const { data: categories } = useQuery({
    queryKey: qk.categories(),
    queryFn: () => api.get<CategoryNode[]>('/categories'),
  });

  /**
   * What the reader is asking the list for, kept in the address and nowhere else, so there
   * is no second copy to fall out of step with it and a filtered list is something a
   * reader can bookmark, leave and come back to.
   *
   * `replace` and not a push, so the back button leaves the page instead of walking back
   * through every word the reader typed.
   */
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const setFilters = useCallback(
    (next: TransactionFilters) => setParams(filtersToParams(next, params), { replace: true }),
    [params, setParams],
  );
  const searching = hasFilters(filters);
  const reversed = periodReversed(filters);

  /**
   * The list, a page at a time, oldest end open. Progressive rather than numbered: a reader
   * looks for something recent and goes down until they find it, and nobody knows which
   * numbered page holds the payment they are after.
   *
   * The filters are part of the key, so changing one starts a fresh walk, and part of the
   * request, so the answer is cut from every operation the reader owns rather than from
   * the page they happen to hold.
   */
  const list = useInfiniteQuery({
    queryKey: qk.transactions(filters),
    queryFn: ({ pageParam }) =>
      api.get<TransactionPage>(transactionsQuery(filters, pageParam || undefined)),
    initialPageParam: '',
    // Both stops matter: `total` closes the button once everything is in, and an empty
    // page closes it if the count and the rows ever disagree.
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.rows.length, 0);
      if (loaded >= last.total || last.rows.length === 0) return undefined;
      return last.rows[last.rows.length - 1]!.id;
    },
    // The previous answer stays on screen while the next filter is fetched, rather than
    // the table blanking on every keystroke. It is never wrong about itself: the count
    // beside it comes from the same answer as the rows under it.
    placeholderData: keepPreviousData,
    // A window whose end precedes its start is refused by the route, and asking anyway
    // would leave the reader looking at the previous answer under the dates they typed.
    enabled: !reversed,
  });
  const txs = useMemo(() => list.data?.pages.flatMap((p) => p.rows) ?? [], [list.data]);
  const total = list.data?.pages[list.data.pages.length - 1]?.total ?? 0;
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountChoice[]>('/accounts'),
  });
  /** No operation at all and nothing being asked of the list: the first-run state. */
  const blank = !reversed && !searching && !list.isLoading && txs.length === 0;
  /**
   * Whether an operation can be recorded at all: every one of them sits on an account, so
   * with none the dialog would open on an empty dropdown and a dead save button. The
   * button is withheld instead and the card below sends the reader to the account forms.
   */
  const canRecord = accounts != null && accounts.length > 0;
  const archived = useMemo(
    () => new Set(accounts?.filter((a) => a.archived).map((a) => a.id)),
    [accounts],
  );

  const invalidate = () => invalidateOperation(qc);

  /** The category change the server last refused, said above the list. */
  const [categoryRefused, setCategoryRefused] = useState<string | null>(null);
  /** Categories chosen and not yet saved, shown as chosen; a refusal drops them. */
  const [saving, setSaving] = useState<ReadonlyMap<string, string | null>>(new Map());
  const setCategory = useMutation({
    mutationFn: ({ tx, categoryId }: { tx: TxRow; categoryId: string | null }) =>
      api.patch(`/transactions/${tx.id}`, { categoryId }),
    onSuccess: () => {
      invalidate();
      // Awaited, so the row holds its new category until the list that carries it is back.
      return qc.refetchQueries(
        { queryKey: qk.transactions(), type: 'active' },
        { cancelRefetch: false },
      );
    },
    onError: (e, { tx }) =>
      setCategoryRefused(
        t('transactions.categoryRefused', {
          label: tx.label,
          reason: e instanceof ApiError ? e.message : t('common:actionError'),
        }),
      ),
    // Unless a later choice on the same row is still on its way.
    onSettled: (_data, _error, { tx, categoryId }) =>
      setSaving((was) => {
        if (was.get(tx.id) !== categoryId) return was;
        const left = new Map(was);
        left.delete(tx.id);
        return left;
      }),
  });
  const rows = useMemo(() => {
    if (!saving.size) return txs;
    return txs.map((tx) =>
      saving.has(tx.id) ? { ...tx, categoryId: saving.get(tx.id) ?? null } : tx,
    );
  }, [txs, saving]);

  // Null means "no dialog"; a row means edit, and `NEW` means enter a fresh one.
  const NEW = 'new' as const;
  const [dialog, setDialog] = useState<TxRow | typeof NEW | null>(null);
  /**
   * What the last operation entered in this visit was filed under, so the next one opens
   * on it instead of on today and the first account.
   *
   * Page state and not `usePersistentState`: that store holds what the reader chose and
   * would want back, and a half-finished gesture is not that. A stored day would greet
   * next month's reader with last month's, which is the one field whose silent error
   * moves a figure into the wrong month. Here it dies with the page.
   */
  const [recent, setRecent] = useState<{ accountId: string; date: string } | null>(null);
  /** The row whose note is open for writing, or null when none is. One at a time. */
  const [noting, setNoting] = useState<string | null>(null);
  const deletion = useOperationDeletion<TxRow>();

  // Stable across the answers that arrive, so a memoised row is drawn again only for its own.
  const { mutate: categorize } = setCategory;
  const { request: requestDeletion } = deletion;
  const actions = useMemo<OperationActions>(
    () => ({
      onCategory: (tx, categoryId) => {
        setCategoryRefused(null);
        setSaving((was) => new Map(was).set(tx.id, categoryId));
        categorize({ tx, categoryId });
      },
      savingCategory: saving,
      onNote: (tx) => setNoting(tx.id),
      onNoteClose: () => setNoting(null),
      onNoteSaved: () => {
        setNoting(null);
        invalidateOperation(qc);
      },
      onEdit: (tx) => setDialog(tx),
      onDelete: requestDeletion,
      noting,
      archived,
    }),
    [categorize, requestDeletion, saving, noting, archived, qc],
  );
  const sort = useMemo(() => ({ key: filters.sort, dir: filters.order }), [filters]);
  const onSort = useCallback(
    (next: (prev: typeof sort) => typeof sort) => {
      const { key, dir } = next(sort);
      setFilters({ ...filters, sort: key, order: dir });
    },
    [sort, filters, setFilters],
  );

  // The page itself, rendered against sample answers with its ink taken away, rather
  // than a card of grey lines in the middle of an otherwise real page.
  // It renders *this* component, which is the point: a skeleton that cannot drift from
  // the page it stands for, filter bar and eleven table columns included. Nothing is
  // drawn for the first 200 ms, which on a local network is the whole of this wait.
  //
  // `reversed` is excluded because the request is not made at all then: an end date
  // before its start is refused by the route, so the list would sit on `isLoading` for
  // ever and the reader would never get the sentence saying what is wrong.
  if (list.isLoading && !reversed)
    return (
      <GhostPage fixture={ghostFixture} label={t('transactions.loadingList')}>
        <OperationsOverview />
      </GhostPage>
    );

  return (
    <div className="flex flex-col gap-6">
      {/* The `h1` of this address, at the same 30 px as the other destinations of the
        wealth section. Nothing else on this screen names it, so a 20 px `h2` here would
        leave the address with no main heading at all: "go to the main heading" lands
        nowhere, and the page arrives visibly smaller than its neighbours, as if the
        reader had gone down a level without asking. Every destination of the section is
        of one rank and reads as one. It also puts 12 px between this and the `Opérations`
        heading of the list below, which at 20 against 18 were two titles four pixels
        apart.

        The one primary action stays on the right, the header pattern this app uses
        everywhere, and `flex-wrap` stacks the two on a phone rather than squeezing the
        label. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 grow basis-80">
          <h1 className="font-display text-3xl tracking-tight">
            {tWealth('accounts.operations.title')}
          </h1>
          <p className="measure-line mt-1 text-sm text-ink-soft">
            {tWealth('accounts.operations.subtitle')}
          </p>
        </div>
        {canRecord && (
          <Button onClick={() => setDialog(NEW)}>
            <IconPlus width={16} height={16} />
            {t('transactions.new')}
          </Button>
        )}
      </div>

      {/* Above the list and outside every branch below it, because a reader whose filters
        match nothing is exactly the reader who needs these controls: drawn only over a
        non-empty table, they would vanish at the moment they are wanted.

        The one state they are not drawn in is the account that holds no operation at
        all and is filtering nothing: six controls for narrowing down a set of zero,
        above a card saying the set is empty. Anything a filter could hide is already
        on screen. */}
      {!blank && (
        <TransactionSearchBar
          filters={filters}
          onChange={setFilters}
          accounts={accounts ?? []}
          categories={categories ?? []}
        />
      )}

      {categoryRefused && (
        <p role="alert" className="text-sm text-negative">
          {categoryRefused}
        </p>
      )}

      {list.isError && txs.length === 0 ? (
        /* A request that failed and an account with nothing in it look identical from
          here, and printing the second for the first puts "Aucune opération pour
          l'instant. Importez un relevé pour commencer." over four hundred of them
          whenever the API is down. Telling a reader their data is gone is the one thing
          a failure must never do. */
        <LoadError onRetry={() => void list.refetch()} retrying={list.isFetching} />
      ) : reversed ? (
        /* Not a list at all: the question has no answer rather than no result, and the two
          are not the same thing to tell a reader. Before the branches below, because the
          request was never sent and the rows still in hand are the previous answer. */
        <Card className="animate-rise">
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-ink">{t('transactions.filters.periodReversed')}</p>
            <Button variant="outline" onClick={() => setFilters({ ...filters, from: '', to: '' })}>
              {t('transactions.filters.periodClear')}
            </Button>
          </div>
        </Card>
      ) : txs.length > 0 ? (
        <OperationsListCard
          rows={rows}
          total={total}
          searching={searching}
          categories={categories ?? NO_CATEGORIES}
          actions={actions}
          onCategorized={invalidate}
          hasNextPage={list.hasNextPage}
          loadingMore={list.isFetchingNextPage}
          loadMoreFailed={list.isError}
          onLoadMore={() => void list.fetchNextPage()}
          sort={sort}
          onSort={onSort}
        />
      ) : searching ? (
        /* A search that finds nothing and an account that holds nothing are two different
          sentences, and printing the second for the first is what makes a reader doubt
          their data instead of their question. This one says the operations are still
          there, says the search looked at all of them rather than at the page on screen,
          and offers the way back out. */
        <Card className="animate-rise">
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-ink">{t('transactions.noMatch.title')}</p>
            <p className="max-w-md text-sm text-ink-soft">{t('transactions.noMatch.body')}</p>
            <Button
              variant="outline"
              onClick={() =>
                setFilters({ ...NO_FILTERS, sort: filters.sort, order: filters.order })
              }
            >
              {t('transactions.noMatch.clear')}
            </Button>
          </div>
        </Card>
      ) : (
        /* Two different dead ends wore the same sentence, and it named a way in that no
          longer exists: "import a statement to get started", while statement import left
          the web for the MCP integration. An operation is attached to an account, so the
          reader with no account cannot record one yet and is sent where accounts are
          made; the reader who has one is sent to the button at the top of this page.

          Sent to it, not handed a second copy of it: this card carried its own
          "Nouvelle opération" button, identical to the header one and 213px below it,
          so an empty page offered the same gesture twice with nothing between them. No
          other page does that (every other empty state leads somewhere else), and it is
          the header button that stays, since it is the one a reader finds again once
          the page has rows. */
        <EmptyState
          title={t('transactions.blank.title')}
          help={canRecord ? t('transactions.blank.help') : t('transactions.blank.helpNoAccount')}
          action={
            canRecord ? undefined : (
              <Link to="/ajouter">
                <Button>{t('transactions.blank.ctaAccount')}</Button>
              </Link>
            )
          }
          /* The hub's own sentence, read from where it already lives rather than
             said a second time: it names the one route a statement takes, and a
             second copy of that claim is a second place for it to go stale. */
          footnote={t('add.importNote', { ns: 'wealth' })}
        />
      )}

      {dialog && (
        <TransactionDialog
          tx={dialog === NEW ? null : dialog}
          recent={recent}
          accounts={accounts ?? []}
          categories={categories ?? []}
          onClose={() => setDialog(null)}
          onSaved={(entered) => {
            invalidate();
            if (entered) setRecent(entered);
          }}
        />
      )}

      {deletion.dialog}
    </div>
  );
}
