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

/**
 * An amount as typed, turned into the decimal string the API takes, read by
 * `decimalInput`; everything else has to be digits, because nothing on this path is
 * allowed to go through Number(). Null when the text is not an amount.
 */
function toDecimal(text: string, signed: boolean): string | null {
  const cleaned = decimalInput(text, activeLocale()) ?? '';
  const shape = signed ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/;
  return shape.test(cleaned) ? cleaned : null;
}

/**
 * Enter an operation, or edit one that already exists. The full field set both ways, so an
 * imported line is as editable as a hand-entered one.
 *
 * Two fields cannot be reached from here: the fingerprint, frozen at birth so a re-import
 * still recognises an edited row, and the provenance. Both rules live in the API.
 */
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
  const openAccounts = accounts.filter((a) => !a.archived);

  /* ---- What the previous entry leaves behind -------------------------------
   *
   * Seven Saturday receipts used to be seven times the same account and the same day,
   * because the form closes on every save and opens again on today and the first
   * account. They are the two fields a run of entries repeats and the app cannot guess,
   * so a new entry opens on the one before it.
   *
   * Not the category, which is the third repeat and the dangerous one: carried silently
   * it files ten rows wrong, and `MerchantRuleOffer` below already fills that field from
   * what the reader filed under this merchant, which is knowledge rather than inertia.
   *
   * `recent` dies with the page that holds it (`OperationsOverview`), which is where
   * remembering stops being a kindness: next month's reader gets today, not last
   * month's day.
   */
  const rememberedAccount = openAccounts.find((a) => a.id === recent?.accountId)?.id;
  const [accountId, setAccountId] = useState(
    // Only a lone account goes without saying: the first of several is a guess.
    tx?.accountId ?? rememberedAccount ?? (openAccounts.length === 1 ? openAccounts[0]!.id : ''),
  );
  const [date, setDate] = useState(
    tx?.date ?? recent?.date ?? new Date().toISOString().slice(0, 10),
  );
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

  /* ---- Remembering the merchant --------------------------------------------
   *
   * Filing an operation by hand teaches the app something, and no keyword ruleset reaches
   * the long tail of merchants that appear exactly once. What reaches it is that a
   * merchant filed once stays filed.
   *
   * Two rules, neither negotiable:
   *
   *  - Only ever shown for an operation that had NO category. A row already filed was
   *    filed by the reader or by a rule, and offering to re-file it is how a
   *    categorization feature loses its reader's trust.
   *  - The pattern is always visible and always editable before it is saved. A bank label
   *    is not a merchant name, the extraction is a guess, and two different things
   *    sometimes arrive under one label.
   */
  const hadNoCategory = tx === null || tx.categoryId === null;
  const [remember, setRemember] = useState(true);
  const [fileOthers, setFileOthers] = useState(false);
  /** The pattern as the reader typed it, or null while it is still the offered one. */
  const [patternDraft, setPatternDraft] = useState<string | null>(null);
  /**
   * The pattern the count and the duplicate check were asked about, committed when the
   * field is left rather than on every keystroke: the figure the offer quotes should not
   * flicker through the counts of every prefix of what is being typed.
   */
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
    // Editing the pattern changes the key, and without this the answer for the previous
    // one is dropped: `data` goes back to undefined, the whole block disappears from
    // under the reader's cursor and reappears when the new count lands. The stale count
    // for a fraction of a second is the better of the two.
    placeholderData: keepPreviousData,
  });

  const offeredPattern = patternDraft ?? suggestion?.pattern ?? '';
  const alreadyFiled = suggestion?.existingRule ?? null;
  /** A rule is created only for a merchant the reader has one for nowhere else. */
  const willCreateRule =
    offerable && remember && !alreadyFiled && offeredPattern.trim() !== '' && !!suggestion?.pattern;
  const otherMatches = suggestion?.otherUncategorized ?? 0;

  /* ---- Which way the money goes ---------------------------------------------
   *
   * The sign of the amount, said out loud. An amount typed with no sign is a receipt,
   * which is right for a salary and wrong for the twenty groceries of a month, and
   * nothing on this form used to say so: the whole statement was a placeholder in the
   * box, gone as soon as a digit was typed.
   *
   * Read off the amount rather than held beside it. One question has one answer, and a
   * second piece of state for the direction would be a second answer to disagree with the
   * first; the two buttons state the sign and set it. They are the two the filter bar
   * directly above the list already has, because a form and the filter it feeds should
   * ask the same question the same way.
   *
   * Zero is neither way, and so is an amount that is not an amount yet: neither button is
   * on, and the form says nothing it does not know.
   */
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
      // Null clears a column, an absent key would leave it alone: the form shows every
      // field, so it always states all of them.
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
      if (editing) await api.patch(`/transactions/${tx.id}`, body);
      else await api.post('/transactions', { accountId, ...body });

      if (!willCreateRule) return { ruleError: null };
      // The rule comes after the operation, never before: one created first would
      // outlive a save that failed and file a merchant the reader never filed.
      //
      // Its own failure does not undo the save, so it is carried back rather than
      // thrown. A refused rule and a refused operation are two different pieces of
      // news, and telling the reader their operation was not saved when it was is the
      // worse of the two mistakes.
      const pattern = offeredPattern.trim();
      try {
        await api.post('/categories/rules', { pattern, categoryId });
        // The other uncategorized matches, filed through the ordinary rule path: the
        // same endpoint the Categories page button calls, narrowed to this pattern. It
        // touches no row that already has a category, which is why it is the one asked
        // rather than a second mechanism written for this offer.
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
      // The dialog stays open when the rule was refused, so the reason is read rather
      // than flashed. The operation is already saved and the list already refreshed.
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
                  // Named after its parent: `Assurance` and `Eau` say nothing on
                  // their own, and the list is alphabetical, so a child sorted far
                  // from its family is otherwise offered with no family at all.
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
 * The offer to remember a merchant, shown when a category is set on an operation that
 * had none.
 *
 * It is an offer and not an action: the pattern it proposes sits in a field the reader
 * can rewrite, and nothing is saved until they press Save on the form itself.
 *
 * The two switches default differently, on purpose. Remembering the merchant starts on,
 * because that is the whole point of the block, it writes one line the reader can
 * delete from the Categories page, and a reader working through hundreds of
 * uncategorized rows would never notice a box they had to find and tick. Filing the
 * other matches starts off, because it writes to rows the reader is not looking at: the
 * count is what makes that a considered click, and the count is why it is worth asking.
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

  // A merchant the reader already has a rule for. Said rather than offered: a second
  // rule on one pattern could never apply, and where the merchant already goes is the
  // one thing worth answering here.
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
