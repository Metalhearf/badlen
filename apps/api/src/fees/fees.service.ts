import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { ACCOUNT_CATEGORY } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PositionsService } from '../positions/positions.service';
import { round2 } from '../common/num';
import { projectOngoingCharges } from './projection';

/** The line kinds an ongoing charge and a sector breakdown can be read off. */
export const INVESTED_KINDS = ['etf', 'fund', 'stock'];

export interface FeesResponse {
  totalPaid: number;
  holdingsFees: number;
  transactionFees: number;
  investedValue: number;
  pctOfInvested: number;
  avgTer: number | null;
  projected: { years: number; amount: number; ter: number };
  byAccount: { accountId: string; name: string; category: string; fees: number }[];
  byYear: { year: number; fees: number }[];
  funds: {
    holdingId: string;
    accountId: string;
    name: string;
    accountName: string;
    ter: number | null;
    // Null when the line has no known price: its value, and therefore the annual
    // cost its TER represents, cannot be stated.
    value: number | null;
    annualCost: number | null;
  }[];
}

/**
 * Fees "journal": consolidates what we already know (per-line fees, transaction fees/taxes,
 * fund TER) into one view.
 *
 * The per-line fees arrive already resolved, on the position rows: each line's are the fees
 * of its dated lots as soon as it carries one and the amount typed on it while it carries
 * none. Reading Holding.feesTotal here instead is what let this page print one total while
 * the lot table of the same line printed its own, with nothing saying which counted.
 *
 * `totalPaid`, `holdingsFees`, `transactionFees`, `investedValue`, `pctOfInvested`,
 * `avgTer`, `byAccount`, `byYear` and each fund's `annualCost` guess nothing: every one
 * of them is a sum or a ratio of figures the reader entered or a source filled in, and
 * a line that misses one of them contributes nothing rather than a zero.
 *
 * `investedValue`, `avgTer` and `projected` come from `projectOngoingCharges`, which is
 * also what the Analyse tab of the accounts screen reads for one category and for one
 * account. What that rule assumes, and the one figure it invents, are written there.
 */
@Injectable()
export class FeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly positions: PositionsService,
  ) {}

  async build(userId: string): Promise<FeesResponse> {
    const { positions } = await this.positions.computeForUser(userId);

    let holdingsFees = new Decimal(0);
    const byAccount = new Map<string, { name: string; category: string; fees: Decimal }>();
    const funds: FeesResponse['funds'] = [];

    for (const p of positions) {
      if (p.feesTotal) {
        holdingsFees = holdingsFees.plus(p.feesTotal);
        const acc = byAccount.get(p.accountId) ?? {
          name: p.accountName,
          category: ACCOUNT_CATEGORY[p.accountType] ?? 'autre',
          fees: new Decimal(0),
        };
        acc.fees = acc.fees.plus(p.feesTotal);
        byAccount.set(p.accountId, acc);
      }
      if (INVESTED_KINDS.includes(p.kind)) {
        const annualCost =
          p.ter != null && p.value !== null ? new Decimal(p.value).mul(p.ter).div(100) : null;
        funds.push({
          holdingId: p.id,
          accountId: p.accountId,
          name: p.name,
          accountName: p.accountName,
          ter: p.ter,
          value: p.value,
          annualCost: annualCost ? round2(annualCost.toNumber()) : null,
        });
      }
    }

    // Transaction-level fees and taxes (dated), grouped by year and by account.
    const txs = await this.prisma.transaction.findMany({
      where: {
        account: { userId },
        OR: [{ fee: { not: null } }, { tax: { not: null } }],
      },
      select: {
        fee: true,
        tax: true,
        date: true,
        account: { select: { id: true, name: true, type: true } },
      },
    });
    let transactionFees = new Decimal(0);
    const byYear = new Map<number, Decimal>();
    for (const t of txs) {
      const amount = new Decimal(t.fee?.toString() ?? '0').plus(t.tax?.toString() ?? '0');
      if (amount.isZero()) continue;
      transactionFees = transactionFees.plus(amount);
      const year = t.date.getUTCFullYear();
      byYear.set(year, (byYear.get(year) ?? new Decimal(0)).plus(amount));
      const acc = byAccount.get(t.account.id) ?? {
        name: t.account.name,
        category: ACCOUNT_CATEGORY[t.account.type] ?? 'autre',
        fees: new Decimal(0),
      };
      acc.fees = acc.fees.plus(amount);
      byAccount.set(t.account.id, acc);
    }

    const totalPaid = holdingsFees.plus(transactionFees);
    // The lines the projection weighs are exactly the invested ones listed above, so it
    // is handed that list rather than a second tally kept alongside it.
    const { investedValue, avgTer, projected } = projectOngoingCharges(funds);

    return {
      totalPaid: round2(totalPaid.toNumber()),
      holdingsFees: round2(holdingsFees.toNumber()),
      transactionFees: round2(transactionFees.toNumber()),
      investedValue: round2(investedValue.toNumber()),
      pctOfInvested: investedValue.gt(0)
        ? round2(totalPaid.div(investedValue).mul(100).toNumber())
        : 0,
      avgTer: avgTer != null ? round2(avgTer) : null,
      projected,
      byAccount: [...byAccount.entries()]
        .map(([accountId, v]) => ({
          accountId,
          name: v.name,
          category: v.category,
          fees: round2(v.fees.toNumber()),
        }))
        .sort((a, b) => b.fees - a.fees),
      byYear: [...byYear.entries()]
        .map(([year, v]) => ({ year, fees: round2(v.toNumber()) }))
        .sort((a, b) => a.year - b.year),
      // Biggest lines first; the ones we cannot value sit at the end.
      funds: funds.sort((a, b) => (b.value ?? -1) - (a.value ?? -1)),
    };
  }
}
