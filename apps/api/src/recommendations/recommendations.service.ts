import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  accountCategoryOf,
  amountRatio,
  contributionCapEur,
  cushionBand,
  savingsCapEur,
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
import type { Recommendation, RecommendationsResponse, RecoSeverity, RecoSubject } from './dto';
import { monthKey, ymd } from '../common/date-utc';
import { readLots } from '../common/lot-quantity';
import { INVESTED_ACCOUNT_TYPES, isInvestedLine } from '../fees/invested-book';
import { projectOngoingCharges } from '../fees/projection';

const SEVERITY_RANK: Record<RecoSeverity, number> = { warning: 0, info: 1, good: 2 };

/**
 * A card as a rule writes it: the deadline and the subject are the two fields a rule
 * fills only when it has one, so the cards that count down to nothing and the ones about
 * the portfolio at large stay written as what they say.
 */
type Advice = Omit<Recommendation, 'deadline' | 'subject'> & {
  deadline?: string;
  subject?: RecoSubject;
};

/**
 * The share of the ceiling a reader has to have stated before a card says anything about
 * it. Below it the room left is the ordinary state of the envelope and there is nothing
 * to tell; a card on every PEA in the country would be noise.
 */
const CAP_NEAR_RATIO = 0.9;

/** The wallets the crypto card is about, as the screen that lists them. */
const CRYPTO_CATEGORY: RecoSubject = { kind: 'accountCategory', key: 'crypto' };

/** One account, as the thing its card offers to open. */
function accountSubject(account: { id: string; type: string }): RecoSubject {
  return { kind: 'account', id: account.id, category: accountCategoryOf(account) };
}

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
    // file used to divide twice and by two different things, `netWorth.gross` here,
    // `netWorth.net` in the liquidity rule ninety lines below, so a reader was told
    // their cash was 9,1 % of their wealth under a ring drawing it at 5,0 %.
    const classShare = (c: AssetClass) => shareOfWealth(v.allocation, c);

    const recos: Recommendation[] = [];
    const healths: number[] = []; // 0..1 per applied dimension, averaged into the score
    // A rule states a deadline only when it has one, so the fifteen cards that count
    // down to nothing stay written as what they say rather than each carrying a null.
    const add = (r: Advice, health?: number) => {
      recos.push({ ...r, deadline: r.deadline ?? null, subject: r.subject ?? null });
      if (health != null) healths.push(health);
    };

    const t: Copy = { c, f };
    this.diversification(pos, add, t);
    await this.liquidity(userId, classShare('cash'), classValue('cash'), v.accounts, add, t);
    await this.regularity(userId, add, t);
    this.crypto(classShare('crypto'), add, t);
    this.tax(v.accounts, add, t);
    this.contributionCaps(v.accounts, add, t);
    await this.fees(userId, pos.positions, add, t);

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
    // The line is held by one account, and the account's own screen is where it is
    // listed: the card names a line, so it opens where that line can be read.
    const held = accountSubject({ id: top.accountId, type: top.accountType });
    if (w > 50) {
      add(
        {
          id: 'diversification',
          category: 'diversification',
          severity: 'warning',
          title: c.diversification.highTitle,
          metric: f.pct1(w),
          subject: held,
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
          subject: held,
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
          subject: held,
          detail: c.diversification.good(f.pct1(w)),
        },
        1,
      );
    }
  }

  /**
   * Emergency fund: how many months of expenses the reader's reserve covers.
   *
   * `cashShare` arrives already answered, from `shareOfWealth`, and is the figure the ring
   * on the wealth screen draws. This rule both prints it and reads a threshold off it, so
   * the two screens may not name one share with two numbers; dividing the cash by net
   * worth here would be a smaller denominator on a book carrying debt, and the threshold
   * would fire on a share the reader is never shown.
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
        // measures them against: `emergencyFundStatus`, the scale every screen reads.
        // Banding the covered months against the course's fixed range instead puts a
        // verdict in front of them that is not about their reserve, and contradicts the
        // progress bar the goals page shows the same person.
        //
        // There is no band above the target: money held past a figure its reader chose is
        // not a surplus this service can name. What the card can still say is how much of
        // their wealth sits in cash, which asserts nothing about months.
        const status = emergencyFundStatus(shown, targetMonths);
        if (status === 'low') {
          add(
            {
              id: 'liquidity',
              category: 'liquidity',
              severity: 'warning',
              title: c.liquidity.cushionShortTitle,
              metric: c.liquidity.months(f.num1(shown)),
              subject: { kind: 'cushion' },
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
              subject: { kind: 'cushion' },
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
              subject: { kind: 'cushion' },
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
              subject: { kind: 'cushion' },
              detail: c.liquidity.cushionMet(f.num1(shown), targetMonths),
            },
            1,
          );
        }
        return;
      }

      // Nobody has stated a cushion, so nothing the reader said contradicts the course,
      // and its three bands are the only scale there is to read a reserve by: the same
      // function and the same bounds the slider on /objectifs previews with. This
      // Bounds of its own here, a `< 3` and a ceiling of 18, come from none of the
      // course's three ranges and clear the top of the widest.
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
        // Past the covered band, and that is the whole of what this card says. Adding
        // "invest the excess" asserts a surplus, and what to do with money above the band
        // cannot be answered without knowing the target, which this path does not. So the
        // card stops at the fact.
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
          subject: CRYPTO_CATEGORY,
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
          subject: CRYPTO_CATEGORY,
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
          subject: CRYPTO_CATEGORY,
          detail: c.crypto.measured(f.pct1(share)),
        },
        1,
      );
    }
  }

  /**
   * The tax-maturity milestone of a PEA or of an assurance-vie: the day it is reached, and
   * what is owed on the far side of it. Both the threshold and the rates come from the
   * shared table (`tax.ts`) with whatever the reader corrected on that account laid over
   * them, so this sentence and the estimate on the account screen quote one set of figures.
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
            subject: accountSubject(a),
            // Two sentences and not one, because a mature PEA and a mature assurance-vie
            // do not owe the same thing: the plan's gains leave income tax behind, the
            // contract's keep a reduced share of it above an annual allowance this
            // application does not model.
            //
            // The branch is on the rate rather than on the type, so a reader whose own
            // allowance covers their gains sets the matured rate to zero and gets the
            // sentence that is then true for them. The reduced sentence is handed the
            // type all the same, because what the rate applies above is the wrapper's
            // business.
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
            subject: accountSubject(a),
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

  /**
   * What is left of the ceiling on payments into an envelope that has one, account by
   * account: a passbook and a plan each speak for themselves, with their own name and
   * their own ceiling, because the figures differ by an order of magnitude between
   * products and a total across them would be measured against nothing.
   *
   * The ceiling counts the payments and never the value: a plan worth 300 000 EUR whose
   * holder has paid in 90 000 is not full, and gains do not consume it. So this branch
   * reads `contributionsEur`, the total the reader states, and says nothing at all on an
   * account where they have stated none. Reading `valueEur` instead would make the card a
   * false statement about tax law on a page a reader acts on, which is the whole reason
   * that column is stated rather than derived (see `CONTRIBUTION_CAP_EUR`).
   *
   * A passbook has no such column and is handled by `savingsCap` below, on the balance and
   * with the care that demands.
   *
   * No branch scores the dimension. An envelope filled to its ceiling is a plan that
   * worked, not a fault, and averaging it into a health score would mark a reader down for
   * having saved.
   */
  private contributionCaps(
    accounts: UserValuation['accounts'],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): void {
    for (const a of accounts) {
      // Archived means closed, and a closed passbook has no ceiling worth a word.
      // `archived` is what the valuation answers for `archivedAt`, the one place this
      // distinction is made.
      if (a.archived) continue;
      if (a.type === 'savings') {
        this.savingsCap(a, add, { c, f });
        continue;
      }
      const cap = contributionCapEur(a.type);
      if (cap === null || a.contributionsEur === null) continue;

      const paid = new Decimal(a.contributionsEur);
      const share = paid.div(cap).toNumber();
      if (share < CAP_NEAR_RATIO) continue;

      const capLabel = f.eur0(cap);
      const paidLabel = f.eur(paid.toFixed(2));
      // Past the ceiling as well as on it: a holder who has paid in more than the law
      // allows still cannot pay in, and the figure they stated is theirs to sort out with
      // their bank rather than an error this card corrects.
      if (share >= 1) {
        add({
          id: `cap-${a.id}`,
          category: 'caps',
          severity: 'info',
          title: c.caps.reachedTitle,
          metric: f.pct0(share * 100),
          subject: accountSubject(a),
          detail: c.caps.reached(a.name, paidLabel, capLabel),
        });
      } else {
        add({
          id: `cap-${a.id}`,
          category: 'caps',
          severity: 'info',
          title: c.caps.nearTitle,
          metric: f.pct0(share * 100),
          subject: accountSubject(a),
          detail: c.caps.near(
            a.name,
            paidLabel,
            capLabel,
            f.eur(new Decimal(cap).minus(paid).toFixed(2)),
          ),
        });
      }
    }
  }

  /**
   * The ceiling on one passbook, which is a different question from the one above because
   * the figure this application holds is different.
   *
   * A PEA states its payments. A passbook states nothing: what is known is the balance,
   * and a balance is the payments plus every year of interest credited since the account
   * was opened. The two cannot be separated here, and they must not be confused, because
   * the ceiling counts only the first.
   *
   * What follows from that is the whole shape of this rule. Below the ceiling, the balance
   * is an upper bound on what was paid in, so the room left is *at least* the difference,
   * and the card says "at least" rather than naming a figure that would be short by the
   * interest and would stop a reader paying in before they had to. At or above it, no
   * figure is named at all: whether the payments themselves have reached the ceiling is
   * something only the holder's bank knows.
   *
   * One card per passbook and never one for the savings at large, each naming its own
   * account and opening it, because the ceilings differ by an order of magnitude between
   * products and a total across them would be measured against nothing.
   */
  private savingsCap(
    account: UserValuation['accounts'][number],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): void {
    // Null on a passbook nobody has named, which is most of them, and the card then says
    // nothing rather than reading it against the commonest product's figure.
    const cap = savingsCapEur(account.savingsProduct);
    if (cap === null) return;

    const balance = new Decimal(account.valueEur);
    const share = balance.div(cap).toNumber();
    if (share < CAP_NEAR_RATIO) return;

    const capLabel = f.eur0(cap);
    const balanceLabel = f.eur(balance.toFixed(2));
    const card = {
      id: `cap-${account.id}`,
      category: 'caps' as const,
      severity: 'info' as const,
      metric: f.pct0(share * 100),
      subject: accountSubject(account),
    };
    if (share >= 1) {
      add({
        ...card,
        title: c.caps.savingsFullTitle,
        detail: c.caps.savingsFull(account.name, balanceLabel, capLabel),
      });
    } else {
      add({
        ...card,
        title: c.caps.savingsNearTitle,
        detail: c.caps.savingsNear(
          account.name,
          balanceLabel,
          capLabel,
          f.eur(new Decimal(cap).minus(balance).toFixed(2)),
        ),
      });
    }
  }

  /**
   * Cost of ownership on the invested book: the two figures the fees page prints, in a
   * sentence.
   *
   * The same scope and the same arithmetic as `FeesService`, down to the operations'
   * fees and taxes, because this card writes that page's sentence in other words and a
   * card that counted its own set is how a reader came to read two totals one click
   * apart.
   */
  private async fees(
    userId: string,
    positions: Awaited<ReturnType<PositionsService['computeForUser']>>['positions'],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): Promise<void> {
    // Off the position rows this run already computed, which is where each line's fees are
    // resolved: its dated lots' fees as soon as it carries one, the amount typed on it
    // otherwise. Read straight from the Holding column instead, this recommendation would
    // name a third total beside the cost-of-ownership page and the performance card, on a
    // line whose lots had taken over: exactly the defect this closes.
    const lines = positions.filter(isInvestedLine);
    const operations = await this.prisma.transaction.findMany({
      where: {
        account: { userId, type: { in: INVESTED_ACCOUNT_TYPES } },
        OR: [{ fee: { not: null } }, { tax: { not: null } }],
      },
      select: { fee: true, tax: true },
    });
    const fees = lines
      .reduce((s, p) => s.plus(p.feesTotal ?? 0), new Decimal(0))
      .plus(
        operations.reduce(
          (s, t) => s.plus(t.fee?.toString() ?? '0').plus(t.tax?.toString() ?? '0'),
          new Decimal(0),
        ),
      );
    if (fees.lte(0)) return;

    // The base the fees page divides by, read from the rule that owns it rather than
    // summed again here: the value of the same lines, unpriced ones outside it.
    const { investedValue } = projectOngoingCharges(lines);
    if (investedValue.lte(0)) return;

    const pct = fees.div(investedValue).mul(100).toNumber();
    add({
      id: 'fees',
      category: 'fees',
      severity: 'info',
      title: c.fees.title,
      metric: f.eur(fees.toFixed(2)),
      subject: { kind: 'fees' },
      detail: c.fees.detail(f.eur(fees.toFixed(2)), f.pct1(pct)),
    });
  }

  /**
   * The months of expenses the reader's reserve covers, whose money that is, and the
   * months they asked to hold.
   *
   * The cushion first, whenever they have stated one: it names the account that funds it,
   * what a month costs them and how many months that is, the same figures the cushion page
   * and the Synthèse tile show. Advice quoting a third figure, from every liquid account
   * instead, would contradict both screens while wearing the same words.
   *
   * A cushion whose account has since been deleted, or which costs nothing a month, gives
   * no figure rather than falling back on that liquid total, since the fallback is the
   * fault being avoided. The caller then judges on the cash share, which counts no months.
   *
   * With no cushion, no screen states a rival figure and the reader gets the reserve
   * advice they always had: everything liquid divided by what a month costs them, which
   * `averageMonthlyExpenses` answers. A copy of that rule here would apply half of it, the
   * non-expense categories without the pairing of a transfer between the reader's own
   * accounts, and announce a reserve that runs out well before it does.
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
