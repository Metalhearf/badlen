import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { activeLocale, formatEur } from '../lib/format';
import { formatDate } from '../lib/preferences';
import { invalidateLots } from '../lib/invalidate';
import { Button, DateField, DialogShell, Refusal, Select, TextField } from './ui';
import { InfoDot } from './HoverCard';
import { useDialogFocus } from '../lib/useDialogFocus';
import { useRefusalFocus } from '../lib/useRefusalFocus';
import { decimalInput } from '../lib/decimal';

/**
 * What a dated lot is when somebody is typing it, and what happens to it when they save.
 *
 * Two forms fill one in, the dialog below and `accounts/AddLotDialog`, and they must not
 * be two ideas of what a lot is: the same five fields, the same normalisation, the same
 * shapes refused, and the same list of screens the write invalidates.
 *
 * Nothing here goes through a float. Every value travels as the string that was typed,
 * punctuation normalised, and lands in its Decimal column untouched.
 */

/**
 * The five values a lot is made of, as text, which is what a person types. The day is the
 * exception: it is the stored `YYYY-MM-DD`, because the box that takes it accepts every
 * notation and has already read it. The empty string is a day not yet typed.
 */
export interface LotDraft {
  date: string;
  side: 'buy' | 'sell';
  quantity: string;
  unitPrice: string;
  fee: string;
}

export const EMPTY_LOT: LotDraft = { date: '', side: 'buy', quantity: '', unitPrice: '', fee: '' };

/** The stored lot as a draft: the raw Decimals, and the stored day. */
export function lotDraft(lot: {
  date: string;
  side: 'buy' | 'sell';
  quantity: string;
  unitPrice: string;
  fee: string | null;
}): LotDraft {
  return {
    date: lot.date,
    side: lot.side,
    quantity: lot.quantity,
    unitPrice: lot.unitPrice,
    fee: lot.fee ?? '',
  };
}

/** Which field a draft was refused on, as the key of the sentence that says so. */
export type LotProblem = 'badDate' | 'badQuantity' | 'badUnitPrice' | 'badFee';

/** The body the two lot routes take, once the draft has been found acceptable. */
type LotBody = Record<string, string | null>;

const norm = (s: string) => decimalInput(s, activeLocale()) ?? '';
// The shapes the API accepts, checked here so a typo answers next to the field rather than
// as a 400 whose wording is about a schema. Eight decimals, not eighteen: that is what the
// lot columns keep, and the API refuses the rest.
const LOT = /^\d{1,30}(\.\d{1,8})?$/;
const AMOUNT = /^\d+(\.\d{1,2})?$/;

/**
 * A typed draft, as the body of a write or as the field it is wrong on. The problem comes
 * back as a key rather than a sentence, so two callers cannot word one refusal differently.
 */
export function lotBody(draft: LotDraft): { body: LotBody } | { problem: LotProblem } {
  const iso = draft.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { problem: 'badDate' };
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
 * The five boxes of a lot, wherever they are being filled in. `idPrefix` because two of
 * these can be on screen in one document, and a duplicated id would point every label at
 * whichever box rendered first.
 */
export function LotFields({
  draft,
  onChange,
  idPrefix,
  problem,
}: {
  draft: LotDraft;
  onChange: (next: LotDraft) => void;
  idPrefix: string;
  /** What the last save refused, said under the box it is about. */
  problem?: LotProblem;
}) {
  const { t } = useTranslation('wealth');
  const refusal = (on: LotProblem) => (problem === on ? t(`positions.lotEdit.${on}`) : undefined);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <DateField
        id={`${idPrefix}-date`}
        label={t('positions.lotDate')}
        value={draft.date}
        onChange={(iso) => onChange({ ...draft, date: iso })}
        error={refusal('badDate')}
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
        error={refusal('badQuantity')}
      />
      <TextField
        id={`${idPrefix}-unit-price`}
        label={t('positions.lotUnitPrice')}
        inputMode="decimal"
        value={draft.unitPrice}
        onChange={(e) => onChange({ ...draft, unitPrice: e.target.value })}
        error={refusal('badUnitPrice')}
      />
      <TextField
        id={`${idPrefix}-fee`}
        label={t('positions.lotEdit.fee')}
        inputMode="decimal"
        placeholder={t('positions.lotEdit.feeOptional')}
        value={draft.fee}
        onChange={(e) => onChange({ ...draft, fee: e.target.value })}
        error={refusal('badFee')}
      />
    </div>
  );
}

/**
 * Correcting one order where the reader met it, rather than sending them to find it.
 *
 * The Mouvements tab of a compte lists orders beside cash flows, and a cash flow has been
 * correctable there from the start. A reader who has spotted a price typed with one zero too
 * many, in the month it happened in, is correcting that one order, and walking them
 * somewhere else to do it is the walk this dialog removes. Recording an order is the button
 * above the same list: see `accounts/AddLotDialog`.
 *
 * A dialog and not an inline form, because a table row is not a place to put five boxes: at
 * 390px they would push the row's own figures out of the way, and the correction has to be
 * possible on a phone as much as it is at 1280.
 *
 * Deleting is offered beside saving, behind a confirmation in the same dialog. The line
 * itself is not deletable from here. A line is more than its orders: it carries a TER, an
 * entry date, a declaration of worthlessness, and offering to delete it from a row that
 * names one of its orders would let a reader lose all of that while meaning to lose one.
 * That gesture lives on the row of the line itself, behind the pencil `AssetsTable` draws
 * there: see `accounts/LineRepairDialog`.
 */
export function LotDialog({
  holdingId,
  lotId,
  name,
  amount,
  draft: initial,
  onClose,
}: {
  holdingId: string;
  lotId: string;
  /** The security, named, so the reader corrects an order and not a form. */
  name: string;
  /** Gross and as stored, for the confirmation: a line carries several orders of one name. */
  amount: string;
  draft: LotDraft;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const titleId = useId();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<LotProblem | null>(null);
  const [form, refused] = useRefusalFocus();
  const [confirming, setConfirming] = useState(false);

  const fail = (e: unknown) => {
    setError(e instanceof ApiError ? e.message : t('common:actionError'));
    refused();
  };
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
    if ('problem' in checked) {
      setProblem(checked.problem);
      return refused();
    }
    setProblem(null);
    save.mutate(checked.body);
  };

  const pending = save.isPending || remove.isPending;

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <DialogShell onClose={onClose}>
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

        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending && !confirming) submit();
          }}
        >
          <div className="mt-4">
            <LotFields
              draft={draft}
              onChange={setDraft}
              idPrefix="lot-dialog"
              problem={problem ?? undefined}
            />
          </div>

          {/* What else the correction decides, said because nothing on this screen shows it:
            the reader is looking at one month of movements, not at the three figures of the
            line this order belongs to. */}
          <p className="mt-3 text-xs text-ink-faint">
            <InfoDot text={t('accounts.movements.lotDialogHint')} />
          </p>

          {error && <Refusal className="mt-3">{error}</Refusal>}

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            {confirming ? (
              <>
                <span className="mr-auto text-sm text-ink-soft">
                  {t('accounts.movements.deleteLotConfirm', {
                    date: formatDate(initial.date),
                    amount: formatEur(amount),
                  })}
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
                <Button type="submit" busy={save.isPending} disabled={remove.isPending}>
                  {t('save')}
                </Button>
              </>
            )}
          </div>
        </form>
      </div>
    </DialogShell>
  );
}
