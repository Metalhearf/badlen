import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  accountAssetClass,
  assetKindClass,
  computeAllocation,
  computeNetWorth,
  isLiabilityAccount,
  type AllocationSlice,
  type AssetClass,
  type NetWorth,
  type ValuedPosition,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface AccountValuation {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  assetClass: AssetClass;
  valueEur: string;
  gainAbs: string | null;
  gainPct: number | null;
  costBasis: string | null;
  archived: boolean;
  openedAt: string | null;
  realEstateKind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
}

export interface UserValuation {
  netWorth: NetWorth;
  allocation: AllocationSlice[];
  accounts: AccountValuation[];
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

    const positions: ValuedPosition[] = [];
    const accountValuations: AccountValuation[] = [];

    for (const account of accounts) {
      let value = new Decimal(0);
      let costBasis = new Decimal(0);
      let hasCostBasis = false;

      for (const holding of account.holdings) {
        const price = latestPrice.get(holding.assetId) ?? new Decimal(0);
        const qty = new Decimal(holding.quantity.toString());
        const holdingValue = qty.mul(price);
        value = value.plus(holdingValue);
        positions.push({
          assetClass: assetKindClass(holding.asset.kind),
          valueEur: holdingValue.toString(),
        });
        if (holding.costBasis !== null) {
          hasCostBasis = true;
          costBasis = costBasis.plus(new Decimal(holding.costBasis.toString()));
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
          positions.push({
            assetClass: accountAssetClass(account.type),
            valueEur: bal.toString(),
          });
        }
      }

      // Holdings carry their own cost basis; a manual investment account (e.g. crowdlending)
      // can instead carry an account-level cost basis (out-of-pocket invested).
      if (!hasCostBasis && account.costBasis !== null) {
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
        assetClass: accountAssetClass(account.type),
        valueEur: value.toFixed(2),
        gainAbs: gainAbs ? gainAbs.toFixed(2) : null,
        gainPct,
        costBasis:
          account.costBasis !== null ? new Decimal(account.costBasis.toString()).toFixed(2) : null,
        archived: account.archivedAt !== null,
        openedAt: account.openedAt ? account.openedAt.toISOString().slice(0, 10) : null,
        realEstateKind: account.realEstateKind,
        areaSqm: account.areaSqm,
        address: account.address,
        builtYear: account.builtYear,
      });
    }

    const nw = computeNetWorth(positions);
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
    };
  }

  /** Latest known EUR price per asset for the user. */
  private async latestPriceMap(userId: string): Promise<Map<string, Decimal>> {
    const rows = await this.prisma.priceHistory.findMany({
      where: { asset: { userId }, currency: 'EUR' },
      orderBy: { date: 'desc' },
      select: { assetId: true, price: true, date: true },
    });
    const map = new Map<string, Decimal>();
    for (const r of rows) {
      if (!map.has(r.assetId)) map.set(r.assetId, new Decimal(r.price.toString()));
    }
    return map;
  }
}
