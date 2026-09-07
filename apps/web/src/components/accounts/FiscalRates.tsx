import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { defaultTaxRates, taxMaturityYears, taxRatesFor, TAX_RATES_YEAR } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { holdsLines } from '../../lib/accounts';
import { decimalInput } from '../../lib/decimal';
import { formatPercent } from '../../lib/format';
import { Button, Card, TextField } from '../ui';

/**
 * What Badlen assumes this account's gains are taxed at, and the reader's way to say
 * otherwise.
 *
 * The rates it shows are the shipped defaults (`@badlen/shared`, `tax.ts`) until the reader
 * corrects one, and an account nobody has touched is estimated with exactly those -- which
 * is the whole contract of this card. It exists because the ordinary case is not
 * everybody's, and because none of the facts that decide which case a reader is in is one
 * this application holds or could hold: the day each premium was paid into an
 * assurance-vie, the household the annual allowance is computed for, the total paid across
 * every contract they hold anywhere. Modelling those would be a different product; letting
 * the reader state the rate that follows from them is one field each.
 *
 * Three rates and not one, because they do not move together. A finance law moves the
 * social levies; an allowance that covers the whole gain moves the income tax to zero
 * without touching the levies; premiums past 150 000 EUR move the matured rate alone. Each
 * is stated on its own: a reader correcting one leaves the other two columns null, and null
 * there means "the ordinary case" and never a rate of zero -- a distinction that matters
 * here more than anywhere, since zero is a real answer a reader may want to give.
 *
 * Two gestures cut across that, and both are in the form's own docblock, below. On an
 * envelope with no threshold the matured rate travels with the income rate, because
 * `tax.ts` has the two be one number where there is no "after". And taking a correction
 * back is the opposite gesture and clears all three at once.
 *
 * It sits on the account's own tab beside the ceiling on its payments and the sheet of what
 * it is, which is where this account's facts already live, rather than in a settings screen
 * of its own: the estimate it drives is a few centimetres above.
 *
 * Absent on every account whose value is a stated balance. A livret and a flat hold no
 * line, show no latent gain and produce no estimate, so a rate there would be a setting
 * with nothing to set.
 *
 * Drawn, on the other hand, on an account that holds lines and shows no estimate today --
 * one freshly opened, one whose every line is under water -- and its sentence is written
 * to be true there. `FiscalEstimate` draws nothing without a positive latent gain, and a
 * card that pointed at "the estimate above" would then be pointing at nothing; but a rate
 * the reader can only reach once they are in the money is a rate they cannot state before
 * they buy. So the card stays and says what Badlen estimates this account with, which is
 * as true of an empty PEA as of a full one.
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
  // One decimal, in the reader's punctuation, through the app's own percentage: a tax rate
  // has exactly that much precision -- 17,2 and 18,6 and 7,5 -- and a figure written here
  // any other way would not look like the ones the estimate above quotes.
  const pct = (value: number) => formatPercent(value, 1);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">{t('accounts.taxRates.title')}</h2>
          {/* Which of the two states this card is in, and -- while it is in the first --
              the year the shipped rates are those of. A default with no millésime is a
              figure a reader cannot date, and dating it is the difference between an
              estimate that stands behind its number and one that merely has one.

              The offer to correct them is a clause of its own, and it is dropped on a
              closed account, where the button beside it is dropped too. An archived
              account is read and never written -- the rule the whole tab keeps -- and a
              sentence that went on inviting a correction would be pointing at a door that
              is not there. */}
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

      {/* The three figures as a list rather than as a sentence: they are what the estimate
          multiplies a latent gain by, and a reader checking their own case reads them one
          at a time. The matured rate is drawn only where there is a threshold to be past. */}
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

      {/* Why the figures above are a default and not a rule. It says what Badlen cannot
          know and stops there: the offer to correct is made once, above, where the button
          that honours it stands.

          What it cannot know is not the same on every envelope, and the paragraph is built
          out of the clauses this one has earned rather than written once for all four. The
          household applies everywhere: it decides whether a reader takes the flat rate or
          the progressive scale. The day each premium was paid -- the reform turns on 27
          September 2017 and on that day, not on the day the contract was opened -- and the
          total paid across every contract they hold anywhere are facts about an
          assurance-vie and about nothing else here. A compte-titres or a crypto wallet is
          taxed flat, and telling its reader that those facts decide their real rate would
          be quoting another envelope's rules at them.

          The annual allowance is not named here, though it is one more thing Badlen cannot
          know. It qualifies an amount, and the amount is on the estimate above: the reserve
          is written there, once, beside the figure it makes too high.

          The clause naming the ordinary case is conditional for the same reason the offer
          above it is: once the reader has stated a rate, the figures listed are theirs, and
          a paragraph still calling them the ordinary case would deny two lines below what
          the heading had just said. */}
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

/**
 * One applied rate as the box that corrects it opens on, rounded to the decimal the box
 * accepts.
 *
 * Only ever different from the stored figure on a value that did not come from this form:
 * a rate restored from a hand-edited export, or one sent straight to the route, which
 * both hold four decimals. Prefilling such a value raw would open the form on a figure its
 * own check refuses, and the reader would be told "at most one decimal" about a number
 * the application typed for them.
 */
function typed(rate: number): string {
  return String(Math.round(rate * 10) / 10);
}

/**
 * What to call the income-tax rate that applies before the threshold, in the list and on
 * the field that corrects it.
 *
 * Bare on an envelope with no threshold, because there is no other income-tax rate there
 * for it to be told apart from. Dated on an envelope that carries one, in both states of
 * it: the reader of a PEA past five years would otherwise read "Impôt sur le revenu
 * 12,8 %" a few centimetres under an estimate applying 0 %, and nothing on either line
 * would say which of the two figures is theirs. Held in one function so the list and the
 * field cannot come to call the same rate by two names.
 */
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
 * The form that corrects the rates, and the way back to the shipped ones.
 *
 * The fields open on what is applied today rather than empty, which is the opposite of the
 * balance forms on this tab and for the opposite reason: those ask for a new statement of
 * a running total, where a prefilled box invites a reader to add this year's figure to one
 * that already contains it. This one asks for a rate, the reader is correcting one term of
 * three, and starting from what is applied is what lets them change 17,2 to 15,5 without
 * having to look up and retype the two they agree with.
 *
 * Only what the reader moved is sent. A box left on the figure that already applies stays
 * out of the body, so its column stays null and that rate goes on following the shipped
 * table. This is the whole point of three columns rather than one: a reader correcting
 * their social levies has said nothing about their income tax, and writing today's income
 * tax into their row on the strength of that would take the account out of the table for
 * good -- the next finance law would move `tax.ts` while this row went on quoting the old
 * figure under the words "the rates you entered". Thirteen copies of a rate is the problem
 * this card exists to end, and a row of the database is a harder copy to correct than a
 * file. The same rule makes an untouched Save a no-op instead of a silent switch from "the
 * rates in force" to "the rates you entered".
 *
 * Two couplings survive it. On an envelope with no threshold the matured rate travels with
 * the income rate, because `tax.ts` has the two be one number where there is no "after".
 * And "back to the default" clears all three at once, which is the opposite gesture and
 * still right: a rate half-corrected and half-inherited is a state nobody can read off
 * this card.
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
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  // A percentage between zero and a hundred, checked here so the reader is told which of
  // the three fields is wrong rather than handed one 400 for all of them. Zero is allowed
  // and means zero.
  //
  // One decimal, which is tighter than the column behind it (`Decimal(9,4)`) and than the
  // route in front of it (`PERCENT` in common/decimal-input.ts), and deliberately: a tax
  // rate has one decimal -- 17,2 and 18,6 and 7,5 -- and every surface that quotes one
  // rounds to that. A field that swallowed 17,25 would apply 30,05 % to the gain while the
  // card listed 17,3 % and the assumption line read 30,1 %, so the figure shown would stop
  // being the figure applied, which is the one thing this card exists to guarantee.
  //
  // The bound stops here and is not carried into the route. Two paths still reach the
  // column with more decimals than this -- a hand-edited export restored through data-io,
  // and a direct PATCH -- and neither is a path this application produces. A decimal shape
  // of its own on those three fields, with its message in two languages, would be
  // machinery guarding a door nobody walks through; what a value from there does reach is
  // the box above, which is why the box opens on the figure rounded rather than raw.
  const rate = (typed: string) => {
    const value = decimalInput(typed);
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
    // An envelope with no threshold has no far side for a second income rate to apply to,
    // which is why the field above is not drawn on one and why `tax.ts` has the two
    // figures be the same number there. Sending what the undrawn field happens to hold
    // would store a rate the reader was never shown and never agreed to.
    const nextMatured = years === null ? nextIncome : rate(maturedIncome);
    if (nextSocial === undefined || nextIncome === undefined || nextMatured === undefined) {
      return setError(t('accounts.taxRates.badRate'));
    }
    // Compared as numbers and not as text: the box opens on the applied figure rounded to
    // the decimal it accepts, so "17" and "17.0" are the same answer and neither is a
    // correction of 17,2.
    const body: Record<string, string> = {};
    if (Number(nextSocial) !== applied.socialPct) body.taxSocialPct = nextSocial;
    if (Number(nextIncome) !== applied.incomePct) body.taxIncomePct = nextIncome;
    if (Number(nextMatured) !== applied.maturedIncomePct) body.taxMaturedIncomePct = nextMatured;
    // Nothing moved: no request, and a line that says so. An empty PATCH would touch the
    // row's `updatedAt` without a column changing, and "Rates saved" over a card still
    // reading "the rates in force in 2026" would be the card denying in one line what it
    // had just announced in another. The form stays open with its answer in it, because a
    // reader told nothing at all wonders whether it went through.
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
      // The same bound the sheet and the ceiling form take: the longest thing typed here
      // is four characters, and a field stretched across a 1280px card is a target with
      // nothing in it.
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
      {saved && (
        <p role="status" className="text-sm text-positive">
          {saved}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={mut.isPending}>
          {t('save')}
        </Button>
        {/* Taking the correction back, which has to be possible or the first typo is
            permanent -- and which is not the same gesture as typing the default figure in:
            this one puts the columns back to null, so the account follows the shipped
            table again the next time a finance law moves it. */}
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
