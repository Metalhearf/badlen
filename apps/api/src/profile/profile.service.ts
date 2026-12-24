import { Inject, Injectable } from '@nestjs/common';
import { round2, type AssetClass } from '@badlen/shared';
import { sessionUserGone } from '../auth/auth.service';
import { toJson } from '../common/json';
import { DB, type Db } from '../prisma/db';
import { ValuationService } from '../accounts/valuation.service';
import { RealEstateService } from '../real-estate/real-estate.service';
import { averageMonthlyExpenses } from '../transactions/counted-transactions';

// Risk weight per asset class (0 = defensive, 1 = most volatile).
const RISK_WEIGHT: Record<AssetClass, number> = {
  cash: 0,
  bonds: 0.25,
  real_estate: 0.4,
  other: 0.5,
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
  retirementAge?: number;
  /**
   * The cushion's own `monthsCovered`, read off the goal row on the way out, never stored
   * here: `saveSituation` replaces this blob wholesale. A value left in it is ignored.
   */
  targetMonthsOverride?: number;
}

/**
 * No months of cover here: that figure belongs to the cushion and its funding account,
 * computed by the web app. Answered here too, it would disagree with /objectifs.
 */
export interface ProfileResponse {
  risk: { score: number; byClass: { assetClass: string; pct: number }[] };
  /**
   * What a month costs this reader, over the twelve behind today, read through
   * `averageMonthlyExpenses` so the budget screen agrees.
   */
  monthlyExpenses: number;
  loanMonthly: number;
  situation: Situation | null;
}

/** Investor profile facts: a risk score from the real allocation, plus the figures the
 * debt-ratio view and the cushion form need. */
@Injectable()
export class ProfileService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly valuation: ValuationService,
    private readonly realEstate: RealEstateService,
  ) {}

  async build(userId: string): Promise<ProfileResponse> {
    const v = await this.valuation.computeForUser(userId);

    let score = 0;
    // The share `splitAllocation` already divided (`shareOfWealth`), so the score weighs
    // the percentages the ring draws.
    const byClass = v.allocation.map((a) => {
      score += a.pct * (RISK_WEIGHT[a.assetClass] ?? 0.5);
      return { assetClass: a.assetClass, pct: round2(a.pct) };
    });

    const monthly = await averageMonthlyExpenses(this.db, userId);

    const re = await this.realEstate.computeForUser(userId);
    /* A monthly FLOW, not the debt: archived loans are out, though they still owe. A loan
       with no schedule is out too, a hole: its instalment is unknown, so the ratio is
       understated by it. */
    const loanMonthly = re.loans
      .filter((l) => !l.archived)
      .reduce((s, l) => s + (l.schedule?.monthlyPayment ?? 0), 0);

    const user = await this.db.orm.public.User.where({ id: userId })
      .select('investorProfile')
      .first();

    // The months the reader stated on the cushion. Zero means "I hold nothing", which
    // the cushion page warns about; here it leaves the target derived.
    const cushion = await this.db.orm.public.Goal.where({ userId, kind: 'cushion' })
      .select('monthsCovered')
      .first();
    const statedMonths =
      cushion !== null && cushion.monthsCovered !== null && cushion.monthsCovered > 0
        ? cushion.monthsCovered
        : undefined;

    // Derived from owning a "residence principale" that is not archived.
    const ownsHome = re.properties.some((p) => !p.archived && p.kind === 'residence_principale');
    const stored = (user?.investorProfile as Situation | null) ?? null;
    const situation: Situation | null =
      stored || ownsHome || statedMonths !== undefined
        ? { ...(stored ?? {}), owner: ownsHome, targetMonthsOverride: statedMonths }
        : null;

    return {
      risk: { score: round2(score), byClass },
      monthlyExpenses: round2(monthly),
      loanMonthly: round2(loanMonthly),
      situation,
    };
  }

  /** Persist the user's investor-profile questionnaire (personal, not financial). */
  async saveSituation(userId: string, situation: Situation): Promise<ProfileResponse> {
    const saved = await this.db.orm.public.User.where({ id: userId }).updateAndCount({
      investorProfile: toJson(situation),
    });
    if (!saved) throw sessionUserGone();
    return this.build(userId);
  }
}
