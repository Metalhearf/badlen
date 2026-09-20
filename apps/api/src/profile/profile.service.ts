import { Injectable } from '@nestjs/common';
import type { AssetClass } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from '../accounts/valuation.service';
import { RealEstateService } from '../real-estate/real-estate.service';
import { averageMonthlyExpenses } from '../transactions/counted-transactions';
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
   * Mirrored here by the cushion route, it would not survive: `saveSituation` replaces
   * the blob wholesale and the questionnaire form does not carry the key, so every save
   * of a birth date or a salary drops the mirror, the Synthèse tile falls back to a
   * derived target and /objectifs still shows the reader's own. Two screens, two numbers
   * for one fact. A value left in this key is ignored rather than read as a fallback: no
   * screen can edit it, and the cushion the reader states on /objectifs is a figure they
   * can still change.
   */
  targetMonthsOverride?: number;
}

/**
 * What this endpoint answers, and one thing it deliberately does not.
 *
 * No months of cover, and no liquid total to divide into one. That figure belongs to the
 * cushion, which names the account funding it, and the web app computes it there from
 * that account. Answered here as well, from every liquid account the reader owns, it
 * puts 99 months on the Synthèse tile where /objectifs/matelas shows 66,2 for the same
 * reader. One question cannot have two endpoints.
 */
export interface ProfileResponse {
  risk: { score: number; byClass: { assetClass: string; pct: number }[] };
  /**
   * What a month costs this reader, over the twelve behind today. It is what the web app
   * sizes an emergency fund on when the reader has stated no fixed expenses, so it is
   * advice and not just a figure.
   *
   * Read through `averageMonthlyExpenses`, which is where the rule lives. This response
   * used to apply half of it — the non-expense categories, never the pairing of a
   * transfer between the reader's own accounts — and announced 151,67 € a month where
   * /budget said 110,00 for the same reader and the same month.
   */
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

    let score = 0;
    // The share the allocation already divided, and not this response's own division of
    // the same money: `splitAllocation` owns "quelle part du patrimoine" and states it in
    // `pct` (see `shareOfWealth`). Dividing here by `netWorth.gross` gave a risk score
    // weighted on percentages the ring on /patrimoine never drew, because the two sums are
    // not the same number -- one adds accounts already rounded to the cent, the other adds
    // holdings.
    const byClass = v.allocation.map((a) => {
      score += a.pct * (RISK_WEIGHT[a.assetClass] ?? 0.5);
      return { assetClass: a.assetClass, pct: round2(a.pct) };
    });

    const monthly = await averageMonthlyExpenses(this.prisma, userId);

    const re = await this.realEstate.computeForUser(userId);
    /* What the reader pays every month on their borrowings, which is a FLOW and not the
       debt: the two perimeters differ, deliberately, and both are named here.

       A loan on the shelf is left out -- `re.loans` carries archived accounts because an
       archived loan still OWES what it owes, and the debt ratio asks a different question:
       what is going out of the reader's account this month. A loan with no schedule is left
       out too, and that one is a hole rather than a decision: nothing in this application
       knows what a loan whose reader never filled in a term costs a month, so the ratio it
       feeds is understated by exactly that loan's instalment. Naming a figure would be
       inventing one. */
    const loanMonthly = re.loans
      .filter((l) => !l.archived)
      .reduce((s, l) => s + (l.schedule?.monthlyPayment ?? 0), 0);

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
    // owning a "residence principale" in the real-estate section. An archived one does not
    // count: `re.properties` carries them now, because what a property is WORTH does not
    // depend on a shelf, but this is a question about the reader's situation today and a
    // closed property account is how they say that chapter is over.
    const ownsHome = re.properties.some((p) => !p.archived && p.kind === 'residence_principale');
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
}
