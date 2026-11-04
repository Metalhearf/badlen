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
import { isValuationCurrency } from '../common/valuation-currency';
import { type LotBook, heldPosition, lotBooks, readLots } from '../common/lot-quantity';
import { bringsItsCost, isDeclaredWorthless, latestPriceMap } from './counted-cost';
import { ymd } from '../common/date-utc';
import { readConnectorMeta } from '../common/json';

interface AccountValuation {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  /**
   * What the account is denominated in, and the two identifiers it may carry: the
   * account's own facts, travelling here because this is the route the accounts screen
   * reads.
   *
   * Not the currency of the figure below. Every total is in euros and nothing converts
   * (see `valuation-currency.ts`), so this says what the reader stated when they opened
   * the account.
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
  /** The day it was closed, null while it is open. */
  archivedAt: string | null;
  openedAt: string | null;
  realEstateKind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  /** The chain a wallet's address is read off, null on any other account. */
  chain: 'BTC' | 'ETH' | null;
  /** Date of the oldest price this account's value rests on (YYYY-MM-DD), null
   * when it holds no priced line. The account value is only as fresh as this. */
  priceAsOf: string | null;
  /**
   * The same oldest date per asset kind; kinds this account holds no priced line of are
   * absent. A single date cannot be judged, because a coin quotes around the clock and a
   * fund publishes one net asset value per business day. Which age is too old for which
   * kind is decided at display.
   */
  priceAsOfByKind: Record<string, string>;
  /**
   * Day of the manual balance this account's value rests on, null when it carries none.
   * The dates above answer for what a source quoted; this one for what a person typed,
   * and a stated balance reads exactly like a quote refreshed this morning. How old is
   * too old is not decided here, because a flat has no refresh cadence to be late
   * against.
   */
  balanceAsOf: string | null;
  /**
   * The cash this envelope holds beside its lines, on the types that hold one
   * (`hasCashPocket`).
   *
   * Never a second figure to add: it is the stated balance already inside `valueEur`,
   * named again so a screen can say what part of the account is cash without subtracting.
   * `"0.00"` on an envelope whose owner keeps no cash in it, and null on an account with
   * no pocket, where the stated balance is the whole account.
   */
  cashEur: string | null;
  /**
   * What the reader says they have paid into this envelope since it was opened, and the
   * day they said it. Null when nothing was stated, and null on a type with no ceiling to
   * read it against (`contributionCapEur`).
   *
   * Stored because it cannot be computed: the ceiling of a PEA is on the payments, and a
   * payment is not an order, not an operation and not the value beside it. A screen
   * reading `valueEur` against the ceiling would say something false about tax law.
   */
  contributionsEur: string | null;
  contributionsStatedAt: string | null;
  /**
   * Which regulated product a passbook is, and null on every other type and on a passbook
   * nobody has named. What reads it is the ceiling on its payments (`savingsCapEur`), the
   * one figure a passbook's type cannot carry.
   */
  savingsProduct: string | null;
  /**
   * What the reader says this account's gains are taxed at, when the ordinary case is not
   * theirs. Percentages as decimal strings, null on each one they have not corrected.
   *
   * Null is the ordinary case and never a rate of zero: the defaults live in
   * packages/shared (`taxRatesFor`) and both ends read them from there, so a cached
   * payload cannot go on quoting an old rate under the name of the reader's own choice.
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
   * Lines the reader declared worth nothing. Counted apart from an unpriced line because
   * the two zeros mean opposite things: one is a hole in the total, the other is the
   * total being right. Neither counter above includes them.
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
   * Lines the reader declared worth nothing, never folded into `unpricedHoldings`: a
   * declared zero leaves the total complete, and a caveat under a complete total is the
   * noise that makes the other caveats stop being read.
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
   * The currencies behind part of `unpricedHoldings`. Nothing converts money, so a line
   * quoted elsewhere has a good stored quote no total can read, and it goes missing for a
   * reason the reader cannot act on, unlike a source being down.
   */
  foreignCurrency: string[];
}

export interface UserValuation {
  netWorth: NetWorth;
  allocation: AllocationSlice[];
  accounts: AccountValuation[];
  pricing: PricingFreshness;
}

/** A price date as the plain day it belongs to, which is how it is read. */
function isoDay(date: Date | null): string | null {
  return date ? ymd(date) : null;
}

/**
 * The two columns that carry what a reader stated about their payments, on the accounts
 * with a ceiling to read them against, and null everywhere else.
 *
 * Both or neither: a date with no figure is the age of nothing, and a figure with no date
 * reads as stated this morning forever. The type decides whether they travel, so a figure
 * stated before an account's type was corrected stays in its column, ready to travel
 * again the day the type says it should.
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
 * one they left alone. No fallback applied here: `taxRatesFor` in packages/shared is the
 * one place a default is chosen, and this payload carries only what makes the reader's
 * account different from the ordinary case.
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
 * Rolls the per-account freshness up to a total. `asOf` is the OLDEST of the dates and
 * never the newest: a total is as current as its least current input.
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

  /**
   * EVERY account of the reader, archived ones included, which is half of an agreement
   * `RealEstateService.computeForUser` holds the other half of.
   *
   * Archiving is a shelf and not a settlement: a closed account still holds what it holds,
   * and a closed loan still owes what its balance says. A reader who has repaid says so
   * with a balance of zero. So no filter, and the row says `archived` for the screens that
   * want to mark it.
   */
  async computeForUser(userId: string): Promise<UserValuation> {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      include: {
        holdings: { include: { asset: true } },
        manualBalances: { orderBy: { date: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'asc' },
    });

    const latestPrice = await latestPriceMap(this.prisma, userId);
    // What the lots say each line holds and what it cost (see lot-quantity.ts). Read here
    // as well as on the positions page because the account list, the dashboard and every
    // stored snapshot are computed from this service: two readings would put two net
    // worths on two screens of one app.
    const books = await this.lotBooks(userId);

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
        // A line the reader declared dead is worth zero, and that zero is a fact
        // (`isDeclaredWorthless` says why). Read before the price map on purpose, so
        // no source can ever contradict the declaration, and counted apart from the
        // unpriced lines: this total is not incomplete.
        const declaredWorthless = isDeclaredWorthless(holding);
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
        // Whether this line brings its cost is `bringsItsCost`'s answer and not this
        // loop's, because the same rule decides the money-in of /performance and the two
        // screens have to name one figure. It brings the cost the lots say it still
        // carries, from the average-cost walk the positions page reads.
        if (bringsItsCost(holding, known !== undefined) && held.costBasis !== null) {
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
          // Classed by the account and not by what the money is doing: cash sitting
          // uninvested in an envelope is filed under equities, so the dominant class and
          // the risk score count it as invested. The same assumption the return figures
          // rest on, and only ever as good as it.
          positions.push({
            assetClass: accountAssetClass(account.type),
            valueEur: bal.toString(),
          });
        }
      }

      // A manual investment account can carry an account-level cost basis instead of
      // per-holding ones. That figure covers the whole account and cannot be split line
      // by line, so it is comparable only while every line is priced: with one missing,
      // the gain it would produce is a loss nobody made.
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
        archivedAt: account.archivedAt ? ymd(account.archivedAt) : null,
        openedAt: account.openedAt ? ymd(account.openedAt) : null,
        realEstateKind: account.realEstateKind,
        savingsProduct: account.savingsProduct,
        areaSqm: account.areaSqm,
        address: account.address,
        builtYear: account.builtYear,
        chain: readConnectorMeta(account)?.chain ?? null,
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
        // against. Null and not zero when nothing was stated, because "nothing paid in"
        // and "not told" are the two answers this card exists to keep apart.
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

    // The net worth adds the account amounts this payload states, never the
    // holding-level `positions` behind them. Both are the same money and not the same
    // number, and a reader who adds the category cards under a header has to reach the
    // header.
    //
    // Rounding still happens exactly once per amount: a valuation becomes money the
    // moment this payload states it, and adding those amounts rounds nothing again. The
    // allocation below keeps `positions`, because its slices cut across accounts and its
    // parts are holdings, which this payload does not state one by one.
    //
    // `isLiabilityAccount` and not the sign of the figure: a current account in the red
    // is a negative asset, and a loan carries its debt positively with the flag, which is
    // what `computeNetWorth` reads.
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
   * The average-cost book of each line, keyed by line. One statement whatever the
   * portfolio holds: the lots of the whole reader come back at once and are walked in
   * memory, in `LOT_ORDER`, which is total because an order that is not is no order at
   * all (see lot-quantity.ts).
   */
  private async lotBooks(userId: string): Promise<Map<string, LotBook>> {
    const lots = await readLots(this.prisma, {
      where: { account: { userId } },
      order: 'walk',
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
