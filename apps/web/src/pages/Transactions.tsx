import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { TFunction } from 'i18next';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { TRANSACTION_NOTE_MAX_LENGTH } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { Button, Card } from '../components/ui';
import { IconEdit, IconNote, IconPlus, IconTrash } from '../components/icons';
import { TransactionDialog, type TxRow } from '../components/TransactionDialog';
import { formatEur, signClass } from '../lib/format';
import { Money } from '../lib/privacy';
import { categoryOptions } from '../lib/categoryTree';
import { TransactionSearchBar } from '../components/TransactionSearchBar';
import {
  filtersFromParams,
  filtersToParams,
  hasFilters,
  NO_FILTERS,
  periodReversed,
  transactionsQuery,
  type TransactionFilters,
} from '../lib/transactionFilters';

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

/** Transactions is where operations are read, categorized, entered, edited and deleted.
 * There is no Import page and no route to one: batch ingestion left the browser with the
 * import routes nobody called, and the "Complete my wealth" hub now says so in as many words
 * (`add.importNote` in wealth.json). It goes through the MCP server and `POST /v1/import`
 * instead, so this page owns every gesture a reader has on an operation.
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
export function Transactions() {
  const { t } = useTranslation('pages');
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

  /**
   * Everything an operation moves: the list itself, the category totals, and the money
   * pages that sum transactions (budget, dashboard, insights). Entering, editing and
   * deleting all change an amount, so all three go through here.
   */
  const invalidate = () => {
    for (const key of [
      ['transactions'],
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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl tracking-tight">{t('transactions.title')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('transactions.subtitle')}</p>
        </div>
        <Button onClick={() => setDialog(NEW)}>
          <IconPlus width={16} height={16} />
          {t('transactions.new')}
        </Button>
      </div>

      {/* Above the list and outside every branch below it, because a reader whose filters
        match nothing is exactly the reader who needs these controls: drawn only over a
        non-empty table, they would vanish at the moment they are wanted. */}
      <TransactionSearchBar
        filters={filters}
        onChange={setFilters}
        accounts={accounts ?? []}
        categories={categories ?? []}
      />

      {reversed ? (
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
        <Card className="animate-rise overflow-hidden !p-0">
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
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <tbody>
                {txs.map((tx) => (
                  <tr key={tx.id} className="border-b border-line last:border-0 hover:bg-surface-2">
                    <td className="py-2.5 pl-5 tnum text-ink-faint">{tx.date}</td>
                    <td className="py-2.5">
                      {tx.label}
                      <span className="ml-2 text-xs text-ink-faint">{tx.accountName}</span>
                      {(Number(tx.fee ?? 0) !== 0 || Number(tx.tax ?? 0) !== 0) && (
                        <div className="mt-0.5 text-xs text-ink-faint">
                          {Number(tx.fee ?? 0) !== 0 && (
                            <span>{t('transactions.fee', { amount: formatEur(tx.fee!) })}</span>
                          )}
                          {Number(tx.fee ?? 0) !== 0 && Number(tx.tax ?? 0) !== 0 && (
                            <span> · </span>
                          )}
                          {Number(tx.tax ?? 0) !== 0 && (
                            <span>{t('transactions.tax', { amount: formatEur(tx.tax!) })}</span>
                          )}
                        </div>
                      )}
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
                      <select
                        // The table has no header row, so this control reaches a
                        // screen reader as an unnamed combo box repeated once per
                        // operation: axe reports it critical. Named after the
                        // operation it categorises, which is also what tells the
                        // 189 of them apart when read one after another. Nothing
                        // here is displayed.
                        aria-label={t('transactions.categoryOf', { label: tx.label })}
                        value={tx.categoryId ?? ''}
                        onChange={(e) =>
                          setCategory.mutate({ id: tx.id, categoryId: e.target.value || null })
                        }
                        className="rounded-[var(--radius-sm)] border border-line bg-surface px-2 py-1 text-xs text-ink-soft"
                      >
                        <option value="">{t('transactions.uncategorized')}</option>
                        {/* Each child named after its parent, as the dialog and the
                          rules dropdown do. Listed by their own names, the tree's
                          eighty-seven children reach this box as one alphabetical run
                          where `Assurance`, `Eau` and `Hébergement` say nothing and
                          sit pages away from the family that gives them meaning. */}
                        {catOptions.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={`py-2.5 text-right tnum ${signClass(Number(tx.amount))}`}>
                      <Money>{formatEur(tx.amount)}</Money>
                    </td>
                    <td className="py-2.5 pr-5 pl-3 text-right">
                      {/* Named after the operation, for the same reason as the combo box
                        above: two identical "Edit" buttons per row, repeated 189 times,
                        name nothing a screen reader can tell apart. */}
                      <div className="flex justify-end gap-0.5">
                        {/* The way in, for a row that has no note to click on yet. It sits
                          in the group of buttons the row already had rather than in a
                          column of its own, so nothing widens and no row grows a box it
                          will never be given anything to hold. The label says which of the
                          two gestures it is, because "write" and "correct" are not the
                          same thing to someone hearing the row read out. */}
                        <button
                          aria-label={t(
                            tx.note ? 'transactions.noteEditOf' : 'transactions.noteAddOf',
                            { label: tx.label },
                          )}
                          title={t(tx.note ? 'transactions.noteEdit' : 'transactions.noteAdd')}
                          onClick={() => setNoting(tx.id)}
                          className={`rounded p-2 transition-colors hover:bg-surface-2 hover:text-ink ${
                            tx.note ? 'text-ink' : 'text-ink-soft'
                          }`}
                        >
                          <IconNote width={16} height={16} />
                        </button>
                        <button
                          aria-label={t('transactions.editOf', { label: tx.label })}
                          title={t('transactions.edit')}
                          onClick={() => setDialog(tx)}
                          className="rounded p-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
                        >
                          <IconEdit width={16} height={16} />
                        </button>
                        <button
                          aria-label={t('transactions.deleteOf', { label: tx.label })}
                          title={t('transactions.delete')}
                          onClick={() => {
                            setDeleteError(null);
                            setToDelete(tx);
                          }}
                          className="rounded p-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-negative"
                        >
                          <IconTrash width={16} height={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
        <Card className="animate-rise">
          <div className="flex flex-col items-center gap-4 py-12 text-center">
            <p className="text-ink-soft">{t('transactions.empty')}</p>
          </div>
        </Card>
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
        <DeleteDialog
          label={toDelete.label}
          error={deleteError}
          pending={remove.isPending}
          onCancel={() => setToDelete(null)}
          onConfirm={() => remove.mutate(toDelete.id)}
        />
      )}
    </div>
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

/**
 * Confirmation before a deletion that cannot be undone: the row is really removed, not
 * flagged, and only a gravestone carrying its fingerprint stays behind so the next import
 * of the same statement does not write it again.
 */
function DeleteDialog({
  label,
  error,
  pending,
  onCancel,
  onConfirm,
}: {
  label: string;
  error: string | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation('pages');
  const titleId = 'tx-delete-title';
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="font-display text-lg tracking-tight">
          {t('transactions.deleteDialog.title')}
        </h2>
        <p className="mt-2 text-sm text-ink-soft">
          <b className="text-ink">{label}</b> {t('transactions.deleteDialog.bodySuffix')}
        </p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-negative">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {t('transactions.form.cancel')}
          </Button>
          <button
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:brightness-110 disabled:opacity-50"
          >
            {pending
              ? t('transactions.deleteDialog.deleting')
              : t('transactions.deleteDialog.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
