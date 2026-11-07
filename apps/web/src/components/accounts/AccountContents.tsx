import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { hasCashPocket } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { invalidateAccount } from '../../lib/invalidate';
import { LoadError } from '../LoadError';
import { holdsLines, LINE_FORM, type AccountRow } from '../../lib/accounts';
import { decimalInput } from '../../lib/decimal';
import { activeLocale, formatEur } from '../../lib/format';
import { formatDate } from '../../lib/preferences';
import { ASSET_CLASS_COLOR } from '../../lib/assetClasses';
import { formatQty, type PositionRow, type PositionsData } from '../../lib/positions';
import {
  Button,
  Card,
  DateField,
  DialogShell,
  Loading,
  Saved,
  SectionTitle,
  TextField,
} from '../ui';
import { renderDateInput } from '../../lib/date';
import { BalanceHistory } from '../BalanceHistory';
import { PriceAgeMark } from '../PriceFreshness';
import { PriceRefreshButton } from '../PriceRefreshButton';
import { IconPlus } from '../icons';
import { AssetsTable } from './AssetsTable';
import { LISTS_LINES } from '../../lib/wealthScreen';

import { LinePanel, useOpenedLine } from './LinePanel';
import { LineRepairDialog } from './LineRepairDialog';
import { linesAsAssets } from './assets';
import { useDialogFocus } from '../../lib/useDialogFocus';

/**
 * What one account holds, in the two shapes accounts come in: a PEA, an assurance vie, a
 * CTO or a wallet hold lines, and everything else carries one figure somebody stated and
 * the history of that figure. `holdsLines` is the same answer the tab bar asks for, so the
 * tabs and the content cannot disagree about what kind of account this is.
 *
 * Both shapes are somewhere to act and not only somewhere to look. Adding a line is the
 * one act that leads out, because writing a second form would be a second set of rules
 * about what a quantity may be.
 */
export function AccountContents({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();

  const invalidate = () => invalidateAccount(qc, account.id);

  return (
    <div className="flex flex-col gap-4">
      {holdsLines(account.type) ? (
        <HeldLines account={account} onChanged={invalidate} />
      ) : (
        /* The whole of this tab on such an account. The account's own facts are on
           Réglages, where every account has them and not only the ones holding no line. */
        <StatedBalance account={account} onChanged={invalidate} />
      )}

      {/* An envelope that carries a pocket carries it as a row of the table above, its own
          pencil stating a new figure (see `CashRowDialog`). What is left here is the
          account holding lines AND a stated balance without a pocket, where the valuation
          adds the two and hiding the balance would leave the figure above unexplained. */}
      {holdsLines(account.type) && !hasCashPocket(account.type) && account.balanceAsOf !== null && (
        <Card>
          <p className="measure-line text-sm text-ink-soft">{t('accounts.linesAndBalance')}</p>
          <BalanceHistory accountId={account.id} onChanged={invalidate} />
        </Card>
      )}
    </div>
  );
}

/**
 * The id of the cash row of the table below: a word no holding id can be, since those are
 * cuids.
 */
const CASH_ROW = 'cash';

/**
 * The securities held in this account, as the same table of assets the category above it
 * draws, one level down. Read from the same `positions` answer the positions screen reads:
 * one computation of what a line is worth, whichever screen is asking.
 *
 * Two of the table's columns are answered differently here:
 *
 *  - the gain is what the units are worth against what they cost, not the account's
 *    performance, which is a rate over a period and belongs to the tab of that name;
 *  - there is no Var. YTD at all, and the column is absent rather than empty: the stored
 *    history breaks a day down by category and by nothing finer, so inventing a per-line
 *    curve here would be a second valuation rule beside `historyValuer`.
 *
 * Each row carries two doors. The name opens the line's own panel, a reading of it; the
 * pencil opens the figures somebody declared about it, the only door onto them in the
 * product. A dated order is neither: it is a movement of the account, recorded and
 * corrected on the Mouvements tab.
 */
function HeldLines({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const { t } = useTranslation('wealth');
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.positions(),
    queryFn: () => api.get<PositionsData>('/positions'),
  });
  // Held here and not on the row, so one dialog of each is drawn for the list rather than
  // one per line. The id and not the row: every write refreshes this query, and a row
  // captured at opening time would go on showing the figures the reader just changed.
  const [opened, openLine, closeLine] = useOpenedLine();
  const [correcting, setCorrecting] = useState<string | null>(null);

  // The lines of this account alone, kept rather than derived twice: the table draws
  // them and the tax estimate under it reads the very same gains.
  const lines = useMemo(
    () => (data?.positions ?? []).filter((p) => p.accountId === account.id),
    [data, account.id],
  );

  const rows = useMemo(() => {
    const held = linesAsAssets(
      lines,
      () => ASSET_CLASS_COLOR[account.assetClass],
      (kind) => t(`positions.kind.${kind}`, { defaultValue: kind }),
      {
        heldQuantity: (qty) => t('accounts.quantityHeld', { qty: formatQty(qty) }),
        openLine: t('accounts.openLine'),
      },
    );
    /* The cash is a row of this table, so the total under it answers "what is in this
       account" instead of leaving two figures for the reader to add up.

       Three columns stay empty on it: a pocket of euros has no quantity, no unit price
       and no gain: it is money, not a holding that grew. `AssetsTable` draws nothing
       for a null rather than a dash, which is the difference between "this row has no
       such figure" and "this figure is zero". */
    if (!hasCashPocket(account.type)) return held;
    return [
      ...held,
      {
        id: CASH_ROW,
        name: t('accounts.cash.title'),
        subtitle: null,
        mark: { kind: CASH_ROW, ticker: null },
        typeKey: CASH_ROW,
        typeLabel: t('accounts.cash.title'),
        /* The account's own hue, like every other row of this table, and not the cash
           one. The ring beside it divides one account into shades of a single colour,
           that is what makes its arcs read as parts of one thing, so a blue dot here
           and a green arc there would be the same pocket in two colours on one screen.
           What tells this row from a holding is its name and the three columns it leaves
           empty, which is a difference the reader can read. */
        color: ASSET_CLASS_COLOR[account.assetClass],
        institution: null,
        value: account.cashEur ?? '0',
        gainAbs: null,
        gainPct: null,
        gainBase: null,
        ytdAbs: null,
        ytdPct: null,
        ytdBase: null,
        spark: null,
        to: null,
        toLabel: null,
        archived: account.archived,
        /* Counted in the value above and not in the badge beside it: this is money in a
           pocket, not a line the account holds. So an account with one holding and a
           pocket says "1 ligne" over two rows, which is the right answer to the question
           the badge asks, how many lines does this account hold, and the wrong answer
           to "how many rows are under me", which nothing asks. */
        counted: false,
      },
    ];
  }, [lines, account, t]);

  if (isError && !data) {
    return (
      <Card>
        <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
      </Card>
    );
  }

  if (isLoading || !data) {
    return (
      <Card>
        <Loading label={t('loading')} />
      </Card>
    );
  }

  const onSheet = data.positions.find((it) => it.id === opened) ?? null;
  const onCorrection = data.positions.find((it) => it.id === correcting) ?? null;

  return (
    <>
      <AssetsTable
        rows={rows}
        label={t('accounts.tab.lines')}
        holds={LISTS_LINES}
        storageKey="badlen:accounts:assets:account"
        withInstitution={false}
        emptyLabel={t('accounts.noLines')}
        valueNote={(row) => <LineValueNote line={row.id} lines={data.positions} />}
        // The name of the line is the way into what it has been worth and what it holds,
        // opened here rather than on a page of every line. An archived account is read and
        // not written, and its rows stay text.
        onOpenRow={account.archived ? undefined : (row) => openLine(row.id)}
        // And the pencil beside it is the way into what was declared about the line. Two
        // controls because they are two questions; the table draws neither on a row held in
        // a closed account.
        /* The pencil of the cash row states a new balance; the pencil of a line opens
           the seven figures declared about it. One control, two answers, because the
           row says which kind of thing it is. */
        onRepairRow={account.archived ? undefined : (row) => setCorrecting(row.id)}
        footer={<AddLine account={account} />}
      />

      {onSheet && (
        <LinePanel
          name={onSheet.name}
          kind={onSheet.kind}
          ticker={onSheet.ticker}
          contract={onSheet.contract}
          holdingId={onSheet.id}
          onClose={closeLine}
        />
      )}

      {/* The pencil of the cash row: the form and the dated history it repairs outlived
          the card that first held them. */}
      {correcting === CASH_ROW && (
        <CashRowDialog
          account={account}
          onChanged={onChanged}
          onClose={() => setCorrecting(null)}
        />
      )}

      {onCorrection && (
        <LineRepairDialog
          name={onCorrection.name}
          kind={onCorrection.kind}
          ticker={onCorrection.ticker}
          contract={onCorrection.contract}
          accountId={account.id}
          holdingId={onCorrection.id}
          // The declared state is on the row rather than inside `editable`, exactly as
          // the positions screen passes it: the list reads it too, and a second copy in
          // the payload would be one more thing to keep in step.
          editable={{ ...onCorrection.editable, worthlessAt: onCorrection.worthlessAt }}
          fromLots={onCorrection.quantityFromLots}
          feesFromLots={onCorrection.feesFromLots}
          heldQuantity={formatQty(onCorrection.quantity)}
          heldCostBasis={
            onCorrection.costBasis === null ? '\u2014' : formatEur(onCorrection.costBasis)
          }
          heldFees={onCorrection.feesTotal === null ? null : formatEur(onCorrection.feesTotal)}
          // A deleted line has no row left to correct, so the dialog goes with it.
          onDone={() => setCorrecting(null)}
          onClose={() => setCorrecting(null)}
        />
      )}
    </>
  );
}

/** The qualifier that belongs under one line's figure, found back by the row's id. */
function LineValueNote({ line, lines }: { line: string; lines: PositionRow[] }) {
  const found = lines.find((it) => it.id === line);
  if (!found) return null;
  return (
    <span className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 text-xs">
      <ValueQualifier line={found} />
    </span>
  );
}

/**
 * Why the figure beside it is what it is, when that is worth a word: how old the price
 * is, or which of the three reasons there is no price at all. The same three the
 * positions screen names, because they are the same three facts.
 */
function ValueQualifier({ line: p }: { line: PositionRow }) {
  const { t } = useTranslation('wealth');

  // Every branch is a `span`: this hangs inside a table cell that already holds the
  // figure and inside the amount of a record, both phrasing content, and a `<p>` there
  // is a `<p>` the browser closes early.
  if (p.worthlessAt) {
    return (
      <span
        className="text-xs text-ink-soft"
        title={t('freshness.worthlessOn', { date: formatDate(p.worthlessAt) })}
      >
        {t('freshness.worthless')}
      </span>
    );
  }
  if (p.price !== null) {
    return (
      <span className="flex items-center justify-end gap-1.5 text-xs">
        <PriceAgeMark date={p.priceDate} kind={p.kind} />
        <PriceRefreshButton holdingId={p.id} />
      </span>
    );
  }
  if (p.quoteCurrency) {
    // Known, stored, and unusable: there is nothing for the reader to retry here.
    return (
      <span className="text-xs text-negative">
        {t('freshness.quotedIn', { currency: p.quoteCurrency })}
      </span>
    );
  }
  return (
    <span className="flex items-center justify-end gap-1.5 text-xs text-negative">
      {t('freshness.noPrice')}
      <PriceRefreshButton holdingId={p.id} />
    </span>
  );
}

/**
 * The way to add a line to this account, at the foot of the lines it already holds.
 *
 * It is the form the accounts table already links to, with this account preselected,
 * rather than a second one written here: two forms writing the same lines would be two
 * sets of rules about what a quantity may be. Absent on an archived account, which is
 * a closed one.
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
      {t('accounts.addLine')}
    </Link>
  );
}

/**
 * An account whose value is a figure somebody typed: that figure's history, and the way
 * to state a new one.
 *
 * A current account, a livret, a loan, a property, an object: no source will ever
 * refresh any of them, so the only thing that keeps such an account true is a reader
 * stating the balance again. That is the act this tab exists for.
 */
function StatedBalance({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const { t } = useTranslation('wealth');

  return (
    <Card>
      <StateABalance
        account={account}
        onChanged={onChanged}
        idPrefix="account-balance"
        title={t('accounts.balanceTitle')}
        hint={t('accounts.balanceHint')}
        addLabel={t('accounts.balanceAdd')}
        amountLabel={t('balances.amount')}
        savedKey="accounts.balanceSaved"
      />

      {/* The dated balances, each one repairable, from the component the edit dialog
          already uses. It draws nothing when the account carries none, which is why the
          sentence below is what an empty account says instead. */}
      <BalanceHistory accountId={account.id} onChanged={onChanged} />
      {account.balanceAsOf === null && (
        <p className="mt-4 border-t border-line pt-4 text-sm text-ink-soft">
          {t('accounts.noBalance')}
        </p>
      )}
    </Card>
  );
}

/**
 * The cash of an envelope, stated and repaired, in a dialog opened from the row that
 * carries it.
 *
 * It holds exactly what the card it replaces held: the same `StateABalance` form, on the
 * same route, with the same two refusals, and the same dated history under it. What
 * changed is where the reader reaches it from: the row of the table whose figure it is,
 * instead of a card of its own under that table. Nothing about a pocket at zero is lost,
 * which was that card's whole point: the row is drawn on every envelope that has a
 * pocket, whether or not there is a euro on it.
 */
function CashRowDialog({
  account,
  onChanged,
  onClose,
}: {
  account: AccountRow;
  onChanged: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const panel = useDialogFocus<HTMLDivElement>(onClose);
  const empty = account.balanceAsOf === null;

  return (
    <DialogShell onClose={onClose}>
      {/* Named by the form's own heading rather than by a second copy of it: the card
          this dialog replaces already draws that title, and two of them are one thing
          announced twice. */}
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t('accounts.cash.title')}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <StateABalance
          account={account}
          onChanged={onChanged}
          idPrefix="account-cash"
          title={t('accounts.cash.title')}
          hint={empty ? t('accounts.cash.none') : t('accounts.cash.hint')}
          addLabel={t('accounts.cash.add')}
          amountLabel={t('accounts.cash.amount')}
          savedKey="accounts.cash.saved"
        />
        <BalanceHistory
          accountId={account.id}
          onChanged={onChanged}
          heading={{ title: t('accounts.cash.historyTitle'), hint: t('accounts.cash.historyHint') }}
        />
        <div className="mt-5 flex justify-end">
          <Button variant="outline" onClick={onClose}>
            {t('accounts.cash.close')}
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}

/**
 * The one way to state a dated balance on an account, wherever that balance is read.
 *
 * Two cards ask for it, the one where the figure is the account and the one where it
 * is the cash beside its lines, and they ask through the same route, with the same two
 * checks on what was typed and the same two refusals. What each of them chooses is the
 * wording: a livret is asked for its balance and a PEA for its espèces, and only the
 * words differ, so only the words are props.
 *
 * `idPrefix` is what keeps the two labels pointing at their own fields: one account
 * draws one of these, but a `for` attribute is a promise about the whole document.
 */
function StateABalance({
  account,
  onChanged,
  idPrefix,
  title,
  hint,
  addLabel,
  amountLabel,
  savedKey,
  children,
}: {
  account: AccountRow;
  onChanged: () => void;
  idPrefix: string;
  title: string;
  hint: string;
  addLabel: string;
  amountLabel: string;
  /** Said with the amount and the day just written, since the amount box empties. */
  savedKey: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: (balance: string) => api.post(`/accounts/${account.id}/balance`, { balance, date }),
    onSuccess: (_data, balance) => {
      setSaved(t(savedKey, { amount: formatEur(balance), date: renderDateInput(date) }));
      setAmount('');
      void qc.invalidateQueries({ queryKey: qk.balances(account.id) });
      onChanged();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  const submit = () => {
    setError(null);
    setSaved(null);
    const balance = decimalInput(amount, activeLocale());
    // The two shapes the API accepts, checked here so the reader is told which of the
    // two they got wrong rather than handed one 400 for both.
    if (balance === undefined || !/^-?\d+(\.\d{1,2})?$/.test(balance)) {
      return setError(t('balances.badAmount'));
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError(t('balances.badDate'));
    mut.mutate(balance);
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle title={title} info={hint} size="sm" />
          {children}
        </div>
        {!account.archived && (
          <Button
            variant="outline"
            aria-expanded={open}
            onClick={() => {
              setOpen((it) => !it);
              setError(null);
              setSaved(null);
            }}
          >
            {addLabel}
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
            id={`${idPrefix}-date`}
            label={t('balances.date')}
            value={date}
            onChange={setDate}
          />
          <TextField
            id={`${idPrefix}-amount`}
            label={amountLabel}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-sm text-negative">
              {error}
            </p>
          )}
          {saved && <Saved>{saved}</Saved>}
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
    </>
  );
}
