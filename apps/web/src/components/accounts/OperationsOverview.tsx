import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { TFunction } from 'i18next';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { TRANSACTION_NOTE_MAX_LENGTH } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { Button, Card, EmptyState } from '../ui';
import { LoadError } from '../LoadError';
import { GhostPage } from '../ghost/GhostPage';
import ghostFixture from '../ghost/fixtures/transactions.json';
import { IconEdit, IconNote, IconPlus, IconTrash } from '../icons';
import { TransactionDialog, type TxRow } from '../TransactionDialog';
import { ConfirmDeleteDialog } from '../ConfirmDeleteDialog';
import { formatEur, signClass } from '../../lib/format';
import { formatDate } from '../../lib/prefs';
import { Money } from '../../lib/privacy';
import { categoryOptions } from '../../lib/categoryTree';
import { TransactionSearchBar } from '../TransactionSearchBar';
import { RecordCard, RecordFact, RecordList } from '../recordList';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import {
  filtersFromParams,
  filtersToParams,
  hasFilters,
  NO_FILTERS,
  periodReversed,
  transactionsQuery,
  type TransactionFilters,
} from '../../lib/transactionFilters';

/** What the table needs to hold its five columns. Under it, it stops being a table. */
const TABLE_MIN_WIDTH = 40 * 16;

interface Category {
  id: string;
  name: string;
  parentId: string | null;
}
interface AccountChoice {
  id: string;
  name: string;
  archived: boolean;
}
interface AutoCategorizeResult {
  scanned: number;
  categorized: number;
  byCategory: Record<string, number>;
}
/** What `GET /transactions` answers: one page, and the size of the set it came from. */
interface TransactionPage {
  rows: TxRow[];
  total: number;
}

/** Every operation the reader owns, whichever account it moved through: read,
 * categorized, entered, edited and deleted.
 *
 * It sits under /patrimoine, at `/patrimoine/operations`, and it used to be `/transactions` in
 * the sidebar. An operation is a movement on an account, so it belongs in the section
 * that holds the accounts, beside the other reading that crosses the envelopes -- every
 * held line at once, `HeldLinesOverview` -- and for the same reason: a rail entry costs no
 * address of its own and the reader stops walking out of this section to answer a question
 * about what is in it. The old address is in bookmarks and redirects here with its query
 * string, which is where a filtered list is kept (see `transactionFilters.ts`).
 *
 * This is the one ledger of operations in the product, and it is not the same report as
 * the Mouvements tab of an account or of a category: that one is `MovementsTab`, a
 * calendar of the three things a perimeter records -- cash flows, dated orders on a
 * security, and steps between two typed balances -- month by month. Measured on the
 * seeded account: for a compte courant the two answer 414 rows each, the same rows; for a
 * Livret A the tab holds 51 balance steps and this ledger none, and for a PEA 127 dated
 * orders and none. What is here and cannot be there is the search, the six filters, the category
 * dropdown on every row, the note written in place, and automatic categorisation; what is
 * there and cannot be here is the other two natures and the two gestures that correct
 * them. `MovementsTab` links here for one account, which is this list with its account
 * filter set.
 *
 * There is no Import page and no route to one: batch ingestion is not a browser gesture,
 * and the "Complete my wealth" hub says so in as many words (`add.importNote` in
 * wealth.json). It goes through the MCP server and `POST /v1/import` instead, so this
 * view owns every gesture a reader has on an operation.
 *
 * The list this page holds is a slice, never the whole table: `GET /transactions` reads
 * `TRANSACTIONS_PAGE_SIZE` rows at a time. That slice reaches nothing but this screen, and
 * it was checked one caller at a time rather than assumed:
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
 * So the truncation never made a money figure wrong. What it did make wrong was this
 * page's own count, which is why the count says both numbers and the reader can ask for
 * the rest. */
export function OperationsOverview() {
  const { t } = useTranslation('pages');
  // The two strings naming this view live beside the rail entry that reaches it, in
  // `wealth`, so the entry and the heading under it cannot come to say two things.
  const { t: tWealth } = useTranslation('wealth');
  const qc = useQueryClient();

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories'),
  });
  const catOptions = useMemo(() => categoryOptions(categories ?? []), [categories]);

  /**
   * What the reader is asking the list for, kept in the address and nowhere else.
   *
   * The address is the store rather than a copy of one, so there is no second copy to fall
   * out of step with it: what the bar draws is read from the same place a reload reads it,
   * and the page cannot show a filter the URL does not carry or carry one it does not show.
   *
   * That is what makes a search survive. Searching, opening an operation and coming back to
   * an empty box is the classic failure of these screens, and the fix is not to remember the
   * search somewhere clever — it is to have put it in the one place a browser already
   * restores. It also makes a filtered list something a reader can bookmark and reopen.
   *
   * `replace` and not a push, so the back button leaves the page instead of walking back
   * through every word the reader typed.
   */
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const setFilters = (next: TransactionFilters) =>
    setParams(filtersToParams(next, params), { replace: true });
  const searching = hasFilters(filters);
  const reversed = periodReversed(filters);

  /**
   * The list, a page at a time, oldest end open.
   *
   * Progressive rather than numbered on purpose: on a run of operations a reader looks for
   * something recent and goes down until they find it, and nobody knows which numbered
   * page holds the payment they are after. So the next page is asked for behind the last
   * row already shown, and `total` is what says whether there is one.
   *
   * The filters are part of the key, so changing one starts a fresh walk rather than
   * appending a filtered page under the unfiltered ones, and they are part of the request,
   * so the answer is cut from every operation the reader owns and not from the page they
   * happen to hold.
   */
  const list = useInfiniteQuery({
    queryKey: ['transactions', filters],
    queryFn: ({ pageParam }) =>
      api.get<TransactionPage>(transactionsQuery(filters, pageParam || undefined)),
    initialPageParam: '',
    // The id of the last row of the last page, or nothing left to ask for. Both stops
    // matter: `total` closes the button once everything is in, and an empty page closes it
    // if the count and the rows ever disagree, so no click can come back empty forever.
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.rows.length, 0);
      if (loaded >= last.total || last.rows.length === 0) return undefined;
      return last.rows[last.rows.length - 1]!.id;
    },
    // The previous answer stays on screen while the next filter is being fetched, rather
    // than the table blanking on every keystroke that leaves the search box. It is stale
    // for the length of one request and never wrong about itself: the count beside it
    // comes from the same answer as the rows under it.
    placeholderData: keepPreviousData,
    // A window whose end precedes its start is refused by the route, and asking anyway
    // would leave the reader looking at the previous answer under the impossible dates
    // they just typed. The screen says what is wrong instead, and asks nothing.
    enabled: !reversed,
  });
  const txs = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = list.data?.pages[list.data.pages.length - 1]?.total ?? 0;
  const { data: accounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountChoice[]>('/accounts'),
  });
  /** No operation at all and nothing being asked of the list: the first-run state. */
  const blank = !reversed && !searching && !list.isLoading && txs.length === 0;
  /**
   * Whether an operation can be recorded at all. Every one of them sits on an account,
   * and the dialog's account picker is a required field: with no account it opened on
   * an empty dropdown with no option in it and a save button greyed out saying nothing.
   * The button is withheld instead, and the card below sends the reader to the account
   * forms, which is the step that has to come first.
   */
  const canRecord = accounts != null && accounts.length > 0;

  /**
   * Everything an operation moves: the list itself, the category totals, and the money
   * pages that sum transactions (budget, dashboard, insights). Entering, editing and
   * deleting all change an amount, so all three go through here.
   *
   * `movements` is the same rows read a second way: the month-by-month list of a compte and
   * of a category on /patrimoine holds this very operation, so a correction made here has
   * to expire it or that screen keeps showing the figure this one just changed.
   */
  const invalidate = () => {
    for (const key of [
      ['transactions'],
      ['movements'],
      ['categories'],
      ['categories', 'summary'],
      ['budget'],
      ['dashboard'],
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };

  const setCategory = useMutation({
    mutationFn: ({ id, categoryId }: { id: string; categoryId: string | null }) =>
      api.patch(`/transactions/${id}`, { categoryId }),
    onSuccess: invalidate,
  });

  // Null means "no dialog"; a row means edit, and `NEW` means enter a fresh one.
  const NEW = 'new' as const;
  const [dialog, setDialog] = useState<TxRow | typeof NEW | null>(null);
  /** The row whose note is open for writing, or null when none is. One at a time. */
  const [noting, setNoting] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<TxRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/transactions/${id}`),
    onSuccess: () => {
      setToDelete(null);
      invalidate();
    },
    onError: (e) =>
      setDeleteError(e instanceof ApiError ? e.message : t('transactions.form.error')),
  });

  // Which of the two shapes the list card has room for. Measured on the card and not
  // on the window: from `md` up the sidebar takes 248px of the window, so a 768px one
  // leaves this box narrower than a 700px one does.
  const { ref: listCardRef, narrow } = useNarrowerThan(TABLE_MIN_WIDTH);

  const [autoResult, setAutoResult] = useState<string | null>(null);
  const autoCategorize = useMutation<AutoCategorizeResult, Error>({
    mutationFn: () => api.post<AutoCategorizeResult>('/transactions/auto-categorize', {}),
    onSuccess: (res) => {
      setAutoResult(
        res.categorized > 0
          ? t('transactions.autoResult.categorized', { n: res.categorized })
          : t('transactions.autoResult.none'),
      );
      invalidate();
    },
  });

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
      {/* The `h1` of this address, and the same 30 px as the rail's other destinations. It was demoted to a 20 px `h2` when this stopped being a page of its own
        and became a panel: nothing else names the screen, so `/patrimoine/operations` and
        `/patrimoine/lignes` were the two entries out of ten with no main heading at all --
        "go to the main heading" landed nowhere, and the two arrived visibly smaller than
        their eight neighbours, as if the reader had gone down a level without asking. The
        rail's ten destinations are of one rank and read as one. It also puts 12 px between
        this and the `Opérations` heading of the list below, which at 20 against 18 were
        two titles four pixels apart.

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
        <Card className="animate-rise overflow-hidden !p-0" ref={listCardRef}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <h2 className="font-display text-lg tracking-tight">{t('transactions.operations')}</h2>
            <div className="flex items-center gap-3">
              {autoResult && (
                <span role="status" className="text-xs text-positive">
                  {autoResult}
                </span>
              )}
              {autoCategorize.isError && (
                <span role="alert" className="text-xs text-negative">
                  {t('transactions.categorizeError')}
                </span>
              )}
              <Button
                variant="outline"
                onClick={() => {
                  setAutoResult(null);
                  autoCategorize.mutate();
                }}
                disabled={autoCategorize.isPending}
                title={t('transactions.autoCategorizeTitle')}
              >
                {autoCategorize.isPending
                  ? t('transactions.categorizing')
                  : t('transactions.autoCategorize')}
              </Button>
              {/* The number used to stand here bare, and a bare number beside a title
                reads as the size of the thing the title names. It was the size of the
                slice: a reader holding 5304 operations was shown "200" and had nothing on
                screen telling them the two differed. Two numbers while a page is missing,
                one when the list is whole, and never one number standing for both.

                Under a search it counts the matches and says so: `total` comes from the
                database with the filters applied, so it is how many operations answer the
                question, not how many of them have been read. */}
              <span className="text-xs text-ink-faint">
                {countLabel(t, { loaded: txs.length, total, searching })}
              </span>
            </div>
          </div>
          {narrow ? (
            /* The same window as the table below, and only the axis changes: `overflow-y`
              rather than `overflow`, since a record has nothing to scroll sideways any
              more. Dropping the window here was tried and is wrong on a phone: 200
              records is 30 000px of page, and it puts "load more" — the one control that
              answers the count in the header — three quarters of an hour of thumb away. */
            <div className="max-h-[32rem] overflow-y-auto">
              <RecordList label={t('transactions.operations')}>
                {txs.map((tx) => (
                  <TransactionCard
                    key={tx.id}
                    tx={tx}
                    categories={catOptions}
                    onCategory={(categoryId) => setCategory.mutate({ id: tx.id, categoryId })}
                    noting={noting === tx.id}
                    onNote={() => setNoting(tx.id)}
                    onNoteClose={() => setNoting(null)}
                    onNoteSaved={() => {
                      setNoting(null);
                      invalidate();
                    }}
                    onEdit={() => setDialog(tx)}
                    onDelete={() => {
                      setDeleteError(null);
                      setToDelete(tx);
                    }}
                  />
                ))}
              </RecordList>
            </div>
          ) : (
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full min-w-[40rem] text-sm">
                <caption className="sr-only">{t('transactions.operations')}</caption>
                {/* A header row nobody sees, and every reader hears. This ledger draws no
                    column titles on purpose: the filter bar above already says what the
                    five columns are, and a row is read at a glance by its shape. A screen
                    reader has no shape to read, and announced the five cells of a row as
                    five unrelated values, so the words the form uses for those same five
                    things are here, out of sight. `sr-only` takes the row out of the
                    flow, which is why the table keeps the exact geometry it had: measured
                    at 982 x 10599 with 53px rows before and after. */}
                <thead className="sr-only">
                  <tr>
                    <th scope="col">{t('transactions.form.date')}</th>
                    <th scope="col">{t('transactions.form.label')}</th>
                    <th scope="col">{t('transactions.form.category')}</th>
                    <th scope="col">{t('transactions.form.amount')}</th>
                    <th scope="col">{t('transactions.colActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {txs.map((tx) => (
                    <tr
                      key={tx.id}
                      className="border-b border-line last:border-0 hover:bg-surface-2"
                    >
                      {/* One line, whatever the reader's date format spells: this cell had
                        the room to wrap when this list was a page of its own and the window
                        was all it had, and inside the rail's panel 1280px leaves 752px and
                        `2026-08-26` was drawn on two lines. `min-w-[40rem]` below is what
                        the card scrolls to when there is genuinely no room.

                        And `pl-3` on the cell beside it, the gutter every other column of
                        this table already has: without it the date ended exactly where the
                        label began, and two hundred rows read `2026-09-26Cinéma`. Measured
                        at 1280: 0 px between the two boxes. */}
                      <td className="py-2.5 pl-5 tnum whitespace-nowrap text-ink-faint">
                        {formatDate(tx.date)}
                      </td>
                      <td className="py-2.5 pl-3">
                        {tx.label}
                        <span className="ml-2 text-xs text-ink-faint">{tx.accountName}</span>
                        <TransactionCharges tx={tx} />
                        {/* An occasional annotation, so it takes room only when there is one
                          to show: no empty box, no placeholder line, nothing added to the
                          5303 rows that carry no note. Under the label because that is where
                          the row already says the things the amount does not. */}
                        {noting === tx.id ? (
                          <NoteEditor
                            tx={tx}
                            onClose={() => setNoting(null)}
                            onSaved={() => {
                              setNoting(null);
                              invalidate();
                            }}
                          />
                        ) : (
                          tx.note && (
                            <p className="mt-0.5 text-xs whitespace-pre-line text-ink-soft">
                              {tx.note}
                            </p>
                          )
                        )}
                      </td>
                      <td className="py-2.5">
                        {/* Capped, and that cap is what makes `min-w-[40rem]` above true.
                          A `<select>` is as wide as its longest option, and the eighty-seven
                          entries of the category tree made this one 407px: the table's real
                          minimum was 825px, so at 1024 it scrolled sideways inside its card
                          exactly the way a phone does, with the amount 119px out of sight.
                          The box shows the current category and `title` carries the rest. */}
                        <CategorySelect
                          tx={tx}
                          options={catOptions}
                          onChange={(categoryId) => setCategory.mutate({ id: tx.id, categoryId })}
                          className="max-w-[13rem] truncate"
                        />
                      </td>
                      <td className={`py-2.5 text-right tnum ${signClass(Number(tx.amount))}`}>
                        <Money>{formatEur(tx.amount)}</Money>
                      </td>
                      <td className="py-2.5 pr-5 pl-3 text-right">
                        <TransactionButtons
                          tx={tx}
                          onNote={() => setNoting(tx.id)}
                          onEdit={() => setDialog(tx)}
                          onDelete={() => {
                            setDeleteError(null);
                            setToDelete(tx);
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {/* Outside the scrolling area, so it stays in view: the reader who reached the
            last row is exactly the reader who needs to know the list did not end there and
            what to do about it. The count above says how many are missing; this is where
            they get asked for. */}
          {list.hasNextPage && (
            <div className="border-t border-line px-5 py-3">
              <Button
                variant="outline"
                onClick={() => void list.fetchNextPage()}
                disabled={list.isFetchingNextPage}
              >
                {list.isFetchingNextPage
                  ? t('transactions.loadingMore')
                  : t('transactions.loadMore', { n: total - txs.length })}
              </Button>
              {list.isError && (
                <p role="alert" className="mt-2 text-xs text-negative">
                  {t('transactions.loadMoreError')}
                </p>
              )}
            </div>
          )}
        </Card>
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
            <Button variant="outline" onClick={() => setFilters(NO_FILTERS)}>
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
          accounts={accounts ?? []}
          categories={categories ?? []}
          onClose={() => setDialog(null)}
          onSaved={invalidate}
        />
      )}

      {toDelete && (
        <ConfirmDeleteDialog
          title={t('transactions.deleteDialog.title')}
          name={toDelete.label}
          bodySuffix={t('transactions.deleteDialog.bodySuffix')}
          confirmLabel={t('transactions.deleteDialog.confirm')}
          pendingLabel={t('transactions.deleteDialog.deleting')}
          error={deleteError}
          pending={remove.isPending}
          onCancel={() => setToDelete(null)}
          onConfirm={() => remove.mutate(toDelete.id)}
        />
      )}
    </div>
  );
}

/** What the operation cost on top of its amount, when it cost anything. */
function TransactionCharges({ tx }: { tx: TxRow }) {
  const { t } = useTranslation('pages');
  const fee = Number(tx.fee ?? 0) !== 0;
  const tax = Number(tx.tax ?? 0) !== 0;
  if (!fee && !tax) return null;
  return (
    <div className="mt-0.5 text-xs text-ink-faint">
      {fee && <span>{t('transactions.fee', { amount: formatEur(tx.fee!) })}</span>}
      {fee && tax && <span> · </span>}
      {tax && <span>{t('transactions.tax', { amount: formatEur(tx.tax!) })}</span>}
    </div>
  );
}

/**
 * The category of one operation, changed where it is read.
 *
 * Named after the operation it categorises: neither shape of this list has a header
 * row, so without it the control reaches a screen reader as an unnamed combo box
 * repeated once per operation, which axe reports critical. It is also what tells
 * the 189 of them apart when they are read one after another.
 *
 * `title` carries the whole category whatever the box is wide enough to draw: in the
 * table the caller caps this at 13rem, and `Loisirs et sorties > Sorties culturelles`
 * does not fit in 13rem.
 *
 * The whole taxonomy is only mounted once the reader reaches for the box, which is what
 * keeps this page affordable. A closed `<select>` draws exactly one option, the selected
 * one, so the other hundred and six are elements the browser lays out and never shows,
 * and this control repeats once per operation. Measured in chromium on the production
 * build with 5 200 rows loaded: those options were 556 400 of the page's 681 623
 * elements, 81.6 % of it, and dropping them until they are wanted took the page to
 * 135 623 elements, the heap from 985 to 497 MB, cumulative layout from 10.7 s to 1.9 s,
 * and the re-render that opening one note costs from 1 709 to 1 086 ms.
 *
 * What it does not fix is scrolling past ~2 600 rows: 14 frames over 50 ms out of 59
 * before, 11 after. Only virtualising the list reaches that one.
 */
function CategorySelect({
  tx,
  options,
  onChange,
  className,
}: {
  tx: TxRow;
  options: { value: string; label: string }[];
  onChange: (categoryId: string | null) => void;
  className?: string;
}) {
  const { t } = useTranslation('pages');
  const current = options.find((o) => o.value === tx.categoryId);
  // Both gestures that open the list, and both fire before the browser draws it: the
  // pointer arrives by `mousedown`, the keyboard and the touch keyboard by `focus`.
  // Never unset, so a box the reader has already been through stays whole rather than
  // shedding its list between two visits to it.
  const [reachedFor, setReachedFor] = useState(false);
  const open = () => setReachedFor(true);
  return (
    <select
      aria-label={t('transactions.categoryOf', { label: tx.label })}
      title={current?.label ?? t('transactions.uncategorized')}
      value={tx.categoryId ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      onFocus={open}
      onMouseDown={open}
      // 27px of box under a finger, once per operation: the padding that suits a mouse
      // is not a target, and `pointer-coarse:` is the whole rule (see `touchFloor`).
      className={`rounded-[var(--radius-sm)] border border-line bg-surface px-2 py-1 text-xs text-ink-soft pointer-coarse:min-h-11 ${className ?? ''}`}
    >
      <option value="">{t('transactions.uncategorized')}</option>
      {/* Each child named after its parent, as the dialog and the rules dropdown do.
        Listed by their own names, the tree's eighty-seven children reach this box as
        one alphabetical run where `Assurance`, `Eau` and `Hébergement` say nothing and
        sit pages away from the family that gives them meaning. */}
      {(reachedFor ? options : current ? [current] : []).map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * The three gestures an operation accepts, wherever it is drawn.
 *
 * Each named after the operation, for the same reason as the combo box above: two
 * identical "Edit" buttons per row, repeated 189 times, name nothing a screen reader
 * can tell apart.
 */
function TransactionButtons({
  tx,
  onNote,
  onEdit,
  onDelete,
  roomy = false,
}: {
  tx: TxRow;
  onNote: () => void;
  onEdit: () => void;
  onDelete: () => void;
  /** Thumb-sized targets, for the record list. */
  roomy?: boolean;
}) {
  const { t } = useTranslation('pages');
  // 44 by 44 in the record list, for the same reason as the account actions: that is
  // the size the platform guide asks of anything a thumb has to hit.
  //
  // The compact spelling is the table's, and it owed the same floor: `p-2` around a 16px
  // glyph is 32 square, which the sweep found six hundred times on this one page. Asked
  // for by the pointer and not by the layout, so the table keeps its dense rows under a
  // mouse and grows them only where a thumb is doing the pointing. Same two utilities as
  // `RowIconButton`, which is the shape this app gives a row action.
  const pad = roomy
    ? 'flex h-11 w-11 items-center justify-center'
    : 'p-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11 inline-flex items-center justify-center';
  return (
    <div className={roomy ? 'flex flex-wrap gap-0.5' : 'flex justify-end gap-0.5'}>
      {/* The way in, for a row that has no note to click on yet. It sits in the group
        of buttons the row already had rather than in a column of its own, so nothing
        widens and no row grows a box it will never be given anything to hold. The
        label says which of the two gestures it is, because "write" and "correct" are
        not the same thing to someone hearing the row read out. */}
      <button
        aria-label={t(tx.note ? 'transactions.noteEditOf' : 'transactions.noteAddOf', {
          label: tx.label,
        })}
        title={t(tx.note ? 'transactions.noteEdit' : 'transactions.noteAdd')}
        onClick={onNote}
        className={`rounded ${pad} transition-colors hover:bg-surface-2 hover:text-ink ${
          tx.note ? 'text-ink' : 'text-ink-soft'
        }`}
      >
        <IconNote width={16} height={16} />
      </button>
      <button
        aria-label={t('transactions.editOf', { label: tx.label })}
        title={t('transactions.edit')}
        onClick={onEdit}
        className={`rounded ${pad} text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink`}
      >
        <IconEdit width={16} height={16} />
      </button>
      <button
        aria-label={t('transactions.deleteOf', { label: tx.label })}
        title={t('transactions.delete')}
        onClick={onDelete}
        className={`rounded ${pad} text-ink-soft transition-colors hover:bg-surface-2 hover:text-negative`}
      >
        <IconTrash width={16} height={16} />
      </button>
    </div>
  );
}

/**
 * One operation, as a record rather than a table row.
 *
 * The label and the amount share the first line, and that is the whole repair: the
 * amount column of this table sat 250px past the right edge of a phone, so a reader
 * scrolling their operations could see what they spent money on and never how much.
 * The date and the account go underneath, and the category box gets the full width
 * of the record, which is the first time on a phone it has been wide enough to read
 * `Loisirs et sorties > Restaurants` without cutting it in half.
 */
function TransactionCard({
  tx,
  categories,
  onCategory,
  noting,
  onNote,
  onNoteClose,
  onNoteSaved,
  onEdit,
  onDelete,
}: {
  tx: TxRow;
  categories: { value: string; label: string }[];
  onCategory: (categoryId: string | null) => void;
  noting: boolean;
  onNote: () => void;
  onNoteClose: () => void;
  onNoteSaved: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation('pages');
  return (
    <RecordCard
      title={<span className="text-sm font-medium">{tx.label}</span>}
      amount={
        <RecordFact
          label={t('transactions.form.amount')}
          className={`tnum text-sm font-medium ${signClass(Number(tx.amount))}`}
        >
          <Money>{formatEur(tx.amount)}</Money>
        </RecordFact>
      }
      meta={
        <span className="min-w-0 break-words">
          <RecordFact label={t('transactions.form.date')} className="tnum">
            {formatDate(tx.date)}
          </RecordFact>
          {' · '}
          <RecordFact label={t('transactions.form.account')}>{tx.accountName}</RecordFact>
        </span>
      }
    >
      <TransactionCharges tx={tx} />
      {noting ? (
        <NoteEditor tx={tx} onClose={onNoteClose} onSaved={onNoteSaved} />
      ) : (
        tx.note && <p className="mt-0.5 text-xs whitespace-pre-line text-ink-soft">{tx.note}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {/* Tall enough to be pressed with a thumb, and given the whole width of the
          record: it is the first time on a phone this box has been wide enough to read
          `Loisirs et sorties > Sorties culturelles` without cutting it in half. */}
        <CategorySelect
          tx={tx}
          options={categories}
          onChange={onCategory}
          className="min-h-11 min-w-0 flex-1 py-2"
        />
        <TransactionButtons tx={tx} roomy onNote={onNote} onEdit={onEdit} onDelete={onDelete} />
      </div>
    </RecordCard>
  );
}

/**
 * The figure beside the title, in the four sentences it can be.
 *
 * Two axes, and both matter. Whether a page is missing decides between one number and two,
 * which is the repair this count already carries. Whether the reader is filtering decides
 * what the number is *of*: "opérations chargées" and "résultats" are not the same claim,
 * and the second one is only honest because `total` is counted in the database with the
 * filters applied. A search showing "200 chargées" would be telling a reader the size of
 * their table when they asked the size of their answer.
 *
 * The singular is spelled rather than pluralised, because nothing else in this app declares
 * plural forms and one key that did would be the only one anybody had to remember.
 */
function countLabel(
  t: TFunction<'pages'>,
  { loaded, total, searching }: { loaded: number; total: number; searching: boolean },
): string {
  if (!searching) {
    return loaded < total
      ? t('transactions.countOf', { loaded, total })
      : t('transactions.loadedCount', { n: loaded });
  }
  if (loaded < total) return t('transactions.results.partial', { loaded, total });
  return total === 1 ? t('transactions.results.one') : t('transactions.results.many', { n: total });
}

/**
 * Writing the note of one operation, in the row itself.
 *
 * In place rather than in a dialog because this is the lightest gesture the page has: a
 * reader remembers who the dinner was with and writes it down. It opens where the note will
 * be read, it saves on Enter, and it closes on Escape without writing anything.
 *
 * Emptying the box deletes the note. That is the only way to delete one, and it is why the
 * save is offered on an unchanged-looking empty box too: clearing the text is an edit.
 */
function NoteEditor({
  tx,
  onClose,
  onSaved,
}: {
  tx: TxRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('pages');
  const [text, setText] = useState(tx.note ?? '');
  const save = useMutation({
    // Sent as typed; the API trims it and stores blank text as no note at all, so the
    // browser never has to decide which of "" and null means empty.
    mutationFn: () => api.patch(`/transactions/${tx.id}`, { note: text }),
    onSuccess: onSaved,
  });

  return (
    // Stacked, not side by side: the label cell of a table row is as narrow as the table
    // makes it, and buttons placed beside the box spilled over the category next to them.
    <div className="mt-1 flex flex-col items-start gap-1">
      <textarea
        // Named after the operation, like every other control in these rows: without it a
        // screen reader meets an unlabelled text box.
        aria-label={t('transactions.noteOf', { label: tx.label })}
        autoFocus
        rows={2}
        maxLength={TRANSACTION_NOTE_MAX_LENGTH}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          // Enter saves, Shift+Enter breaks the line: a note is usually one sentence, and
          // the reader who wants a second one still has a way to say so.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            save.mutate();
          }
        }}
        placeholder={t('transactions.notePlaceholder')}
        className="w-full min-w-0 rounded-[var(--radius-sm)] border border-line bg-surface px-2 py-1 text-xs text-ink"
      />
      <div className="flex gap-1">
        <button
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="rounded-[var(--radius-sm)] bg-ink px-2 py-1 text-xs text-paper disabled:opacity-50"
        >
          {save.isPending ? t('transactions.form.saving') : t('transactions.form.save')}
        </button>
        <button
          onClick={onClose}
          className="rounded-[var(--radius-sm)] px-2 py-1 text-xs text-ink-soft hover:bg-surface-2"
        >
          {t('transactions.form.cancel')}
        </button>
      </div>
      {save.isError && (
        <p role="alert" className="text-xs text-negative">
          {t('transactions.form.error')}
        </p>
      )}
    </div>
  );
}
