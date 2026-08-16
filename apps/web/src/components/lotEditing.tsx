import { useId, useState } from 'react';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { frToIso, isoToFr } from '../lib/date';
import { Button, Select, TextField } from './ui';
import { useDialogFocus } from '../lib/useDialogFocus';

/**
 * What a dated lot is when somebody is typing it, and what happens to it when they save.
 *
 * Two screens correct the same lot, and both are the sheet of a compte: the thread of lots
 * on the panel of the line the order belongs to, and the Transactions tab, where a reader
 * meets that order inside the month it happened in. They are two ways in and they must not
 * be two ideas of what a lot is: the same five fields, the same normalisation, the same
 * shapes refused, and the same list of screens whose figures the write has just
 * invalidated. Written twice, the second copy is where the eighth decimal of a crypto
 * quantity quietly stops being accepted.
 *
 * Nothing here goes through a float. Every value travels as the string that was typed,
 * punctuation normalised, and lands in its Decimal column untouched.
 */

/** The five values a lot is made of, as text, which is what a person types. */
export interface LotDraft {
  date: string;
  side: 'buy' | 'sell';
  quantity: string;
  unitPrice: string;
  fee: string;
}

export const EMPTY_LOT: LotDraft = { date: '', side: 'buy', quantity: '', unitPrice: '', fee: '' };

/** The stored lot as a draft: the raw Decimals, and the day in the reader's own notation. */
export function lotDraft(lot: {
  date: string;
  side: 'buy' | 'sell';
  quantity: string;
  unitPrice: string;
  fee: string | null;
}): LotDraft {
  return {
    date: isoToFr(lot.date),
    side: lot.side,
    quantity: lot.quantity,
    unitPrice: lot.unitPrice,
    fee: lot.fee ?? '',
  };
}

/** Which field a draft was refused on, as the key of the sentence that says so. */
type LotProblem = 'badDate' | 'badQuantity' | 'badUnitPrice' | 'badFee';

/** The body the two lot routes take, once the draft has been found acceptable. */
type LotBody = Record<string, string | null>;

// A comma is what a French keyboard produces, and the API only speaks dots.
const norm = (s: string) => s.trim().replace(',', '.');
// The shapes the API accepts, checked here so a typo answers next to the field rather than
// as a 400 whose wording is about a schema. Eight decimals, not eighteen: that is what the
// lot columns keep, and the API refuses the rest.
const LOT = /^\d{1,30}(\.\d{1,8})?$/;
const AMOUNT = /^\d+(\.\d{1,2})?$/;

/**
 * A typed draft, as the body of a write or as the field it is wrong on.
 *
 * The problem comes back as a key rather than as a sentence, so the caller translates it in
 * its own namespace and the two callers cannot end up wording the same refusal differently.
 */
export function lotBody(draft: LotDraft): { body: LotBody } | { problem: LotProblem } {
  const iso = frToIso(draft.date);
  if (!iso) return { problem: 'badDate' };
  const quantity = norm(draft.quantity);
  const unitPrice = norm(draft.unitPrice);
  const fee = norm(draft.fee);
  // Zero is caught as a shape here, like the API does: a lot of no units records nothing,
  // and the message says so rather than talking about a pattern.
  if (!LOT.test(quantity) || /^0+(\.0+)?$/.test(quantity)) return { problem: 'badQuantity' };
  if (!LOT.test(unitPrice)) return { problem: 'badUnitPrice' };
  if (fee !== '' && !AMOUNT.test(fee)) return { problem: 'badFee' };
  return {
    // The fee travels in both states: an emptied box is how the reader says no fee was paid
    // on this order, and an omitted key would leave the old figure in place.
    body: { date: iso, side: draft.side, quantity, unitPrice, fee: fee === '' ? null : fee },
  };
}

/**
 * Everything a written lot moves.
 *
 * A lot decides what a line holds, what it cost and what it has paid in brokerage, so it
 * reaches every total this app draws: the positions page, the accounts, the dashboard, the
 * fee ledger, every figure of the performance page and every curve of the evolution page.
 * `movements` is the one on this list that only matters to the second caller, and it is the
 * one that must not be forgotten there: a reader correcting an order in the month it
 * happened in is looking at the very row the write just changed. The last two are its
 * neighbours: on /comptes the Performance and Analysis tabs of the compte are one click
 * from the row being corrected, and they answer from routes of their own.
 */
export function invalidateLots(qc: QueryClient, holdingId: string): void {
  for (const key of [
    ['positions'],
    ['position', holdingId],
    ['accounts'],
    ['dashboard'],
    ['analytics'],
    ['fees'],
    ['movements'],
    ['accountPerformance'],
    ['scopeAnalysis'],
  ]) {
    void qc.invalidateQueries({ queryKey: key });
  }
}

/**
 * The five boxes of a lot, wherever they are being filled in.
 *
 * `idPrefix` because two of these can be on screen in one document -- the thread of lots
 * on a line's panel and a dialog opened over it -- and a duplicated id would point every
 * label at whichever box rendered first.
 */
export function LotFields({
  draft,
  onChange,
  idPrefix,
}: {
  draft: LotDraft;
  onChange: (next: LotDraft) => void;
  idPrefix: string;
}) {
  const { t } = useTranslation('wealth');
  const { t: tCommon } = useTranslation('common');
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <TextField
        id={`${idPrefix}-date`}
        label={t('positions.lotDate')}
        inputMode="numeric"
        placeholder={tCommon('date.pattern')}
        value={draft.date}
        onChange={(e) => onChange({ ...draft, date: e.target.value })}
      />
      <div>
        <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('positions.lotType')}
        </span>
        <Select
          fullWidth
          ariaLabel={t('positions.lotType')}
          value={draft.side}
          onChange={(side) => onChange({ ...draft, side })}
          options={[
            { value: 'buy', label: t('positions.lotBuy') },
            { value: 'sell', label: t('positions.lotSell') },
          ]}
        />
      </div>
      <TextField
        id={`${idPrefix}-quantity`}
        label={t('positions.lotQuantity')}
        inputMode="decimal"
        value={draft.quantity}
        onChange={(e) => onChange({ ...draft, quantity: e.target.value })}
      />
      <TextField
        id={`${idPrefix}-unit-price`}
        label={t('positions.lotUnitPrice')}
        inputMode="decimal"
        value={draft.unitPrice}
        onChange={(e) => onChange({ ...draft, unitPrice: e.target.value })}
      />
      <TextField
        id={`${idPrefix}-fee`}
        label={t('positions.lotEdit.fee')}
        inputMode="decimal"
        placeholder={t('positions.lotEdit.feeOptional')}
        value={draft.fee}
        onChange={(e) => onChange({ ...draft, fee: e.target.value })}
      />
    </div>
  );
}

/**
 * Correcting one order where the reader met it, rather than sending them to find it.
 *
 * The Transactions tab of a compte lists orders beside cash flows, and a cash flow has been
 * correctable there from the start. The order used to be a link out to the lot table of its
 * line, on the argument that a lot only means something beside the other lots of the same
 * line. That argument holds for reading and not for correcting: a reader who has spotted a
 * price typed with one zero too many, in the month it happened in, is correcting that one
 * order, and walking them to the panel of its line to do it is the walk this dialog
 * removes -- a walk of one tab now, and a walk of one page when the thread lived
 * on /positions.
 *
 * A dialog and not an inline form, because a table row is not a place to put five boxes: at
 * 390px they would push the row's own figures out of the way, and the correction has to be
 * possible on a phone as much as it is at 1280.
 *
 * Deleting is offered beside saving, behind a confirmation in the same dialog. The line
 * itself is not deletable from here: a line is more than its orders -- it carries a TER, an
 * entry date, a declaration of worthlessness -- and offering to delete it from a row that
 * names one of its orders would let a reader lose all of that while meaning to lose one.
 */
export function LotDialog({
  holdingId,
  lotId,
  name,
  draft: initial,
  onClose,
}: {
  holdingId: string;
  lotId: string;
  /** The security, named, so the reader corrects an order and not a form. */
  name: string;
  draft: LotDraft;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const titleId = useId();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : t('errorFallback'));
  const done = () => {
    invalidateLots(qc, holdingId);
    onClose();
  };

  const save = useMutation({
    mutationFn: (body: LotBody) => api.patch(`/positions/${holdingId}/lots/${lotId}`, body),
    onSuccess: done,
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/positions/${holdingId}/lots/${lotId}`),
    onSuccess: done,
    onError: fail,
  });

  const submit = () => {
    setError(null);
    const checked = lotBody(draft);
    if ('problem' in checked) return setError(t(`positions.lotEdit.${checked.problem}`));
    save.mutate(checked.body);
  };

  const pending = save.isPending || remove.isPending;

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="font-display text-lg tracking-tight">
          {t('positions.lotEdit.editTitle')}
        </h2>
        <p className="mt-1 text-sm text-ink-soft">{name}</p>

        <div className="mt-4">
          <LotFields draft={draft} onChange={setDraft} idPrefix="lot-dialog" />
        </div>

        {/* Said here as well as under the thread of lots: this dialog opens on a screen
            that has no lot table on it, so a reader correcting a quantity here cannot see
            what else the change decides. */}
        <p className="mt-3 text-xs text-ink-faint">{t('accounts.movements.lotDialogHint')}</p>

        {error && (
          <p role="alert" className="mt-3 text-sm text-negative">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {confirming ? (
            <>
              <span className="mr-auto text-sm text-ink-soft">
                {t('accounts.movements.deleteLotConfirm')}
              </span>
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>
                {t('cancel')}
              </Button>
              <button
                type="button"
                onClick={() => remove.mutate()}
                disabled={pending}
                className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:brightness-110 disabled:opacity-50"
              >
                {t('positions.lotEdit.deleteYes')}
              </button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                className="mr-auto"
                onClick={() => {
                  setError(null);
                  setConfirming(true);
                }}
                disabled={pending}
              >
                {t('positions.lotEdit.delete')}
              </Button>
              <Button variant="outline" onClick={onClose} disabled={pending}>
                {t('cancel')}
              </Button>
              <Button onClick={submit} disabled={pending}>
                {t('save')}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
