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
  /** The currency the reader stated, not the figure's: every total is in euros. */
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
  /** The oldest price date this value rests on (YYYY-MM-DD), null with no priced line. */
  priceAsOf: string | null;
  /** The same per asset kind, since each kind quotes at its own cadence. */
  priceAsOfByKind: Record<string, string>;
  /** Day of the typed balance this value rests on, null when it carries none. */
  balanceAsOf: string | null;
  /**
   * The cash beside the lines, already inside `valueEur` and never to be added again.
   * Null on a type without a pocket (`hasCashPocket`).
   */
  cashEur: string | null;
  /**
   * What the reader says they paid in, and when. Stated because no order or operation
   * says it; null when not stated or without a ceiling (`contributionCapEur`).
   */
  contributionsEur: string | null;
  contributionsStatedAt: string | null;
  /** Which regulated product a passbook is, for its ceiling (`savingsCapEur`). */
  savingsProduct: string | null;
  /** The reader's corrected tax rates; null is the ordinary case (`taxRatesFor`), never zero. */
  taxSocialPct: string | null;
  taxIncomePct: string | null;
  taxMaturedIncomePct: string | null;
  /** Lines with no price at all, weighing zero in `valueEur`. */
  unpricedHoldings: number;
  /** Lines valued from a known price. */
  pricedHoldings: number;
  /** Lines declared worth nothing: a zero that leaves the total right, unlike an unpriced one. */
  worthlessHoldings: number;
  /** The other currencies unpriced lines are quoted in, sorted. */
  foreignCurrency: string[];
}

/** How much of a total rests on prices, and how old they are. */
export interface PricingFreshness {
  /** Lines valued from a known price. */
  pricedHoldings: number;
  /** Lines with no price at all, counted as zero in the totals. */
  unpricedHoldings: number;
  /** Lines declared worth nothing, kept out of `unpricedHoldings`: the total is complete. */
  worthlessHoldings: number;
  /** Oldest price date any total rests on (YYYY-MM-DD), null when nothing is priced. */
  asOf: string | null;
  /** The same per asset kind; its smallest value is `asOf`. */
  asOfByKind: Record<string, string>;
  /** The currencies behind part of `unpricedHoldings`, which no refresh will fix. */
  foreignCurrency: string[];
}

export interface UserValuation {
  netWorth: NetWorth;
  allocation: AllocationSlice[];
  accounts: AccountValuation[];
  pricing: PricingFreshness;
}

function isoDay(date: Date | null): string | null {
  return date ? ymd(date) : null;
}

/** The stated contributions and their date, both or neither, only where there is a ceiling. */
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

/** The rates the reader corrected, null on the rest: `taxRatesFor` alone picks defaults. */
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

@Injectable()
export class ValuationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Every account, archived ones included, as `RealEstateService.computeForUser` agrees:
   * archiving is a shelf, not a settlement, and a closed loan still owes its balance.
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
    const books = await this.lotBooks(userId);

    const positions: ValuedPosition[] = [];
    const accountValuations: AccountValuation[] = [];

    for (const account of accounts) {
      let value = new Decimal(0);
      let costBasis = new Decimal(0);
      // The value that cost answers: a line without a cost would count whole as a gain.
      let costedValue = new Decimal(0);
      let hasCostBasis = false;
      let unpricedHoldings = 0;
      let worthlessHoldings = 0;
      let oldestPriceUsed: Date | null = null;
      const oldestPriceByKind = new Map<string, Date>();
      const foreignCurrency = new Set<string>();

      for (const holding of account.holdings) {
        // Read before the price map, so no source can contradict the declaration.
        const declaredWorthless = isDeclaredWorthless(holding);
        const known = declaredWorthless ? undefined : latestPrice.get(holding.assetId);
        if (declaredWorthless) worthlessHoldings++;
        else if (!known) {
          unpricedHoldings++;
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
        const held = heldPosition(holding, books, readConnectorMeta(account) !== null);
        const qty = held.quantity;
        const holdingValue = qty.mul(price);
        value = value.plus(holdingValue);
        positions.push({
          assetClass: assetKindClass(holding.asset.kind),
          valueEur: holdingValue.toString(),
        });
        // `bringsItsCost` also decides /performance's money-in, so both name one figure.
        if (bringsItsCost(holding, known !== undefined) && held.costBasis !== null) {
          hasCostBasis = true;
          costBasis = costBasis.plus(held.costBasis);
          costedValue = costedValue.plus(holdingValue);
        }
      }

      const balance = account.manualBalances[0];
      if (balance) {
        const bal = new Decimal(balance.balance.toString());
        if (isLiabilityAccount(account.type)) {
          // A loan carries its debt positively; the account shows it negative.
          const debt = bal.abs();
          value = value.minus(debt);
          positions.push({
            assetClass: accountAssetClass(account.type),
            valueEur: debt.toString(),
            liability: true,
          });
        } else {
          value = value.plus(bal);
          // Classed by the account: cash in an envelope counts as equities.
          positions.push({
            assetClass: accountAssetClass(account.type),
            valueEur: bal.toString(),
          });
        }
      }

      const cash = hasCashPocket(account.type)
        ? new Decimal(balance?.balance.toString() ?? 0)
        : null;
      // An account-level cost basis cannot be split by line, so it holds only while every
      // line is priced: otherwise its gain is a loss nobody made.
      if (!hasCostBasis && account.costBasis !== null && unpricedHoldings === 0) {
        hasCostBasis = true;
        costBasis = new Decimal(account.costBasis.toString());
        // The cash pocket was never spent on a line, so none of it is a gain.
        costedValue = value.minus(cash ?? 0);
      }
      const gainAbs = hasCostBasis ? costedValue.minus(costBasis) : null;
      const gainPct =
        gainAbs !== null && costBasis.gt(0) ? gainAbs.div(costBasis).mul(100).toNumber() : null;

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
        balanceAsOf: isoDay(balance?.date ?? null),
        cashEur: cash?.toFixed(2) ?? null,
        ...contributionsOf(account),
        ...taxRatesOf(account),
        unpricedHoldings,
        pricedHoldings: account.holdings.length - unpricedHoldings - worthlessHoldings,
        worthlessHoldings,
        foreignCurrency: [...foreignCurrency].sort(),
      });
    }

    // Adds the rounded account amounts stated here, not `positions`, so the cards under a
    // header add up to it. By type, not sign: an overdrawn current account is no loan.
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

  /** The average-cost book of each line, from one read of all the reader's lots. */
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
