import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TRANSACTION_NOTE_MAX_LENGTH, TRANSACTION_TYPES } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { categoryOptions } from '../lib/categoryTree';
import { Button, DateField, Select, TextField } from './ui';

/** One operation as GET /transactions returns it, and as the form below reads it. */
export interface TxRow {
  id: string;
  date: string;
  amount: string;
  label: string;
  type: string | null;
  accountId: string;
  accountName: string;
  categoryId: string | null;
  fee?: string | null;
  tax?: string | null;
  /** The reader's own annotation on the row, or null when they wrote none. */
  note?: string | null;
}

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
 * An amount as typed, turned into the decimal string the API takes. A comma is what a
 * French keyboard produces and the only thing normalised here; everything else has to be
 * digits, because nothing on this path is allowed to go through Number(). Returns null
 * when the text is not an amount, which is what puts the error under the field.
 */
function toDecimal(text: string, signed: boolean): string | null {
  const cleaned = text.trim().replace(',', '.');
  const shape = signed ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/;
  return shape.test(cleaned) ? cleaned : null;
}

/**
 * Enter an operation, or edit one that already exists. Same form both ways: the maintainer
 * chose the full field set over a reduced one for imported rows, so an imported line is
 * as editable as a hand-entered one.
 *
 * Two fields are not here and cannot be reached from here: the fingerprint, frozen at
 * birth so a re-import still recognises an edited row, and the provenance, which keeps
 * saying where the row came from. Both rules live in the API's TransactionsService.
 */
export function TransactionDialog({
  tx,
  accounts,
  categories,
  onClose,
  onSaved,
}: {
  /** The operation to edit, or null to enter a new one. */
  tx: TxRow | null;
  accounts: AccountChoice[];
  categories: CategoryChoice[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('pages');
  const editing = tx !== null;
  const openAccounts = accounts.filter((a) => !a.archived);

  const [accountId, setAccountId] = useState(tx?.accountId ?? openAccounts[0]?.id ?? '');
  const [date, setDate] = useState(tx?.date ?? new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState(tx?.amount ?? '');
  const [label, setLabel] = useState(tx?.label ?? '');
  const [type, setType] = useState(tx?.type ?? '');
  const [fee, setFee] = useState(tx?.fee ?? '');
  const [tax, setTax] = useState(tx?.tax ?? '');
  const [categoryId, setCategoryId] = useState(tx?.categoryId ?? '');
  const [note, setNote] = useState(tx?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const signedAmount = toDecimal(amount, true);
      if (!signedAmount) throw new ApiError(400, t('transactions.form.amountInvalid'));
      const feeValue = fee.trim() === '' ? null : toDecimal(fee, false);
      const taxValue = tax.trim() === '' ? null : toDecimal(tax, false);
      if (feeValue === null && fee.trim() !== '')
        throw new ApiError(400, t('transactions.form.feeInvalid'));
      if (taxValue === null && tax.trim() !== '')
        throw new ApiError(400, t('transactions.form.taxInvalid'));

      // Null clears a column, an absent key would leave it alone: the form shows every
      // field, so it always states all of them.
      const body = {
        date,
        amount: signedAmount,
        label: label.trim(),
        type: type === '' ? null : type,
        fee: feeValue,
        tax: taxValue,
        categoryId: categoryId === '' ? null : categoryId,
        note: note.trim() === '' ? null : note.trim(),
      };
      if (editing) await api.patch(`/transactions/${tx.id}`, body);
      else await api.post('/transactions', { accountId, ...body });
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('transactions.form.error')),
  });

  const titleId = 'tx-dialog-title';
  const complete = date !== '' && amount.trim() !== '' && label.trim() !== '' && accountId !== '';

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="mb-4 font-display text-lg tracking-tight">
          {editing ? t('transactions.form.editTitle') : t('transactions.form.createTitle')}
        </h2>
        <div className="flex flex-col gap-3">
          {editing ? (
            // The account is what the row hangs off; moving an operation between accounts
            // is a different gesture and is not offered here.
            <p className="text-xs text-ink-faint">
              {t('transactions.form.onAccount', { name: tx.accountName })}
            </p>
          ) : (
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-ink-soft">{t('transactions.form.account')}</span>
              <Select
                fullWidth
                value={accountId}
                onChange={setAccountId}
                ariaLabel={t('transactions.form.account')}
                options={openAccounts.map((a) => ({ value: a.id, label: a.name }))}
              />
            </label>
          )}
          <DateField
            id="tx-date"
            label={t('transactions.form.date')}
            value={date}
            onChange={setDate}
          />
          <TextField
            id="tx-amount"
            label={t('transactions.form.amount')}
            inputMode="decimal"
            placeholder={t('transactions.form.amountPlaceholder')}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <TextField
            id="tx-label"
            label={t('transactions.form.label')}
            placeholder={t('transactions.form.labelPlaceholder')}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-ink-soft">{t('transactions.form.type')}</span>
            <Select
              fullWidth
              value={type}
              onChange={setType}
              ariaLabel={t('transactions.form.type')}
              options={[
                { value: '', label: t('transactions.form.typeNone') },
                ...TRANSACTION_TYPES.map((k) => ({ value: k, label: t(`transactions.type.${k}`) })),
              ]}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id="tx-fee"
              label={t('transactions.form.fee')}
              inputMode="decimal"
              placeholder="0.00"
              value={fee ?? ''}
              onChange={(e) => setFee(e.target.value)}
            />
            <TextField
              id="tx-tax"
              label={t('transactions.form.tax')}
              inputMode="decimal"
              placeholder="0.00"
              value={tax ?? ''}
              onChange={(e) => setTax(e.target.value)}
            />
          </div>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-ink-soft">{t('transactions.form.category')}</span>
            <Select
              fullWidth
              value={categoryId}
              onChange={setCategoryId}
              ariaLabel={t('transactions.form.category')}
              options={[
                { value: '', label: t('transactions.uncategorized') },
                // Named after its parent: `Assurance` and `Eau` say nothing on
                // their own, and the list is alphabetical, so a child sorted far
                // from its family is otherwise offered with no family at all.
                ...categoryOptions(categories),
              ]}
            />
          </label>
          {/* The row's one free-text field, and the only one nothing but a person can
            fill. Here as well as in the list because this form states every column of the
            row, and a form that showed all of them but this one would read as though the
            note were not one. */}
          <label className="flex flex-col gap-1.5 text-sm" htmlFor="tx-note">
            <span className="text-ink-soft">{t('transactions.form.note')}</span>
            <textarea
              id="tx-note"
              rows={2}
              maxLength={TRANSACTION_NOTE_MAX_LENGTH}
              placeholder={t('transactions.notePlaceholder')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="rounded-[var(--radius-sm)] border border-line bg-surface px-3 py-2 text-sm text-ink"
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-negative">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            {t('transactions.form.cancel')}
          </Button>
          <Button onClick={() => save.mutate()} disabled={!complete || save.isPending}>
            {save.isPending ? t('transactions.form.saving') : t('transactions.form.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
