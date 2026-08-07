import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import type { AssetClass } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from '../accounts/valuation.service';
import { RealEstateService } from '../real-estate/real-estate.service';
import { EXCLUDE_NON_EXPENSE } from '../categories/categories.service';
import { round2 } from '../common/num';

// Risk weight per asset class (0 = defensive, 1 = most volatile).
const RISK_WEIGHT: Record<AssetClass, number> = {
  cash: 0,
  bonds: 0.25,
  real_estate: 0.4,
  other: 0.5,
  // Collectibles: illiquid and price-volatile, but not as speculative as crypto.
  collectible: 0.6,
  equities: 0.85,
  crypto: 1,
};

export interface Situation {
  birthDate?: string;
  pro?: string;
  owner?: boolean;
  dependents?: number;
  salary?: number;
  fixedExpenses?: number;
  taxRate?: number;
  /**
   * Months of expenses the user chose to hold, replacing the target the web app
   * derives.
   *
   * Not a questionnaire answer, and not stored in this blob: it is the safety
   * cushion's own `monthsCovered`, read off the goal row below on the way out. The
   * figure therefore has one home, and the one screen that edits it is the cushion.
   *
   * It used to be mirrored here by the cushion route, and `saveSituation` replaces the
   * blob wholesale: since the questionnaire form does not carry the key, every save of
   * a birth date or a salary dropped the mirror, and the Synthèse tile fell back to a
   * derived target while /objectifs still showed the reader's own. Two screens, two
   * numbers for one fact. A leftover value from that era is ignored rather than read as
   * a fallback: no screen has been able to edit it since the cushion moved, and the
   * cushion the reader states on /objectifs is a figure they can still change.
   */
  targetMonthsOverride?: number;
}

/**
 * What this endpoint answers, and one thing it deliberately does not.
 *
 * No months of cover, and no liquid total to divide into one. That figure belongs to the
 * cushion, which names the account funding it, and the web app computes it there from
 * that account: this response used to answer it too, from every liquid account the
 * reader owns, and the Synthèse tile reading it showed 99 months where /objectifs/matelas
 * showed 66,2 for the same reader. One question cannot have two endpoints.
 */
export interface ProfileResponse {
  risk: { score: number; byClass: { assetClass: string; pct: number }[] };
  monthlyExpenses: number;
  loanMonthly: number;
  situation: Situation | null;
}

/** Investor profile facts: a risk score from the real allocation, plus the numbers the
 * debt-ratio view and the cushion form need (the personalization is client-side). */
@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
    private readonly realEstate: RealEstateService,
  ) {}

  async build(userId: string): Promise<ProfileResponse> {
    const v = await this.valuation.computeForUser(userId);
    const gross = new Decimal(v.netWorth.gross);

    let score = 0;
    const byClass = v.allocation.map((a) => {
      const pct = gross.gt(0) ? new Decimal(a.valueEur).div(gross).mul(100).toNumber() : 0;
      score += pct * (RISK_WEIGHT[a.assetClass] ?? 0.5);
      return { assetClass: a.assetClass, pct: round2(pct) };
    });

    const monthly = await this.avgMonthlyExpenses(userId);

    const re = await this.realEstate.computeForUser(userId);
    const loanMonthly = re.loans.reduce((s, l) => s + l.monthlyPayment, 0);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { investorProfile: true },
    });

    // The months the reader stated, read where they stated them. Zero is a thing the
    // cushion's slider can say and the derivation cannot: it means "I hold nothing",
    // which that page answers with a warning band of its own. Here it leaves the target
    // derived, since a form asserting that no emergency fund is fine is not something
    // this response should hand to a tile with no room to argue.
    const cushion = await this.prisma.goal.findFirst({
      where: { userId, kind: 'cushion' },
      select: { monthsCovered: true },
    });
    const statedMonths =
      cushion !== null && cushion.monthsCovered !== null && cushion.monthsCovered > 0
        ? cushion.monthsCovered
        : undefined;

    // Home ownership is not asked in the questionnaire anymore: it is derived from
    // owning a "residence principale" in the real-estate section.
    const ownsHome = re.properties.some((p) => p.kind === 'residence_principale');
    const stored = (user?.investorProfile as Situation | null) ?? null;
    const situation: Situation | null =
      stored || ownsHome || statedMonths !== undefined
        ? { ...(stored ?? {}), owner: ownsHome, targetMonthsOverride: statedMonths }
        : null;

    return {
      risk: { score: round2(score), byClass },
      monthlyExpenses: round2(monthly.toNumber()),
      loanMonthly: round2(loanMonthly),
      situation,
    };
  }

  /** Persist the user's investor-profile questionnaire (personal, not financial). */
  async saveSituation(userId: string, situation: Situation): Promise<ProfileResponse> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { investorProfile: situation as object },
    });
    return this.build(userId);
  }

  /** Average monthly real spend over the last 12 months (internal transfers excluded). */
  private async avgMonthlyExpenses(userId: string): Promise<Decimal> {
    const now = new Date();
    const cutoff = new Date(
      Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate()),
    );
    const rows = await this.prisma.transaction.findMany({
      where: {
        account: { userId },
        amount: { lt: 0 },
        date: { gte: cutoff },
        ...EXCLUDE_NON_EXPENSE,
      },
      select: { amount: true },
    });
    if (rows.length === 0) return new Decimal(0);
    const total = rows.reduce(
      (s, r) => s.plus(new Decimal(r.amount.toString()).abs()),
      new Decimal(0),
    );
    return total.div(12);
  }
}
