import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatIban, isValidBic, isValidIban, maskIban, normalizeIban } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { invalidateAccount } from '../../lib/invalidate';
import type { AccountRow } from '../../lib/accounts';
import { accountTypeLabel } from '../../lib/assetClasses';
import { Button, Card, SectionTitle, TextField } from '../ui';

/**
 * What this account *is*: the bank holding it, what it is denominated in, what kind of
 * account it is, and the two identifiers a bank prints on its RIB. Every line is a fact
 * rather than a figure, which is why none of them is qualified by a date.
 *
 * Three of the five can be edited and two cannot:
 *
 *  - the **type** is what the account is. Changing it moves the account to another
 *    category, changes which tabs it opens on and, for four types, changes where its value
 *    comes from. That is not a field, it is a different account;
 *  - the **currency** is what the reader stated when they opened it, and nothing in this
 *    build converts money, so offering to change it would promise a conversion that does
 *    not exist.
 *
 * The editor unfolds the card in place rather than opening a dialog, because on a phone a
 * dialog over a five-line card is a lot of chrome around three inputs.
 */
export function AccountSheet({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const [editing, setEditing] = useState(false);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle title={t('accounts.sheet.title')} info={t('accounts.sheet.hint')} size="sm" />
        {/* An archived account is a closed one: read, never written, exactly as the
            balance form and the lines table below decide. */}
        {!account.archived && !editing && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            {t('accounts.sheet.edit')}
          </Button>
        )}
      </div>

      {editing ? (
        <SheetForm account={account} onDone={() => setEditing(false)} />
      ) : (
        <SheetFacts account={account} />
      )}
    </Card>
  );
}

/** The five facts, read. `minmax(0, 1fr)` on the value track: an IBAN is a long line. */
function SheetFacts({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');

  return (
    <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2.5 text-sm">
      <Fact label={t('accounts.sheet.institution')} value={account.institution} />
      <Fact label={t('accounts.sheet.currency')} value={account.currency} />
      <Fact label={t('accounts.sheet.type')} value={accountTypeLabel(account.type)} />
      <Fact label={t('accounts.sheet.iban')} value={account.iban && <Iban iban={account.iban} />} />
      <Fact label={t('accounts.sheet.bic')} value={account.bic} />
    </dl>
  );
}

/**
 * One line of the sheet. A fact the reader has not stated reads as a dash rather than
 * disappearing: a sheet that grows and shrinks a row at a time never tells anybody the
 * field is there to be filled, and these are optional on purpose.
 */
function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <dt className="text-ink-faint">{label}</dt>
      <dd className={value ? 'break-words font-medium' : 'text-ink-faint'}>{value || '—'}</dd>
    </>
  );
}

/**
 * An IBAN, masked, with the way to read the whole of it: the realistic way one leaves this
 * screen is a glance over a shoulder or a screenshot, not a database being stolen. Whole
 * on request, because an IBAN nobody can read is a field nobody would fill, and in the
 * groups of four a bank prints, which is how it is checked against a paper RIB.
 */
function Iban({ iban }: { iban: string }) {
  const { t } = useTranslation('wealth');
  const [shown, setShown] = useState(false);

  return (
    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      {/* Wrapped between groups and never inside one: `break-all` would split a group
          across two lines, which is the digit-by-digit misread the grouping prevents. */}
      <span className="tnum font-medium">{shown ? formatIban(iban) : maskIban(iban)}</span>
      <button
        type="button"
        onClick={() => setShown((it) => !it)}
        aria-expanded={shown}
        className="shrink-0 text-xs font-medium text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-9 pointer-coarse:min-w-9"
      >
        {t(shown ? 'accounts.sheet.ibanHide' : 'accounts.sheet.ibanShow')}
      </button>
    </span>
  );
}

/**
 * The three fields the reader can state, and what it takes to save them.
 *
 * Both identifiers are checked here before the request as well as by the API: the checksum
 * is in `packages/shared` so the reader who mistyped one digit hears it while the field is
 * still under their cursor.
 *
 * An empty field clears the column, which is the accounts route's own contract for every
 * optional text field.
 */
function SheetForm({ account, onDone }: { account: AccountRow; onDone: () => void }) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [name, setName] = useState(account.name);
  const [institution, setInstitution] = useState(account.institution ?? '');
  const [iban, setIban] = useState(account.iban ? formatIban(account.iban) : '');
  const [bic, setBic] = useState(account.bic ?? '');
  const [error, setError] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () =>
      api.patch(`/accounts/${account.id}`, { name: name.trim(), institution, iban, bic }),
    onSuccess: () => {
      invalidateAccount(qc, account.id);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  const submit = () => {
    setError(null);
    if (!name.trim()) return setError(t('accounts.sheet.nameRequired'));
    // Trimmed and checked in the order the fields are read, so the message names the
    // first thing wrong rather than the last.
    if (iban.trim() && !isValidIban(iban)) return setError(t('accounts.sheet.ibanInvalid'));
    if (bic.trim() && !isValidBic(bic)) return setError(t('accounts.sheet.bicInvalid'));
    mut.mutate();
  };

  return (
    <form
      // Bounded to the same width the dialogs of this app take, and for the reason a
      // dialog has one: the longest thing typed here is a twenty-seven character IBAN,
      // and a field stretched across a 1280px card is a target with nothing in it. It is
      // a maximum and not a width, so the phone still gets the whole of the card.
      className="mt-4 flex max-w-md flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextField
        id="account-sheet-name"
        label={t('accounts.sheet.name')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
        required
      />
      <TextField
        id="account-sheet-institution"
        label={t('accounts.sheet.institution')}
        value={institution}
        onChange={(e) => setInstitution(e.target.value)}
        placeholder={t('accounts.sheet.institutionPlaceholder')}
      />
      <TextField
        id="account-sheet-iban"
        label={t('accounts.sheet.iban')}
        value={iban}
        // Grouped as it is typed, the way the paper it is copied off is printed. The
        // column stores one normal form whatever arrives, so this is a reading aid and
        // not a second format: `normalizeIban` strips it again on the way in.
        onChange={(e) => setIban(formatIban(normalizeIban(e.target.value)))}
        placeholder="FR76 0000 0000 0012 3456 7890 134"
        autoComplete="off"
        spellCheck={false}
      />
      <TextField
        id="account-sheet-bic"
        label={t('accounts.sheet.bic')}
        value={bic}
        onChange={(e) => setBic(e.target.value.toUpperCase())}
        placeholder="TOUCFR0PXXX"
        autoComplete="off"
        spellCheck={false}
      />
      {error && (
        <p role="alert" className="text-sm text-negative">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" busy={mut.isPending}>
          {t('save')}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} disabled={mut.isPending}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
