import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  compareAmounts,
  contributionCapEur,
  progressRatio,
  subtractAmounts,
  PEA_PME_CONTRIBUTION_CAP_EUR,
} from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { LoadError } from '../LoadError';
import type { AccountRow } from '../../lib/accounts';
import { decimalInput } from '../../lib/decimal';
import { formatEur } from '../../lib/format';
import { formatDate } from '../../lib/prefs';
import { Money, MoneyText } from '../../lib/privacy';
import { ValueAgeMark } from '../ValueAge';
import { Button, Card, Loading, TextField } from '../ui';

/**
 * What is left of the 150 000 EUR a PEA may be paid, without pretending to know it.
 *
 * The ceiling is on the **versements** and not on the value. Capital gains and dividends
 * reinvested inside the plan consume none of it, so a PEA worth 300 000 EUR is an
 * ordinary PEA and has overrun nothing. Drawing the account's own figure against the
 * ceiling would therefore be a wrong statement about tax law, on a screen a reader may
 * act on, and it is the one thing this card must never do -- which is why nothing here
 * reads `valueEur` at all.
 *
 * And Badlen cannot compute the right figure either. It stores buy orders, which are not
 * payments in either direction: an order paid for with the proceeds of a sale made inside
 * the plan moved no money in, and a versement waiting in the compte espèces bought
 * nothing and appears in no order. The owner's own PEA carries 24 orders and not one
 * recorded payment. So the amount is stated by the reader, maintained by the reader, and
 * until they state one the card says it does not know rather than guessing.
 *
 * The orders are still offered, as a starting point and named as one: the form shows what
 * they add up to, how many they are and the span they cover, says in what two directions
 * that sum is wrong, and fills the field with it only when the reader asks. A proposed
 * figure is not a computed figure, and the difference is what the wording is for.
 *
 * It lives on the Détails tab, beside the sheet of what the account is and the cash it
 * holds: those are the account's own facts, this is one more, and it is the tab a reader
 * opens to read their plan rather than its lines. Absent, entirely, on every account
 * whose type has no ceiling -- `contributionCapEur` decides, and it answers for `pea` and
 * nothing else.
 */
export function ContributionCap({
  account,
  onChanged,
}: {
  account: AccountRow;
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const cap = contributionCapEur(account.type);
  const [open, setOpen] = useState(false);
  // Null until the reader states one, and that null is the whole point: a zero here would
  // be "nothing paid in", which is a different answer from "not told" and one this
  // application has no way to arrive at.
  const paid = account.contributionsEur ?? null;

  if (cap === null) return null;

  const capLabel = formatEur(cap, { decimals: 0 });
  const over = paid !== null && compareAmounts(paid, cap) > 0;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">{t('accounts.cap.title')}</h2>
          {paid === null ? (
            <p className="mt-1 measure-line text-sm text-ink-soft">{t('accounts.cap.unknown')}</p>
          ) : (
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
              <span className="tnum text-xl font-semibold">
                <Money>{t('accounts.cap.paid', { amount: formatEur(paid) })}</Money>
              </span>
              {/* The age of the reader's own statement, in the words every stated figure
                  in this app is aged in. It is the age of what they said, not of a
                  refresh: nothing will ever refresh this, which is exactly why it has to
                  be visible that a total stated in January is a January total. */}
              <ValueAgeMark date={account.contributionsStatedAt ?? null} />
            </p>
          )}
        </div>
        {!account.archived && (
          <Button variant="outline" aria-expanded={open} onClick={() => setOpen((it) => !it)}>
            {t(paid === null ? 'accounts.cap.state' : 'accounts.cap.update')}
          </Button>
        )}
      </div>

      {paid !== null && <CapMeter paid={paid} cap={cap} capLabel={capLabel} over={over} />}

      <p className="mt-3 measure-note text-xs text-ink-faint">
        {t('accounts.cap.why', { cap: capLabel })}{' '}
        {/* The neighbouring ceiling the sentence names, read from the shared table rather
            than spelled in both locale files: the two used to be two literals, and the day
            the PEA-PME becomes a type of its own they would have moved apart. */}
        {t('accounts.cap.peaPme', {
          peaPme: formatEur(PEA_PME_CONTRIBUTION_CAP_EUR, { decimals: 0 }),
        })}
      </p>

      {open && (
        <StateContributions
          account={account}
          paid={paid}
          onDone={() => setOpen(false)}
          onChanged={onChanged}
        />
      )}
    </Card>
  );
}

/**
 * How much of the ceiling the stated payments take, and what is left of it.
 *
 * A bar and the two figures the bar is between, in the shape a goal already uses on this
 * app: a reader who has read one has read the other. It measures the stated payments and
 * nothing else, and it is `aria-hidden` because the sentence under it says the same thing
 * in words -- a progress bar announced as "72 %" beside a figure it is not the percentage
 * of is a second reading of the ceiling nobody asked for.
 *
 * An overrun is said and not sounded: same ink, same bar, one sentence naming the amount.
 * Paying more than 150 000 EUR into a PEA is a thing to know and to sort out with the
 * bank, not an error the reader made in this application, and a red panel here would be
 * this screen shouting about somebody else's ledger.
 */
function CapMeter({
  paid,
  cap,
  capLabel,
  over,
}: {
  paid: string;
  cap: number;
  capLabel: string;
  over: boolean;
}) {
  const { t } = useTranslation('wealth');
  const ratio = progressRatio(paid, cap) ?? 0;

  return (
    <>
      <div aria-hidden className="mt-4 h-2 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full bg-brand transition-[width] duration-300"
          style={{ width: `${Math.round(ratio * 100)}%` }}
        />
      </div>
      <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
        <span className="text-ink">
          <MoneyText>
            {over
              ? t('accounts.cap.over', { amount: formatEur(subtractAmounts(paid, cap)) })
              : t('accounts.cap.left', { amount: formatEur(subtractAmounts(cap, paid)) })}
          </MoneyText>
        </span>
        <span className="text-ink-faint">
          <MoneyText>{t('accounts.cap.ceiling', { amount: capLabel })}</MoneyText>
        </span>
      </p>
    </>
  );
}

/**
 * The form that states the total, and the estimate it offers to start from.
 *
 * The field opens empty rather than carrying the stored figure, exactly like the balance
 * forms of this tab: what is being typed is a new statement of the total to date, and a
 * prefilled box invites a reader to add this year's payment to a figure that already
 * includes it. The stored one is right above, in full, to be read while typing.
 *
 * The estimate is fetched only once this form is open. It walks every order of the
 * account, which is work nobody asked for while the card is merely being read.
 */
function StateContributions({
  account,
  paid,
  onDone,
  onChanged,
}: {
  account: AccountRow;
  paid: string | null;
  onDone: () => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: (contributions: string) => api.patch(`/accounts/${account.id}`, { contributions }),
    onSuccess: (_data, contributions) => {
      setSaved(contributions === '' ? t('accounts.cap.cleared') : t('accounts.cap.saved'));
      setAmount('');
      onChanged();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const submit = () => {
    setError(null);
    setSaved(null);
    // The spaces a six-figure amount is grouped with, dropped before anything else. This
    // field asks for a total in the tens of thousands and the estimate right above it is
    // written "43 104,00 €", so a reader typing their own figure types it grouped -- with
    // an ordinary space, a non-breaking one or the narrow one a copy off this very screen
    // brings along. No digit is touched, and `decimalInput` does the rest.
    const value = decimalInput(amount.replace(/[\s\u00a0\u202f]/g, ''));
    if (value === undefined || !/^\d+(\.\d{1,2})?$/.test(value)) {
      return setError(t('accounts.cap.badAmount'));
    }
    mut.mutate(value);
  };

  return (
    <form
      // The same bound the account's own sheet form takes, for the same reason: the
      // longest thing typed here is six digits, and a field stretched across a 1280px
      // card is a target with nothing in it.
      className="mt-4 flex max-w-md flex-col gap-3 border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextField
        id="account-contributions-amount"
        label={t('accounts.cap.amount')}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <FromOrders account={account} onUse={setAmount} />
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
        {/* Taking the figure back, which has to be possible or the first typo is
            permanent. It puts the card back to saying it does not know, which is a true
            state and not an empty one. */}
        {paid !== null && (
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
            {t('accounts.cap.clear')}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

/** What the route answers about the orders of one account. See its comment in the API. */
interface ContributionEstimate {
  amountEur: string;
  orders: number;
  otherCurrencyOrders: number;
  from: string | null;
  to: string | null;
}

/**
 * The starting point the orders can offer, and the two reasons it is not the answer.
 *
 * Everything about this block says "proposal": it names what it is made of (how many
 * orders, over what span), says in which direction it is wrong and why, and puts the
 * figure in the field only when the reader presses the button. A card that filled the box
 * on opening would have made a legal figure up on the reader's behalf, and the difference
 * between a figure proposed and a figure computed is the whole of this task.
 */
function FromOrders({ account, onUse }: { account: AccountRow; onUse: (value: string) => void }) {
  const { t } = useTranslation('wealth');
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.contributionsEstimate(account.id),
    queryFn: () => api.get<ContributionEstimate>(`/accounts/${account.id}/contributions/estimate`),
  });

  if (isError && !data)
    return <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />;
  if (isLoading) return <Loading label={t('loading')} />;
  if (!data) return null;
  if (data.orders === 0) {
    return <p className="measure-line text-xs text-ink-faint">{t('accounts.cap.estimateNone')}</p>;
  }

  return (
    <div className="flex flex-col items-start gap-2 rounded-lg bg-surface-2 p-3">
      <p className="measure-line text-sm">
        <MoneyText>
          {t('accounts.cap.estimate', {
            count: data.orders,
            amount: formatEur(data.amountEur),
            from: formatDate(data.from!),
            to: formatDate(data.to!),
          })}
        </MoneyText>
      </p>
      <p className="measure-note text-xs text-ink-faint">
        {t('accounts.cap.estimateWhy')}
        {data.otherCurrencyOrders > 0 && (
          <> {t('accounts.cap.estimateOtherCurrency', { count: data.otherCurrencyOrders })}</>
        )}
      </p>
      <Button variant="outline" type="button" onClick={() => onUse(data.amountEur)}>
        <MoneyText>
          {t('accounts.cap.estimateUse', { amount: formatEur(data.amountEur) })}
        </MoneyText>
      </Button>
    </div>
  );
}
