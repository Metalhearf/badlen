import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { proportionalAmount } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { frToIso, isoToFr } from '../lib/date';
import { formatDate } from '../lib/prefs';
import { Button, TextField } from './ui';
import { IconClose } from './icons';
import { useDialogFocus } from '../lib/useDialogFocus';

/**
 * A figure the lots answer, where a field used to be: the value, why it is not typed here,
 * and what became of the one that was. The last sentence is the whole reason this reads as
 * information rather than as a loss.
 */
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
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </span>
      <p className="tnum rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3.5 py-2.5 text-sm">
        {value}
      </p>
      <p className="mt-1 text-xs text-ink-soft">{why}</p>
      {kept && <p className="mt-0.5 text-xs text-ink-faint">{kept}</p>}
    </div>
  );
}

/** The stored values of a held line, as the positions route hands them over. */
export interface EditableHolding {
  quantity: string;
  costBasis: string | null;
  feesTotal: string | null;
  ter: string | null;
  /** The day the line was declared worth nothing, null when it never was. */
  worthlessAt: string | null;
  /** The day the reader says the line entered the portfolio, null when unstated. */
  entryDate: string | null;
}

/** What repairing one line needs to know, wherever the form is being framed. */
export interface HoldingRepairProps {
  accountId: string;
  holdingId: string;
  editable: EditableHolding;
  /**
   * True when the line carries dated lots, which are then what it holds, what it cost and
   * what it has paid in brokerage. All three are shown and not offered in that state:
   * writing to any would land in a column nothing reads, and the API refuses all three
   * outright rather than store a figure no total would pick up.
   */
  fromLots: boolean;
  /** The quantity, the amount and the fees the lots answer, ready to display. */
  heldQuantity: string;
  heldCostBasis: string;
  heldFees: string;
  /** Called once the line is gone, so the screen showing it can stop showing it. */
  onDone: () => void;
}

/**
 * Repair a line already held, or delete it.
 *
 * The four things a reader types by hand when adding a line are the four things that
 * come back wrong: a quantity, what it cost, the fees paid on it, the fund's TER. Until
 * this form existed only the TER could be corrected, so a quantity typed with one zero
 * too many left the account as the only thing that could be deleted.
 *
 * The fields and nothing around them: no heading, no rule above, no name of the line it
 * is about. Two screens open it now -- the detail of a line on /positions, under the
 * curve and the thread of lots, and a dialog over the Assets tab of a compte -- and each
 * frames it in the shape of the place it sits in. The form that carried its own frame
 * arrived in the dialog with a rule across the middle of nothing.
 *
 * Every value travels as the string that was typed, punctuation normalised, and lands in
 * its Decimal column untouched. Nothing here goes through a float: eighteen decimals of
 * a crypto quantity do not survive one.
 */
export function HoldingRepairForm({
  accountId,
  holdingId,
  editable,
  fromLots,
  heldQuantity,
  heldCostBasis,
  heldFees,
  onDone,
}: HoldingRepairProps) {
  const { t } = useTranslation('wealth');
  const { t: tCommon } = useTranslation('common');
  const qc = useQueryClient();
  const [quantity, setQuantity] = useState(editable.quantity);
  const [costBasis, setCostBasis] = useState(editable.costBasis ?? '');
  // True as soon as the reader has typed in the amount box themselves. From then on a
  // corrected quantity never touches it again: the inverse mistake exists, a right
  // amount beside a wrong quantity, and there the figure they entered has to survive.
  const [amountOverwritten, setAmountOverwritten] = useState(false);
  // True while the amount in the box was computed from a corrected quantity, which is
  // the only state where the form has to say where that figure comes from.
  const [amountScaled, setAmountScaled] = useState(false);
  const [feesTotal, setFeesTotal] = useState(editable.feesTotal ?? '');
  const [ter, setTer] = useState(editable.ter ?? '');
  const [worthless, setWorthless] = useState(editable.worthlessAt !== null);
  // The raw text and not the ISO day `DateField` hands back: an empty box means the
  // reader takes the statement back, a half-typed date means they are still typing,
  // and `DateField` answers the empty string for both. Telling them apart is the
  // difference between an error next to the field and silently dropping a date.
  const [entryText, setEntryText] = useState(isoToFr(editable.entryDate));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);

  /**
   * Everything a repaired line moves. The last two are the tabs standing beside the one
   * this form now opens over: what a line holds and what it cost decide the performance
   * and the cost of the compte it sits in, and a reader who corrects a quantity here is
   * one click from reading both. From another page they were stale answers nobody had on
   * screen; from the compte's own tabs they would be stale answers on the next tab along.
   */
  const invalidate = () => {
    for (const key of [
      ['positions'],
      ['accounts'],
      ['dashboard'],
      ['fees'],
      ['accountPerformance'],
      ['scopeAnalysis'],
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };

  const save = useMutation({
    mutationFn: (body: Record<string, string | boolean | null>) =>
      api.patch(`/accounts/${accountId}/holdings/${holdingId}`, body),
    onSuccess: () => {
      setSaved(true);
      invalidate();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const remove = useMutation({
    mutationFn: () => api.del(`/accounts/${accountId}/holdings/${holdingId}`),
    onSuccess: () => {
      invalidate();
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  // A comma is what a French keyboard produces, and the API only speaks dots.
  const norm = (s: string) => s.trim().replace(',', '.');
  // The shapes the API accepts, checked here so a typo answers next to the field
  // rather than as a 400 whose wording is about a schema.
  const QUANTITY = /^\d+(\.\d{1,18})?$/;
  const AMOUNT = /^\d+(\.\d{1,2})?$/;
  const PERCENT = /^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/;

  /**
   * A corrected quantity, and the invested amount it implies.
   *
   * Correcting only the quantity moves the cost basis per unit by the whole ratio: a
   * quantity divided by ten multiplied what each unit apparently cost by ten, and the
   * latent gain at the top of the positions page read as a massive loss that never
   * happened, until the reader thought of coming back here for the amount.
   *
   * So the amount is offered, not applied: it lands in the box the reader can see and
   * overwrite, with the sentence below explaining it. Adjusting it silently was the
   * rejected option, because a right amount beside a wrong quantity is a real case and
   * rewriting the reader's figure there would destroy something correct.
   *
   * The ratio is always taken from the stored pair, never from the box's last value, so
   * typing a quantity digit by digit cannot compound a rounding; and a quantity typed
   * back to the one on file puts the stored amount back, sentence gone, because undoing
   * a keystroke has to leave nothing behind.
   */
  const onQuantityTyped = (typed: string) => {
    setQuantity(typed);
    if (amountOverwritten || editable.costBasis === null) return;
    const q = norm(typed);
    // Only a quantity the API would accept deserves a ratio. A half-typed one leaves
    // the amount exactly where it is rather than flickering on every keystroke.
    if (!QUANTITY.test(q)) return;
    if (q === norm(editable.quantity)) {
      setCostBasis(editable.costBasis);
      return setAmountScaled(false);
    }
    const next = proportionalAmount(editable.costBasis, norm(editable.quantity), q);
    if (next === null) return;
    setCostBasis(next);
    setAmountScaled(true);
  };

  const onCostBasisTyped = (typed: string) => {
    setCostBasis(typed);
    setAmountOverwritten(true);
    setAmountScaled(false);
  };

  const submit = () => {
    setError(null);
    setSaved(false);
    const q = norm(quantity);
    const cb = norm(costBasis);
    const ft = norm(feesTotal);
    const tr = norm(ter);
    // Zero is caught here as a shape, not through Number(): the API refuses it too, and
    // its message says the same thing, that a line of nothing is a line to delete.
    // Not checked at all on a line whose lots decide its quantity: the field is not
    // offered there and the value below is not sent, so the box the reader last saw is
    // not a reason to refuse a correction to the TER.
    if (!fromLots && (!QUANTITY.test(q) || /^0+(\.0+)?$/.test(q))) {
      return setError(t('positions.repair.badQuantity'));
    }
    if (!fromLots && cb !== '' && !AMOUNT.test(cb)) {
      return setError(t('positions.repair.badAmount'));
    }
    if (!fromLots && ft !== '' && !AMOUNT.test(ft)) {
      return setError(t('positions.repair.badAmount'));
    }
    if (tr !== '' && !PERCENT.test(tr)) return setError(t('positions.repair.badTer'));
    const entry = entryText.trim();
    const entryIso = entry === '' ? null : (frToIso(entry) ?? null);
    if (entry !== '' && entryIso === null) return setError(t('positions.repair.badEntryDate'));
    save.mutate({
      // Omitted, not sent empty, on a line whose lots decide them: the API answers 400 to
      // any of the three there, and it is right to — the reader has to see where those
      // figures come from rather than watch a correction do nothing. Sending the fees
      // would now be an error the reader reads, where it used to be a value stored where
      // no total picks it up.
      ...(fromLots
        ? {}
        : { quantity: q, costBasis: cb === '' ? null : cb, feesTotal: ft === '' ? null : ft }),
      ter: tr === '' ? null : tr,
      // Sent in both states, like `worthless` below: an emptied box is how the reader
      // takes the statement back, and an omitted key would leave the old date in place.
      entryDate: entryIso,
      // Sent on every save, in both states: this is the one field whose value the
      // reader can only express by leaving a box unticked, so omitting it when it is
      // false would make undeclaring a line impossible.
      worthless,
    });
  };

  return (
    <div>
      <p className="text-xs text-ink-faint">{t('positions.repair.hint')}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {/* The fields of this form that can stop being fields. As soon as the line carries a
            dated lot, the lots are what it holds, what it cost and what it paid in fees, so
            each is shown with where it comes from and what became of the figure that was
            typed, and the boxes are gone: an editable box over a value nothing would read is
            the trap this replaces. The fees joined them last, when the fee stated on each lot
            became the line's answer and the route stopped taking the typed amount; the TER,
            the entry date and the worthless declaration
            below come from no purchase history and stay fields whatever the lots say. */}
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
              // A line whose amount was never typed has nothing to hand back, and saying
              // "your figure is kept" about an empty box would be a promise about nothing.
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
            />
            <div>
              <TextField
                id="repair-costbasis"
                label={t('positions.repair.costBasis')}
                inputMode="decimal"
                placeholder={t('positions.repair.emptyMeansUnknown')}
                value={costBasis}
                onChange={(e) => onCostBasisTyped(e.target.value)}
              />
              {/* Not a warning: the sentence explains a figure already in the box above,
                  and names the one it was computed from, which is the figure the reader
                  loses sight of the moment the box is filled in for them. Whoever wanted
                  exactly this can save without reading it; whoever did not can see what
                  to type over. */}
              {amountScaled && (
                <p className="mt-1 text-xs text-ink-soft">
                  {t('positions.repair.costBasisScaled', { amount: editable.costBasis })}
                </p>
              )}
            </div>
          </>
        )}
        {fromLots ? (
          <DerivedValue
            label={t('positions.repair.feesTotal')}
            value={heldFees}
            why={t('positions.repair.feesFromLots')}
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
          />
        )}
        <TextField
          id="repair-ter"
          label={t('positions.repair.ter')}
          inputMode="decimal"
          placeholder={t('positions.repair.emptyMeansUnknown')}
          value={ter}
          onChange={(e) => setTer(e.target.value)}
        />
        {/* Optional, and the only field here that changes the past rather than the
            present: it is where the rebuilt curve of this line is allowed to begin.
            Left empty, the curve begins the day the line was created. */}
        <TextField
          id="repair-entry-date"
          label={t('positions.repair.entryDate')}
          inputMode="numeric"
          placeholder={tCommon('date.pattern')}
          value={entryText}
          onChange={(e) => setEntryText(e.target.value)}
        />
      </div>
      <p className="mt-2 text-xs text-ink-faint">{t('positions.repair.entryDateHint')}</p>
      {/* A state, not a value: it is the reader saying what no source can say, since
          all three answer zero when they have nothing and a zero from a source is
          refused for that very reason. */}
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
          {/* Where that date comes from, said only while the box is ticked, which is
              when the question arises. It also names what happens to a declaration
              made before the rule existed: the stored day is left exactly as it was
              rather than silently recomputed, and the reader is told how to recompute
              it themselves. */}
          {worthless && (
            <span className="mt-0.5 block text-xs text-ink-faint">
              {t('positions.repair.worthlessDated')}
            </span>
          )}
        </span>
      </label>
      {error && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {error}
        </p>
      )}
      {saved && !error && (
        <p role="status" className="mt-3 text-sm text-positive">
          {t('positions.repair.saved')}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="button" onClick={submit} disabled={save.isPending}>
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
              disabled={remove.isPending}
            >
              {t('positions.repair.deleteYes')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
              {t('cancel')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The same repair, over the screen a reader met the line on rather than on another one.
 *
 * The Assets tab of a compte lists what it holds, and correcting one of those lines used
 * to be a link out to /positions: the form was already reusable, but one of its sentences
 * sent the reader to "the table above", and on a tab with no lot table that named nothing.
 * That sentence now names the thread of lots and the tab an order can also be corrected
 * from, so the form travels; this is the frame it travels in.
 *
 * A dialog and not a form unfolded inside the row, for the reason the lot dialog beside it
 * is one: five boxes, a checkbox and a deletion do not belong inside a list item, and at
 * 390px they would push the line's own figures out of the way. It scrolls inside itself,
 * because those fields plus what each of them explains are taller than a phone.
 */
export function HoldingDialog({
  name,
  onClose,
  ...form
}: HoldingRepairProps & {
  /** The security, as the reader knows it: what the dialog is about. */
  name: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const titleId = useId();

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg tracking-tight">
              {t('positions.repair.title')}
            </h2>
            {/* The security, named, so the reader corrects a line and not a form. */}
            <p className="mt-1 break-words text-sm text-ink-soft">{name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancel')}
            className="-mr-1 inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-1 text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <IconClose width={18} height={18} />
          </button>
        </div>
        <HoldingRepairForm {...form} />
      </div>
    </div>
  );
}
