import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { ACCOUNT_CATEGORY } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PositionsService } from '../positions/positions.service';
import { round2 } from '../common/num';

// The rate the long-term projection falls back to (a conservative broad-ETF ongoing
// charge), and the only number this service invents.
//
// It is a whole-portfolio fallback, not a per-line one, and the difference is worth
// stating because it is the opposite of what a substitution rate usually means. This
// constant is read at exactly one place, `avgTer ?? DEFAULT_TER_PCT`, and `avgTer` is
// null only when the invested lines that declare a TER add up to no value at all:
// either none declares one, or the only ones that do have no price or are worth zero.
// The moment one priced line declares a rate, the projection runs at the value-weighted
// average of the lines that declare one and multiplies every invested euro by it,
// including the euros sitting on lines that declare nothing. A reader holding 10 000 at
// 0.10 % and 30 000 with no TER entered is projected at 0.10 % over the whole 40 000,
// not at 0.10 % on one line and 0.20 % on the other, so a single cheap line pulls the
// projection of an entire undeclared portfolio down with it.
//
// The web copy branches on the same condition and says the same thing: fees.json's
// kpi.projectedNoteDefault ("Aucun frais courant saisi", no ongoing charge entered at
// all) is what the reader sees when avgTer is null, and kpi.projectedNote ("aux frais
// courants moyens") when it is not.
const DEFAULT_TER_PCT = 0.2;
const PROJECTION_YEARS = 20;

const INVESTED_KINDS = ['etf', 'fund', 'stock'];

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
 * `projected` is the exception, and it is the whole point of the page rather than an
 * oversight. It takes today's invested value, holds it flat for PROJECTION_YEARS, and
 * multiplies it by a rate that is either the value-weighted average TER or, when
 * nothing declares one, DEFAULT_TER_PCT. That rate is applied to lines that declare no
 * TER as well, and lines with no price are outside the base entirely. It is an order of
 * magnitude, not a total anyone will pay.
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
    let investedValue = new Decimal(0);
    let terValue = new Decimal(0); // value of lines that carry a TER
    let terAnnual = new Decimal(0); // annual cost from those lines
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
        // A line with no price adds nothing to the invested base and no annual
        // cost: counting it as zero would quietly lower the average TER.
        if (p.value !== null) investedValue = investedValue.plus(p.value);
        const annualCost =
          p.ter != null && p.value !== null ? new Decimal(p.value).mul(p.ter).div(100) : null;
        if (p.ter != null && annualCost) {
          terValue = terValue.plus(p.value!);
          terAnnual = terAnnual.plus(annualCost);
        }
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
    const avgTer = terValue.gt(0) ? terAnnual.div(terValue).mul(100).toNumber() : null;
    const projTer = avgTer ?? DEFAULT_TER_PCT;
    const projected = {
      years: PROJECTION_YEARS,
      ter: round2(projTer),
      amount: round2(investedValue.mul(projTer).div(100).mul(PROJECTION_YEARS).toNumber()),
    };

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
