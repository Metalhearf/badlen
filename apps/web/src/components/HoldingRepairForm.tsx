import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { proportionalAmount } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { invalidateValuation } from '../lib/invalidate';
import { parseDateInput, renderDateInput } from '../lib/date';
import { formatDate } from '../lib/preferences';
import { Button, DateField, Refusal, Saved, TextField } from './ui';
import { useRefusalFocus } from '../lib/useRefusalFocus';
import { InfoDot } from './HoverCard';
import type { EditableHolding } from '../lib/positions';
import { decimalInput, seedDecimal } from '../lib/decimal';
import { activeLocale } from '../lib/format';

/** A figure the lots answer, shown in place of its field with where it comes from. */
function DerivedValue({
  label,
  value,
  why,
  kept,
}: {
  label: string;
  value: string;
  why: string;
  kept: string | null;
}) {
  return (
    <div>
      <span className="mb-1.5 flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
        <span className="min-w-0">{label}</span>
        <InfoDot text={kept ? `${why}\n\n${kept}` : why} title={label} />
      </span>
      <p className="tnum rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3.5 py-2.5 text-sm">
        {value}
      </p>
    </div>
  );
}

/** What repairing one line needs to know, wherever the form is being framed. */
export interface HoldingRepairProps {
  accountId: string;
  holdingId: string;
  editable: EditableHolding;
  /** Dated lots decide quantity and cost; the API refuses a write to either. */
  fromLots: boolean;
  /** Lots decide the fees only once one of them states a fee. */
  feesFromLots: boolean;
  /** The quantity, the amount and the fees the lots answer, ready to display. */
  heldQuantity: string;
  heldCostBasis: string;
  /** Null when the orders state a fee only in part, where no total can be established. */
  heldFees: string | null;
  /** Called once the line is gone, so the screen showing it can stop showing it. */
  onDone: () => void;
}

/**
 * Repair a held line, or delete it; `LinePanel` frames and names it. Values travel as typed
 * strings into their Decimal columns, never through a float.
 */
export function HoldingRepairForm({
  accountId,
  holdingId,
  editable,
  fromLots,
  feesFromLots,
  heldQuantity,
  heldCostBasis,
  heldFees,
  onDone,
}: HoldingRepairProps) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const seed = (v: string | null) => seedDecimal(v, activeLocale());
  const [quantity, setQuantity] = useState(seed(editable.quantity));
  const [costBasis, setCostBasis] = useState(seed(editable.costBasis));
  // Once typed by hand, the amount is never rescaled: a right amount beside a wrong quantity is real.
  const [amountOverwritten, setAmountOverwritten] = useState(false);
  const [amountScaled, setAmountScaled] = useState(false);
  const [feesTotal, setFeesTotal] = useState(seed(editable.feesTotal));
  const [ter, setTer] = useState(seed(editable.ter));
  const [worthless, setWorthless] = useState(editable.worthlessAt !== null);
  // The raw text: `DateField` answers '' for both a blank and an unfinished date.
  const [entryText, setEntryText] = useState(renderDateInput(editable.entryDate));
  const [error, setError] = useState<string | null>(null);
  /** A box the last save refused, and why, said under that box. */
  const [refusal, setRefusal] = useState<{ field: string; sentence: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [form, refused] = useRefusalFocus();
  const fail = (e: unknown) => {
    setError(e instanceof ApiError ? e.message : t('common:actionError'));
    refused();
  };
  const refuse = (field: string, key: string) => {
    setRefusal({ field, sentence: t(`positions.repair.${key}`) });
    refused();
  };
  const refusalOn = (field: string) => (refusal?.field === field ? refusal.sentence : undefined);

  // The line's own query too, since this form opens over its panel.
  const invalidate = () => invalidateValuation(qc, holdingId);

  const save = useMutation({
    mutationFn: (body: Record<string, string | boolean | null>) =>
      api.patch(`/accounts/${accountId}/holdings/${holdingId}`, body),
    onSuccess: () => {
      setSaved(true);
      invalidate();
    },
    onError: fail,
  });

  const remove = useMutation({
    mutationFn: () => api.del(`/accounts/${accountId}/holdings/${holdingId}`),
    onSuccess: () => {
      invalidate();
      onDone();
    },
    onError: fail,
  });

  const norm = (s: string) => decimalInput(s, activeLocale()) ?? '';
  // The API's shapes, so a typo is answered beside the field.
  const QUANTITY = /^\d+(\.\d{1,18})?$/;
  const AMOUNT = /^\d+(\.\d{1,2})?$/;
  const PERCENT = /^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/;

  /**
   * A corrected quantity offers the amount it implies, in the visible box: scaling the
   * quantity alone moves the cost per unit by the whole ratio. Always from the stored pair,
   * so typing digit by digit cannot compound a rounding.
   */
  const onQuantityTyped = (typed: string) => {
    setQuantity(typed);
    if (amountOverwritten || editable.costBasis === null) return;
    const q = norm(typed);
    if (!QUANTITY.test(q)) return;
    if (q === norm(editable.quantity)) {
      setCostBasis(seed(editable.costBasis));
      return setAmountScaled(false);
    }
    const next = proportionalAmount(editable.costBasis, norm(editable.quantity), q);
    if (next === null) return;
    setCostBasis(seed(next));
    setAmountScaled(true);
  };

  const onCostBasisTyped = (typed: string) => {
    setCostBasis(typed);
    setAmountOverwritten(true);
    setAmountScaled(false);
  };

  const submit = () => {
    setError(null);
    setRefusal(null);
    setSaved(false);
    const q = norm(quantity);
    const cb = norm(costBasis);
    const ft = norm(feesTotal);
    const tr = norm(ter);
    // Zero caught as a shape, not through Number(); skipped where the lots decide the quantity.
    if (!fromLots && (!QUANTITY.test(q) || /^0+(\.0+)?$/.test(q))) {
      return refuse('quantity', 'badQuantity');
    }
    if (!fromLots && cb !== '' && !AMOUNT.test(cb)) return refuse('costBasis', 'badAmount');
    if (!feesFromLots && ft !== '' && !AMOUNT.test(ft)) return refuse('fees', 'badAmount');
    if (tr !== '' && !PERCENT.test(tr)) return refuse('ter', 'badTer');
    const entry = entryText.trim();
    const entryIso = entry === '' ? null : (parseDateInput(entry) ?? null);
    if (entry !== '' && entryIso === null) return refuse('entry', 'badEntryDate');
    save.mutate({
      // Omitted where the lots decide them: the API refuses either.
      ...(fromLots ? {} : { quantity: q, costBasis: cb === '' ? null : cb }),
      ...(feesFromLots ? {} : { feesTotal: ft === '' ? null : ft }),
      ter: tr === '' ? null : tr,
      // Always sent: an emptied box takes the statement back.
      entryDate: entryIso,
      // Always sent, or undeclaring a line would be impossible.
      worthless,
    });
  };

  return (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending) submit();
      }}
    >
      <p className="text-xs text-ink-faint">{t('positions.repair.hint')}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {fromLots ? (
          <>
            <DerivedValue
              label={t('positions.repair.quantity')}
              value={heldQuantity}
              why={t('positions.repair.quantityFromLots')}
              kept={t('positions.repair.quantityStatedKept', { quantity: editable.quantity })}
            />
            <DerivedValue
              label={t('positions.repair.costBasis')}
              value={heldCostBasis}
              why={t('positions.repair.costBasisFromLots')}
              kept={
                editable.costBasis === null
                  ? null
                  : t('positions.repair.costBasisStatedKept', { amount: editable.costBasis })
              }
            />
          </>
        ) : (
          <>
            <TextField
              id="repair-quantity"
              label={t('positions.repair.quantity')}
              inputMode="decimal"
              value={quantity}
              onChange={(e) => onQuantityTyped(e.target.value)}
              error={refusalOn('quantity')}
            />
            <div>
              <TextField
                id="repair-costbasis"
                label={t('positions.repair.costBasis')}
                inputMode="decimal"
                placeholder={t('positions.repair.emptyMeansUnknown')}
                value={costBasis}
                onChange={(e) => onCostBasisTyped(e.target.value)}
                error={refusalOn('costBasis')}
              />
              {amountScaled && (
                <p className="mt-1 text-xs text-ink-soft">
                  {t('positions.repair.costBasisScaled', { amount: editable.costBasis })}
                </p>
              )}
            </div>
          </>
        )}
        {feesFromLots ? (
          <DerivedValue
            label={t('positions.repair.feesTotal')}
            value={heldFees ?? '\u2014'}
            why={t(
              heldFees === null
                ? 'positions.repair.feesPartialLots'
                : 'positions.repair.feesFromLots',
            )}
            kept={
              editable.feesTotal === null
                ? null
                : t('positions.repair.feesStatedKept', { amount: editable.feesTotal })
            }
          />
        ) : (
          <TextField
            id="repair-fees"
            label={t('positions.repair.feesTotal')}
            inputMode="decimal"
            placeholder={t('positions.repair.emptyMeansUnknown')}
            value={feesTotal}
            onChange={(e) => setFeesTotal(e.target.value)}
            error={refusalOn('fees')}
          />
        )}
        <TextField
          id="repair-ter"
          label={t('positions.repair.ter')}
          inputMode="decimal"
          placeholder={t('positions.repair.emptyMeansUnknown')}
          value={ter}
          onChange={(e) => setTer(e.target.value)}
          error={refusalOn('ter')}
        />
        {/* Where the line's rebuilt curve may begin; empty, it begins at the line's creation. */}
        <DateField
          id="repair-entry-date"
          label={t('positions.repair.entryDate')}
          info={t('positions.repair.entryDateHint')}
          value={parseDateInput(entryText) ?? ''}
          onChange={(_iso, typed) => setEntryText(typed)}
          error={refusalOn('entry')}
        />
      </div>
      {/* The reader's declaration: a source's zero is refused, since sources answer zero for nothing. */}
      <label className="mt-4 flex items-start gap-2 text-sm text-ink-soft">
        <input
          type="checkbox"
          id="repair-worthless"
          checked={worthless}
          onChange={(e) => setWorthless(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[var(--brand)]"
        />
        <span>
          {t('positions.repair.worthless')}
          <span className="mt-0.5 block text-xs text-ink-faint">
            {t('positions.repair.worthlessHint')}
          </span>
          {editable.worthlessAt && (
            <span className="mt-0.5 block text-xs text-ink-faint">
              {t('positions.repair.worthlessSince', { date: formatDate(editable.worthlessAt) })}
            </span>
          )}
          {worthless && <InfoDot text={t('positions.repair.worthlessDated')} />}
        </span>
      </label>
      {error && <Refusal className="mt-3">{error}</Refusal>}
      {saved && !error && <Saved className="mt-3">{t('positions.repair.saved')}</Saved>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="submit" busy={save.isPending}>
          {t('save')}
        </Button>
        {!confirming ? (
          <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>
            {t('positions.repair.delete')}
          </Button>
        ) : (
          <>
            <span className="text-sm text-ink-soft">{t('positions.repair.deleteConfirm')}</span>
            <Button
              type="button"
              variant="outline"
              onClick={() => remove.mutate()}
              busy={remove.isPending}
            >
              {t('positions.repair.deleteYes')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
              {t('cancel')}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
