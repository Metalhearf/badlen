import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TRANSACTION_NOTE_MAX_LENGTH, TRANSACTION_TYPES } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { categoryOptions } from '../lib/categoryTree';
import { Button, Chip, DateField, DialogShell, Refusal, Select, Switch, TextField } from './ui';
import { useDialogFocus } from '../lib/useDialogFocus';
import { useRefusalFocus } from '../lib/useRefusalFocus';
import type { TxRow } from '../lib/movements';
import { decimalInput } from '../lib/decimal';
import { activeLocale } from '../lib/format';
import { formatDate } from '../lib/preferences';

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

/** What GET /transactions/rule-suggestion answers about one merchant. */
interface RuleSuggestion {
  pattern: string | null;
  otherUncategorized: number;
  existingRule: {
    id: string;
    pattern: string;
    categoryId: string;
    categoryName: string;
    parentName: string | null;
  } | null;
}

/** The typed amount as the API's decimal string, never through Number(); null if not an amount. */
function toDecimal(text: string, signed: boolean): string | null {
  const cleaned = decimalInput(text, activeLocale()) ?? '';
  const shape = signed ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/;
  return shape.test(cleaned) ? cleaned : null;
}

/** Enter or edit an operation; the fingerprint and provenance stay out of reach. */
export function TransactionDialog({
  tx,
  recent,
  accounts,
  categories,
  onClose,
  onSaved,
}: {
  /** The operation to edit, or null to enter a new one. */
  tx: TxRow | null;
  /** What the previous entry of this visit was filed under, or null. See below. */
  recent?: { accountId: string; date: string } | null;
  accounts: AccountChoice[];
  categories: CategoryChoice[];
  onClose: () => void;
  /** Called once saved; a new operation carries back what the next one opens on. */
  onSaved: (entered?: { accountId: string; date: string }) => void;
}) {
  const { t } = useTranslation('pages');
  const qc = useQueryClient();
  const editing = tx !== null;
  // Saved before its rule was refused: the next press edits it rather than post it again.
  const [savedId, setSavedId] = useState<string | null>(null);
  const openAccounts = accounts.filter((a) => !a.archived);

  // A new entry opens on the previous one's account and day; never its category, which
  // would file a run wrong silently.
  const rememberedAccount = openAccounts.find((a) => a.id === recent?.accountId)?.id;
  const [accountId, setAccountId] = useState(
    // Only a lone account goes without saying: the first of several is a guess.
    tx?.accountId ?? rememberedAccount ?? (openAccounts.length === 1 ? openAccounts[0]!.id : ''),
  );
  const [date, setDate] = useState(tx?.date ?? recent?.date ?? formatDate(new Date(), 'iso'));
  const [amount, setAmount] = useState(tx?.amount ?? '');
  const [label, setLabel] = useState(tx?.label ?? '');
  const [type, setType] = useState(tx?.type ?? '');
  const [fee, setFee] = useState(tx?.fee ?? '');
  const [tax, setTax] = useState(tx?.tax ?? '');
  const [categoryId, setCategoryId] = useState(tx?.categoryId ?? '');
  const [note, setNote] = useState(tx?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    account?: string;
    amount?: string;
    fee?: string;
    tax?: string;
  }>({});

  // The merchant offer appears only for an operation that had no category, and its pattern
  // is always editable: a bank label is a guess at a merchant.
  const hadNoCategory = tx === null || tx.categoryId === null;
  const [remember, setRemember] = useState(true);
  const [fileOthers, setFileOthers] = useState(false);
  /** The pattern as the reader typed it, or null while it is still the offered one. */
  const [patternDraft, setPatternDraft] = useState<string | null>(null);
  // Committed on blur, so the quoted count does not flicker through every prefix.
  const [askedPattern, setAskedPattern] = useState<string | null>(null);

  const trimmedLabel = label.trim();
  const offerable = hadNoCategory && categoryId !== '' && trimmedLabel !== '';
  const { data: suggestion } = useQuery({
    queryKey: qk.transactions('rule-suggestion', trimmedLabel, askedPattern, tx?.id ?? null),
    queryFn: () => {
      const params = new URLSearchParams({ label: trimmedLabel });
      if (askedPattern !== null) params.set('pattern', askedPattern);
      if (tx) params.set('excludeId', tx.id);
      return api.get<RuleSuggestion>(`/transactions/rule-suggestion?${params.toString()}`);
    },
    enabled: offerable,
    // Keep the old count while the new one loads, rather than the block vanishing.
    placeholderData: keepPreviousData,
  });

  const offeredPattern = patternDraft ?? suggestion?.pattern ?? '';
  const alreadyFiled = suggestion?.existingRule ?? null;
  /** A rule is created only for a merchant the reader has one for nowhere else. */
  const willCreateRule =
    offerable && remember && !alreadyFiled && offeredPattern.trim() !== '' && !!suggestion?.pattern;
  const otherMatches = suggestion?.otherUncategorized ?? 0;

  // The direction is read off the amount's sign, never held beside it; zero is neither.
  const signedAmount = toDecimal(amount, true);
  const direction =
    signedAmount === null || !/[1-9]/.test(signedAmount)
      ? ''
      : signedAmount.startsWith('-')
        ? 'out'
        : 'in';
  const faceAmount = (way: 'in' | 'out') => {
    const unsigned = amount.trim().replace(/^[+-]/, '');
    setAmount(way === 'out' ? `-${unsigned}` : unsigned);
  };

  const feeValue = fee.trim() === '' ? null : toDecimal(fee, false);
  const taxValue = tax.trim() === '' ? null : toDecimal(tax, false);

  const [form, refused] = useRefusalFocus();
  const save = useMutation({
    mutationFn: async () => {
      // Null clears a column; the form states every field.
      const body = {
        date,
        amount: signedAmount!,
        label: label.trim(),
        type: type === '' ? null : type,
        fee: feeValue,
        tax: taxValue,
        categoryId: categoryId === '' ? null : categoryId,
        note: note.trim() === '' ? null : note.trim(),
      };
      const id = tx?.id ?? savedId;
      if (id) await api.patch(`/transactions/${id}`, body);
      else setSavedId((await api.post<{ id: string }>('/transactions', { accountId, ...body })).id);

      if (!willCreateRule) return { ruleError: null };
      // The rule after the operation, so a failed save files nothing. Its own failure is
      // carried back, not thrown: the operation was saved.
      const pattern = offeredPattern.trim();
      try {
        await api.post('/categories/rules', { pattern, categoryId });
        // The Categories page's own rule path, which never touches a filed row.
        if (fileOthers && otherMatches > 0) {
          await api.post('/transactions/auto-categorize', { pattern });
        }
        return { ruleError: null };
      } catch (e) {
        return {
          ruleError: e instanceof ApiError ? e.message : t('common:actionError'),
        };
      }
    },
    onSuccess: ({ ruleError }) => {
      onSaved(editing ? undefined : { accountId, date });
      void qc.invalidateQueries({ queryKey: qk.categories() });
      // Stay open so the refusal is read; the operation is already saved.
      if (ruleError) {
        setError(t('transactions.merchantRule.ruleRefused', { reason: ruleError }));
        refused();
        return;
      }
      onClose();
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  function submit() {
    setError(null);
    const fields = {
      account:
        editing || accountId
          ? undefined
          : t('common:field.notChosen', { field: t('transactions.form.account') }),
      amount: signedAmount ? undefined : t('transactions.form.amountInvalid'),
      fee: feeValue === null && fee.trim() !== '' ? t('transactions.form.feeInvalid') : undefined,
      tax: taxValue === null && tax.trim() !== '' ? t('transactions.form.taxInvalid') : undefined,
    };
    setFieldErrors(fields);
    if (fields.account || fields.amount || fields.fee || fields.tax) refused();
    else save.mutate();
  }

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  const titleId = 'tx-dialog-title';

  return (
    <DialogShell onClose={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="mb-4 font-display text-lg tracking-tight">
          {editing ? t('transactions.form.editTitle') : t('transactions.form.createTitle')}
        </h2>
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (!save.isPending) submit();
          }}
        >
          <div className="flex flex-col gap-3">
            {editing || savedId ? (
              <p className="text-xs text-ink-faint">
                {t('transactions.form.onAccount', {
                  name: tx?.accountName ?? openAccounts.find((a) => a.id === accountId)?.name,
                })}
              </p>
            ) : (
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-ink-soft">{t('transactions.form.account')}</span>
                <Select
                  fullWidth
                  value={accountId}
                  onChange={setAccountId}
                  ariaLabel={t('transactions.form.account')}
                  placeholder={t('common:field.choose')}
                  error={fieldErrors.account}
                  options={openAccounts.map((a) => ({ value: a.id, label: a.name }))}
                />
              </label>
            )}
            <DateField
              id="tx-date"
              label={t('transactions.form.date')}
              value={date}
              onChange={setDate}
              required
            />
            <TextField
              id="tx-amount"
              label={t('transactions.form.amount')}
              inputMode="decimal"
              placeholder={t('transactions.form.amountPlaceholder')}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              error={fieldErrors.amount}
            />
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium tracking-wider text-ink-faint uppercase">
                {t('transactions.form.direction')}
              </span>
              <div
                role="group"
                aria-label={t('transactions.form.direction')}
                className="inline-flex gap-1 rounded-[var(--radius-sm)] border bg-surface p-0.5"
              >
                <Chip
                  type="button"
                  active={direction === 'in'}
                  aria-pressed={direction === 'in'}
                  onClick={() => faceAmount('in')}
                >
                  {t('transactions.form.directionIn')}
                </Chip>
                <Chip
                  type="button"
                  active={direction === 'out'}
                  aria-pressed={direction === 'out'}
                  onClick={() => faceAmount('out')}
                >
                  {t('transactions.form.directionOut')}
                </Chip>
              </div>
            </div>
            <TextField
              id="tx-label"
              label={t('transactions.form.label')}
              placeholder={t('transactions.form.labelPlaceholder')}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              required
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
                  ...TRANSACTION_TYPES.map((k) => ({
                    value: k,
                    label: t(`transactions.type.${k}`),
                  })),
                ]}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                id="tx-fee"
                label={t('transactions.form.fee')}
                inputMode="decimal"
                placeholder={t('transactions.form.feePlaceholder')}
                value={fee ?? ''}
                onChange={(e) => setFee(e.target.value)}
                error={fieldErrors.fee}
              />
              <TextField
                id="tx-tax"
                label={t('transactions.form.tax')}
                inputMode="decimal"
                placeholder={t('transactions.form.taxPlaceholder')}
                value={tax ?? ''}
                onChange={(e) => setTax(e.target.value)}
                error={fieldErrors.tax}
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
                  // Prefixed with the parent: `Eau` alone says nothing in an alphabetical list.
                  ...categoryOptions(categories),
                ]}
              />
            </label>
            {offerable && (suggestion?.pattern || alreadyFiled) && (
              <MerchantRuleOffer
                pattern={offeredPattern}
                onPatternChange={setPatternDraft}
                onPatternCommit={() => setAskedPattern(offeredPattern)}
                remember={remember}
                onRememberChange={setRemember}
                fileOthers={fileOthers}
                onFileOthersChange={setFileOthers}
                otherMatches={otherMatches}
                alreadyFiled={alreadyFiled}
              />
            )}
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
          {error && <Refusal className="mt-3">{error}</Refusal>}
          <div className="mt-5 flex justify-end gap-3">
            <Button variant="outline" onClick={onClose} disabled={save.isPending}>
              {t('transactions.form.cancel')}
            </Button>
            <Button type="submit" busy={save.isPending}>
              {save.isPending ? t('transactions.form.saving') : t('transactions.form.save')}
            </Button>
          </div>
        </form>
      </div>
    </DialogShell>
  );
}

/**
 * The offer to remember a merchant. Remembering starts on, since it writes one deletable
 * rule; filing the other matches starts off, since it writes rows the reader is not looking at.
 */
function MerchantRuleOffer({
  pattern,
  onPatternChange,
  onPatternCommit,
  remember,
  onRememberChange,
  fileOthers,
  onFileOthersChange,
  otherMatches,
  alreadyFiled,
}: {
  pattern: string;
  onPatternChange: (next: string) => void;
  /** Called when the field is left: what the count and the duplicate check read. */
  onPatternCommit: () => void;
  remember: boolean;
  onRememberChange: (next: boolean) => void;
  fileOthers: boolean;
  onFileOthersChange: (next: boolean) => void;
  otherMatches: number;
  alreadyFiled: RuleSuggestion['existingRule'];
}) {
  const { t } = useTranslation('pages');
  const headingId = 'tx-merchant-rule-heading';
  const patternId = 'tx-merchant-rule-pattern';

  // Already ruled: a second rule on one pattern could never apply.
  if (alreadyFiled) {
    const where = alreadyFiled.parentName
      ? `${alreadyFiled.parentName} / ${alreadyFiled.categoryName}`
      : alreadyFiled.categoryName;
    return (
      <p
        role="status"
        className="rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2.5 text-xs text-ink-soft"
      >
        {t('transactions.merchantRule.already', { pattern: alreadyFiled.pattern, where })}
      </p>
    );
  }

  return (
    <div className="rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3">
      <div className="flex items-start gap-3">
        <Switch
          checked={remember}
          onChange={onRememberChange}
          labelledBy={headingId}
          controls={patternId}
        />
        <div className="min-w-0">
          <p id={headingId} className="text-sm font-medium">
            {t('transactions.merchantRule.remember')}
          </p>
          <p className="mt-0.5 text-xs text-ink-faint">{t('transactions.merchantRule.help')}</p>
        </div>
      </div>
      {remember && (
        <div className="mt-3 flex flex-col gap-3">
          <TextField
            id={patternId}
            label={t('transactions.merchantRule.pattern')}
            value={pattern}
            onChange={(e) => onPatternChange(e.target.value)}
            onBlur={onPatternCommit}
          />
          {otherMatches > 0 ? (
            <div className="flex items-start gap-3">
              <Switch
                checked={fileOthers}
                onChange={onFileOthersChange}
                labelledBy="tx-merchant-rule-others"
              />
              <p id="tx-merchant-rule-others" className="text-xs text-ink-soft">
                {t('transactions.merchantRule.others', { count: otherMatches })}
              </p>
            </div>
          ) : (
            <p className="text-xs text-ink-faint">{t('transactions.merchantRule.othersNone')}</p>
          )}
        </div>
      )}
    </div>
  );
}
