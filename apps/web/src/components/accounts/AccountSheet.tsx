import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatIban, isValidBic, isValidIban, maskIban, normalizeIban } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { accountTypeLabel } from '../../lib/assetClasses';
import { Button, Card, TextField } from '../ui';

/**
 * What this account *is*: the bank holding it, what it is denominated in, what kind of
 * account it is, and the two identifiers a bank prints on its RIB.
 *
 * The maintainer's split, and the reason this tab is called Détails rather than Actifs: an
 * account whose value is a balance somebody typed holds no list of assets to show, so
 * the first tab is where its own facts live, and Transactions is where its lines are
 * added, corrected and removed. Five lines, and every one of them is a fact rather than
 * a figure -- nothing here is computed, which is why nothing here is qualified by a date.
 *
 * Three of the five can be edited and two cannot, and the split is not an oversight:
 *
 *  - the **type** is what the account is. Changing it moves the account to another
 *    category, changes which tabs it opens on and, for four types, changes where its
 *    value comes from. That is not a field, it is a different account;
 *  - the **currency** is what the reader stated when they opened it, and nothing in this
 *    build converts money (`valuation-currency.ts` in the API says so at length). Offering
 *    to change it here would promise a conversion that does not exist and quietly move
 *    what a stated balance means.
 *
 * The editor is the same gesture as the balance form below it -- a button that unfolds
 * the card in place -- rather than a dialog, because on a phone a dialog over a five-line
 * card is a lot of chrome around three inputs.
 */
export function AccountSheet({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const [editing, setEditing] = useState(false);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">{t('accounts.sheet.title')}</h2>
          <p className="mt-1 measure text-xs text-ink-faint">{t('accounts.sheet.hint')}</p>
        </div>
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
 * An IBAN, masked, with the way to read the whole of it.
 *
 * Masked by default because this is a wealth dashboard: the realistic way an IBAN leaves
 * this screen is somebody glancing at it over a shoulder or a screenshot being sent on,
 * not a database being stolen. Whole on request, because an IBAN nobody can read is a
 * field nobody would fill.
 *
 * The revealed form keeps the groups of four a bank prints, which is how it is checked
 * against a paper RIB, digit group by digit group.
 */
function Iban({ iban }: { iban: string }) {
  const { t } = useTranslation('wealth');
  const [shown, setShown] = useState(false);

  return (
    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      {/* Wrapped between groups and never inside one. `break-all` reads as `3456` split
          into `345` and `6` on the next line, which is exactly the digit-by-digit misread
          the grouping exists to prevent; the groups are separated by ordinary spaces, so
          allowing a break there is all a narrow column needs. */}
      <span className="tnum font-medium">{shown ? formatIban(iban) : maskIban(iban)}</span>
      <button
        type="button"
        onClick={() => setShown((it) => !it)}
        aria-expanded={shown}
        className="shrink-0 text-xs font-medium text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-11 pointer-coarse:min-w-11"
      >
        {t(shown ? 'accounts.sheet.ibanHide' : 'accounts.sheet.ibanShow')}
      </button>
    </span>
  );
}

/**
 * The three fields the reader can state, and what it takes to save them.
 *
 * Both identifiers are checked here before the request rather than only by the API: the
 * checksum is in `packages/shared` precisely so the reader who mistyped one digit hears
 * it while the field is still under their cursor. The API refuses the same values with
 * the same rule, so nothing here is the only thing standing between a typo and a column.
 *
 * An empty field clears the column, which is the accounts route's own contract for every
 * optional text field. So a reader who wants their IBAN gone empties the box and saves.
 */
function SheetForm({ account, onDone }: { account: AccountRow; onDone: () => void }) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [institution, setInstitution] = useState(account.institution ?? '');
  const [iban, setIban] = useState(account.iban ? formatIban(account.iban) : '');
  const [bic, setBic] = useState(account.bic ?? '');
  const [error, setError] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => api.patch(`/accounts/${account.id}`, { institution, iban, bic }),
    onSuccess: () => {
      // The accounts route is the one that carries these three columns, and it is the
      // one every level of this screen reads: the row above, the category's list and
      // the categories' totals all come out of it.
      void qc.invalidateQueries({ queryKey: ['accounts'] });
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const submit = () => {
    setError(null);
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
        placeholder="FR76 3000 6000 0112 3456 7890 189"
        autoComplete="off"
        spellCheck={false}
      />
      <TextField
        id="account-sheet-bic"
        label={t('accounts.sheet.bic')}
        value={bic}
        onChange={(e) => setBic(e.target.value.toUpperCase())}
        placeholder="BNPAFRPPXXX"
        autoComplete="off"
        spellCheck={false}
      />
      <p className="measure text-xs text-ink-faint">{t('accounts.sheet.optional')}</p>
      {error && (
        <p role="alert" className="text-sm text-negative">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={mut.isPending}>
          {t('save')}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} disabled={mut.isPending}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
