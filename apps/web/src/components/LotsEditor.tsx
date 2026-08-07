import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api, ApiError } from '../lib/api';
import { frToIso, isoToFr } from '../lib/date';
import { formatDate } from '../lib/prefs';
import { formatEur, formatNumber } from '../lib/format';
import { Money } from '../lib/privacy';
import { Button, Select, TextField } from './ui';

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

/** The five values a lot is made of, as text, which is what a person types. */
interface Draft {
  date: string;
  side: 'buy' | 'sell';
  quantity: string;
  unitPrice: string;
  fee: string;
}

const EMPTY: Draft = { date: '', side: 'buy', quantity: '', unitPrice: '', fee: '' };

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
 * Every value travels as the string that was typed, punctuation normalised, and lands in
 * its Decimal column untouched. Nothing here goes through a float: the eight decimals a
 * lot quantity keeps do not survive one.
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
  const { t: tCommon } = useTranslation('common');
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  /** The lot being corrected, or null while the form is adding a new one. */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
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

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['positions'] });
    void qc.invalidateQueries({ queryKey: ['position', holdingId] });
    void qc.invalidateQueries({ queryKey: ['accounts'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    // Every figure of the performance page and every curve of the evolution page is
    // computed from these rows; leaving them cached would show the reader a page that
    // still says their money in is unknown.
    void qc.invalidateQueries({ queryKey: ['analytics'] });
    void qc.invalidateQueries({ queryKey: ['fees'] });
    // The Transactions tab of a compte and of its category lists these very lots, month by
    // month, and it is where a reader is sent from to reach this table: coming back to a
    // row still showing the price they just corrected is the one thing that walk must not do.
    void qc.invalidateQueries({ queryKey: ['movements'] });
  };

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : t('errorFallback'));

  const write = useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: Record<string, string | null> }) =>
      id === null
        ? api.post(`/positions/${holdingId}/lots`, body)
        : api.patch(`/positions/${holdingId}/lots/${id}`, body),
    onSuccess: (_data, { id }) => {
      setSaved(id === null ? t('positions.lotEdit.added') : t('positions.lotEdit.saved'));
      setDraft(EMPTY);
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
      setDraft(EMPTY);
      invalidate();
    },
    onError: fail,
  });

  // A comma is what a French keyboard produces, and the API only speaks dots.
  const norm = (s: string) => s.trim().replace(',', '.');
  // The shapes the API accepts, checked here so a typo answers next to the field rather
  // than as a 400 whose wording is about a schema. Eight decimals, not eighteen: that is
  // what the lot columns keep, and the API refuses the rest.
  const LOT = /^\d{1,30}(\.\d{1,8})?$/;
  const AMOUNT = /^\d+(\.\d{1,2})?$/;

  const submit = () => {
    setError(null);
    setSaved(null);
    const iso = frToIso(draft.date);
    if (!iso) return setError(t('positions.lotEdit.badDate'));
    const quantity = norm(draft.quantity);
    const unitPrice = norm(draft.unitPrice);
    const fee = norm(draft.fee);
    // Zero is caught as a shape here, like the API does: a lot of no units records
    // nothing, and the message says so rather than talking about a pattern.
    if (!LOT.test(quantity) || /^0+(\.0+)?$/.test(quantity)) {
      return setError(t('positions.lotEdit.badQuantity'));
    }
    if (!LOT.test(unitPrice)) return setError(t('positions.lotEdit.badUnitPrice'));
    if (fee !== '' && !AMOUNT.test(fee)) return setError(t('positions.lotEdit.badFee'));
    write.mutate({
      id: editing,
      // The fee travels in both states: an emptied box is how the reader says no fee was
      // paid on this order, and an omitted key would leave the old figure in place.
      body: { date: iso, side: draft.side, quantity, unitPrice, fee: fee === '' ? null : fee },
    });
  };

  const startEdit = (lot: PositionLot) => {
    setError(null);
    setSaved(null);
    setConfirming(null);
    setEditing(lot.id);
    setDraft({
      date: isoToFr(lot.date),
      side: lot.type === 'sell' ? 'sell' : 'buy',
      quantity: lot.editable.quantity,
      unitPrice: lot.editable.unitPrice,
      fee: lot.editable.fee ?? '',
    });
  };

  const cancelEdit = () => {
    setEditing(null);
    setDraft(EMPTY);
    setError(null);
  };

  return (
    <section className="mt-6 border-t border-line pt-5">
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
                          ? 'bg-negative/10 text-negative'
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
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => remove.mutate(l.id)}
                          disabled={remove.isPending}
                          className="text-xs font-medium text-negative hover:underline"
                        >
                          {t('positions.lotEdit.deleteYes')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(null)}
                          className="text-xs text-ink-faint hover:text-ink"
                        >
                          {t('cancel')}
                        </button>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => startEdit(l)}
                          className="text-xs text-ink-soft hover:text-ink hover:underline"
                        >
                          {t('positions.lotEdit.edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirming(l.id);
                            setSaved(null);
                          }}
                          className="text-xs text-ink-faint hover:text-negative"
                        >
                          {t('positions.lotEdit.delete')}
                        </button>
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
                  className="rounded-[var(--radius-sm)] px-2 py-1 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                >
                  {t('positions.lotEdit.prev')}
                </button>
                <button
                  type="button"
                  onClick={() => setPage(Math.min(pages - 1, current + 1))}
                  disabled={current >= pages - 1}
                  className="rounded-[var(--radius-sm)] px-2 py-1 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                >
                  {t('positions.lotEdit.next')}
                </button>
              </span>
            </div>
          )}
        </div>
      )}

      <p className="mt-5 text-xs font-medium uppercase tracking-wider text-ink-faint">
        {editing === null ? t('positions.lotEdit.addTitle') : t('positions.lotEdit.editTitle')}
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <TextField
          id="lot-date"
          label={t('positions.lotDate')}
          inputMode="numeric"
          placeholder={tCommon('date.pattern')}
          value={draft.date}
          onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
        />
        <div>
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('positions.lotType')}
          </span>
          <Select
            fullWidth
            ariaLabel={t('positions.lotType')}
            value={draft.side}
            onChange={(side) => setDraft((d) => ({ ...d, side }))}
            options={[
              { value: 'buy', label: t('positions.lotBuy') },
              { value: 'sell', label: t('positions.lotSell') },
            ]}
          />
        </div>
        <TextField
          id="lot-quantity"
          label={t('positions.lotQuantity')}
          inputMode="decimal"
          value={draft.quantity}
          onChange={(e) => setDraft((d) => ({ ...d, quantity: e.target.value }))}
        />
        <TextField
          id="lot-unit-price"
          label={t('positions.lotUnitPrice')}
          inputMode="decimal"
          value={draft.unitPrice}
          onChange={(e) => setDraft((d) => ({ ...d, unitPrice: e.target.value }))}
        />
        <TextField
          id="lot-fee"
          label={t('positions.lotEdit.fee')}
          inputMode="decimal"
          placeholder={t('positions.lotEdit.feeOptional')}
          value={draft.fee}
          onChange={(e) => setDraft((d) => ({ ...d, fee: e.target.value }))}
        />
      </div>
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
