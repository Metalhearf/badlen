import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  accountAssetClass,
  assetKindClass,
  computeAllocation,
  computeNetWorth,
  contributionCapEur,
  hasCashPocket,
  isLiabilityAccount,
  type AllocationSlice,
  type AssetClass,
  type NetWorth,
  type ValuedPosition,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  removingOpenedAtStrandsProperty,
  type FundedProperty,
} from '../real-estate/real-estate.service';
import { VALUATION_CURRENCY, isValuationCurrency } from '../common/valuation-currency';
import { heldPosition, lotBooks, LOT_ORDER, type LotBook } from '../common/lot-quantity';

interface AccountValuation {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  /**
   * What the account is denominated in, and the two identifiers it may carry. The
   * account's own facts rather than anything computed here, and they travel on this
   * route because it is the one the accounts screen reads: its Details tab draws them
   * beside the figure, and a second route for three columns would be a second thing to
   * keep in step with this one.
   *
   * The currency is not the currency of the figure below. Every total in this build is
   * in euros and nothing converts (see `valuation-currency.ts`), so this says what the
   * reader stated when they opened the account, and the screen shows it as a fact
   * rather than offering to change it.
   */
  currency: string;
  iban: string | null;
  bic: string | null;
  assetClass: AssetClass;
  valueEur: string;
  gainAbs: string | null;
  gainPct: number | null;
  costBasis: string | null;
  archived: boolean;
  openedAt: string | null;
  /**
   * Whether taking `openedAt` away would leave a financed property valued as if its debt
   * were repaid -- which is to say, whether the route would refuse the removal.
   *
   * A computed answer and not a column: `removingOpenedAtStrandsProperty` decides, the one
   * owner `AccountsService.patch` refuses with, so the button offered here and the request
   * accepted there cannot come apart. It travels on the payload because the browser cannot
   * ask the question itself -- the terms and the link are not on this row -- and a removal
   * offered that always comes back a 400 reads to the reader as something they did wrong.
   *
   * False on a standalone loan, however complete its schedule: there is no property whose
   * figures could be falsified, and its debt goes on being counted from the manual
   * balance. False too when the linked property has been deleted or archived, for the same
   * reason -- no property, nothing to strand, and a card that invoked a vanished one would
   * be naming something the reader no longer has. And false on a loan whose latest stated
   * balance is zero or absent: nothing is counted for it, so nothing can be falsified, and
   * the reader gets their button back the moment they say the loan is repaid. False on an
   * archived loan for the same reason -- it has already left the real-estate page, so there
   * is no true figure left for a removal to spoil.
   */
  openedAtRemovalStrandsProperty: boolean;
  realEstateKind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  /** Date of the oldest price this account's value rests on (YYYY-MM-DD), null
   * when it holds no priced line. The account value is only as fresh as this. */
  priceAsOf: string | null;
  /**
   * The same oldest date, broken down by asset kind (`etf`, `fund`, `stock`,
   * `crypto`). Kinds this account holds no priced line of are absent.
   *
   * A single date cannot be judged, because the cadences behind it are not the
   * same: a coin quotes around the clock and a fund publishes one net asset
   * value per business day. The breakdown is a fact, not a judgement, and stays
   * one: which age is too old for which kind is decided at display, next to the
   * reader who sees it.
   */
  priceAsOfByKind: Record<string, string>;
  /**
   * Day of the manual balance this account's value rests on (YYYY-MM-DD), null
   * when it carries no balance at all.
   *
   * The dates above answer for what a source quoted; this one answers for what a
   * person typed, and nothing else in the payload does. A flat, a share of a
   * property fund or a loan is worth what its last stated balance says, whenever
   * that was stated, and the figure reads exactly like a quote refreshed this
   * morning. It is a fact and stays one here: how old is too old is not decided,
   * because a flat has no refresh cadence to be late against.
   */
  balanceAsOf: string | null;
  /**
   * The cash this envelope holds beside its lines, on the types that hold one
   * (`hasCashPocket`): money paid in and not yet invested, or the proceeds of a sale.
   *
   * Never a second figure to add: it is the stated balance already inside `valueEur`,
   * repeated here under its own name so the screen can say what part of the account is
   * cash without subtracting one number from another. `"0.00"` on an envelope whose
   * owner keeps no cash in it, and null on every account that has no pocket at all --
   * where a stated balance is the whole account rather than one part of it, and calling
   * it cash would be a lie about a passbook.
   */
  cashEur: string | null;
  /**
   * What the reader says they have paid into this envelope since it was opened, and the
   * day they said it. Null on an account that has stated none, and null on every account
   * whose type carries no ceiling to read it against (`contributionCapEur`).
   *
   * The one figure on this payload that comes from nowhere else in the database. Every
   * other line here is computed from what is stored; this one is stored because it cannot
   * be computed: the ceiling of a PEA is on the payments, and a payment is not an order,
   * not an operation and above all not the value beside it. A screen that read `valueEur`
   * against the ceiling would be saying something false about tax law, which is why the
   * two figures travel under names that cannot be mistaken for one another.
   */
  contributionsEur: string | null;
  contributionsStatedAt: string | null;
  /**
   * What the reader says this account's gains are taxed at, when the ordinary case is not
   * theirs: the social levies, the income tax owed before this envelope's threshold, and
   * the income tax left once it is behind. Percentages as decimal strings, and null on
   * each one they have not corrected.
   *
   * Null is the ordinary case and never a rate of zero. The defaults live in
   * packages/shared (`taxRatesFor`), both ends read them from there, and what travels here
   * is the reader's correction alone: sending the resolved rate instead would put a copy
   * of the table on the wire, and the day the table moved, a cached payload would go on
   * quoting the old one under the name of the reader's own choice.
   */
  taxSocialPct: string | null;
  taxIncomePct: string | null;
  taxMaturedIncomePct: string | null;
  /** Lines with no known price at all: they weigh zero in `valueEur`, which
   * therefore understates the account by an unknown amount. */
  unpricedHoldings: number;
  /** Lines valued from a known price. */
  pricedHoldings: number;
  /**
   * Lines the reader declared worth nothing. They weigh zero like an unpriced line
   * and are counted apart from it, because the two zeros mean opposite things: one
   * is a hole in the total, the other is the total being right. Neither counter
   * above includes them, so `pricedHoldings + unpricedHoldings` is the number of
   * lines whose value came from a source.
   */
  worthlessHoldings: number;
  /**
   * Currencies, other than the valuation currency, that unpriced lines of this
   * account are quoted in. Sorted, without repetition, empty when every unpriced
   * line is unpriced for some other reason.
   */
  foreignCurrency: string[];
}

/** How much of a value rests on prices, and how old those prices are. Carried
 * alongside every total so a number can never look fresher than its inputs. */
export interface PricingFreshness {
  /** Lines valued from a known price. */
  pricedHoldings: number;
  /** Lines with no price at all, counted as zero in the totals. */
  unpricedHoldings: number;
  /**
   * Lines the reader declared worth nothing. Reported because the figure would
   * otherwise be silent about a value that is zero on purpose, and never folded
   * into `unpricedHoldings`: a declared zero leaves the total complete, and a
   * caveat under a complete total is the noise that makes the other caveats
   * stop being read.
   */
  worthlessHoldings: number;
  /** Oldest price date any total rests on (YYYY-MM-DD), null when nothing is priced. */
  asOf: string | null;
  /**
   * The same oldest date per asset kind, so the reader's side can hold each kind
   * to its own cadence instead of one threshold for all of them. Empty when
   * nothing is priced; the smallest of its values is always `asOf`.
   */
  asOfByKind: Record<string, string>;
  /**
   * The currencies behind part of `unpricedHoldings`. Nothing here converts money, so
   * a line quoted in dollars or pence has a perfectly good stored quote that no total
   * can read, and it goes missing for a reason the reader can act on (nothing) that is
   * quite different from a source being down (wait, or retry).
   */
  foreignCurrency: string[];
}

export interface UserValuation {
  netWorth: NetWorth;
  allocation: AllocationSlice[];
  accounts: AccountValuation[];
  pricing: PricingFreshness;
}

interface KnownPrice {
  price: Decimal;
  date: Date;
}

/** A price date as the plain day it belongs to, which is how it is read. */
function isoDay(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

/**
 * The two columns that carry what a reader stated about their payments, on the accounts
 * that have a ceiling to read them against, and null everywhere else.
 *
 * Both or neither: a date with no figure is the age of nothing, and a figure with no date
 * reads as stated this morning forever. The type decides whether they travel at all, so
 * an account whose type has no cap sends nothing rather than a figure with nowhere to be
 * read -- and a figure a reader stated before the type of their account was corrected is
 * still in its column, ready to travel again the day the type says it should.
 */
function contributionsOf(account: {
  type: string;
  contributionsEur?: { toString(): string } | null;
  contributionsStatedAt?: Date | null;
}): Pick<AccountValuation, 'contributionsEur' | 'contributionsStatedAt'> {
  const stated =
    contributionCapEur(account.type) === null ? null : (account.contributionsEur ?? null);
  return {
    contributionsEur: stated === null ? null : new Decimal(stated.toString()).toFixed(2),
    contributionsStatedAt: stated === null ? null : isoDay(account.contributionsStatedAt ?? null),
  };
}

/**
 * The three rates a reader corrected on one account, as decimal strings, and null on each
 * one they left alone.
 *
 * No fallback applied here on purpose. `taxRatesFor` in packages/shared is the one place
 * a default is chosen, both ends call it, and this payload carries only what makes the
 * reader's account different from the ordinary case -- so a screen showing "18,6 %" and a
 * sentence quoting it are reading the same table rather than two copies of a rate that was
 * resolved on the server at some earlier moment.
 */
function taxRatesOf(account: {
  taxSocialPct?: { toString(): string } | null;
  taxIncomePct?: { toString(): string } | null;
  taxMaturedIncomePct?: { toString(): string } | null;
}): Pick<AccountValuation, 'taxSocialPct' | 'taxIncomePct' | 'taxMaturedIncomePct'> {
  const pct = (v: { toString(): string } | null | undefined) =>
    v === null || v === undefined ? null : new Decimal(v.toString()).toString();
  return {
    taxSocialPct: pct(account.taxSocialPct),
    taxIncomePct: pct(account.taxIncomePct),
    taxMaturedIncomePct: pct(account.taxMaturedIncomePct),
  };
}

/**
 * Rolls the per-account freshness up to a total. `asOf` is the OLDEST of the
 * dates, never the newest: a total is exactly as current as its least current
 * input, and a portfolio refreshed today except for one line stuck on last
 * year's price is a portfolio whose total is a year old in part.
 */
export function freshnessOf(
  accounts: Pick<
    AccountValuation,
    | 'priceAsOf'
    | 'priceAsOfByKind'
    | 'unpricedHoldings'
    | 'pricedHoldings'
    | 'worthlessHoldings'
    | 'foreignCurrency'
  >[],
): PricingFreshness {
  let priced = 0;
  let unpriced = 0;
  let worthless = 0;
  let asOf: string | null = null;
  const currencies = new Set<string>();
  const byKind: Record<string, string> = {};
  for (const a of accounts) {
    priced += a.pricedHoldings;
    unpriced += a.unpricedHoldings;
    worthless += a.worthlessHoldings ?? 0;
    if (a.priceAsOf && (!asOf || a.priceAsOf < asOf)) asOf = a.priceAsOf;
    for (const c of a.foreignCurrency ?? []) currencies.add(c);
    // Same rule one level down: the oldest per kind, so a coin left behind in one
    // account is not covered up by the same coin refreshed in another.
    for (const [kind, date] of Object.entries(a.priceAsOfByKind ?? {})) {
      const seen = byKind[kind];
      if (!seen || date < seen) byKind[kind] = date;
    }
  }
  return {
    pricedHoldings: priced,
    unpricedHoldings: unpriced,
    worthlessHoldings: worthless,
    asOf,
    asOfByKind: byKind,
    foreignCurrency: [...currencies].sort(),
  };
}

/** Computes current EUR values for accounts, allocation and net worth from stored data. */
@Injectable()
export class ValuationService {
  constructor(private readonly prisma: PrismaService) {}

  async computeForUser(userId: string): Promise<UserValuation> {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      include: {
        holdings: { include: { asset: true } },
        manualBalances: { orderBy: { date: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'asc' },
    });

    const latestPrice = await this.latestPriceMap(userId);
    // What the lots say each line holds and what it cost, which is what a line carrying one
    // is made of (see lot-quantity.ts). Read here as well as on the positions page because
    // this service is what the account list, the dashboard and every stored snapshot are
    // computed from: valuing a line at its stated figures here and at its lots' there would
    // put two different net worths, and two different gains, on two screens of one app.
    const books = await this.lotBooks(userId);

    /**
     * The property a loan funds, read from the reader's own accounts.
     *
     * `linkedAccountId` is a plain column with no foreign key, so a link may outlive the
     * property account it names; a link found nowhere in this list is therefore no link,
     * which is exactly how the rule reads it on the route. The list is every account of
     * this reader, archived ones included, so an archived property is found and answers
     * for itself.
     */
    const fundedProperty = (linkedAccountId: string | null): FundedProperty =>
      linkedAccountId === null ? null : (accounts.find((a) => a.id === linkedAccountId) ?? null);

    const positions: ValuedPosition[] = [];
    const accountValuations: AccountValuation[] = [];

    for (const account of accounts) {
      let value = new Decimal(0);
      let costBasis = new Decimal(0);
      let hasCostBasis = false;
      let unpricedHoldings = 0;
      let worthlessHoldings = 0;
      let oldestPriceUsed: Date | null = null;
      const oldestPriceByKind = new Map<string, Date>();
      const foreignCurrency = new Set<string>();

      for (const holding of account.holdings) {
        // A line the reader declared dead is worth zero, and that zero is a fact:
        // it beats whatever the last quote said, because the last quote of a
        // delisted share is the price it had before it fell. Read before the price
        // map on purpose, so no source can ever contradict the declaration, and
        // counted apart from the unpriced lines: this total is not incomplete.
        // `?? null` rather than a bare comparison: a stored row always carries the
        // column, a payload written before it existed does not, and an absent one
        // has to read as "never declared" and never as "declared".
        const declaredWorthless = (holding.worthlessAt ?? null) !== null;
        const known = declaredWorthless ? undefined : latestPrice.get(holding.assetId);
        if (declaredWorthless) worthlessHoldings++;
        // No price at all: the line still exists and its quantity is right, but it
        // weighs zero here. That zero is reported (`unpricedHoldings`) instead of
        // being folded silently into a total that would read as complete.
        else if (!known) {
          unpricedHoldings++;
          // Why it is missing, when the asset itself knows: a line quoted elsewhere
          // has a stored price this build cannot use, and no refresh will ever fix
          // it. Saying "no price" about it and stopping there sends the reader back
          // to the sync button forever.
          if (!isValuationCurrency(holding.asset.currency)) {
            foreignCurrency.add(holding.asset.currency);
          }
        } else {
          if (!oldestPriceUsed || known.date < oldestPriceUsed) oldestPriceUsed = known.date;
          const kind = holding.asset.kind;
          const seen = oldestPriceByKind.get(kind);
          if (!seen || known.date < seen) oldestPriceByKind.set(kind, known.date);
        }
        const price = known?.price ?? new Decimal(0);
        const held = heldPosition(holding, books);
        const qty = held.quantity;
        const holdingValue = qty.mul(price);
        value = value.plus(holdingValue);
        positions.push({
          assetClass: assetKindClass(holding.asset.kind),
          valueEur: holdingValue.toString(),
        });
        // Only a line that weighs its real value brings its cost along. Counting
        // what an unpriced line cost against the zero it contributes invents a
        // total loss on that line, which is the fake crash already removed from
        // the positions page: the value and the cost must describe the same lines.
        // A declared-worthless line does weigh its real value, so its cost comes
        // along and the whole of it shows as the loss it is.
        // And it brings the cost the lots say it still carries, on a line that has them:
        // the same average-cost walk the positions page reads, so the gain of an account
        // and the gain of its lines can never be two different subtractions.
        if ((known || declaredWorthless) && held.costBasis !== null) {
          hasCostBasis = true;
          costBasis = costBasis.plus(held.costBasis);
        }
      }

      const balance = account.manualBalances[0];
      if (balance) {
        const bal = new Decimal(balance.balance.toString());
        if (isLiabilityAccount(account.type)) {
          // A loan balance is a positive outstanding debt: it subtracts from net worth,
          // is excluded from the allocation, and shows as a negative account value.
          const debt = bal.abs();
          value = value.minus(debt);
          positions.push({
            assetClass: accountAssetClass(account.type),
            valueEur: debt.toString(),
            liability: true,
          });
        } else {
          value = value.plus(bal);
          // Classed by the account and not by what the money is doing, which is a
          // decision: the cash sitting uninvested in a PEA, a life policy or a
          // securities account is filed under equities, so the dominant class and the
          // risk score count it as invested. It is the same assumption the return
          // figures rest on (an envelope is taken to be fully invested, see
          // `analytics.service.ts`), and it is only ever as good as that assumption:
          // an envelope left half in cash reads as half again as much equity exposure
          // as the reader has.
          positions.push({
            assetClass: accountAssetClass(account.type),
            valueEur: bal.toString(),
          });
        }
      }

      // Holdings carry their own cost basis; a manual investment account (e.g. crowdlending)
      // can instead carry an account-level cost basis (out-of-pocket invested). That
      // one figure covers the whole account and cannot be split line by line, so it
      // is only comparable while every line is priced: with a line missing, the
      // gain it would produce is a loss nobody made.
      if (!hasCostBasis && account.costBasis !== null && unpricedHoldings === 0) {
        hasCostBasis = true;
        costBasis = new Decimal(account.costBasis.toString());
      }
      const gainAbs = hasCostBasis ? value.minus(costBasis) : null;
      const gainPct =
        hasCostBasis && costBasis.gt(0)
          ? value.minus(costBasis).div(costBasis).mul(100).toNumber()
          : null;

      accountValuations.push({
        id: account.id,
        name: account.name,
        type: account.type,
        institution: account.institution,
        currency: account.currency,
        iban: account.iban,
        bic: account.bic,
        assetClass: accountAssetClass(account.type),
        valueEur: value.toFixed(2),
        gainAbs: gainAbs ? gainAbs.toFixed(2) : null,
        gainPct,
        costBasis:
          account.costBasis !== null ? new Decimal(account.costBasis.toString()).toFixed(2) : null,
        archived: account.archivedAt !== null,
        openedAt: account.openedAt ? account.openedAt.toISOString().slice(0, 10) : null,
        openedAtRemovalStrandsProperty: removingOpenedAtStrandsProperty(
          { ...account, latestBalanceEur: Number(balance?.balance.toString() ?? 0) },
          fundedProperty(account.linkedAccountId),
        ),
        realEstateKind: account.realEstateKind,
        areaSqm: account.areaSqm,
        address: account.address,
        builtYear: account.builtYear,
        priceAsOf: isoDay(oldestPriceUsed),
        priceAsOfByKind: Object.fromEntries(
          [...oldestPriceByKind].map(([kind, date]) => [kind, isoDay(date)!]),
        ),
        // The day of the balance that was actually used above, which is the newest
        // one: the older rows of the same account are its history and answer for no
        // part of the figure.
        balanceAsOf: isoDay(balance?.date ?? null),
        // The same balance the loop above already weighed, named. Read from the row
        // rather than from a running total so it can never drift from what was added,
        // and zero rather than null on an envelope that has stated none: the pocket is
        // a place this type of account has, whether or not anything is in it.
        cashEur: hasCashPocket(account.type)
          ? new Decimal(balance?.balance.toString() ?? 0).toFixed(2)
          : null,
        // The reader's own figure, carried only where there is a ceiling to read it
        // against: an account with no cap has nothing to say about its payments, and a
        // figure travelling anyway would invite a screen to draw one. Null and not zero
        // when nothing was stated, because "nothing paid in" and "not told" are the two
        // answers this whole card exists to keep apart.
        ...contributionsOf(account),
        // What the reader corrected about this account's taxation, and nothing else: the
        // defaults are read from the shared table at the point of use, on both ends.
        ...taxRatesOf(account),
        unpricedHoldings,
        pricedHoldings: account.holdings.length - unpricedHoldings - worthlessHoldings,
        worthlessHoldings,
        foreignCurrency: [...foreignCurrency].sort(),
      });
    }

    // The net worth adds the account amounts this very payload states, and never the
    // holding-level `positions` behind them.
    //
    // Both are the same money and they are not the same number: valuing each holding
    // exactly and rounding the grand total once gave 396 850,34 on the demonstration
    // account, while the six category cards drawn from `accounts[]` -- 285 000,00 +
    // 85 050,35 + 18 000,00 + 5 300,00 + 2 500,00 + 1 000,00 -- add up to 396 850,35. Both
    // figures are on `/patrimoine` at once, the second one six times, and a reader who checks
    // a header against the cards under it reads a contradiction, not a rounding note.
    //
    // Rounding still happens exactly once per amount, which is the rule: a valuation
    // becomes money the moment this payload states it, `valueEur` is where that happens,
    // and adding those amounts rounds nothing again. What went is the *second*
    // quantisation, of the same money, at a different moment. The allocation below keeps
    // `positions` because its slices cut across accounts -- an account's cash and its
    // holdings can fall in different classes -- so its parts are holdings, which this
    // payload does not state one by one and nobody can add up on screen.
    //
    // `isLiabilityAccount` and not the sign of the figure: a current account in the red
    // is a negative asset, exactly as it was when `positions` carried it, and a loan
    // carries its debt positively with the flag, which is what `computeNetWorth` reads.
    const nw = computeNetWorth(
      accountValuations.map((a) =>
        isLiabilityAccount(a.type)
          ? {
              assetClass: a.assetClass,
              valueEur: new Decimal(a.valueEur).abs().toString(),
              liability: true,
            }
          : { assetClass: a.assetClass, valueEur: a.valueEur },
      ),
    );
    return {
      netWorth: {
        gross: new Decimal(nw.gross).toFixed(2),
        liabilities: new Decimal(nw.liabilities).toFixed(2),
        net: new Decimal(nw.net).toFixed(2),
      },
      allocation: computeAllocation(positions).map((a) => ({
        ...a,
        valueEur: new Decimal(a.valueEur).toFixed(2),
      })),
      accounts: accountValuations,
      pricing: freshnessOf(accountValuations),
    };
  }

  /**
   * Latest known EUR price per asset for the user, with the day it is from.
   *
   * Two statements rather than one, on purpose: the newest date per asset, then only
   * those rows. Reading the whole series ordered by date and keeping the first row per
   * asset gave the same answer, but it carried every price ever stored across the wire
   * and rebuilt each one as a Decimal, on a portfolio with eight years of daily history
   * 59 224 rows read to produce 24, on every dashboard, on every recorded snapshot, and
   * one row more per asset per day, forever. The two statements read the indexes and
   * return as many rows as there are assets.
   *
   * The alternative was a `latestPrice` column kept on Asset, which would make it one
   * statement and no aggregation; it was not taken because it puts the freshness of the
   * figure in the hands of every write path that stores a price (daily sync, nightly
   * backfill, import, restore), and a cache that misses a write is exactly the stale
   * price that point 2 of this night's work exists to prevent.
   */
  private async latestPriceMap(userId: string): Promise<Map<string, KnownPrice>> {
    const newest = await this.prisma.priceHistory.groupBy({
      by: ['assetId'],
      where: { asset: { userId }, currency: VALUATION_CURRENCY },
      _max: { date: true },
    });
    const pairs = newest.flatMap((n) =>
      n._max.date ? [{ assetId: n.assetId, date: n._max.date, currency: VALUATION_CURRENCY }] : [],
    );
    if (pairs.length === 0) return new Map();
    const rows = await this.prisma.priceHistory.findMany({
      // The ownership filter stays on this statement too: `pairs` is already scoped to
      // the reader's assets, and a guard that is only implied by an earlier query is a
      // guard the next person to edit this can drop without noticing.
      where: { asset: { userId }, OR: pairs },
      select: { assetId: true, price: true, date: true },
    });
    const map = new Map<string, KnownPrice>();
    for (const r of rows) {
      if (!map.has(r.assetId))
        map.set(r.assetId, { price: new Decimal(r.price.toString()), date: r.date });
    }
    return map;
  }

  /**
   * The average-cost book of each line, keyed by line.
   *
   * One statement whatever the portfolio holds, like everything else this service reads:
   * the lots of the whole reader come back at once and are walked per line in memory.
   * Ordered by date because an average cost depends on what came before it, then by
   * `createdAt` and finally by `id`: two of these three keys are not a total order, and
   * an order that is not total is no order at all (see LOT_ORDER in lot-quantity.ts).
   */
  private async lotBooks(userId: string): Promise<Map<string, LotBook>> {
    const lots = await this.prisma.trade.findMany({
      where: { account: { userId } },
      orderBy: LOT_ORDER,
      select: {
        accountId: true,
        assetId: true,
        date: true,
        side: true,
        quantity: true,
        amount: true,
      },
    });
    return lotBooks(lots);
  }
}
