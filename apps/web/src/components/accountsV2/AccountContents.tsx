import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { holdsLines, LINE_FORM, type AccountRow } from '../../lib/accounts';
import { decimalInput } from '../../lib/decimal';
import { formatEur } from '../../lib/format';
import { formatDate } from '../../lib/prefs';
import { Money } from '../../lib/privacy';
import { formatQty, type PositionRow, type PositionsData } from '../../lib/positions';
import { Button, Card, DateField, Loading, TextField } from '../ui';
import { BalanceHistory } from '../BalanceHistory';
import { HoldingDialog } from '../HoldingRepairForm';
import { PriceAgeMark } from '../PriceFreshness';
import { PriceRefreshButton } from '../PriceRefreshButton';
import { IconPlus } from '../icons';

/**
 * What one account holds, which is the first tab of its own five.
 *
 * Two shapes, because accounts come in two: a PEA, an assurance vie, a CTO or a wallet
 * hold lines, and everything else carries one figure somebody stated and the history of
 * that figure. `holdsLines` is the same answer the tab bar above asks for, so the tabs
 * shown and the content below can never disagree about what kind of account this is.
 *
 * Both shapes are somewhere to act and not only somewhere to look, which is the point
 * of opening an account at all: a line can be added, corrected and deleted here, a price
 * refreshed here, a balance stated and an old one repaired here. Adding is the one act
 * that still leads out, because the form it leads to is the one that creates a line and
 * writing a second one would be a second set of rules about what a quantity may be.
 */
export function AccountContents({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();

  // Everything a write here moves: the account's own figure, the lines it is made of,
  // the totals of every category above it, and the curve the screen leads with. Four
  // keys and not one, because they are four answers computed by four routes.
  const invalidate = () => {
    for (const key of [['accounts'], ['positions'], ['dashboard'], ['balances', account.id]]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {holdsLines(account.type) ? (
        <HeldLines account={account} />
      ) : (
        <StatedBalance account={account} onChanged={invalidate} />
      )}

      {/* An account valued from its lines that also carries a stated balance: the
          valuation route adds the two, so the balance is part of what this account is
          worth and hiding it would leave the figure above unexplained by everything on
          screen. Silent on the accounts that carry none, which is nearly all of them. */}
      {holdsLines(account.type) && account.balanceAsOf !== null && (
        <Card>
          <p className="max-w-prose text-sm text-ink-soft">{t('v2.linesAndBalance')}</p>
          <BalanceHistory accountId={account.id} onChanged={invalidate} />
        </Card>
      )}
    </div>
  );
}

/**
 * The securities held in this account, largest first, each one correctable in place.
 *
 * Read from the same `positions` answer the positions screen reads, filtered to this
 * account: one computation of what a line is worth, whichever screen is asking. A line
 * with no known price shows why rather than a zero, in the words the older screen
 * already uses for it.
 *
 * What a line does not show here is its gain: that is the Performance tab's question,
 * and answering it in two places would be the first of the two to go stale.
 */
function HeldLines({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useQuery({
    queryKey: ['positions'],
    queryFn: () => api.get<PositionsData>('/positions'),
  });
  // The line being corrected, held here and not on the row, so one dialog is drawn for
  // the list rather than one per line. The id and not the row: the write behind the
  // dialog refreshes this query, and a row captured at opening time would go on showing
  // the figures the reader has just corrected.
  const [correcting, setCorrecting] = useState<string | null>(null);

  const lines = useMemo(
    () =>
      (data?.positions ?? [])
        .filter((p) => p.accountId === account.id)
        // Unvalued lines last: a line whose price nobody knows cannot be placed among
        // the others by weight, and putting it first would read as the largest.
        .sort((x, y) => (y.value ?? -1) - (x.value ?? -1)),
    [data, account.id],
  );

  if (isLoading || !data) {
    return (
      <Card>
        <Loading label={t('loading')} />
      </Card>
    );
  }

  const onCorrection = lines.find((it) => it.id === correcting) ?? null;

  return (
    <>
      <Card className="!p-0">
        {lines.length === 0 ? (
          <p className="px-4 py-4 text-sm text-ink-soft">{t('v2.noLines')}</p>
        ) : (
          <ul>
            {lines.map((line) => (
              <li key={line.id} className="border-b border-line last:border-0">
                <HeldLine line={line} account={account} onCorrect={() => setCorrecting(line.id)} />
              </li>
            ))}
          </ul>
        )}
        <AddLine account={account} />
      </Card>

      {onCorrection && (
        <HoldingDialog
          name={onCorrection.name}
          accountId={account.id}
          holdingId={onCorrection.id}
          // The declared state is on the row rather than inside `editable`, exactly as
          // the positions screen passes it: the list reads it too, and a second copy in
          // the payload would be one more thing to keep in step.
          editable={{ ...onCorrection.editable, worthlessAt: onCorrection.worthlessAt }}
          fromLots={onCorrection.quantityFromLots}
          heldQuantity={formatQty(onCorrection.quantity)}
          heldCostBasis={onCorrection.costBasis === null ? '—' : formatEur(onCorrection.costBasis)}
          heldFees={onCorrection.feesTotal === null ? '—' : formatEur(onCorrection.feesTotal)}
          // A deleted line has no row left to correct, so the dialog goes with it.
          onDone={() => setCorrecting(null)}
          onClose={() => setCorrecting(null)}
        />
      )}
    </>
  );
}

/**
 * One held line: what it is, how much of it, what it is worth, and the way in to
 * correcting it.
 *
 * The correction opens here rather than on /positions, which is where it used to send
 * the reader. The reason it did is worth keeping: on a line carrying dated lots the
 * quantity, the amount invested and the fees are all answered by those lots, and the
 * repair form used to say so by pointing at the lot table beside it -- a sentence that
 * names nothing on a tab with no such table. That sentence now names the thread of lots
 * and the Transactions tab of this very account, so it means something wherever it is
 * read, and the form no longer needs the page it was written on.
 */
function HeldLine({
  line: p,
  account,
  onCorrect,
}: {
  line: PositionRow;
  account: AccountRow;
  onCorrect: () => void;
}) {
  const { t } = useTranslation('wealth');

  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="break-words font-medium">
          {p.name}
          {p.ticker && <span className="ml-2 text-xs text-ink-faint">{p.ticker}</span>}
        </p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-ink-faint">
          <span>{t(`positions.kind.${p.kind}`, { defaultValue: p.kind })}</span>
          <span className="tnum">{t('v2.quantityHeld', { qty: formatQty(p.quantity) })}</span>
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="tnum font-medium">
          {p.value !== null ? <Money>{formatEur(p.value)}</Money> : '\u2014'}
        </p>
        {/* One row for everything said about the figure: why it is what it is, the way
            to refresh what it rests on, and the way in to correcting the line. Stacked,
            they left a column of three lonely items taller than the line's own name.
            A row and not a paragraph: `ValueQualifier` below is a `<p>` of its own, and
            a `<p>` inside a `<p>` is a `<p>` the browser closes early, which React said
            so on the console of every account holding lines. */}
        <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 text-xs">
          <ValueQualifier line={p} />
          {!account.archived && (
            <button
              type="button"
              onClick={onCorrect}
              // Named for a reader who hears the controls rather than sees the rows: five
              // "Corriger" in a list are five identical announcements otherwise.
              aria-label={t('v2.correctLineOf', { name: p.name })}
              // The vertical padding is what makes it 44px tall for a thumb, and the
              // negative margins put it back where it would sit without it, like the way
              // back at the top of the screen.
              className="-mr-2 -my-3 rounded-[var(--radius-sm)] px-2 py-3.5 text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              {t('v2.correctLine')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Why the figure beside it is what it is, when that is worth a word: how old the price
 * is, or which of the three reasons there is no price at all. The same three the
 * positions screen names, because they are the same three facts.
 */
function ValueQualifier({ line: p }: { line: PositionRow }) {
  const { t } = useTranslation('wealth');

  if (p.worthlessAt) {
    return (
      <p
        className="text-xs text-ink-soft"
        title={t('freshness.worthlessOn', { date: formatDate(p.worthlessAt) })}
      >
        {t('freshness.worthless')}
      </p>
    );
  }
  if (p.price !== null) {
    return (
      <p className="flex items-center justify-end gap-1.5 text-xs">
        <PriceAgeMark date={p.priceDate} kind={p.kind} />
        <PriceRefreshButton holdingId={p.id} />
      </p>
    );
  }
  if (p.quoteCurrency) {
    // Known, stored, and unusable: there is nothing for the reader to retry here.
    return (
      <p className="text-xs text-negative">
        {t('freshness.quotedIn', { currency: p.quoteCurrency })}
      </p>
    );
  }
  return (
    <p className="flex items-center justify-end gap-1.5 text-xs text-negative">
      {t('freshness.noPrice')}
      <PriceRefreshButton holdingId={p.id} />
    </p>
  );
}

/**
 * The way to add a line to this account, at the foot of the lines it already holds.
 *
 * It is the form the accounts table already links to, with this account preselected,
 * rather than a second one written here: two forms writing the same lines would be two
 * sets of rules about what a quantity may be. Absent on an archived account, which is
 * a closed one, like the same link on the older screen.
 */
function AddLine({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  if (account.archived) return null;

  return (
    <Link
      to={`/ajouter/${LINE_FORM[account.type]}?account=${account.id}`}
      className="flex items-center gap-2 border-t border-line px-4 py-3 text-sm font-medium text-brand transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
    >
      <IconPlus width={16} height={16} />
      {t('manager.actionAddLine')}
    </Link>
  );
}

/**
 * An account whose value is a figure somebody typed: that figure's history, and the way
 * to state a new one.
 *
 * A current account, a livret, a loan, a property, an object: no source will ever
 * refresh any of them, so the only thing that keeps such an account true is a reader
 * stating the balance again. That is the act this tab exists for, and it had no home
 * before: the balance of a current account could only be re-stated through the edit
 * dialog of the older screen, which is a dialog about the account's name.
 */
function StatedBalance({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const mut = useMutation({
    mutationFn: (balance: string) => api.post(`/accounts/${account.id}/balance`, { balance, date }),
    onSuccess: () => {
      setSaved(true);
      setAmount('');
      void qc.invalidateQueries({ queryKey: ['balances', account.id] });
      onChanged();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const submit = () => {
    setError(null);
    setSaved(false);
    const balance = decimalInput(amount);
    // The two shapes the API accepts, checked here so the reader is told which of the
    // two they got wrong rather than handed one 400 for both.
    if (balance === undefined || !/^-?\d+(\.\d{1,2})?$/.test(balance)) {
      return setError(t('balances.badAmount'));
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError(t('balances.badDate'));
    mut.mutate(balance);
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">{t('v2.balanceTitle')}</h2>
          <p className="mt-1 max-w-prose text-xs text-ink-faint">{t('v2.balanceHint')}</p>
        </div>
        {!account.archived && (
          <Button
            variant="outline"
            aria-expanded={open}
            onClick={() => {
              setOpen((it) => !it);
              setError(null);
              setSaved(false);
            }}
          >
            {t('v2.balanceAdd')}
          </Button>
        )}
      </div>

      {open && (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DateField
            id="v2-balance-date"
            label={t('balances.date')}
            value={date}
            onChange={setDate}
          />
          <TextField
            id="v2-balance-amount"
            label={t('balances.amount')}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-sm text-negative">
              {error}
            </p>
          )}
          {saved && (
            <p role="status" className="text-sm text-positive">
              {t('v2.balanceSaved')}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={mut.isPending}>
              {t('save')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      )}

      {/* The dated balances, each one repairable, from the component the edit dialog
          already uses. It draws nothing when the account carries none, which is why the
          sentence below is what an empty account says instead. */}
      <BalanceHistory accountId={account.id} onChanged={onChanged} />
      {account.balanceAsOf === null && (
        <p className="mt-4 border-t border-line pt-4 text-sm text-ink-soft">{t('v2.noBalance')}</p>
      )}
    </Card>
  );
}
