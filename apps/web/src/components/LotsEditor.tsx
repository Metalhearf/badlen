import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api, ApiError } from '../lib/api';
import { formatDate } from '../lib/prefs';
import { formatEur, formatNumber } from '../lib/format';
import { Money } from '../lib/privacy';
import { IconEdit, IconTrash } from './icons';
import { RowIconButton } from './rowActions';
import { Button } from './ui';
import {
  EMPTY_LOT,
  invalidateLots,
  LotFields,
  lotBody,
  lotDraft,
  type LotDraft,
} from './lotEditing';

/** One dated lot of a line, as GET /positions/:id hands it over. */
export interface PositionLot {
  id: string;
  date: string;
  type: string; // buy|sell
  quantity: number;
  unitPrice: number;
  amount: number;
  fee: number | null;
  perfSince: number | null;
  /** The stored Decimals, which is what the form prefills from: see `editable` below. */
  editable: { quantity: string; unitPrice: string; fee: string | null };
}

/** How many lots one page of the table shows. */
const PAGE_SIZE = 8;

/**
 * The dated lots of one line: the list, and the three things a reader does to it.
 *
 * One table, not two. The lot history was already shown here, read-only, and a second
 * table beside it for editing would be two lists of the same rows drifting apart. So the
 * list that was there grew the columns a lot really has (the fee, the gross amount) and
 * an action per row, and the form below serves both the addition and the correction: the
 * five fields are the same five fields, and validating them twice would be two chances
 * to validate them differently.
 *
 * Paginated rather than expandable. A line bought monthly for ten years carries a hundred
 * and twenty lots, and the reader who opens this is looking for one of them: the newest
 * page first, because a correction is almost always to something recent.
 *
 * Drawn on the panel of the line the orders belong to, in the sheet of its compte: see
 * `accounts/LinePanel` for why an order lives beside its line rather than on a page of
 * every line. This is the only place in the product where a dated order is created.
 *
 * The five boxes, what they refuse and what a write invalidates all come from `lotEditing`,
 * which the Transactions tab of a compte reads too: that tab corrects the same lot from the
 * month it happened in, and two copies of these rules would be two chances to disagree about
 * what a quantity may be.
 */
export function LotsEditor({
  holdingId,
  lots,
  /** Said under the table when the reader has none yet, and what the caller may explain. */
  notice,
}: {
  holdingId: string;
  lots: PositionLot[];
  notice?: React.ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  /** The lot being corrected, or null while the form is adding a new one. */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<LotDraft>(EMPTY_LOT);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  // Newest first: a reader correcting a lot is almost always correcting a recent one,
  // and the answer arrives oldest first because that is the order the curve reads it in.
  const newestFirst = useMemo(() => [...lots].reverse(), [lots]);
  const pages = Math.max(1, Math.ceil(newestFirst.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const shown = newestFirst.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  const feesPaid = lots.reduce((s, l) => s + (l.fee ?? 0), 0);

  const invalidate = () => invalidateLots(qc, holdingId);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : t('errorFallback'));

  const write = useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: Record<string, string | null> }) =>
      id === null
        ? api.post(`/positions/${holdingId}/lots`, body)
        : api.patch(`/positions/${holdingId}/lots/${id}`, body),
    onSuccess: (_data, { id }) => {
      setSaved(id === null ? t('positions.lotEdit.added') : t('positions.lotEdit.saved'));
      setDraft(EMPTY_LOT);
      setEditing(null);
      invalidate();
    },
    onError: fail,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/positions/${holdingId}/lots/${id}`),
    onSuccess: () => {
      setSaved(t('positions.lotEdit.removed'));
      setConfirming(null);
      setEditing(null);
      setDraft(EMPTY_LOT);
      invalidate();
    },
    onError: fail,
  });

  const submit = () => {
    setError(null);
    setSaved(null);
    const checked = lotBody(draft);
    if ('problem' in checked) return setError(t(`positions.lotEdit.${checked.problem}`));
    write.mutate({ id: editing, body: checked.body });
  };

  const startEdit = (lot: PositionLot) => {
    setError(null);
    setSaved(null);
    setConfirming(null);
    setEditing(lot.id);
    setDraft(
      lotDraft({
        date: lot.date,
        side: lot.type === 'sell' ? 'sell' : 'buy',
        quantity: lot.editable.quantity,
        unitPrice: lot.editable.unitPrice,
        fee: lot.editable.fee,
      }),
    );
  };

  const cancelEdit = () => {
    setEditing(null);
    setDraft(EMPTY_LOT);
    setError(null);
  };

  return (
    /* No rule and no margin of its own: the panel drawing this decides what stands
       between its sections, and this one opens right under the name of the line. */
    <section>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-display text-base tracking-tight">
          {t('positions.lotsTitle')}
          {lots.length > 0 && <span className="ml-1.5 text-ink-faint">({lots.length})</span>}
        </h3>
        {feesPaid > 0 && (
          <span className="text-xs text-ink-faint">
            {t('positions.lotEdit.feesSum')}{' '}
            <span className="tnum text-negative">
              −<Money>{formatEur(feesPaid)}</Money>
            </span>
          </span>
        )}
      </div>
      <p className="mb-3 text-xs text-ink-faint">{t('positions.lotEdit.hint')}</p>
      {notice}

      {lots.length === 0 ? (
        <div className="rounded-[var(--radius-sm)] border border-dashed border-line px-4 py-6 text-sm text-ink-faint">
          {t('positions.lotsEmpty')}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-sm)] border border-line">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2 pl-3 text-left font-medium">{t('positions.lotDate')}</th>
                <th className="py-2 text-left font-medium">{t('positions.lotType')}</th>
                <th className="py-2 text-right font-medium">{t('positions.lotQuantity')}</th>
                <th className="py-2 text-right font-medium">{t('positions.lotUnitPrice')}</th>
                <th className="py-2 text-right font-medium">{t('positions.movAmount')}</th>
                <th className="py-2 text-right font-medium">{t('positions.lotEdit.fee')}</th>
                <th className="py-2 pr-3 text-right font-medium">
                  {t('positions.lotEdit.actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr
                  key={l.id}
                  className={clsx(
                    'border-b border-line last:border-0',
                    editing === l.id && 'bg-surface-2',
                  )}
                >
                  <td className="py-2 pl-3 tnum">{formatDate(l.date)}</td>
                  <td className="py-2">
                    <span
                      className={clsx(
                        'rounded-full px-2 py-0.5 text-[10px] max-md:text-xs uppercase tracking-wide',
                        l.type === 'sell'
                          ? 'bg-surface-2 text-negative'
                          : 'bg-brand-soft text-brand',
                      )}
                    >
                      {l.type === 'sell' ? t('positions.lotSell') : t('positions.lotBuy')}
                    </span>
                  </td>
                  <td className="py-2 text-right tnum">
                    {formatNumber(l.quantity, { maxDecimals: 8 })}
                  </td>
                  <td className="py-2 text-right tnum">
                    <Money>{formatEur(l.unitPrice)}</Money>
                  </td>
                  <td className="py-2 text-right tnum">
                    <Money>{formatEur(l.amount)}</Money>
                  </td>
                  <td className="py-2 text-right tnum text-ink-soft">
                    {l.fee === null ? '—' : <Money>{formatEur(l.fee)}</Money>}
                  </td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap">
                    {confirming === l.id ? (
                      // The bin asked, and the answer is spelt out: this is the last
                      // moment a reader can tell what the click does.
                      <span className="-my-1 inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => remove.mutate(l.id)}
                          disabled={remove.isPending}
                          className="rounded-[var(--radius-sm)] px-2 py-2.5 text-xs font-medium text-negative hover:underline"
                        >
                          {t('positions.lotEdit.delete')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(null)}
                          className="rounded-[var(--radius-sm)] px-2 py-2.5 text-xs text-ink-faint hover:text-ink"
                        >
                          {t('cancel')}
                        </button>
                      </span>
                    ) : (
                      // The pencil and the bin this app draws everywhere else a row
                      // carries the same two gestures, each named after its own lot: a
                      // page of eight of them repeats the word "Corriger" eight times,
                      // and a reader hearing the table needs the date to tell them apart.
                      <span className="-my-1 inline-flex items-center gap-0.5">
                        <RowIconButton
                          label={t('positions.lotEdit.editOf', { date: formatDate(l.date) })}
                          title={t('positions.lotEdit.edit')}
                          onClick={() => startEdit(l)}
                        >
                          <IconEdit width={16} height={16} />
                        </RowIconButton>
                        <RowIconButton
                          label={t('positions.lotEdit.deleteOf', { date: formatDate(l.date) })}
                          title={t('positions.lotEdit.delete')}
                          danger
                          onClick={() => {
                            setConfirming(l.id);
                            setSaved(null);
                          }}
                        >
                          <IconTrash width={16} height={16} />
                        </RowIconButton>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-line px-3 py-2">
              <span className="text-xs text-ink-faint">
                {t('positions.lotEdit.page', { page: current + 1, pages })}
              </span>
              <span className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage(Math.max(0, current - 1))}
                  disabled={current === 0}
                  className="rounded-[var(--radius-sm)] px-2 py-1 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink disabled:opacity-40 pointer-coarse:min-h-11"
                >
                  {t('positions.lotEdit.prev')}
                </button>
                <button
                  type="button"
                  onClick={() => setPage(Math.min(pages - 1, current + 1))}
                  disabled={current >= pages - 1}
                  className="rounded-[var(--radius-sm)] px-2 py-1 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink disabled:opacity-40 pointer-coarse:min-h-11"
                >
                  {t('positions.lotEdit.next')}
                </button>
              </span>
            </div>
          )}
        </div>
      )}

      {/* A fieldset, and the words that headed these boxes as its legend. The panel of a
          line draws this thread under the form that repairs the line, and until the first
          lot exists that form still offers a Quantité of its own: two boxes with the same
          label, one holding what the line holds and the other holding what one order was
          for. The legend is what tells a reader who hears them apart, and it says the same
          thing to a reader who sees them as the heading it replaces did. */}
      <fieldset className="mt-5">
        <legend className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {editing === null ? t('positions.lotEdit.addTitle') : t('positions.lotEdit.editTitle')}
        </legend>
        <div className="mt-2">
          <LotFields draft={draft} onChange={setDraft} idPrefix="lot" />
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {error}
        </p>
      )}
      {saved && !error && (
        <p role="status" className="mt-3 text-sm text-positive">
          {saved}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="button" onClick={submit} disabled={write.isPending}>
          {editing === null ? t('positions.lotEdit.add') : t('save')}
        </Button>
        {editing !== null && (
          <Button type="button" variant="ghost" onClick={cancelEdit}>
            {t('cancel')}
          </Button>
        )}
      </div>
    </section>
  );
}
