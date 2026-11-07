import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { defaultTaxRates, taxMaturityYears, taxRatesFor, TAX_RATES_YEAR } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { holdsLines } from '../../lib/accounts';
import { decimalInput } from '../../lib/decimal';
import { activeLocale, formatPercent } from '../../lib/format';
import { Button, Card, Saved, TextField } from '../ui';

/**
 * The tax rates assumed on this account's gains (`tax.ts` defaults), and the reader's way to
 * correct them: three rates that move independently; null is the ordinary case, never zero.
 * Absent on a balance-only account, which has no gain to tax.
 */
export function FiscalRates({
  account,
  onChanged,
}: {
  account: AccountRow;
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const [open, setOpen] = useState(false);

  if (!holdsLines(account.type)) return null;

  const rates = taxRatesFor(account.type, account);
  const years = taxMaturityYears(account.type);
  const stated =
    account.taxSocialPct != null ||
    account.taxIncomePct != null ||
    account.taxMaturedIncomePct != null;
  const pct = (value: number) => formatPercent(value, 1);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">{t('accounts.taxRates.title')}</h2>
          {/* Defaults name their year: an undated default cannot be checked. */}
          <p className="mt-1 measure-line text-sm text-ink-soft">
            {stated
              ? t('accounts.taxRates.stated')
              : t('accounts.taxRates.default', { year: TAX_RATES_YEAR })}
            {stated || account.archived ? '' : ` ${t('accounts.taxRates.correct')}`}
          </p>
        </div>
        {!account.archived && (
          <Button variant="outline" aria-expanded={open} onClick={() => setOpen((it) => !it)}>
            {t('accounts.taxRates.edit')}
          </Button>
        )}
      </div>

      <dl className="mt-4 flex flex-col gap-2 text-sm">
        <Rate label={t('accounts.taxRates.social')} value={pct(rates.socialPct)} />
        <Rate label={incomeLabel(t, years)} value={pct(rates.incomePct)} />
        {years !== null && (
          <Rate
            label={t('accounts.taxRates.maturedIncome', { years })}
            value={pct(rates.maturedIncomePct)}
          />
        )}
      </dl>

      {/* Names only what this envelope's rate depends on; the allowance is said on the estimate. */}
      <p className="mt-3 measure text-xs text-ink-faint">
        {t('accounts.taxRates.why')}
        {account.type === 'av' ? ` ${t('accounts.taxRates.whyLife')}` : ''}
        {stated ? '' : ` ${t('accounts.taxRates.whyDefault')}`}
      </p>

      {open && (
        <StateRates
          account={account}
          years={years}
          stated={stated}
          onDone={() => setOpen(false)}
          onChanged={onChanged}
        />
      )}
    </Card>
  );
}

/** Rounded to the box's one decimal, so a four-decimal restored rate never opens refused. */
function typed(rate: number): string {
  return String(Math.round(rate * 10) / 10);
}

/** Dated where a threshold exists, so the two income-tax rates are never confused. */
function incomeLabel(t: TFunction<'wealth'>, years: number | null): string {
  return years === null
    ? t('accounts.taxRates.income')
    : t('accounts.taxRates.incomeBefore', { years });
}

/** One rate and what it is the rate of, on the one line a definition list gives it. */
function Rate({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="tnum font-medium">{value}</dd>
    </div>
  );
}

/**
 * Corrects the rates, prefilled with what applies. Only moved rates are sent, so the others
 * keep following `tax.ts`. Without a threshold the matured rate follows the income rate;
 * the reset clears all three.
 */
function StateRates({
  account,
  years,
  stated,
  onDone,
  onChanged,
}: {
  account: AccountRow;
  years: number | null;
  stated: boolean;
  onDone: () => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const applied = taxRatesFor(account.type, account);
  const [social, setSocial] = useState(() => typed(applied.socialPct));
  const [income, setIncome] = useState(() => typed(applied.incomePct));
  const [maturedIncome, setMaturedIncome] = useState(() => typed(applied.maturedIncomePct));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: (body: Record<string, string>) => api.patch(`/accounts/${account.id}`, body),
    onSuccess: (_data, body) => {
      setSaved(
        t(body.taxSocialPct === '' ? 'accounts.taxRates.cleared' : 'accounts.taxRates.saved'),
      );
      onChanged();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  // 0 to 100 at one decimal, so the rate shown is the rate applied; checked per field.
  const rate = (typed: string) => {
    const value = decimalInput(typed, activeLocale());
    if (value === undefined || !/^\d+(\.\d)?$/.test(value) || Number(value) > 100) {
      return undefined;
    }
    return value;
  };

  const submit = () => {
    setError(null);
    setSaved(null);
    const nextSocial = rate(social);
    const nextIncome = rate(income);
    // No threshold: never send the undrawn field's value.
    const nextMatured = years === null ? nextIncome : rate(maturedIncome);
    if (nextSocial === undefined || nextIncome === undefined || nextMatured === undefined) {
      return setError(t('accounts.taxRates.badRate'));
    }
    // As numbers: "17" and "17.0" are the same answer.
    const body: Record<string, string> = {};
    if (Number(nextSocial) !== applied.socialPct) body.taxSocialPct = nextSocial;
    if (Number(nextIncome) !== applied.incomePct) body.taxIncomePct = nextIncome;
    if (Number(nextMatured) !== applied.maturedIncomePct) body.taxMaturedIncomePct = nextMatured;
    // Nothing moved: no request, but say so.
    if (Object.keys(body).length === 0) return setSaved(t('accounts.taxRates.unchanged'));
    mut.mutate(body);
  };

  const toDefaults = () => {
    setError(null);
    setSaved(null);
    const back = defaultTaxRates(account.type);
    setSocial(typed(back.socialPct));
    setIncome(typed(back.incomePct));
    setMaturedIncome(typed(back.maturedIncomePct));
    mut.mutate({ taxSocialPct: '', taxIncomePct: '', taxMaturedIncomePct: '' });
  };

  return (
    <form
      className="mt-4 flex max-w-md flex-col gap-3 border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextField
        id="account-tax-social"
        label={t('accounts.taxRates.social')}
        inputMode="decimal"
        value={social}
        onChange={(e) => setSocial(e.target.value)}
      />
      <TextField
        id="account-tax-income"
        label={incomeLabel(t, years)}
        inputMode="decimal"
        value={income}
        onChange={(e) => setIncome(e.target.value)}
      />
      {years !== null && (
        <TextField
          id="account-tax-matured-income"
          label={t('accounts.taxRates.maturedIncome', { years })}
          inputMode="decimal"
          value={maturedIncome}
          onChange={(e) => setMaturedIncome(e.target.value)}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-negative">
          {error}
        </p>
      )}
      {saved && <Saved>{saved}</Saved>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={mut.isPending}>
          {t('save')}
        </Button>
        {/* Back to null, so the account follows `tax.ts` again. */}
        {stated && (
          <Button type="button" variant="ghost" disabled={mut.isPending} onClick={toDefaults}>
            {t('accounts.taxRates.reset')}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
