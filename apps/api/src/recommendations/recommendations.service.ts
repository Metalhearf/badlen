import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  amountRatio,
  cushionBand,
  emergencyFundStatus,
  shareOfWealth,
  taxMaturityYears,
  taxRatesFor,
  type AssetClass,
  type Locale,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService, type UserValuation } from '../accounts/valuation.service';
import { PositionsService } from '../positions/positions.service';
import { averageMonthlyExpenses } from '../transactions/counted-transactions';
import { COPY, fmt } from './messages';
import type { Recommendation, RecommendationsResponse, RecoSeverity } from './dto';
import { monthKey, ymd } from '../common/date-utc';
import { readLots } from '../common/lot-quantity';

// Account types that make up the invested (equity/fund) bucket, where cost basis
// and fees are meaningful.
const INVESTED_TYPES = ['pea', 'av', 'cto'];

const SEVERITY_RANK: Record<RecoSeverity, number> = { warning: 0, info: 1, good: 2 };

/** A card as a rule writes it: the deadline is the one field only a dated rule fills. */
type Advice = Omit<Recommendation, 'deadline'> & { deadline?: string };

/** The copy and the number formats for one request, passed to every rule. */
interface Copy {
  c: (typeof COPY)[Locale];
  f: ReturnType<typeof fmt>;
}

/**
 * Rule-based advisory engine. It reads the user's real portfolio (allocation,
 * positions, trades, cash-flow) and emits deterministic, explainable
 * recommendations plus an overall health score. No external calls, no AI.
 */
@Injectable()
export class RecommendationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
    private readonly positions: PositionsService,
  ) {}

  async build(userId: string, locale: Locale = 'fr'): Promise<RecommendationsResponse> {
    const c = COPY[locale];
    const f = fmt(locale);
    const [v, pos] = await Promise.all([
      this.valuation.computeForUser(userId),
      this.positions.computeForUser(userId),
    ]);

    const byClass = new Map<string, Decimal>();
    for (const slice of v.allocation) byClass.set(slice.assetClass, new Decimal(slice.valueEur));
    const classValue = (c: AssetClass) => byClass.get(c) ?? new Decimal(0);
    // What part of the wealth a class is, asked of the one place that answers it. This
    // file used to divide twice and by two different things -- `netWorth.gross` here,
    // `netWorth.net` in the liquidity rule ninety lines below -- so a reader was told
    // their cash was 9,1 % of their wealth under a ring drawing it at 5,0 %.
    const classShare = (c: AssetClass) => shareOfWealth(v.allocation, c);

    const recos: Recommendation[] = [];
    const healths: number[] = []; // 0..1 per applied dimension, averaged into the score
    // A rule states a deadline only when it has one, so the fifteen cards that count
    // down to nothing stay written as what they say rather than each carrying a null.
    const add = (r: Advice, health?: number) => {
      recos.push({ ...r, deadline: r.deadline ?? null });
      if (health != null) healths.push(health);
    };

    const t: Copy = { c, f };
    this.diversification(pos, add, t);
    await this.liquidity(userId, classShare('cash'), classValue('cash'), v.accounts, add, t);
    await this.regularity(userId, add, t);
    this.crypto(classShare('crypto'), add, t);
    this.tax(v.accounts, add, t);
    this.fees(pos.positions, v.accounts, add, t);

    const score = healths.length
      ? Math.round((healths.reduce((a, b) => a + b, 0) / healths.length) * 100)
      : null;

    recos.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    return { score, recommendations: recos };
  }

  /** Concentration risk: how much of the invested book sits in a single line. */
  private diversification(
    pos: Awaited<ReturnType<PositionsService['computeForUser']>>,
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): void {
    if (pos.positions.length === 0) return;
    // positions are sorted by descending value, so the first is the heaviest.
    const top = pos.positions[0]!;
    const w = top.weight;
    // A book worth nothing has no shares to judge. Every line unpriced, or the whole of
    // it declared dead, and `weight` is null rather than zero: with zero read as a share
    // this rule answered "well spread, nothing above a quarter" and scored the dimension
    // a perfect one, about a portfolio it could not value a single line of.
    if (w === null) return;
    if (w > 50) {
      add(
        {
          id: 'diversification',
          category: 'diversification',
          severity: 'warning',
          title: c.diversification.highTitle,
          metric: f.pct1(w),
          detail: c.diversification.high(top.name, f.pct1(w)),
        },
        0.35,
      );
    } else if (w > 25) {
      add(
        {
          id: 'diversification',
          category: 'diversification',
          severity: 'info',
          title: c.diversification.okTitle,
          metric: f.pct1(w),
          detail: c.diversification.ok(top.name, f.pct1(w)),
        },
        0.75,
      );
    } else {
      add(
        {
          id: 'diversification',
          category: 'diversification',
          severity: 'good',
          title: c.diversification.goodTitle,
          metric: f.pct1(w),
          detail: c.diversification.good(f.pct1(w)),
        },
        1,
      );
    }
  }

  /**
   * Emergency fund: how many months of expenses the reader's reserve covers.
   *
   * `cashShare` arrives already answered, from `shareOfWealth`, and is the very figure the
   * ring on /patrimoine draws: this rule both prints it ("les liquidités représentent X de
   * votre patrimoine") and reads a threshold off it, so the two screens cannot be allowed
   * to name one share with two numbers. It used to divide the cash by net worth here,
   * which on a book carrying debt is a smaller denominator and therefore a larger share --
   * the 40 % threshold below now fires later than it did, on the share the reader is shown.
   */
  private async liquidity(
    userId: string,
    cashShare: number,
    cash: Decimal,
    accounts: UserValuation['accounts'],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): Promise<void> {
    const reserve = await this.reserveMonths(userId, cash, accounts);

    if (reserve !== null) {
      const { months, targetMonths } = reserve;
      // Every branch below prints the months to one decimal, through the same formatter,
      // and the verdict is read off that same rounded figure. Rounding to the whole month
      // put two opposite verdicts on one printed figure once the course's ceiling came
      // down to 9: 8,6 months read "9 mois, matelas sain" and 9,4 read "9 mois, liquidités
      // abondantes". Judging the raw figure leaves the tail of that: a reserve of 9,04
      // months prints "9,0 mois" and would be told it is well beyond nine. What a card
      // says and what it shows have to be the same number, so both come from `shown`.
      const shown = Math.round(months * 10) / 10;

      if (targetMonths !== null) {
        // The reader has said how many months they want held, so that is what this card
        // measures them against -- `emergencyFundStatus`, the same scale the Synthèse tile
        // has drawn the cushion with since it was built, and now the one every screen
        // reads. It used to band the covered months against the course's fixed 3 to 9
        // whatever the reader had asked for, which put a verdict in front of them that was
        // not about their reserve: ten months covered against a twelve-month target read
        // "liquidités abondantes, au-delà d'un matelas de 3 à 9 mois" while /objectifs
        // showed the same person a progress bar and euros left to fund, and five months
        // against that same target read "une réserve saine sans excès dormant".
        //
        // There is no band above the target any more. Money held past a figure its reader
        // chose is not a surplus this service can name: only they know why it is there.
        // What the card can still say is how much of their wealth sits in cash, which is a
        // share and asserts nothing about months, and the met branch below says it in the
        // same sentence as the verdict rather than in place of it.
        const status = emergencyFundStatus(shown, targetMonths);
        if (status === 'low') {
          add(
            {
              id: 'liquidity',
              category: 'liquidity',
              severity: 'warning',
              title: c.liquidity.cushionShortTitle,
              metric: c.liquidity.months(f.num1(shown)),
              detail: c.liquidity.cushionShort(f.num1(shown), targetMonths),
            },
            0.4,
          );
        } else if (status === 'ok') {
          add(
            {
              id: 'liquidity',
              category: 'liquidity',
              severity: 'info',
              title: c.liquidity.cushionNearTitle,
              metric: c.liquidity.months(f.num1(shown)),
              detail: c.liquidity.cushionNear(f.num1(shown), targetMonths),
            },
            0.7,
          );
        } else if (cashShare > 40) {
          // The cushion is the size its reader asked for and they still hold a lot of idle
          // money, which the months of a designated reserve cannot say on their own. One
          // sentence says both, rather than a share-of-wealth card taking the place of the
          // verdict: the reader keeps the answer about their own target, which is the one
          // this card exists to give.
          add(
            {
              id: 'liquidity',
              category: 'liquidity',
              severity: 'info',
              title: c.liquidity.cushionMetTitle,
              metric: c.liquidity.months(f.num1(shown)),
              detail: c.liquidity.cushionMetIdle(f.num1(shown), targetMonths, f.pct0(cashShare)),
            },
            0.7,
          );
        } else {
          add(
            {
              id: 'liquidity',
              category: 'liquidity',
              severity: 'good',
              title: c.liquidity.cushionMetTitle,
              metric: c.liquidity.months(f.num1(shown)),
              detail: c.liquidity.cushionMet(f.num1(shown), targetMonths),
            },
            1,
          );
        }
        return;
      }

      // Nobody has stated a cushion, so nothing the reader said contradicts the course,
      // and its three bands are the only scale there is to read a reserve by: the same
      // function and the same bounds the slider on /objectifs/matelas previews with. This
      // side used to hold its own `< 3` and a ceiling of 18 that came from none of the
      // course's three ranges and cleared the top of the widest.
      const band = cushionBand(shown);
      if (band === 'exposed') {
        add(
          {
            id: 'liquidity',
            category: 'liquidity',
            severity: 'warning',
            title: c.liquidity.lowTitle,
            metric: c.liquidity.months(f.num1(shown)),
            detail: c.liquidity.low(f.num1(shown)),
          },
          0.4,
        );
      } else if (band === 'ample') {
        // Past the covered band, and that is the whole of what this card says. It used to
        // add "invest the excess", which asserts a surplus: what to do with money above
        // the band cannot be answered without knowing the target, and on this path there
        // is none to know. So the card stops at the fact.
        add(
          {
            id: 'liquidity',
            category: 'liquidity',
            severity: 'info',
            title: c.liquidity.highTitle,
            metric: c.liquidity.months(f.num1(shown)),
            detail: c.liquidity.high(f.num1(shown), f.pct0(cashShare)),
          },
          0.7,
        );
      } else {
        add(
          {
            id: 'liquidity',
            category: 'liquidity',
            severity: 'good',
            title: c.liquidity.goodTitle,
            metric: c.liquidity.months(f.num1(shown)),
            detail: c.liquidity.good(f.num1(shown)),
          },
          1,
        );
      }
      return;
    }

    // No usable expense history: judge on the cash share alone.
    if (cashShare > 40) {
      add(
        {
          id: 'liquidity',
          category: 'liquidity',
          severity: 'info',
          title: c.liquidity.shareTitle,
          metric: f.pct0(cashShare),
          detail: c.liquidity.share(f.pct0(cashShare)),
        },
        0.7,
      );
    }
  }

  /** Investment regularity (dollar-cost averaging) over the last 12 months. */
  private async regularity(
    userId: string,
    add: (r: Advice, health?: number) => void,
    { c }: Copy,
  ): Promise<void> {
    // Unordered: the dates of the buys, counted into a set of months by lookup rather
    // than walked.
    const buys = await readLots(this.prisma, {
      where: { userId, side: 'buy' },
      order: 'unordered',
      select: { date: true },
    });
    if (buys.length === 0) return;

    const now = new Date();
    // The first day of the month eleven back, so the window is the current month and
    // the eleven before it: the twelve the card counts against. Starting a full year
    // back instead let the same-numbered month of last year in as a thirteenth, and a
    // reader who had bought in every one of them was told they had "investi sur 13 des
    // 12 derniers mois", against a `13/12` metric. The day is 1 rather than today's
    // because the count is over whole calendar months: keeping today's day would cut
    // the oldest month in half, and `Date.UTC` would slide a 31st onto the 1st of the
    // month after whenever the month eleven back is a short one.
    const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
    const months = new Set(buys.filter((b) => b.date >= cutoff).map((b) => monthKey(b.date)));
    const n = months.size;

    if (n >= 6) {
      add(
        {
          id: 'regularity',
          category: 'regularity',
          severity: 'good',
          title: c.regularity.goodTitle,
          metric: c.regularity.ofMonths(n),
          detail: c.regularity.good(n),
        },
        1,
      );
    } else if (n >= 1) {
      add(
        {
          id: 'regularity',
          category: 'regularity',
          severity: 'info',
          title: c.regularity.irregularTitle,
          metric: c.regularity.ofMonths(n),
          detail: c.regularity.irregular(n),
        },
        0.65,
      );
    } else {
      add(
        {
          id: 'regularity',
          category: 'regularity',
          severity: 'info',
          title: c.regularity.noneTitle,
          metric: c.regularity.ofMonths(0),
          detail: c.regularity.none,
        },
        0.55,
      );
    }
  }

  /** Crypto exposure as a share of assets. */
  private crypto(share: number, add: (r: Advice, health?: number) => void, { c, f }: Copy): void {
    if (share < 0.5) return; // negligible, not worth a card
    if (share > 15) {
      add(
        {
          id: 'crypto',
          category: 'crypto',
          severity: 'warning',
          title: c.crypto.highTitle,
          metric: f.pct1(share),
          detail: c.crypto.high(f.pct1(share)),
        },
        0.5,
      );
    } else if (share >= 5) {
      add(
        {
          id: 'crypto',
          category: 'crypto',
          severity: 'info',
          title: c.crypto.notableTitle,
          metric: f.pct1(share),
          detail: c.crypto.notable(f.pct1(share)),
        },
        0.8,
      );
    } else {
      add(
        {
          id: 'crypto',
          category: 'crypto',
          severity: 'good',
          title: c.crypto.measuredTitle,
          metric: f.pct1(share),
          detail: c.crypto.measured(f.pct1(share)),
        },
        1,
      );
    }
  }

  /**
   * The tax-maturity milestone of a PEA or of an assurance-vie: the day it is reached, and
   * what is owed on the far side of it.
   *
   * Both the threshold and the rates come from the shared table (`tax.ts`) with whatever
   * the reader corrected on that account laid over them, so this sentence and the estimate
   * on the account screen quote one set of figures. They were written here as `5` and
   * `18.6` until September 2026, and written again in the card, which is how the two came
   * to disagree about a mature assurance-vie.
   */
  private tax(
    accounts: Awaited<ReturnType<ValuationService['computeForUser']>>['accounts'],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): void {
    const now = new Date();
    for (const a of accounts) {
      if (a.archived) continue;
      if ((a.type !== 'pea' && a.type !== 'av') || !a.openedAt) continue;
      const years = taxMaturityYears(a.type);
      if (years === null) continue;
      const rates = taxRatesFor(a.type, a);
      const wrapper = c.tax.wrapper(a.type);
      const opened = new Date(a.openedAt);
      const mature = new Date(opened);
      mature.setUTCFullYear(mature.getUTCFullYear() + years);

      if (now >= mature) {
        add(
          {
            id: `tax-${a.id}`,
            category: 'tax',
            severity: 'good',
            title: c.tax.matureTitle(a.type),
            metric: null,
            // Two sentences and not one, because a mature PEA and a mature assurance-vie
            // do not owe the same thing. The plan's gains leave income tax behind
            // altogether; the contract's keep a reduced share of it above an annual
            // allowance this application does not know and does not model. One sentence
            // said "exonérés d'impôt sur le revenu" for both, which was false for half of
            // the accounts it was shown on. The branch is on the rate rather than on the
            // type, so a reader whose own allowance covers their gains sets the matured
            // rate to zero and gets the sentence that is then true for them. The reduced
            // sentence is handed the type all the same, because what the rate applies
            // above is the wrapper's business and not the rate's.
            detail:
              rates.maturedIncomePct === 0
                ? c.tax.matureExempt(
                    wrapper,
                    f.date(opened),
                    years,
                    f.date(mature),
                    f.num1(rates.socialPct),
                  )
                : c.tax.matureReduced(
                    wrapper,
                    a.type,
                    f.date(opened),
                    years,
                    f.date(mature),
                    f.num1(rates.socialPct),
                    f.num1(rates.maturedIncomePct),
                  ),
          },
          1,
        );
      } else {
        add(
          {
            id: `tax-${a.id}`,
            category: 'tax',
            severity: 'info',
            title: c.tax.comingTitle(a.type),
            metric: f.date(mature),
            // The same day the metric and the sentence show, as the day itself: the
            // reader's browser turns it into the delay that stands beside it.
            deadline: ymd(mature),
            // The date stands whatever the reader stated their matured rate to be, and the
            // sentence quotes no rate for that reason: the threshold is what opens the
            // annual allowance on an assurance-vie, so it is worth reaching even where the
            // income-tax rate on the far side of it is the same figure as today's.
            detail: c.tax.coming(wrapper, f.date(opened), years, f.date(mature)),
          },
          0.9,
        );
      }
    }
  }

  /** Cost of ownership on the invested book. */
  private fees(
    positions: Awaited<ReturnType<PositionsService['computeForUser']>>['positions'],
    accounts: Awaited<ReturnType<ValuationService['computeForUser']>>['accounts'],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): void {
    const investedValue = accounts
      .filter((a) => INVESTED_TYPES.includes(a.type))
      .reduce((s, a) => s.plus(new Decimal(a.valueEur)), new Decimal(0));
    if (investedValue.lte(0)) return;

    // Off the position rows this run already computed, which is where each line's fees are
    // resolved: its dated lots' fees as soon as it carries one, the amount typed on it
    // otherwise. Read straight from the Holding column instead, this recommendation would
    // name a third total beside the cost-of-ownership page and the performance card, on a
    // line whose lots had taken over: exactly the defect this closes.
    const fees = positions
      .filter((p) => INVESTED_TYPES.includes(p.accountType))
      .reduce((s, p) => s.plus(p.feesTotal ?? 0), new Decimal(0));
    if (fees.lte(0)) return;

    const pct = fees.div(investedValue).mul(100).toNumber();
    add({
      id: 'fees',
      category: 'fees',
      severity: 'info',
      title: c.fees.title,
      metric: f.eur(fees.toFixed(2)),
      detail: c.fees.detail(f.eur(fees.toFixed(2)), f.pct1(pct)),
    });
  }

  /**
   * The months of expenses the reader's reserve covers, whose money that is, and the
   * months they asked to hold.
   *
   * The cushion first, whenever they have stated one: it names the account that funds it,
   * what a month costs them and how many of those months it is for, and those figures are
   * the ones /objectifs/matelas and the Synthèse tile both show. Advice quoting a third
   * figure, from every liquid account instead, would contradict both screens while wearing
   * the same words.
   *
   * A cushion whose account has since been deleted, or which costs nothing a month, gives
   * no figure at all rather than falling back on that liquid total: the fallback is
   * exactly the fault being removed. The caller then judges on the cash share, which
   * counts no months and so cannot disagree with any.
   *
   * With no cushion, no screen states a rival figure, and the reader still gets the
   * reserve advice they always had: everything liquid divided by what a month costs
   * them, which `averageMonthlyExpenses` answers and this file no longer works out for
   * itself. Its own copy applied half the rule — the non-expense categories, never the
   * pairing of a transfer between the reader's own accounts — so the divisor came out a
   * third too high and this card announced a reserve that runs out well before it does.
   * On the audit's month, 20 000 € of cash read 131,9 months instead of 181,8, on the
   * one figure a reader looks at to decide whether they can afford to invest.
   */
  private async reserveMonths(
    userId: string,
    cash: Decimal,
    accounts: UserValuation['accounts'],
  ): Promise<{ months: number; targetMonths: number | null } | null> {
    const cushion = await this.prisma.goal.findFirst({
      where: { userId, kind: 'cushion' },
      select: { accountIds: true, monthlyExpenses: true, monthsCovered: true },
    });
    if (cushion) {
      const linked = accounts.filter((a) => cushion.accountIds.includes(a.id));
      const funded = linked.reduce((s, a) => s.plus(new Decimal(a.valueEur)), new Decimal(0));
      const months =
        linked.length === 0 || cushion.monthlyExpenses === null
          ? null
          : amountRatio(funded.toFixed(2), cushion.monthlyExpenses.toString());
      // A stated cushion carries the months it aims at, and that figure is what the card
      // holds the reserve against. Zero is not one of them: a reader who drags the slider
      // to zero is saying they hold nothing, which every reserve on earth clears, and a
      // verdict nobody can fail is not a verdict. It gives no figure at all rather than
      // falling back on the course's range, because falling back is the fault itself --
      // the reader has spoken, and the course is no longer the question being asked.
      const target = cushion.monthsCovered;
      if (months === null || target === null || target <= 0) return null;
      return { months, targetMonths: target };
    }

    const monthly = await averageMonthlyExpenses(this.prisma, userId);
    if (monthly.lte(0)) return null;
    return { months: cash.div(monthly).toNumber(), targetMonths: null };
  }
}
