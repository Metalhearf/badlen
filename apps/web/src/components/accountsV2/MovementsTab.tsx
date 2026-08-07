import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { formatEur, formatNumber, formatPct, signClass } from '../../lib/format';
import { formatDate } from '../../lib/prefs';
import { Money } from '../../lib/privacy';
import type { AccountRow } from '../../lib/accounts';
import {
  monthHeading,
  movementsQuery,
  MOVEMENTS_STEP,
  type CashMovement,
  type LotMovement,
  type Movement,
  type MovementMonth,
  type MovementsAnswer,
} from '../../lib/movements';
import { Button, Card, Loading } from '../ui';
import { IconEdit, IconTrash } from '../icons';
import { ConfirmDeleteDialog } from '../ConfirmDeleteDialog';
import { TransactionDialog } from '../TransactionDialog';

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
 * The tab the maintainer asked for by shape: "séparé en mois, genre Mai 2026, puis Avril
 * 2026", each line carrying its label, its amount, its performance and the way to edit or
 * delete it. One component for the two levels, because a category and a compte differ only
 * in how many accounts they name: the category of a PEA, a CTO and an assurance vie is
 * three ids, a compte is one, and both ask the same route the same question.
 *
 * Three decisions the description left open are settled here, and each one is visible on
 * screen rather than only in a comment:
 *
 * **What a movement is.** Both things the product records. A `Transaction` is a cash flow
 * on an account and a `Trade` is a dated order on a security; a current account brings back
 * the first, a PEA the second, and a category holding both brings back both in one
 * calendar. Which of the two a row is decides what the row says, so nothing is drawn as a
 * kind of thing it is not.
 *
 * **Performance.** It is on a purchase and nowhere else, because a purchase is the only
 * movement here that opens a position: it says what the units bought that day are worth
 * now against what they cost. A payment of 500 euros has no performance -- it is a flow,
 * not a position -- and a sale's result is a realized gain this product books per line and
 * never per lot. So there is no performance column: the figure sits under the amount of the
 * rows that can answer it, and the rows that cannot show nothing instead of a dash. A month
 * of a current account draws no such space at all.
 *
 * **Where the correction happens.** A cash flow is edited here, in the dialog the
 * operations page already uses -- the same component, so there is one form and one set of
 * rules about what an amount may be -- and deleted here behind a confirmation. An order is
 * not: it is corrected on its line, at `/positions?ligne=<id>`, where its lot table is.
 * That is not one click of laziness. A lot's quantity, price and fee only mean something
 * against the other lots of the same line -- they decide together what is held and what it
 * cost -- and deleting the last lot hands the line back to the figures somebody typed by
 * hand. A form here would promise a table it does not show, which is the reason the Actifs
 * tab of a compte already links out for the same gesture.
 */
export function MovementsTab({ accounts }: { accounts: AccountRow[] }) {
  const { t } = useTranslation('wealth');
  const { t: tPages } = useTranslation('pages');
  const qc = useQueryClient();

  // Sorted, so the perimeter of one category is one cache key however the list above it
  // happened to be ordered: the ids are the question, their sequence is not.
  const ids = useMemo(() => accounts.map((a) => a.id).sort(), [accounts]);
  const [limit, setLimit] = useState(MOVEMENTS_STEP);

  const { data, isLoading } = useQuery({
    queryKey: ['movements', ids, limit],
    queryFn: () => api.get<MovementsAnswer>(movementsQuery(ids, limit)),
    enabled: ids.length > 0,
  });

  const months = data?.months ?? [];
  const shown = months.reduce((n, m) => n + m.movements.length, 0);
  const hasCash = months.some((m) => m.movements.some((it) => it.kind === 'transaction'));

  /**
   * The two lists the operation form fills its dropdowns from, asked for only once this
   * tab holds a cash flow: a PEA whose movements are all orders never opens that form, and
   * fetching the category tree to draw a list of purchases would be a request for nothing.
   */
  const { data: accountChoices } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountChoice[]>('/accounts'),
    enabled: hasCash,
  });
  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<CategoryChoice[]>('/categories'),
    enabled: hasCash,
  });

  /**
   * Everything an edited or deleted operation moves. The movements of every perimeter, not
   * only this one: a category and each of its accounts are separate answers holding the
   * same row, so correcting it on one has to expire the others. The four beyond that are
   * the ones the operations page already invalidates, because they are the pages that sum
   * operations.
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

  const [editing, setEditing] = useState<CashMovement | null>(null);
  const [toDelete, setToDelete] = useState<CashMovement | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/transactions/${id}`),
    onSuccess: () => {
      setToDelete(null);
      invalidate();
    },
    onError: (e) =>
      setDeleteError(e instanceof ApiError ? e.message : tPages('transactions.form.error')),
  });

  if (isLoading) {
    return (
      <Card>
        <Loading label={t('loading')} />
      </Card>
    );
  }

  if (months.length === 0) {
    return (
      <Card>
        <p className="max-w-prose text-sm text-ink-soft">{t('v2.movements.empty')}</p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* What the percentage on an order means, said once. On screen and not only in a
          comment, because it is the one figure here a reader could take for something else:
          it is not the performance of the account, and it is not what the sale of those
          units earned. Drawn only where there is an order to explain. */}
      {months.some((m) => m.movements.some((it) => it.kind === 'lot')) && (
        <p className="max-w-prose text-xs text-ink-faint">{t('v2.movements.perfNote')}</p>
      )}

      {/* One card holding every month, not a card per month. A card per month was tried
          first and it is wrong on exactly the perimeter this tab matters most on: a PEA
          bought into once a month is sixty months of one line each, and sixty cards drew
          more frame than history. Inside one card the months are bands, the run reads as
          one continuous past, and a dense month looks the same as it did. */}
      <Card className="overflow-hidden !p-0">
        {months.map((month) => (
          <MonthBlock
            key={month.month}
            month={month}
            // Named on a row only when the perimeter holds more than one account: on a
            // compte it would repeat the heading of the page sixty times over.
            namesAccounts={accounts.length > 1}
            onEdit={setEditing}
            onDelete={(row) => {
              setDeleteError(null);
              setToDelete(row);
            }}
          />
        ))}
      </Card>

      {/* Outside every month, and only when history is missing. `total` comes from the
          database over the whole perimeter, so this says how many movements are not on
          screen rather than how many were read -- and it is what keeps the oldest month
          above from reading as a finished month. */}
      {data && shown < data.total && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-soft">
              {t('v2.movements.partial', { shown, total: data.total })}
            </p>
            <Button variant="outline" onClick={() => setLimit((it) => it + MOVEMENTS_STEP)}>
              {t('v2.movements.more')}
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

      {toDelete && (
        <ConfirmDeleteDialog
          title={tPages('transactions.deleteDialog.title')}
          name={toDelete.label}
          bodySuffix={tPages('transactions.deleteDialog.bodySuffix')}
          confirmLabel={tPages('transactions.deleteDialog.confirm')}
          pendingLabel={tPages('transactions.deleteDialog.deleting')}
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
 * One month: its name, what it did, and its movements newest first.
 *
 * The name is a heading and not a row of the list, because the shape asked for has the
 * month above its lines and because a screen reader walking the headings of this tab then
 * hears the months. The band it sits in is tinted, so the months are legible as bands in a
 * single card rather than needing a card each.
 */
function MonthBlock({
  month,
  namesAccounts,
  onEdit,
  onDelete,
}: {
  month: MovementMonth;
  namesAccounts: boolean;
  onEdit: (row: CashMovement) => void;
  onDelete: (row: CashMovement) => void;
}) {
  const { t } = useTranslation('wealth');
  return (
    // `first:` on the section and not on the band inside it: the band is always the first
    // child of its own section, so the rule would never have fired where it was meant to.
    <section className="border-t border-line first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line bg-surface-2 px-4 py-2">
        <h2 className="font-display text-base tracking-tight">{monthHeading(month.month)}</h2>
        {/* Two figures at most, each named, and never one sum of both: the net of what came
            in and went out, and what the month's orders put into positions. Adding a
            purchase into a net of salaries and bills would answer nothing, so the two are
            stated apart and each appears only when the month holds that kind of movement. */}
        <p className="flex flex-wrap items-baseline gap-x-3 text-xs text-ink-faint">
          {month.cashNet !== null && (
            <span>
              {t('v2.movements.net')}{' '}
              <span className={`tnum ${signClass(Number(month.cashNet))}`}>
                <Money>{formatEur(month.cashNet)}</Money>
              </span>
            </span>
          )}
          {month.invested !== null && (
            <span>
              {t('v2.movements.invested')}{' '}
              <span className="tnum text-ink">
                <Money>{formatEur(month.invested)}</Money>
              </span>
            </span>
          )}
        </p>
      </div>
      <ul>
        {month.movements.map((row) => (
          <li key={`${row.kind}-${row.id}`} className="border-b border-line last:border-0">
            <MovementLine
              row={row}
              namesAccounts={namesAccounts}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One movement: what it was, what it moved, and what can be done about it.
 *
 * A list row and not a table row, for the reason the Actifs tab of this screen already
 * gives: the identity may wrap and the amount may not, so the figure stays whole at 390px
 * and the line grows downwards rather than sideways. The amount, what qualifies it and the
 * actions share the right-hand side, stacked where a thumb needs the room and on one line
 * from `lg`, so a row is two lines tall on a phone and one line tall on a desktop.
 */
function MovementLine({
  row,
  namesAccounts,
  onEdit,
  onDelete,
}: {
  row: Movement;
  namesAccounts: boolean;
  onEdit: (row: CashMovement) => void;
  onDelete: (row: CashMovement) => void;
}) {
  const { t } = useTranslation('wealth');
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="break-words font-medium">
          {row.label ?? t('v2.movements.unnamedLot')}
          {row.kind === 'lot' && <SideBadge side={row.side} />}
        </p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs max-md:text-xs text-ink-faint">
          <span className="tnum">{formatDate(row.date)}</span>
          {namesAccounts && <span className="break-words">{row.accountName}</span>}
          {row.kind === 'lot' ? (
            <span className="tnum">
              {t('v2.movements.atUnitPrice', {
                qty: formatNumber(Number(row.quantity), { maxDecimals: 8 }),
                price: formatEur(row.unitPrice),
              })}
            </span>
          ) : (
            row.categoryName && <span className="break-words">{row.categoryName}</span>
          )}
        </p>
        {row.kind === 'transaction' && row.note && (
          <p className="mt-0.5 text-xs whitespace-pre-line text-ink-soft">{row.note}</p>
        )}
      </div>

      {/* Stacked on a phone, where a 44px pair of targets needs the width, and side by side
          from `lg`, which is where this app says the thumb stops: the pair took a line of
          its own on every row and made a one-line movement 83px tall at 1280. */}
      <div className="flex shrink-0 flex-col items-end lg:flex-row lg:items-center lg:gap-3">
        {/* A cash flow carries its own sign and is coloured by it; an order is gross and
            unsigned, because money moved into a position is not money gone.

            A floor on the width from `lg`, where the amount stops being the widest thing in
            its own column: without it the figures of a list sit at sixty different left
            edges, since what follows them is what decides where they end. */}
        <p
          className={`tnum text-right font-medium lg:min-w-[6.5rem] ${
            row.kind === 'transaction' ? signClass(Number(row.amount)) : ''
          }`}
        >
          <Money>{formatEur(row.amount)}</Money>
        </p>
        {/* One row under the figure for everything said about it, the way the Actifs tab
            already keeps a line's qualifier and its way in side by side: stacked, the
            performance and the link left a column of lonely items taller than the name of
            the movement beside them. */}
        <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-xs lg:mt-0">
          {row.kind === 'lot' ? (
            <>
              {/* The percentage bare, and what it compares said once above the list rather
                  than on every row. Spelled out here it was the widest thing in this
                  column, and `shrink-0` passed that width straight on to the security's
                  name: 250px tall rows at 390px, an ETF name broken across three lines to
                  make room for four words repeated sixty times. `title` keeps the sentence
                  within reach of a pointer. */}
              {row.perfSince !== null && (
                <span
                  className={`tnum ${signClass(row.perfSince)}`}
                  title={t('v2.movements.since')}
                >
                  {formatPct(row.perfSince)}
                </span>
              )}
              <LotEntry row={row} />
            </>
          ) : (
            <CashActions row={row} onEdit={onEdit} onDelete={onDelete} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Which way an order went, in a word rather than in a sign on its amount. */
function SideBadge({ side }: { side: 'buy' | 'sell' }) {
  const { t } = useTranslation('wealth');
  return (
    <span
      className={`ml-2 rounded-full px-2 py-0.5 align-middle text-[10px] max-md:text-xs uppercase tracking-wide ${
        side === 'sell' ? 'bg-negative/10 text-negative' : 'bg-brand-soft text-brand'
      }`}
    >
      {t(side === 'sell' ? 'v2.movements.sell' : 'v2.movements.buy')}
    </span>
  );
}

/**
 * The two gestures a cash flow accepts, each named after the operation it acts on: two
 * unlabelled "Modifier" buttons repeated sixty times name nothing a screen reader can tell
 * apart. 44 square below `lg`, which is the size this app gives anything a thumb has to
 * hit, and compact where a pointer is the tool.
 */
function CashActions({
  row,
  onEdit,
  onDelete,
}: {
  row: CashMovement;
  onEdit: (row: CashMovement) => void;
  onDelete: (row: CashMovement) => void;
}) {
  const { t } = useTranslation('wealth');
  const shape =
    'inline-flex items-center justify-center rounded p-2 max-lg:min-h-11 max-lg:min-w-11 transition-colors hover:bg-surface-2';
  return (
    // Tight between the two, whatever the row around them spaces its parts by: a pair of
    // icons for one operation reads as one control when they sit together.
    <span className="flex items-center gap-0.5">
      <button
        type="button"
        aria-label={t('v2.movements.editOf', { label: row.label })}
        title={t('v2.movements.edit')}
        onClick={() => onEdit(row)}
        className={`${shape} text-ink-soft hover:text-ink`}
      >
        <IconEdit width={16} height={16} />
      </button>
      <button
        type="button"
        aria-label={t('v2.movements.deleteOf', { label: row.label })}
        title={t('v2.movements.delete')}
        onClick={() => onDelete(row)}
        className={`${shape} text-ink-soft hover:text-negative`}
      >
        <IconTrash width={16} height={16} />
      </button>
    </span>
  );
}

/**
 * The way in to correcting one order: its line's lot table, and not a form here.
 *
 * A link rather than the two buttons above, and that difference is the decision this tab
 * makes about editing. An order is one row of a history that decides together what the line
 * holds and what it cost, so its five fields are only meaningful beside the others -- and
 * deleting the last of them hands the line back to the figures typed by hand. The lot table
 * is where all of that is on screen at once.
 *
 * An order that resolved to no security is on no line, so there is nowhere to send the
 * reader: it says so instead of offering a link to a page that would not know what to open.
 */
function LotEntry({ row }: { row: LotMovement }) {
  const { t } = useTranslation('wealth');
  if (row.holdingId === null) {
    return <span className="px-2 text-xs text-ink-faint">{t('v2.movements.orphanLot')}</span>;
  }
  return (
    <Link
      to={`/positions?ligne=${row.holdingId}`}
      // Named for a reader who hears the links rather than sees the rows, like the same
      // entry on the Actifs tab: sixty "Corriger" are sixty identical announcements
      // otherwise. Dated, because a line carries several orders and this one names one.
      aria-label={t('v2.movements.correctLotOf', {
        name: row.label ?? t('v2.movements.unnamedLot'),
        date: formatDate(row.date),
      })}
      className="inline-flex items-center justify-center rounded-[var(--radius-sm)] px-2 py-2 max-lg:min-h-11 text-xs text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
    >
      {t('v2.movements.correctLot')}
    </Link>
  );
}
