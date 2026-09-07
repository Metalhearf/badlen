import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { hasCashPocket } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { LoadError } from '../LoadError';
import { holdsLines, LINE_FORM, type AccountRow } from '../../lib/accounts';
import { decimalInput } from '../../lib/decimal';
import { formatEur } from '../../lib/format';
import { formatDate } from '../../lib/prefs';
import { Money } from '../../lib/privacy';
import { ASSET_CLASS_COLOR } from '../../lib/assetClasses';
import { formatQty, type PositionRow, type PositionsData } from '../../lib/positions';
import { Button, Card, DateField, Loading, TextField } from '../ui';
import { BalanceHistory } from '../BalanceHistory';
import { PriceAgeMark } from '../PriceFreshness';
import { PriceRefreshButton } from '../PriceRefreshButton';
import { ValueAgeMark } from '../ValueAge';
import { IconPlus } from '../icons';
import { AccountActions } from './AccountActions';
import { AccountSheet } from './AccountSheet';
import { AssetsTable } from './AssetsTable';
import { LISTS_LINES } from './categories';
import { ContributionCap } from './ContributionCap';
import { FiscalEstimate } from './FiscalEstimate';
import { FiscalRates } from './FiscalRates';
import { LinePanel } from './LinePanel';
import { LineRepairDialog } from './LineRepairDialog';
import { linesAsAssets } from './assets';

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
        <>
          {/* The sheet first, the balance under it: this tab is called Détails and the
              account's own facts are what that word promises. The balance stays here
              because no other screen lets a livret be re-stated, but it is the second
              thing on the tab rather than the whole of it. */}
          <AccountSheet account={account} />
          <StatedBalance account={account} onChanged={invalidate} />
        </>
      )}

      {/* The cash of an envelope that holds one, drawn whether or not anything is in
          it: that is the whole point of the pocket being expected rather than invented.
          An account that holds lines without holding a pocket -- an assurance-vie -- and
          that carries a stated balance anyway keeps the sentence it always had: the
          valuation adds the two, so hiding the balance would leave the figure above
          unexplained by everything on screen. */}
      {hasCashPocket(account.type) ? (
        <CashPocket account={account} onChanged={invalidate} />
      ) : (
        holdsLines(account.type) &&
        account.balanceAsOf !== null && (
          <Card>
            <p className="measure text-sm text-ink-soft">{t('accounts.linesAndBalance')}</p>
            <BalanceHistory accountId={account.id} onChanged={invalidate} />
          </Card>
        )
      )}

      {/* What is left of the ceiling on payments into this envelope, on the one type that
          has one. Last, and after the cash: the two cards above answer what the account
          holds today, and this one answers a question about its whole life that only the
          reader can. It draws nothing at all on an account with no ceiling. */}
      <ContributionCap account={account} onChanged={invalidate} />

      {/* What the estimate above the lines assumes about this envelope's taxation, and the
          way to say the ordinary case is not this reader's. Beside the ceiling rather than
          in a settings screen of its own: both are facts about the account that only its
          owner can state, and this is where the account's facts already live. It draws
          nothing on an account whose value is a stated balance, which has no latent gain
          for a rate to apply to. */}
      <FiscalRates account={account} onChanged={invalidate} />

      {/* Last of all, and deliberately: everything above acts on what the account holds,
          this one acts on the account. A reader who came here to type a balance passes
          the delete button on the way out rather than on the way in. */}
      <AccountActions account={account} onChanged={invalidate} />
    </div>
  );
}

/**
 * The securities held in this account, as the same table of assets the category above it
 * draws, one level down.
 *
 * Read from the same `positions` answer the positions screen reads, filtered to this
 * account: one computation of what a line is worth, whichever screen is asking. A line
 * with no known price says so rather than showing a zero.
 *
 * Two of the table's columns are answered differently here, and both are worth saying:
 *
 *  - the gain is what the units are worth against what they cost, from the same
 *    `positions` route the accounts table draws that column from. It is not
 *    the account's performance, which is a rate over a period and belongs to the tab of
 *    that name;
 *  - there is no Var. YTD at all, and the column is absent rather than empty. The stored
 *    history breaks a day down by category and by nothing finer, so a line has no curve
 *    of its own to measure a year against, and inventing one here would be a second
 *    valuation rule beside `historyValuer`.
 *
 * Each row carries two doors and they answer two questions. The name opens the line's own
 * panel, which is a reading of it: what it has been worth, and what it is made of. The
 * pencil beside that name opens the seven figures somebody declared about it -- the
 * quantity and the amount typed by hand, the brokerage, the TER, the day it entered the
 * portfolio, the declaration that it is worth nothing, its deletion -- and it is the only
 * door onto them in the product. A dated order is neither: it is a movement of the account
 * and it is recorded, corrected and deleted on the Mouvements tab, beside the cash flows
 * of the same weeks.
 *
 * Under the table, what selling these lines would cost in tax, which is a fact about the
 * envelope before it is a fact about the lines: see `FiscalEstimate`.
 */
function HeldLines({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: ['positions'],
    queryFn: () => api.get<PositionsData>('/positions'),
  });
  // The line being read and the line being repaired, held here and not on the row, so one
  // dialog of each is drawn for the list rather than one per line. The id and not the row:
  // every write behind the repair refreshes this query, and a row captured at opening time
  // would go on showing the figures the reader has just changed -- which is exactly what
  // has to move when the first dated lot takes the quantity over.
  const [opened, setOpened] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<string | null>(null);

  // The lines of this account alone, kept rather than derived twice: the table draws
  // them and the tax estimate under it reads the very same gains.
  const lines = useMemo(
    () => (data?.positions ?? []).filter((p) => p.accountId === account.id),
    [data, account.id],
  );

  const rows = useMemo(
    () =>
      linesAsAssets(
        lines,
        () => ASSET_CLASS_COLOR[account.assetClass],
        (kind) => t(`positions.kind.${kind}`, { defaultValue: kind }),
        {
          heldQuantity: (qty) => t('accounts.quantityHeld', { qty: formatQty(qty) }),
          openLine: (name) => t('accounts.openLineOf', { name }),
        },
      ),
    [lines, account.assetClass, t],
  );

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
        onOpenRow={account.archived ? undefined : (row) => setOpened(row.id)}
        // And the pencil beside it is the way into what was declared about the line. Two
        // controls because they are two questions; the table draws neither on a row held in
        // a closed account.
        onRepairRow={account.archived ? undefined : (row) => setCorrecting(row.id)}
        footer={<AddLine account={account} />}
      />

      {/* What selling these lines would cost in tax today, and what waiting out this
          envelope's threshold would save. Under the lines rather than beside the fees,
          and on this screen rather than on a list of every line the reader holds: the
          rate is decided entirely by the envelope, so the account is the one place that
          can state it without averaging four tax regimes into one wrong figure. */}
      {/* The rates it applies are the account's own: the shipped defaults, with whatever
          the reader corrected on the card at the foot of this tab laid over them. */}
      <FiscalEstimate
        lines={lines}
        type={account.type}
        openedAt={account.openedAt}
        rates={account}
        archived={account.archived}
      />

      {onSheet && (
        <LinePanel name={onSheet.name} holdingId={onSheet.id} onClose={() => setOpened(null)} />
      )}

      {onCorrection && (
        <LineRepairDialog
          name={onCorrection.name}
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
          heldFees={onCorrection.feesTotal === null ? '\u2014' : formatEur(onCorrection.feesTotal)}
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
        savedLabel={t('accounts.balanceSaved')}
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
 * The cash an envelope holds beside its securities: what was paid in and not yet
 * invested, and what a sale brought back and has not left again.
 *
 * It is drawn on every account whose type has a pocket (`hasCashPocket`), including the
 * ones holding none, because the reader having to invent the idea is the problem this
 * card exists to end: a PEA has a compte espèces whether or not there is a euro on it,
 * and a card headed "Solde de ce compte" says something true of a livret and false here,
 * where the stated figure is neither the account nor its value.
 *
 * Empty, it is one sentence and one button, and no figure: a pocket at zero is the
 * ordinary state of most envelopes and it must not read as something missing. With cash
 * in it, it shows the amount, how old the reader's statement of it is, and the dated
 * history the pencil and the bin repair, exactly as a stated balance is repaired
 * anywhere else -- because it IS one. Nothing about what an account is worth changes
 * here: the valuation adds this balance to the lines.
 */
function CashPocket({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const { t } = useTranslation('wealth');
  const empty = account.balanceAsOf === null;

  return (
    <Card>
      <StateABalance
        account={account}
        onChanged={onChanged}
        idPrefix="account-cash"
        title={t('accounts.cash.title')}
        hint={empty ? t('accounts.cash.none') : t('accounts.cash.hint')}
        addLabel={t('accounts.cash.add')}
        amountLabel={t('accounts.cash.amount')}
        savedLabel={t('accounts.cash.saved')}
      >
        {!empty && (
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="tnum text-xl font-semibold">
              <Money>{formatEur(account.cashEur ?? '0')}</Money>
            </span>
            <ValueAgeMark date={account.balanceAsOf!} />
          </p>
        )}
      </StateABalance>

      <BalanceHistory
        accountId={account.id}
        onChanged={onChanged}
        heading={{ title: t('accounts.cash.historyTitle'), hint: t('accounts.cash.historyHint') }}
      />
    </Card>
  );
}

/**
 * The one way to state a dated balance on an account, wherever that balance is read.
 *
 * Two cards ask for it -- the one where the figure is the account and the one where it
 * is the cash beside its lines -- and they ask through the same route, with the same two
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
  savedLabel,
  children,
}: {
  account: AccountRow;
  onChanged: () => void;
  idPrefix: string;
  title: string;
  hint: string;
  addLabel: string;
  amountLabel: string;
  savedLabel: string;
  children?: ReactNode;
}) {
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
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">{title}</h2>
          {children}
          <p className="mt-1 measure text-xs text-ink-faint">{hint}</p>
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
          {saved && (
            <p role="status" className="text-sm text-positive">
              {savedLabel}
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
    </>
  );
}
