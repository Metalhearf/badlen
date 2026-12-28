import { Inject, Injectable } from '@nestjs/common';
import { and, or } from '@prisma/orm-postgres/orm-client';
import { Decimal } from 'decimal.js';
import {
  accountCategoryOf,
  amountRatio,
  contributionCapEur,
  cushionBand,
  savingsCapEur,
  emergencyFundStatus,
  shareOfWealth,
  taxMaturityDate,
  taxMaturityYears,
  taxRatesFor,
  type AssetClass,
  type Locale,
} from '@badlen/shared';
import { textList, toDecimal } from '../prisma/columns';
import { DB, type Db } from '../prisma/db';
import { ValuationService, type UserValuation } from '../accounts/valuation.service';
import { PositionsService } from '../positions/positions.service';
import { averageMonthlyExpenses } from '../transactions/counted-transactions';
import { COPY, fmt } from './messages';
import type { Recommendation, RecommendationsResponse, RecoSeverity, RecoSubject } from './dto';
import { monthKey, ymd } from '../common/date-utc';
import { INVESTED_ACCOUNT_TYPES, isInvestedLine } from '../fees/invested-book';
import { projectOngoingCharges } from '../fees/projection';

const SEVERITY_RANK: Record<RecoSeverity, number> = { warning: 0, info: 1, good: 2 };

/** A card as a rule writes it; a rule fills the deadline and subject only when it has them. */
type Advice = Omit<Recommendation, 'deadline' | 'subject'> & {
  deadline?: string;
  subject?: RecoSubject;
};

/** Below this share of the ceiling, the room left is ordinary and not worth a card. */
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
    @Inject(DB) private readonly db: Db,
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
    // The share the wealth ring draws, so a card never quotes a second figure for it.
    const classShare = (c: AssetClass) => shareOfWealth(v.allocation, c);

    const recos: Recommendation[] = [];
    const healths: number[] = []; // 0..1 per applied dimension, averaged into the score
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
    // Nothing valued: null, not zero, or the rule would praise a book it cannot see.
    if (w === null) return;
    // The card opens the account where the line is listed.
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

  /** How many months of expenses the reserve covers; `cashShare` is the ring's own figure. */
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
      // The verdict reads the same rounded figure the card prints, so the two never disagree.
      const shown = Math.round(months * 10) / 10;

      if (targetMonths !== null) {
        // Judged against the reader's own target, as the goals page does; nothing is named
        // above it, since money past a chosen target is no surplus this service can name.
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
          // On target yet holding much idle cash: one sentence says both.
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

      // No stated cushion: the course's bands, the same ones the /objectifs slider previews.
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
        // States the fact only: what to do with the excess depends on a target this path lacks.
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
    const buys = await this.db.orm.public.Trade.where({ userId, side: 'buy' }).select('date').all();
    if (buys.length === 0) return;

    const now = new Date();
    // The 1st of the month eleven back: twelve whole calendar months, no thirteenth.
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

  /** A PEA's or assurance-vie's tax maturity, from `tax.ts` with the account's own corrections. */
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
      const opened = new Date(a.openedAt);
      const mature = taxMaturityDate(a.type, opened);
      if (years === null || mature === null) continue;
      const rates = taxRatesFor(a.type, a);
      const wrapper = c.tax.wrapper(a.type);

      if (now >= mature) {
        add(
          {
            id: `tax-${a.id}`,
            category: 'tax',
            severity: 'good',
            title: c.tax.matureTitle(a.type),
            metric: null,
            subject: accountSubject(a),
            // Branches on the rate, not the type: a reader whose allowance covers their gains sets
            // the matured rate to zero and gets the sentence true for them.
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
            deadline: ymd(mature),
            // Quotes no rate: the threshold opens the allowance even when the rate does not change.
            detail: c.tax.coming(wrapper, a.type, f.date(opened), years, f.date(mature)),
          },
          0.9,
        );
      }
    }
  }

  /**
   * Room left under a contribution ceiling, per account. Reads `contributionsEur`, never the
   * value, which gains inflate; silent where nothing is stated. Never scored: a full
   * envelope is a plan that worked.
   */
  private contributionCaps(
    accounts: UserValuation['accounts'],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): void {
    for (const a of accounts) {
      if (a.archived) continue;
      if (a.type === 'savings') {
        this.savingsCap(a, add, { c, f });
        continue;
      }
      const cap = contributionCapEur(a.type);
      if (cap === null || a.contributionsEur === null) continue;

      const paid = new Decimal(a.contributionsEur);
      const share = paid.div(cap).toNumber();
      const shown = filledPct(paid, cap);
      if (share < CAP_NEAR_RATIO) continue;

      const capLabel = f.eur0(cap);
      const paidLabel = f.eur(paid.toFixed(2));
      // Past the ceiling too: the excess is for the holder and their bank to sort out.
      if (share >= 1) {
        add({
          id: `cap-${a.id}`,
          category: 'caps',
          severity: 'info',
          title: c.caps.reachedTitle,
          metric: f.pct0(shown),
          subject: accountSubject(a),
          detail: c.caps.reached(a.name, paidLabel, capLabel),
        });
      } else {
        add({
          id: `cap-${a.id}`,
          category: 'caps',
          severity: 'info',
          title: c.caps.nearTitle,
          metric: f.pct0(shown),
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
   * A passbook knows only its balance, payments plus interest, so below the ceiling the
   * room is "at least" the difference, and at or above it no figure is named.
   */
  private savingsCap(
    account: UserValuation['accounts'][number],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): void {
    // Null on an unnamed product: no guessing from the commonest one.
    const cap = savingsCapEur(account.savingsProduct);
    if (cap === null) return;

    const balance = new Decimal(account.valueEur);
    const share = balance.div(cap).toNumber();
    if (share < CAP_NEAR_RATIO) return;
    const shown = filledPct(balance, cap);

    const capLabel = f.eur0(cap);
    const balanceLabel = f.eur(balance.toFixed(2));
    const card = {
      id: `cap-${account.id}`,
      category: 'caps' as const,
      severity: 'info' as const,
      metric: f.pct0(shown),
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

  /** The fees page's two figures in a sentence, with `FeesService`'s scope and arithmetic. */
  private async fees(
    userId: string,
    positions: Awaited<ReturnType<PositionsService['computeForUser']>>['positions'],
    add: (r: Advice, health?: number) => void,
    { c, f }: Copy,
  ): Promise<void> {
    // Off the position rows, where lots' fees already override typed ones.
    const lines = positions.filter(isInvestedLine);
    const operations = await this.db.orm.public.Transaction.where((t) =>
      t.account.some((a) => and(a.userId.eq(userId), a.type.in(INVESTED_ACCOUNT_TYPES))),
    )
      .where((t) => or(t.fee.isNotNull(), t.tax.isNotNull()))
      .select('fee', 'tax')
      .all();
    const fees = lines
      .reduce((s, p) => s.plus(p.feesTotal ?? 0), new Decimal(0))
      .plus(
        operations.reduce(
          (s, t) => s.plus(toDecimal(t.fee) ?? 0).plus(toDecimal(t.tax) ?? 0),
          new Decimal(0),
        ),
      );
    if (fees.lte(0)) return;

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
   * Months covered, from the stated cushion when there is one (as its page shows), else all
   * liquid money over `averageMonthlyExpenses`. A cushion whose account is gone or that
   * costs nothing gives no figure: falling back to the liquid total would contradict it.
   */
  private async reserveMonths(
    userId: string,
    cash: Decimal,
    accounts: UserValuation['accounts'],
  ): Promise<{ months: number; targetMonths: number | null } | null> {
    const cushion = await this.db.orm.public.Goal.where({ userId, kind: 'cushion' })
      .select('accountIds', 'monthlyExpenses', 'monthsCovered')
      .first();
    if (cushion) {
      const accountIds = textList(cushion.accountIds);
      const linked = accounts.filter((a) => accountIds.includes(a.id));
      const funded = linked.reduce((s, a) => s.plus(new Decimal(a.valueEur)), new Decimal(0));
      const months =
        linked.length === 0 || cushion.monthlyExpenses === null
          ? null
          : amountRatio(funded.toFixed(2), cushion.monthlyExpenses.toString());
      // A zero target is a verdict nobody can fail, so it gives no figure.
      const target = cushion.monthsCovered;
      if (months === null || target === null || target <= 0) return null;
      return { months, targetMonths: target };
    }

    const monthly = await averageMonthlyExpenses(this.db, userId);
    if (monthly.lte(0)) return null;
    return { months: cash.div(monthly).toNumber(), targetMonths: null };
  }
}

/** How full a ceiling is, in whole percent rounded down: 99.6 % has room left and must not read 100 %. */
function filledPct(amount: Decimal, cap: number): number {
  return amount.div(cap).mul(100).floor().toNumber();
}
