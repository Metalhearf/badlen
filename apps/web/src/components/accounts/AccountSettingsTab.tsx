import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { openingDateWord, taxMaturityYears } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { dateRefusal, type DateRefusal } from '../../lib/date';
import { openingDateProblem } from '../../lib/openingDate';
import { formatDate } from '../../lib/prefs';
import { Button, Card, DateField, TextField } from '../ui';
import { AccountSheet } from './AccountSheet';
import { AccountActions } from './AccountActions';
import { ContributionCap } from './ContributionCap';
import { LoanTerms } from './LoanTerms';
import { FiscalRates } from './FiscalRates';

/**
 * The third question an account answers: what can be *set* on the envelope, as opposed
 * to what it holds and what has moved through it.
 *
 * Nothing here is new. Every card below already exists in the product; what the tab does
 * is gather them off three different screens:
 *
 *  - the sheet (bank, currency, type, IBAN, BIC) is `AccountSheet`, drawn today on the
 *    first tab of an account with no lines and **on no other account at all**: a PEA, an
 *    assurance-vie, a CTO or a wallet has no sheet and therefore no way to correct its
 *    bank;
 *  - the payment ceiling is `ContributionCap`, drawn today in the middle of the first tab;
 *  - the two platform fees are two fields that live on `/frais` today, one screen away
 *    from the account they are a fact about (`Fees.tsx`, `PlatformField`);
 *  - the opening date drives the tax maturity `FiscalEstimate` prints on this very
 *    account, and today it is editable through the real-estate dialog and nowhere else --
 *    so it is offered here wherever it is useful and unwritten elsewhere (see
 *    `offersOpeningDate`), the walls keeping the one door that dialog already gives them;
 *  - a loan's three other terms are the same story one field further (`LoanTerms`): that
 *    dialog wrote them too, so a loan funding no property carried a principal, a rate and
 *    a term nobody could state, and no schedule could ever be built from them;
 *  - archive / delete / sync is `AccountActions`, drawn today at mid-page with 800px of
 *    analysis under it.
 */
export function AccountSettingsTab({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const { t: tFees } = useTranslation('fees');
  const qc = useQueryClient();

  const invalidate = () => {
    for (const key of [['accounts'], ['positions'], ['dashboard'], ['fees'], ['real-estate']]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Drawn for every account, which is the change: today this card exists only on an
          account whose value is a balance somebody typed. */}
      <AccountSheet account={account} />

      <OpeningDate account={account} onChanged={invalidate} />

      {/* The three other columns of a loan, under the day they are read with. Same rule as
          the card above and the same reason: they were written by the property dialog and
          by nothing else, so a loan funding no property could never be given any of them.
          See `LoanTerms`, which asks the real-estate page's own question about who has a
          door. */}
      <LoanTerms account={account} onChanged={invalidate} />

      <Card>
        <h2 className="text-sm font-medium">{tFees('platform.title')}</h2>
        <p className="measure-line mt-1 text-xs text-ink-faint">{tFees('platform.subtitle')}</p>
        {/* Two amounts, not two paragraphs: a field for "48 €" does not need half a
            1912px card. Bounded the way the date field beside it is, and laid out as a
            row that wraps rather than a grid that stretches. */}
        <div className="mt-4 flex flex-wrap gap-4 [&>*]:w-56">
          <PlatformFee
            account={account}
            field="platformFeeAnnual"
            label={tFees('platform.annualLabel')}
            onChanged={invalidate}
          />
          <PlatformFee
            account={account}
            field="platformFeePerOperation"
            label={tFees('platform.perOperationLabel')}
            onChanged={invalidate}
          />
        </div>
      </Card>

      <ContributionCap account={account} onChanged={invalidate} />

      {/* What the Fiscalité tab's estimate assumes about this envelope's taxation, and the
          way to say the ordinary case is not this reader's.

          It arrived on 2026-09-07 beside the ceiling, on the first tab, with the reason
          written on it: "beside the ceiling rather than in a settings screen of its own:
          both are facts about the account that only its owner can state". That is the same
          argument this tab is made of, and the ceiling moved here -- so the pair is still
          together, and it is the settings screen the card was written to avoid being
          alone in. It keeps its own guard: it draws nothing on an account whose value is a
          stated balance, which has no latent gain for a rate to apply to. */}
      <FiscalRates account={account} onChanged={invalidate} />

      {/* Last, and at the end of the tab rather than at mid-page: a danger zone reads as
          the end of a screen, so it has to be one. */}
      <AccountActions account={account} onChanged={invalidate} />

      <p className="measure-line text-xs text-ink-faint">{t('accounts.settings.note')}</p>
    </div>
  );
}

/**
 * Whether this account's `openedAt` is written by no screen but this card.
 *
 * The general lesson, and the reason this reads the account rather than its type alone:
 * when a rule says "unless another screen writes it", what settles it is what that
 * screen ACTUALLY does for THIS account, never what its type suggests. A list of types
 * is a guess about the other screen; reading the condition that screen itself reads is
 * not a guess. The `real_estate` line below is exactly where the guess was wrong.
 *
 *  - `loan`: its first instalment, and the one line here that settles by type rather than
 *    by what the other screen does. The property dialog DOES reach the loan of a property
 *    it is editing, so the exact question is whether this loan funds one -- and the
 *    browser's account row cannot answer it: `AccountRow` carries no `linkedAccountId`.
 *    The approximation costs nothing either way. A loan added from Ajouter › Emprunt
 *    funds no property, so the dialog never reaches it and the Immobilier page draws it
 *    read-only; a loan funding paper real estate has no door either, since that dialog is
 *    never reopened for a SCPI. What the two extra offers risk is a second door on the
 *    same day, not a lost one -- and losing it would leave that date with no screen at
 *    all, and the achievement counting accounts with an opening date at n-1 of n forever.
 *  - `object`: its purchase date, written once by `AddObjectCard` at creation and by
 *    nothing afterwards -- there is no object edit dialog anywhere in `apps/web/src`.
 *  - `real_estate`, but only of kind `scpi`. The walls keep `PropertyEditDialog` as
 *    their one door and are not offered this card. Paper real estate has no door at all:
 *    the real-estate page builds the list carrying the edit button from `p.kind !== 'scpi'`
 *    (`pages/RealEstate.tsx`), a SCPI is filed under the `papier` category and has left
 *    that page, so the dialog that created it is never reopened for it. A kind of `null`
 *    counts as walls, which is how that page reads it too.
 */
function hasNoOtherOpeningDateDoor(account: AccountRow): boolean {
  if (account.type === 'real_estate') return account.realEstateKind === 'scpi';
  return account.type === 'loan' || account.type === 'object';
}

/**
 * Whether this account is offered the opening-date card.
 *
 * The rule: the card is offered where this date is useful AND where no other screen
 * writes it. Two reasons and not one -- the date may decide a tax threshold, or it may be
 * the only thing on record of an acquisition -- and in both cases it must stay
 * correctable, because a date typed wrong at creation is otherwise permanent.
 *
 * Composed of those two halves rather than of one flat list of accounts. The tax half is
 * `taxMaturityYears`, the same shared table the Fiscalité tab counts with, so the two
 * screens cannot come to disagree about which envelopes have a threshold to date. The
 * other half is `hasNoOtherOpeningDateDoor` above. Everything in neither is out because
 * nothing reads its date and no screen writes it: asking for the day a passbook was
 * opened unlocks nothing.
 */
function offersOpeningDate(account: AccountRow): boolean {
  return taxMaturityYears(account.type) !== null || hasNoOtherOpeningDateDoor(account);
}

/**
 * The day this account starts from, which is what decides an envelope's tax maturity.
 *
 * Three things are refused here rather than sent, and each for a reason the reader is
 * told:
 *
 *  - **an empty field.** `DateField` answers `''` for anything it cannot read, so a
 *    half-typed "12/07" reads exactly like a cleared one, and the route takes `''` as
 *    "erase this column" (see its DTO). A press of Enregistrer mid-typing therefore
 *    wiped the date, silently, and with it the threshold the Fiscalité tab is computed
 *    from. Clearing is still possible, and has to be -- a date typed onto the wrong
 *    account would otherwise be permanent -- but it is its own button now, drawn only
 *    when there is something to take back, exactly as the payment ceiling beside this
 *    card does it. An accepted removal redraws the field, because the field holds what
 *    the reader is typing and will not overwrite it: half-erased text left in the box
 *    under a message announcing the date was taken away is a card saying one thing and
 *    showing another;
 *  - **a day that does not exist**, and **a day in the future** where this kind of date
 *    has no tomorrow. Neither is decided here: `openingDateProblem` answers both, from the
 *    two rules the route itself refuses with, and the property dialog asks the same
 *    function. A `29/02/2026` typed into the box never reaches it, since the box reads no
 *    day there at all; `dateRefusal` is what tells that text from a half-typed one, so the
 *    reader is still told the calendar has no such day rather than to finish typing. Nothing was opened tomorrow, and the maturity computed from such a date
 *    recedes as time passes instead of arriving.
 *
 * What is deliberately NOT refused is a date older than the account's own record. That
 * is the ordinary case and not an error: somebody entering a PEA opened in 2009 creates
 * the record today, and the whole point of the field is to state the day the envelope
 * was opened rather than the day this app heard about it. A floor there would refuse the
 * very reader the eight-year threshold exists for.
 *
 * Which accounts are offered the card at all is `offersOpeningDate` above. What follows
 * from that gate is the wording: the tax sentences are true of a PEA and an
 * assurance-vie and false of a loan, an object or a SCPI, so they are served only where
 * `taxMaturityYears` answers, and what stays on every card is the sentence true of them
 * all. A card that promised a debt a fiscal maturity it does not have would be lying to
 * the reader it just let in.
 *
 * This card writes the date and reports that write, and nothing else. On a loan the same
 * column also moves the amortization the API walks, while net worth reads the balance
 * somebody stated -- but the stated balance is a datum and the schedule is a model, and a
 * model does not silently replace a datum: a reader who repaid early, stated a balance of
 * zero and then corrects the day by one month must not see that debt come back. What the
 * two figures disagree about is read, not written -- it is `outstanding` in the API's
 * real-estate service, still falling to zero rather than to the stated balance when the
 * amortization cannot be built -- and that is where it will be settled, for every path
 * at once, as its own piece of work rather than after a date edit.
 *
 * What this card CALLS the date is not its own decision: `openingDateWord` answers, and
 * the form that first asked for it reads the same answer. Every sentence here follows
 * from that one word rather than from a test repeated per sentence -- a heading reading
 * "Date d'achat" over a confirmation reading "Date d'ouverture enregistrée" would be the
 * same defect one line lower. Whole sentences per word and not a noun interpolated into
 * one sentence: "Aucune Date d'achat saisie" is not French.
 */
function OpeningDate({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const { t } = useTranslation('wealth');
  const [day, setDay] = useState(account.openedAt ? account.openedAt.slice(0, 10) : '');
  // Why the box holds no day, when it holds no day: `29/02/2026` and `15/01` are both the
  // empty string here, and only one of them is somebody still typing.
  const [refusal, setRefusal] = useState<DateRefusal | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [removals, setRemovals] = useState(0);
  const datesAThreshold = taxMaturityYears(account.type) !== null;
  const word = openingDateWord(account.type);
  const dated = (key: string) => t(`accounts.settings.dates.${word}.${key}`);

  const mut = useMutation({
    mutationFn: (openedAt: string) => api.patch(`/accounts/${account.id}`, { openedAt }),
    onSuccess: (_data, openedAt) => {
      setSaved(
        openedAt === ''
          ? [dated('cleared'), datesAThreshold ? t('accounts.settings.openedAtClearedTax') : '']
              .filter(Boolean)
              .join(' ')
          : dated('saved'),
      );
      if (openedAt === '') {
        setDay('');
        setRemovals((n) => n + 1);
      }
      onChanged();
    },
    // A write that failed and says nothing reads as a write that worked: the field keeps
    // showing what was typed either way.
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  // After the hooks, which run on every account whatever its type, and before anything is
  // drawn.
  if (!offersOpeningDate(account)) return null;

  const removalOffered = Boolean(account.openedAt);

  const submit = () => {
    setError(null);
    setSaved(null);
    // The retry clause travels with the button it names: where the removal is not drawn,
    // sending the reader to it would be one sentence naming what another declares
    // impossible, in the same card and at the same moment.
    if (!day) {
      if (refusal === 'noSuchDay') {
        return setError(t('accounts.settings.openedAtNotADay', { date: dated('label') }));
      }
      return setError(
        [
          t('accounts.settings.openedAtEmpty'),
          removalOffered ? t('accounts.settings.openedAtEmptyRemoval') : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    }
    const problem = openingDateProblem(account.type, day);
    if (problem) return setError(t(problem, { date: dated('label') }));
    mut.mutate(day);
  };

  return (
    <Card>
      <h2 className="text-sm font-medium">{dated('label')}</h2>
      <p className="measure-line mt-1 text-xs text-ink-faint">
        {dated('hint')}
        {datesAThreshold ? ` ${t('accounts.settings.openedAtHintTax')}` : ''}
      </p>

      {/* A closed account is read and not written, which is the rule the payment ceiling
          beside this card already applies. The date it carries stays on screen -- it is a
          fact about the envelope and reading it is not writing to it. */}
      {account.archived ? (
        <p className="mt-4 text-sm">
          {account.openedAt ? formatDate(account.openedAt) : dated('unknown')}
        </p>
      ) : (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex flex-wrap items-end gap-3">
            <DateField
              key={removals}
              id={`opened-${account.id}`}
              label={dated('label')}
              value={day}
              onChange={(iso, typed) => {
                setDay(iso);
                setRefusal(iso === '' && typed.trim() !== '' ? dateRefusal(typed) : undefined);
              }}
            />
            <Button type="submit" variant="outline" disabled={mut.isPending}>
              {t('accounts.settings.save')}
            </Button>
            {/* Taking the date back, drawn whenever there is one to take back. Reaching
                the empty state by accident is refused above; reaching it on purpose is
                offered here, on every account this card is drawn for -- a mortgage
                included. It was withheld on a loan funding a property until 2026-09-08,
                because emptying the day left that property valued as if its debt were
                repaid; what a loan owes is the balance its reader stated now
                (`RealEstateService`), so there is no figure left for this button to
                spoil and no reason to withhold it. */}
            {removalOffered && (
              <Button
                type="button"
                variant="ghost"
                disabled={mut.isPending}
                onClick={() => {
                  setError(null);
                  setSaved(null);
                  mut.mutate('');
                }}
              >
                {t('accounts.settings.openedAtClear')}
              </Button>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-negative">
              {error}
            </p>
          )}
          {saved && (
            <p role="status" className="text-sm text-positive">
              {saved}
            </p>
          )}
        </form>
      )}
    </Card>
  );
}

/** One of the two amounts a platform takes, on the account it is a fact about. */
function PlatformFee({
  account,
  field,
  label,
  onChanged,
}: {
  account: AccountRow;
  field: 'platformFeeAnnual' | 'platformFeePerOperation';
  label: string;
  onChanged: () => void;
}) {
  // The mock opens on what /frais shows for an account nobody has declared a tariff
  // for, which is every account of the demonstration: an empty box under a dash.
  const [typed, setTyped] = useState('');
  const mut = useMutation({
    mutationFn: () => api.patch(`/accounts/${account.id}`, { [field]: typed }),
    onSuccess: onChanged,
  });

  return (
    <TextField
      id={`${field}-${account.id}`}
      label={label}
      value={typed}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={() => mut.mutate()}
      inputMode="decimal"
      placeholder="—"
    />
  );
}
