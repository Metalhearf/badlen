import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { daysUntil } from '../../lib/date';
import { formatDate } from '../../lib/prefs';
import { Button, Card, DateField, TextField } from '../ui';
import { AccountSheet } from './AccountSheet';
import { AccountActions } from './AccountActions';
import { ContributionCap } from './ContributionCap';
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
 *    account, and today it is editable through the real-estate dialog and nowhere else;
 *  - archive / delete / sync is `AccountActions`, drawn today at mid-page with 800px of
 *    analysis under it.
 */
export function AccountSettingsTab({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const { t: tFees } = useTranslation('fees');
  const qc = useQueryClient();

  const invalidate = () => {
    for (const key of [['accounts'], ['positions'], ['dashboard'], ['fees']]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Drawn for every account, which is the change: today this card exists only on an
          account whose value is a balance somebody typed. */}
      <AccountSheet account={account} />

      <OpeningDate account={account} onChanged={invalidate} />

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
 * A day that exists, and not merely a string shaped like one.
 *
 * `frToIso` builds `2026-02-31` from what the reader typed and hands it back, because
 * `new Date('2026-02-31')` is not an invalid date: it rolls forward to the third of
 * March. Round-tripping through `Date` is what tells the two apart, which is the same
 * check `transactionFilters.isDay` makes on a date arriving by address.
 */
function isDay(iso: string): boolean {
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso;
}

/**
 * The day this envelope was opened, which is what decides its tax maturity.
 *
 * Three things are refused here rather than sent, and each for a reason the reader is
 * told:
 *
 *  - **an empty field.** `DateField` answers `''` for anything it cannot parse, so a
 *    half-typed "12/07" reads exactly like a cleared one, and the route takes `''` as
 *    "erase this column" (see its DTO). A press of Enregistrer mid-typing therefore
 *    wiped the date, silently, and with it the threshold the Fiscalité tab is computed
 *    from. Clearing is still possible, and has to be -- a date typed onto the wrong
 *    account would otherwise be permanent -- but it is its own button now, drawn only
 *    when there is something to take back, exactly as the payment ceiling beside this
 *    card does it;
 *  - **a day that does not exist**, for the reason on `isDay` above;
 *  - **a day in the future.** Nothing was opened tomorrow, and the maturity computed
 *    from such a date recedes as time passes instead of arriving.
 *
 * What is deliberately NOT refused is a date older than the account's own record. That
 * is the ordinary case and not an error: somebody entering a PEA opened in 2009 creates
 * the record today, and the whole point of the field is to state the day the envelope
 * was opened rather than the day this app heard about it. A floor there would refuse the
 * very reader the eight-year threshold exists for.
 */
function OpeningDate({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const { t } = useTranslation('wealth');
  const [day, setDay] = useState(account.openedAt ? account.openedAt.slice(0, 10) : '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: (openedAt: string) => api.patch(`/accounts/${account.id}`, { openedAt }),
    onSuccess: (_data, openedAt) => {
      setSaved(
        t(
          openedAt === '' ? 'accounts.settings.openedAtCleared' : 'accounts.settings.openedAtSaved',
        ),
      );
      if (openedAt === '') setDay('');
      onChanged();
    },
    // A write that failed and says nothing reads as a write that worked: the field keeps
    // showing what was typed either way.
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const submit = () => {
    setError(null);
    setSaved(null);
    if (!day) return setError(t('accounts.settings.openedAtEmpty'));
    if (!isDay(day)) return setError(t('accounts.settings.openedAtNotADay'));
    if ((daysUntil(day) ?? 0) > 0) return setError(t('accounts.settings.openedAtFuture'));
    mut.mutate(day);
  };

  return (
    <Card>
      <h2 className="text-sm font-medium">{t('accounts.settings.openedAt')}</h2>
      <p className="measure-line mt-1 text-xs text-ink-faint">
        {t('accounts.settings.openedAtHint')}
      </p>

      {/* A closed account is read and not written, which is the rule the payment ceiling
          beside this card already applies. The date it carries stays on screen -- it is a
          fact about the envelope and reading it is not writing to it. */}
      {account.archived ? (
        <p className="mt-4 text-sm">
          {account.openedAt ? formatDate(account.openedAt) : t('accounts.settings.openedAtUnknown')}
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
              id={`opened-${account.id}`}
              label={t('accounts.settings.openedAt')}
              value={day}
              onChange={setDay}
            />
            <Button type="submit" variant="outline" disabled={mut.isPending}>
              {t('accounts.settings.save')}
            </Button>
            {/* Taking the date back, drawn only when there is one to take back. It is the
                one way to reach the empty state on purpose, now that reaching it by
                accident is refused above. */}
            {account.openedAt && (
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
