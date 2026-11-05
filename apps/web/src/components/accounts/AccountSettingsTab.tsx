import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { openingDateWord, taxMaturityYears } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { invalidateAccount } from '../../lib/invalidate';
import type { AccountRow } from '../../lib/accounts';
import { dateRefusal, type DateRefusal } from '../../lib/date';
import { openingDateProblem } from '../../lib/openingDate';
import { formatDate } from '../../lib/preferences';
import { Button, Card, DateField, Saved, SectionTitle, Select, TextField } from '../ui';
import { AccountSheet } from './AccountSheet';
import { AccountActions } from './AccountActions';
import { BankLinkCard } from '../BankSync';
import { WalletAddress } from './WalletAddress';
import { ContributionCap } from './ContributionCap';
import { SavingsProduct } from './SavingsProduct';
import { LoanTerms } from './LoanTerms';
import { FiscalRates } from './FiscalRates';
import { decimalInput } from '../../lib/decimal';
import { activeLocale } from '../../lib/format';

/**
 * The third question an account answers: what can be *set* on the envelope, as opposed to
 * what it holds and what has moved through it.
 *
 * Every card below exists elsewhere in the product; the tab gathers them so that every
 * fact only the account's owner can state has one door, on the account it is about.
 */
export function AccountSettingsTab({ account }: { account: AccountRow }) {
  const { t: tFees } = useTranslation('fees');
  const qc = useQueryClient();

  const invalidate = () => invalidateAccount(qc, account.id);

  return (
    <div className="flex flex-col gap-4">
      {/* Drawn for every account, which is the change: today this card exists only on an
          account whose value is a balance somebody typed. */}
      <AccountSheet account={account} />

      <OpeningDate account={account} onChanged={invalidate} />

      {/* The three other columns of a loan, under the day they are read with: written by
          the property dialog and by nothing else, so a loan funding no property could
          never be given any of them. */}
      <LoanTerms account={account} onChanged={invalidate} />

      <Card>
        <h2 className="text-sm font-medium">{tFees('platform.title')}</h2>
        <p className="measure-line mt-1 text-xs text-ink-faint">{tFees('platform.subtitle')}</p>
        <PlatformFee account={account} onChanged={invalidate} />
      </Card>

      <ContributionCap account={account} onChanged={invalidate} />

      <BankLinkCard account={account} />

      <WalletAddress account={account} onChanged={invalidate} />

      {/* The passbook's answer to the same question the card above asks a plan: which
          ceiling applies. It keeps its own guard and draws nothing on any other type. */}
      <SavingsProduct account={account} onChanged={invalidate} />

      {/* What the Fiscalité tab's estimate assumes about this envelope's taxation, and the
          way to say the ordinary case is not this reader's. It keeps its own guard: it
          draws nothing on an account whose value is a stated balance, which has no latent
          gain for a rate to apply to. */}
      <FiscalRates account={account} onChanged={invalidate} />

      {/* Last, and at the end of the tab rather than at mid-page: a danger zone reads as
          the end of a screen, so it has to be one. */}
      <AccountActions account={account} onChanged={invalidate} />
    </div>
  );
}

/**
 * Whether this account's `openedAt` is written by no screen but this card.
 *
 * It reads the account rather than its type alone, because what settles "unless another
 * screen writes it" is what that screen actually does for THIS account:
 *
 *  - `loan`: the property dialog reaches the loan of a property it is editing, and
 *    `AccountRow` carries no `linkedAccountId` to tell those apart. The approximation
 *    risks a second door on the same day, never a lost one.
 *  - `object`: written once at creation and by nothing afterwards.
 *  - `real_estate` of kind `scpi` only. The walls keep `PropertyEditDialog` as their one
 *    door; paper real estate has left that page and has none. A kind of `null` counts as
 *    walls, which is how that page reads it too.
 */
function hasNoOtherOpeningDateDoor(account: AccountRow): boolean {
  if (account.type === 'real_estate') return account.realEstateKind === 'scpi';
  return account.type === 'loan' || account.type === 'object';
}

/**
 * Whether this account is offered the opening-date card: where the date is useful AND
 * where no other screen writes it, because a date typed wrong at creation is otherwise
 * permanent.
 *
 * Composed of those two halves rather than of one flat list of accounts. The tax half is
 * `taxMaturityYears`, the same shared table the Fiscalité tab counts with, so the two
 * screens cannot disagree about which envelopes have a threshold to date.
 */
function offersOpeningDate(account: AccountRow): boolean {
  return taxMaturityYears(account.type) !== null || hasNoOtherOpeningDateDoor(account);
}

/**
 * The day this account starts from, which is what decides an envelope's tax maturity.
 *
 * Three things are refused rather than sent:
 *
 *  - **an empty field.** `DateField` answers `''` for anything it cannot read, so a
 *    half-typed date reads exactly like a cleared one, and the route takes `''` as "erase
 *    this column". Clearing is its own button, drawn only when there is something to take
 *    back, and an accepted removal redraws the field, which otherwise holds what the
 *    reader is typing and will not overwrite it.
 *  - **a day that does not exist**, and **a day in the future** where this kind of date
 *    has no tomorrow. `openingDateProblem` answers both, from the rules the route itself
 *    refuses with, and `dateRefusal` is what tells an impossible day from a half-typed one.
 *
 * What is deliberately NOT refused is a date older than the account's own record: somebody
 * entering a PEA opened years ago creates the record today, and a floor there would refuse
 * the very reader the threshold exists for.
 *
 * The tax sentences are true of a PEA and an assurance-vie and false of a loan, an object
 * or a SCPI, so they are served only where `taxMaturityYears` answers.
 *
 * This card writes the date and reports that write, and nothing else. On a loan the same
 * column also moves the amortization the API walks, while net worth reads the balance
 * somebody stated: a stated balance is a datum and a schedule is a model, and the model
 * does not silently replace it. Where the two disagree is read rather than written, in the
 * API's real-estate service.
 *
 * What this card CALLS the date is `openingDateWord`'s answer, and whole sentences follow
 * from that word rather than a noun being interpolated into one sentence.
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
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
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
      <SectionTitle
        title={dated('label')}
        info={dated('hint') + (datesAThreshold ? ` ${t('accounts.settings.openedAtHintTax')}` : '')}
        size="sm"
      />

      {/* A closed account is read and not written, which is the rule the payment ceiling
          beside this card already applies. The date it carries stays on screen: it is a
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
                offered here, on every account this card is drawn for, a mortgage
                included. What a loan owes is the balance its reader stated
                (`RealEstateService`) rather than what its schedule implies, so emptying
                the day spoils no figure. */}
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
          {saved && <Saved>{saved}</Saved>}
        </form>
      )}
    </Card>
  );
}

/** What a platform takes a year, in euros or as a percentage of the account's value. */
function PlatformFee({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const { t } = useTranslation('fees');
  // The mock opens on what /frais shows for an account nobody has declared a tariff
  // for, which is every account of the demonstration: an empty box under a dash.
  const [typed, setTyped] = useState('');
  const [unit, setUnit] = useState<'eur' | 'pct'>('eur');
  const mut = useMutation({
    mutationFn: (as: 'eur' | 'pct') =>
      api.patch(`/accounts/${account.id}`, {
        [as === 'pct' ? 'platformFeeAnnualPct' : 'platformFeeAnnual']:
          decimalInput(typed, activeLocale()) ?? '',
      }),
    onSuccess: onChanged,
  });

  // A field for an amount does not need half the card, so this is a row that wraps
  // rather than a grid that stretches.
  return (
    <div className="mt-4 flex flex-wrap items-end gap-2 [&>:first-child]:w-56">
      <TextField
        id={`platformFeeAnnual-${account.id}`}
        label={t('platform.annualLabel')}
        info={t('platform.annualInfo')}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => mut.mutate(unit)}
        inputMode="decimal"
        placeholder="—"
      />
      <Select
        value={unit}
        ariaLabel={t('platform.unit')}
        options={[
          { value: 'eur', label: t('platform.unitEur') },
          { value: 'pct', label: t('platform.unitPct') },
        ]}
        onChange={(next) => {
          setUnit(next);
          if (typed.trim() !== '') mut.mutate(next);
        }}
      />
    </div>
  );
}
