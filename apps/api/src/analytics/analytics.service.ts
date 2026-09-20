import { Injectable, Optional } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  accountCategoryOf,
  benchmarkOf,
  categoryLabel,
  DEFAULT_GROWTH_RATE_PCT,
  type BenchmarkIndex,
  type Locale,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EtfPriceService } from '../integrations/etf-price.service';
import { ymd } from '../common/date-utc';
import { isValuationCurrency } from '../common/valuation-currency';
import {
  isIncomplete,
  seriesGapOf,
  seriesAssumptionOf,
  type SeriesGap,
  type SeriesAssumption,
} from '../accounts/snapshot-pricing';
import { bringsItsCost, latestPriceMap } from '../accounts/counted-cost';
import {
  assetsByCat,
  categoriesHoldingAssets,
  readByCat as readByCatDecimal,
  type WealthCategory,
} from '../accounts/snapshot-breakdown';
import { round2 } from '../common/num';
import { heldFees, lotBooks, LOT_ORDER, type LotRow } from '../common/lot-quantity';
import {
  CASH_CATEGORIES,
  INVESTED_CATEGORIES,
  MILESTONE_STEPS,
  type AnalyticsResponse,
  type MilestoneStep,
  type AnnualPerfRow,
  type Benchmark,
  type BenchmarkPoint,
  type DriftPoint,
  type Drawdown,
  type DrawdownPoint,
  type LotCoverage,
  type Milestone,
  type MonthlyPerfRow,
  type PerformanceResponse,
  type SeriesPoint,
} from './dto';

// Contributions and gains are exact for the invested portfolio, which is every
// account `accountCategoryOf` files under 'investissement': pea, av and cto alike.
// A plain securities account is in, and it is in whole: its value is part of
// `titres`, its dated lots are part of the contributions, its lines are counted
// by lotCoverage and its feesTotal by the cost of ownership. The demonstration
// portfolio ships one, with lots on it. Naming only the two French wrappers, as
// this note did, told a reader holding a CTO that the figures on the page passed
// over their brokerage account, when it is one of the accounts they are made of.
// Crypto also has dated lots but lives in its own category, excluded here so its
// flows don't sit without matching value in `titres`. The account types named
// below are the ones accountTypeLabel gives for the three, so the sentence and
// the picker in the app call them by the same name.
const PERF_NOTE: Record<Locale, string> = {
  fr: 'Performance du portefeuille investi (Actions & Fonds : PEA, assurance-vie et CTO, lots datés réels). La crypto est exclue de ce calcul (catégorie distincte).',
  en: 'Performance of the invested portfolio (Stocks & Funds: PEA, life insurance and securities account, real dated lots). Crypto is excluded from this calculation (separate category).',
};

/**
 * The annual risk-free rate the Sharpe ratio is measured against, in percent.
 *
 * A placeholder, and the honest thing to do is say so rather than dress it up. A real
 * risk-free rate is read at a maturity -- the course spends three paragraphs on that in
 * `interets-obligations-et-taux` -- and it moves: the euro area's went from negative to
 * above 3 % in three years. This figure names no maturity and carries no date, so it is
 * a plausible middle rather than a measurement, and `GET /analytics/performance` takes
 * `?rate=` from any caller with a better one.
 *
 * Beside the one calculation that reads it, rather than in `@badlen/shared`: what puts a
 * figure in that package is more than one reader, which is the rule `external-rules.ts`
 * states and the reason `SMIC_NET_MONTHLY` sits beside its own single reader too.
 *
 * What it must not be is written twice. The Sharpe tile's tooltip used to spell "2 %" in
 * both locale files, so the day the constant moved the tile would have gone on naming the
 * old rate -- on a figure whose entire purpose is to say what the performance was measured
 * against. The response carries the rate it actually used and the sentence interpolates
 * it, the way the fees page already returns its own `projected.years`.
 */
const DEFAULT_RISK_FREE_PCT = 2;

// Minimal shape we read from a NetWorthSnapshot row.
interface SnapshotRow {
  date: Date;
  net: { toString(): string };
  // Outstanding debts at that date, as a positive number. Absent on rows selected
  // by performance(), which does not need it.
  liabilities?: { toString(): string } | null;
  breakdown: unknown;
}

// Minimal shape we read from a Trade row: the contributions want the dated amounts, the
// cost-of-ownership figure wants the per-line fee book, and LotRow is what walks that.
type TradeRow = LotRow;

@Injectable()
export class AnalyticsService {
  // etfPrice is optional so unit tests can construct the service with only a
  // fake Prisma; when absent the benchmark is simply skipped (returns null).
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly etfPrice?: EtfPriceService,
  ) {}

  async build(userId: string, rate?: number, locale: Locale = 'fr'): Promise<AnalyticsResponse> {
    const effectiveRate = rate === undefined || Number.isNaN(rate) ? DEFAULT_GROWTH_RATE_PCT : rate;

    const snapshots = (await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, liabilities: true, breakdown: true },
    })) as SnapshotRow[];

    // The rung this reader set for themselves, if any. Read here rather than taken as a
    // query parameter so the ladder has one author: the browser would otherwise be free
    // to ask for a figure the account never agreed to, and a second screen reading the
    // same ladder would have to remember to send it.
    const customMilestone = await this.readCustomMilestone(userId);

    // Downsample daily snapshots to the last one of each calendar month.
    const monthly = lastPerMonth(snapshots);

    // Which categories ever hold an asset across the whole series. A category that
    // only ever sits in the red (an overdrawn current account) is not part of the
    // asset mix and would advertise a band the chart cannot draw.
    const categories = categoriesHoldingAssets(monthly.map((s) => s.breakdown)).map((key) => ({
      key,
      label: categoryLabel(key, locale),
    }));

    const series: SeriesPoint[] = [];
    const drift: DriftPoint[] = [];
    for (const s of monthly) {
      const date = ymd(s.date);
      const byCat = readByCat(s.breakdown);
      const total = Number(s.net.toString());
      const titres = sumCats(byCat, INVESTED_CATEGORIES);
      const liquidites = sumCats(byCat, CASH_CATEGORIES);
      series.push({
        date,
        total: round2(total),
        titres: round2(titres),
        liquidites: round2(liquidites),
        // The gap between the stacked assets and the net line, named so the reader
        // is not left to guess why the two do not meet.
        dettes: round2(Math.abs(Number(s.liabilities?.toString() ?? 0))),
        // Whether the source of that day answered for every line. A point that was
        // taken while one did not is understated for good, and the curve has to draw
        // it differently or it reads as a fall that never happened.
        incomplete: isIncomplete(s.breakdown),
      });

      // Allocation percentages over gross assets: the one denominator this app
      // divides by, the same as the dashboard ring, and the same reading of the
      // point the stacked wealth curve fills its bands from (`assetsByCat`). A
      // category in the red is a debt, so it is neither counted in the denominator
      // nor given a band, which would be a negative share and a 100 % stacked chart
      // cannot draw one.
      const assets = assetsByCat(s.breakdown);
      const grossAssets = Object.values(assets).reduce((acc, v) => acc + v.toNumber(), 0);
      const byCatPct: DriftPoint['byCat'] = {};
      for (const key of categories) {
        const value = assets[key.key]?.toNumber() ?? 0;
        byCatPct[key.key] = grossAssets > 0 ? round2((value / grossAssets) * 100) : 0;
      }
      drift.push({ date, byCat: byCatPct });
    }

    const drawdown = computeDrawdown(series);
    const milestones = computeMilestones(snapshots, effectiveRate, customMilestone);

    return {
      rate: effectiveRate,
      categories,
      series,
      drift,
      drawdown,
      milestones,
      seriesGap: gapOfMonths(monthly),
      // And which of them were never really held: every chart of this page is drawn
      // over the full reconstructed history, whose oldest points value a line with
      // no dated lot at the quantity held today.
      seriesAssumption: assumptionOfMonths(monthly),
    };
  }

  /**
   * The rung this reader set for themselves, as it was stored: a decimal string on the
   * preferences column, held to the shape of a positive amount by `UpdatePreferencesDto`
   * on the way in. Read as a Decimal and never through a double, because it is money and
   * because the ladder sorts it against the defaults.
   *
   * An absent key, an empty string and a figure at or below zero are one answer: no rung
   * of their own. A reader who clears the field sends the empty string, and the ladder
   * goes back to its defaults rather than growing a rung at zero that is always behind
   * them. Anything the column carries that this build cannot read as a figure is treated
   * the same way, so a preferences blob written elsewhere cannot stop the page drawing.
   */
  private async readCustomMilestone(userId: string): Promise<Decimal | null> {
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { preferences: true },
    });
    const prefs: unknown = row?.preferences;
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return null;
    const raw = (prefs as Record<string, unknown>).customMilestone;
    if (typeof raw !== 'string' || raw.trim() === '') return null;
    let amount: Decimal;
    try {
      amount = new Decimal(raw);
    } catch {
      return null;
    }
    return amount.isFinite() && amount.gt(0) ? amount : null;
  }

  // Portfolio performance metrics: money-weighted (TRI/IRR) and time-weighted
  // (TTWR) returns, volatility, Sharpe, a monthly TWR heatmap, an annual table
  // and a drawdown on the performance index. See PERF_NOTE for which accounts
  // these figures are made of (pea, av and cto, the whole 'investissement'
  // bucket) and what stays out of them.
  async performance(
    userId: string,
    riskFreePct?: number,
    locale: Locale = 'fr',
    benchmarkKey?: string,
  ): Promise<PerformanceResponse> {
    const rf =
      riskFreePct === undefined || Number.isNaN(riskFreePct) ? DEFAULT_RISK_FREE_PCT : riskFreePct;

    const snapshots = (await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, breakdown: true },
    })) as SnapshotRow[];

    const trades = (await this.prisma.trade.findMany({
      where: { userId },
      orderBy: LOT_ORDER,
      select: {
        accountId: true,
        assetId: true,
        date: true,
        side: true,
        quantity: true,
        amount: true,
        fee: true,
      },
    })) as TradeRow[];
    // The same average-cost book the positions page and the cost basis are walked from. Read
    // here for the fees alone, which is why it is keyed on the line and not on the security:
    // an ETF held on a PEA and on a securities account has one fee history each.
    const books = lotBooks(trades);

    // Only count contributions for securities whose value is counted, which is one
    // question asked in three places and the reason this block reads the holdings at all.
    // Fully-sold lines (e.g. 2023 arbitrages) have no Holding and are absent from the
    // value series, so including their buys would make contributions exceed value and
    // produce spurious returns. Scope to the invested category (PEA/AV/CTO) only: crypto
    // has dated lots too, but its value lives in a separate category (excluded from
    // `titres`), so counting its contributions here would leave flows without matching
    // value. And a held line of an invested account still has to weigh its real value:
    // `bringsItsCost` below is the third of the three, and the only one this page did
    // not ask.
    const heldAssets = await this.prisma.holding.findMany({
      where: { account: { userId } },
      select: {
        // A line is one account and one security, so the fee book of a line is looked up on
        // both: keyed on the security alone, an ETF held twice would be credited with the
        // other line's fees.
        accountId: true,
        assetId: true,
        // The amount the reader typed when they added the line: the same quantity as the
        // sum of its buy lots, to the date apart. It is what the contributions fall back
        // on when no lot exists at all (see statedContributions below), and it is read
        // for nothing else here.
        costBasis: true,
        feesTotal: true,
        // The day the reader declared the line dead, which `bringsItsCost` reads below:
        // such a line weighs its real value, zero, so its cost does come along and the
        // whole of it shows as the loss it is.
        worthlessAt: true,
        account: { select: { type: true } },
      },
    });
    const investedLines = heldAssets.filter(
      (h) => accountCategoryOf({ type: h.account.type }) === 'investissement',
    );
    // The newest usable quote of each security, read here for one question: which of
    // those lines weighs its real value in `investedValue` below. Same source, same
    // currency filter and same "newest row wins" as the valuation the stored points were
    // taken from, because a second reading of "is this line priced" is how the two
    // screens came to disagree in the first place.
    const prices = await latestPriceMap(this.prisma, userId);
    // The lines the money-in is allowed to describe: the ones whose value is counted.
    // `investedValue` is the invested bucket of a stored point, where a line nothing
    // quotes weighs zero, so a cost counted against that zero is a total loss on a line
    // that has not lost anything -- and the rule that says so lives in counted-cost.ts,
    // beside the account gain it has always decided. Everything derived from the flows
    // reads this narrowed list: the dated contributions, the typed fallback, the coverage
    // block and the annual split.
    const invested = investedLines.filter((h) => bringsItsCost(h, prices.has(h.assetId)));
    // And the ones it may not, counted so the page can state the reserve rather than
    // print a gain over part of a book as if it covered all of it.
    const linesWithoutPrice = investedLines.length - invested.length;
    const heldAssetIds = new Set(invested.map((h) => h.assetId));
    // The brokerage the invested lines have paid, and nothing else. Per line it is the fees
    // on that line's dated lots as soon as it carries one and the amount typed on it while it
    // carries none, which is the rule the whole domain holds and the reason this figure and
    // the cost-of-ownership page can no longer name two different totals.
    //
    // The fund's ongoing charges are a percentage on the Asset, filled in through a second,
    // separate field of the repair form ("Frais courants (TER, %)"), and neither select here
    // reads it. Saying "TER included", as this did, invited the reader to take this euro
    // figure for the whole cost of holding: an ETF worth 30000 at 0.20% has cost around 60 a
    // year in charges that never appear here, while a line whose fees nobody stated
    // contributes 0 rather than its charges. Nothing in the repository turns a TER into a
    // euro amount already paid; the one place a TER becomes euros is the forward-looking
    // projection of FeesService, and that service reads the fees and the ter as two disjoint
    // quantities off the same position row, which it could not do if one contained the other.
    // Over every invested line and not the priced ones: brokerage paid on a line nobody
    // quotes is brokerage the reader paid, and the cost-of-ownership page names the same
    // total. The filter above is about a subtraction of a value from a cost, which this
    // figure is not.
    const feesTotal = investedLines.reduce((s, h) => {
      const fees = heldFees(h, books);
      return fees === null ? s : s + fees.toNumber();
    }, 0);

    // What the dated flows below rest on. A line with no lot contributes its value to
    // `titres` and nothing to the dated contributions, so a Modified Dietz return computed
    // over it divides a real rise by a money-in that was never recorded, and the annual
    // table books every euro deposited as a market gain. Everything chronological is
    // therefore produced only when every invested line carries lots.
    const assetsWithLots = new Set(trades.map((t) => t.assetId).filter((id): id is string => !!id));
    const linesWithLots = invested.filter((h) => assetsWithLots.has(h.assetId)).length;
    const lotCoverage: LotCoverage = {
      investedLines: invested.length,
      linesWithLots,
      linesWithoutLots: invested.length - linesWithLots,
      linesWithoutPrice,
    };
    const flowsKnown = invested.length > 0 && lotCoverage.linesWithoutLots === 0;

    // Net investment contributions: a buy is money in (+), a sell is money out (-).
    const contribByMonth = new Map<string, number>(); // YYYY-MM -> net amount
    // The same flows weighted by the share of their month they actually spend invested,
    // which is the denominator Modified Dietz asks for. See the returns below.
    const weightedByMonth = new Map<string, number>(); // YYYY-MM -> net amount x weight
    const contribByYear = new Map<number, number>();
    let lotContributions = 0;
    for (const t of flowsKnown ? trades : []) {
      // Skip lots of securities no longer held (not in the value series).
      if (!t.assetId || !heldAssetIds.has(t.assetId)) continue;
      const amount = Math.abs(Number(t.amount.toString()));
      const signed = t.side === 'sell' ? -amount : amount;
      lotContributions += signed;
      const monthKey = t.date.toISOString().slice(0, 7);
      contribByMonth.set(monthKey, (contribByMonth.get(monthKey) ?? 0) + signed);
      const year = t.date.getUTCFullYear();
      contribByYear.set(year, (contribByYear.get(year) ?? 0) + signed);
      // w = (D - day) / D: a euro paid in on the last day of the month earns nothing that
      // month and weighs nothing, one paid in on the first weighs almost the whole month.
      // The lot carries that day and this is the only place it is read.
      const daysInMonth = new Date(Date.UTC(year, t.date.getUTCMonth() + 1, 0)).getUTCDate();
      const weight = (daysInMonth - t.date.getUTCDate()) / daysInMonth;
      weightedByMonth.set(monthKey, (weightedByMonth.get(monthKey) ?? 0) + signed * weight);
    }

    // The same money-in, read off the amounts the reader typed, for a book that carries no
    // lot at all. A stated cost basis is the same quantity as the sum of a line's buy lots
    // less what selling took back out of it: undated, but exact, and it was sitting one
    // screen below while this page printed a dash.
    //
    // Only in the total absence of a lot, which is the hierarchy the rest of the domain
    // already holds (see lot-quantity.ts): the moment one dated lot exists the lots answer
    // for the line, quantity and cost alike, and the typed amount stops being read. A book
    // where some lines carry lots and others do not is therefore left silent rather than
    // added up out of two sources, which would put a figure on screen that describes
    // neither. And every invested line has to carry an amount: one that never did would
    // drop out of the sum and understate the money-in by its whole cost, which reads as a
    // gain nobody made.
    const statedContributions =
      invested.length > 0 && linesWithLots === 0 && invested.every((h) => h.costBasis != null)
        ? invested.reduce((s, h) => s + Number(h.costBasis!.toString()), 0)
        : null;

    // Which of the two answered, so the card can say it beside the figure. The returns
    // below need the dates a cost basis does not carry, so they stay blank on this path and
    // the difference has to be legible rather than left for the reader to work out.
    const contributionsSource: 'lots' | 'costBasis' | null = flowsKnown
      ? 'lots'
      : statedContributions !== null
        ? 'costBasis'
        : null;
    const contributionsNet: number | null = flowsKnown ? lotContributions : statedContributions;

    // Month-end sampling shared with build(): one point per calendar month.
    const monthlySnaps = lastPerMonth(snapshots);
    const months = monthlySnaps.map((s) => {
      const monthKey = s.date.toISOString().slice(0, 7);
      const byCat = readByCat(s.breakdown);
      return {
        date: s.date,
        monthKey,
        net: Number(s.net.toString()),
        // The invested bucket of the breakdown, and nothing else: the accounts
        // filed under 'investissement' (pea, av, cto). Crypto and
        // crowdlending are out of every figure derived from this line because each has
        // a bucket of its own, which is exactly the scoping the contributions above
        // use, so flows and value always describe the same accounts.
        // Not for want of dated lots, which is what this said before: the crypto lines
        // of the demonstration portfolio carry three dated buys a coin (demo-seed.test.ts
        // pins that), and positions() reads them for the first-acquisition date with no
        // category filter at all. A crypto buy is left out here because its value is
        // counted under `crypto`, not because nothing records when it happened.
        titres: byCat.investissement ?? 0,
        contrib: contribByMonth.get(monthKey) ?? 0,
        weightedContrib: weightedByMonth.get(monthKey) ?? 0,
      };
    });
    // First purchase month. We keep the FULL history on every chart, but returns
    // before the first purchase are left null (the only invested value then is a
    // constant-quantity fallback on a tiny base, i.e. noise), so pre-investment
    // months render blank/flat instead of spurious.
    const firstContribKey = [...contribByMonth.keys()].sort()[0] ?? null;
    const firstContribIdx = firstContribKey
      ? months.findIndex((m) => m.monthKey >= firstContribKey)
      : -1;

    const totalValue =
      snapshots.length > 0 ? Number(snapshots[snapshots.length - 1]!.net.toString()) : 0;
    const investedValue = months.length > 0 ? months[months.length - 1]!.titres : 0;
    // Exact on both paths, and the same arithmetic on both: the value the book has today
    // less the money that went into it. That is why the fallback is worth having at all.
    //
    // The two sides of that subtraction do not describe quite the same thing, and this is
    // the one place to say so. `investedValue` is the whole invested bucket, which is
    // account values, cash included; the contributions are securities purchases. So the
    // cash a reader has deposited into an envelope and not yet invested sits in the value
    // with no flow against it and reads as a gain, while the positions page, which
    // subtracts a line's cost from a line's value, never sees that cash at all. The two
    // screens therefore name two different figures 'plus-value latente', and the gap
    // between them is exactly the idle cash of the envelopes (a few tens of euros on the
    // author's own book, 0.06 % of it). The screen carries the sentence too.
    //
    // The same seam runs under the returns below: a purchase paid for with cash already
    // sitting in the envelope moves nothing in or out of the bucket, yet it is counted as
    // money in. That is right only while envelopes are kept fully invested, which is the
    // assumption this page makes and the reason it holds on the data it was checked on.
    //
    // What the two sides can no longer do is describe different *lines*. They did: the
    // value dropped an unpriced line and the cost kept it, so a reader up 2 000 on two
    // ETFs read -8 000 here while /patrimoine read +2 000 on the same two rows. The
    // filter behind `contributionsNet` is what closes that, and `lotCoverage` carries
    // which lines were left out to the page.
    const unrealizedGain = contributionsNet === null ? null : investedValue - contributionsNet;
    const unrealizedGainPct =
      unrealizedGain !== null && contributionsNet !== null && contributionsNet > 0
        ? round2((unrealizedGain / contributionsNet) * 100)
        : null;

    // Monthly investment return, Modified Dietz.
    // r[m] = (V[m] - V[m-1] - C[m]) / (V[m-1] + W[m]), where W is the month's flows each
    // weighted by the share of the month it stayed invested. null if denom <= 0.
    //
    // W, and not C/2: putting every flow at the middle of its month is the *simple* Dietz,
    // and on a book that is being built it is not a rounding difference. Over the owner's
    // real history the two chains part by four points of cumulated return, because the
    // months where a portfolio is created are exactly the months where the starting value
    // is small and the flow is large, so halving the flow halves a denominator that has
    // nothing else in it. The dated lots carry the day; there is no reason to guess it.
    const returns: (number | null)[] = months.map((m, i) => {
      if (i === 0 || firstContribIdx < 0 || i < firstContribIdx) return null;
      const prev = months[i - 1]!;
      const denom = prev.titres + m.weightedContrib;
      if (denom <= 0) return null;
      return (m.titres - prev.titres - m.contrib) / denom;
    });

    const chained = returns.filter((r): r is number => r !== null);
    let ttwrTotal = 1;
    for (const r of chained) ttwrTotal *= 1 + r;
    ttwrTotal -= 1;
    // Annualized over the days the chain actually spans, from the month end the first
    // return is measured from to the month end of the last one.
    //
    // Not over the number of chained returns, which is what this counted before: that
    // count is a number of returns, not a length of time. The last month is the running
    // one and ends today, so a chain that stops on the 17th was being annualized as if it
    // had run to the 31st; and a month whose return is dropped (a book fully sold, a
    // denominator at zero) left the elapsed time in place while lowering the count, which
    // compounds the same total return over a period the reader never lived.
    const spanDays = ttwrSpanDays(months, returns);
    const annualizedTtwr =
      spanDays !== null && spanDays > 0 ? Math.pow(1 + ttwrTotal, 365 / spanDays) - 1 : null;

    // The dispersion of the monthly returns, put on an annual footing by the square root
    // of twelve. Two conventions live in that one line and the tile carries both:
    // the deviation is the sample one (n-1), and the annual base is twelve months.
    //
    // Over WHOLE months only. The last sampled point is today, not the last day of the
    // month it falls in, so the trailing return covers a part of a month: on the 17th it
    // is seventeen days of movement. Scaled by the square root of twelve as though it
    // were a month's, it is a short observation lowering the spread of a set of long
    // ones, and it does so every day of the month but the last: on the author's own book
    // the figure reads 13.35 with it and 13.52 without. So the running month is left out
    // until it closes, which is also what makes two readings a week apart comparable.
    //
    // Fewer than two whole-month returns is no dispersion to measure, not a portfolio
    // that never moved: a zero here reads as perfect stability on the tile.
    const wholeMonthReturns = trailingMonthIsPartial(months) ? returns.slice(0, -1) : returns;
    const volSample = wholeMonthReturns.filter((r): r is number => r !== null);
    const volatility = volSample.length >= 2 ? stdev(volSample) * Math.sqrt(12) * 100 : null;
    const ttwrPct = annualizedTtwr === null ? null : round2(annualizedTtwr * 100);
    // Both sides of the quotient as they were computed, not as they are printed: the
    // return that goes in here is the annualized one before it is cut to two decimals,
    // the same way the volatility below the bar is. Rounding a numerator and dividing it
    // by an unrounded denominator moves the ratio by up to half a basis point of return
    // over the whole volatility, which is nothing on a wide book and a visible hundredth
    // on a quiet one.
    const sharpe =
      volatility !== null && volatility > 0 && annualizedTtwr !== null
        ? round2((annualizedTtwr * 100 - rf) / volatility)
        : null;

    // IRR cashflows over the investment era only (from the first purchase): -C[m]
    // per month plus the terminal invested value. Scoping avoids diluting the rate
    // over the pre-investment years.
    // The dated lots and nothing else: an IRR is a rate over time, so a money-in with no
    // date to put it on cannot enter it. `lotContributions` is zero on the fallback path,
    // and `firstContribKey` is null there for the same reason, so this stays null.
    //
    // On a calendar grid, not on the sampled points: the k-th cashflow is discounted by
    // (1+i)^k, so k has to be a number of months elapsed. Walking the sampled array
    // instead makes a month with no stored point shorten the whole history by one month
    // for every flow after it, and drops outright a flow paid in a month the history
    // never recorded, which is money in that the rate would never be asked to earn.
    //
    // The grid is monthly, and that is a convention the tile has to carry: every flow of
    // a month is discounted as if it had been paid on that month's last day, so a
    // purchase made on the 2nd earns the rate for one month less than it really did.
    // Solved again on the owner's real history with each lot on its own day (act/365,
    // seventeen dated flows), the rate came out 0.08 point higher than this one. That is
    // the whole price of the grid, it is written on the tile, and the returns above do
    // read the day because their denominator is a capital and not a discount.
    let tri: number | null = null;
    if (lotContributions > 0 && firstContribKey) {
      const lastKey = months[months.length - 1]!.monthKey;
      const cashflows: number[] = [];
      for (let key = firstContribKey; key <= lastKey; key = addMonthKey(key, 1)) {
        cashflows.push(-(contribByMonth.get(key) ?? 0));
      }
      cashflows[cashflows.length - 1]! += investedValue;
      // One point is a money-in and a value on the same day: no time, so no rate.
      const monthlyIrr = cashflows.length >= 2 ? solveIrr(cashflows) : null;
      if (monthlyIrr !== null) {
        const annual = Math.pow(1 + monthlyIrr, 12) - 1;
        if (Number.isFinite(annual)) tri = round2(annual * 100);
      }
    }

    // Monthly heatmap grouped by year (TWR % per month, Jan..Dec).
    const monthlyByYear = new Map<number, MonthlyPerfRow>();
    // The same returns before they were cut to two decimals for the cells. The year's
    // figure compounds these, and not the cells: chaining twelve numbers each already
    // rounded to a hundredth of a point carries every one of those roundings into the
    // product, and the year comes out beside a row of cells that do not explain it. On
    // the author's own book 2024 read 22.34 % against 22.37 %, and on the demonstration
    // book 2022 read -6.40 % against -6.42 %. The cells are a display; the year is a
    // figure, so it is computed from what the months really returned.
    const rawByYear = new Map<number, number[]>();
    months.forEach((m, i) => {
      const year = m.date.getUTCFullYear();
      let row = monthlyByYear.get(year);
      if (!row) {
        row = { year, values: Array<number | null>(12).fill(null), annual: null };
        monthlyByYear.set(year, row);
      }
      const r = returns[i];
      row.values[m.date.getUTCMonth()] = r === null ? null : round2(r * 100);
      if (r !== null) {
        const raw = rawByYear.get(year) ?? [];
        raw.push(r);
        rawByYear.set(year, raw);
      }
    });
    const monthly = [...monthlyByYear.values()].sort((a, b) => a.year - b.year);
    for (const row of monthly) {
      const raw = rawByYear.get(row.year) ?? [];
      if (raw.length === 0) {
        row.annual = null;
        continue;
      }
      let prod = 1;
      for (const r of raw) prod *= 1 + r;
      row.annual = round2((prod - 1) * 100);
    }

    // Net-worth change heatmap: month-over-month change of the WHOLE net worth
    // in EUROS (salaries/savings + market), over the full history. Euros read
    // more intuitively here than percentages on a small early base. Complements
    // the invested-only TWR heatmap (in %), which starts at the first purchase.
    const netByYear = new Map<number, MonthlyPerfRow>();
    let prevNet: number | null = null;
    for (const s of monthlySnaps) {
      const year = s.date.getUTCFullYear();
      let row = netByYear.get(year);
      if (!row) {
        row = { year, values: Array<number | null>(12).fill(null), annual: null };
        netByYear.set(year, row);
      }
      const net = Number(s.net.toString());
      // Start once the base is meaningful, to skip the near-zero early era.
      if (prevNet !== null && prevNet >= 1000) {
        row.values[s.date.getUTCMonth()] = round2(net - prevNet);
      }
      prevNet = net;
    }
    let monthlyNet = [...netByYear.values()].sort((a, b) => a.year - b.year);
    for (const row of monthlyNet) {
      const present = row.values.filter((v): v is number => v !== null);
      row.annual = present.length === 0 ? null : round2(present.reduce((a, b) => a + b, 0));
    }
    const firstNetIdx = monthlyNet.findIndex((r) => r.values.some((v) => v !== null));
    monthlyNet = firstNetIdx >= 0 ? monthlyNet.slice(firstNetIdx) : [];

    // Annual whole-portfolio table over the FULL history. start/end = net worth.
    // gainEur = equity market gain (change in invested value minus that year's
    // investment contributions). apports = the rest of the net-worth change: household
    // savings, and every move outside the invested bucket, crypto included, since its
    // value never enters startTit/endTit whether it carries dated lots or not. perfPct =
    // organic equity gain over the starting net worth.
    const yearEndNet = new Map<number, number>();
    const yearFirstNet = new Map<number, number>();
    const yearEndTit = new Map<number, number>();
    const yearFirstTit = new Map<number, number>();
    for (const m of months) {
      const year = m.date.getUTCFullYear();
      yearEndNet.set(year, m.net);
      yearEndTit.set(year, m.titres);
      if (!yearFirstNet.has(year)) yearFirstNet.set(year, m.net);
      if (!yearFirstTit.has(year)) yearFirstTit.set(year, m.titres);
    }
    const annual: AnnualPerfRow[] = [...yearEndNet.keys()]
      .sort((a, b) => a - b)
      .map((year) => {
        const endNet = yearEndNet.get(year)!;
        const startNet = yearEndNet.get(year - 1) ?? yearFirstNet.get(year)!;
        const endTit = yearEndTit.get(year)!;
        const startTit = yearEndTit.get(year - 1) ?? yearFirstTit.get(year)!;
        const contributions = contribByYear.get(year) ?? 0;
        // Without the lots there is no way to tell a market gain from money paid in:
        // the whole rise of the invested value would be booked as gain and the
        // household savings column would fall to zero.
        const gainEur = flowsKnown ? endTit - startTit - contributions : null;
        const apports = gainEur === null ? null : endNet - startNet - gainEur;
        const perfPct =
          gainEur !== null && startNet > 0 ? round2((gainEur / startNet) * 100) : null;
        return {
          year,
          start: round2(startNet),
          end: round2(endNet),
          perfPct,
          gainEur: gainEur === null ? null : round2(gainEur),
          apports: apports === null ? null : round2(apports),
        };
      });

    const drawdownPerf = computePerfDrawdown(months, returns);

    // Last, and on purpose: every figure above is already settled, so which index the
    // reader picked cannot reach one of them. Only the comparison curve moves.
    const benchmark = await this.buildBenchmark(
      userId,
      benchmarkKey,
      months,
      returns,
      firstContribIdx,
    );

    return {
      summary: {
        totalValue: round2(totalValue),
        investedValue: round2(investedValue),
        contributionsNet: contributionsNet === null ? null : round2(contributionsNet),
        contributionsSource,
        unrealizedGain: unrealizedGain === null ? null : round2(unrealizedGain),
        unrealizedGainPct,
        tri,
        ttwr: ttwrPct,
        volatility: volatility === null ? null : round2(volatility),
        sharpe,
        // The rate the Sharpe above was measured against, so the tile that explains it
        // names the figure really used rather than a second copy in a locale file.
        riskFreePct: rf,
        feesTotal: round2(feesTotal),
      },
      lotCoverage,
      monthly,
      monthlyNet,
      annual,
      drawdownPerf,
      benchmark,
      note: PERF_NOTE[locale],
      // Only the month-end points are chained into returns, so a source that was
      // down mid-month costs nothing here while one down on the last day of the
      // month costs two months of return.
      seriesGap: gapOfMonths(monthlySnaps),
      // The return math above is already silent unless every invested line carries
      // dated lots, so it never rests on an assumed quantity. The euro net-worth
      // heatmap is not: it is drawn over the whole history, reconstruction included.
      seriesAssumption: assumptionOfMonths(monthlySnaps),
    };
  }

  /**
   * The reference index this reader is compared to.
   *
   * Read from their stored preferences, next to the palette and the default window,
   * rather than taken from the caller: the choice belongs to the account and follows it
   * onto another browser. `benchmarkOf` answers the default for an absent key, for a
   * column shape this build cannot read, and for a key some other build wrote, so a
   * preferences blob nobody here has seen cannot cost the reader their comparison.
   *
   * The one thing the caller may do is name the index for this answer only, which is how
   * the page that has just changed the preference asks for the matching curve without
   * waiting on its own write. It is validated against the same closed list before it
   * arrives (see PerformanceQueryDto), and it decides nothing about the reader's own
   * figures: every number of the summary above is computed before this is even read.
   */
  private async readBenchmark(userId: string, requested?: string): Promise<BenchmarkIndex> {
    if (requested !== undefined) return benchmarkOf(requested);
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { preferences: true },
    });
    const prefs: unknown = row?.preferences;
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return benchmarkOf(undefined);
    return benchmarkOf((prefs as Record<string, unknown>).benchmark);
  }

  /**
   * Compare the portfolio TWR performance index to a reference index over the SAME
   * month-end dates already computed for the portfolio. Both curves are rebased to 100 on
   * the first month shared by the portfolio investment era and the index price history, so
   * they are directly comparable, and `baseMonth` says which month that is.
   *
   * What is read is a tracker's price and not the index itself, in the one currency this
   * build values anything in. Both halves of that sentence are load-bearing:
   *
   *  - The reader's own performance is in euros, so an index quoted in dollars would put
   *    an exchange rate inside the gap between the two curves and present it as a
   *    difference in returns. Nothing here converts money, so a series that comes back
   *    quoted in anything but `VALUATION_CURRENCY` is refused outright: the comparison is
   *    then absent, which is what a missing price already does everywhere else on this
   *    page, and never wrong.
   *  - The tracker's price is not its index. It runs a little under it, by its ongoing
   *    charges, and the card says so rather than printing an index name over a fund's
   *    curve.
   *
   * Any failure (no EtfPriceService, network error, empty history, a currency this build
   * cannot read, no shared month, fewer than two of them) yields null, and the page then
   * draws the drawdown at full width.
   */
  private async buildBenchmark(
    userId: string,
    requested: string | undefined,
    months: { date: Date; monthKey: string }[],
    returns: (number | null)[],
    firstContribIdx: number,
  ): Promise<Benchmark | null> {
    if (!this.etfPrice || firstContribIdx < 0) return null;

    // Behind the guard above: a page with no comparison to draw has no reason to ask the
    // user row which index it would have drawn.
    const index = await this.readBenchmark(userId, requested);

    let history;
    try {
      history = await this.etfPrice.getHistory(index.ticker, 'max');
    } catch {
      return null;
    }
    if (!history || history.points.length === 0) return null;
    // A dollar series against a euro portfolio is a rate of exchange dressed as a
    // performance gap, and it is the one failure that would look like an answer.
    if (!history.currency || !isValuationCurrency(history.currency)) return null;

    // Last close of each calendar month, keyed YYYY-MM. Non-positive and non-finite
    // closes are dropped rather than divided by: a zero in the base month would scale
    // the whole curve to infinity, and a zero later would draw a fund that went to
    // nothing. Both are a broken quote, not a price.
    const closeByMonth = new Map<string, Decimal>();
    for (const p of history.points) {
      const close = new Decimal(p.close);
      if (close.isFinite() && close.gt(0)) closeByMonth.set(p.date.slice(0, 7), close);
    }

    // Portfolio investment era (from the first purchase month to the latest month).
    const era = months.slice(firstContribIdx);
    // Common start: the first era month for which we also have an index close. An index
    // whose history begins after the reader's first purchase shortens the comparison
    // instead of shifting one curve against the other, and `baseMonth` below is what
    // states the shorter window on screen.
    const startK = era.findIndex((m) => closeByMonth.has(m.monthKey));
    if (startK < 0) return null;
    const baseMonth = era[startK]!.monthKey;
    const baseClose = closeByMonth.get(baseMonth)!;

    const series: BenchmarkPoint[] = [];
    // The index side is exact: a price divided by a price, scaled to a hundred, in
    // Decimal from the source's number to the two decimals of the answer. The portfolio
    // side compounds the monthly returns of the page above, which are computed in
    // doubles; wrapping them here would claim a precision they do not carry and would
    // move figures this page has always printed.
    let portfolioIndex = 100; // portfolio TWR index, 100 at the common start
    let indexValue = new Decimal(100); // reference index, 100 at the common start
    for (let k = startK; k < era.length; k++) {
      const globalIdx = firstContribIdx + k;
      // Compound the portfolio return into each month after the start.
      if (k > startK) {
        const r = returns[globalIdx];
        if (r !== null) portfolioIndex *= 1 + r;
      }
      // Carry the last index value forward when a month has no close.
      const close = closeByMonth.get(era[k]!.monthKey);
      if (close !== undefined) indexValue = close.div(baseClose).mul(100);
      series.push({
        date: ymd(era[k]!.date),
        index: round2(indexValue.toNumber()),
        portfolio: round2(portfolioIndex),
      });
    }
    if (series.length < 2) return null;

    return {
      key: index.key,
      label: index.label,
      proxy: index.proxy,
      proxyTicker: index.ticker,
      baseMonth,
      series,
      indexReturnPct: round2(indexValue.minus(100).toNumber()),
      portfolioReturnPct: round2(portfolioIndex - 100),
    };
  }
}

// Keep only the last snapshot of each YYYY-MM (input must be ascending by date).
function lastPerMonth(rows: SnapshotRow[]): SnapshotRow[] {
  const byMonth = new Map<string, SnapshotRow>();
  for (const row of rows) {
    byMonth.set(row.date.toISOString().slice(0, 7), row);
  }
  return [...byMonth.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
}

/**
 * The freshness the sampled month-end points recorded on the day they were taken.
 * Only the sampled rows count: they are the ones every chart of the page draws
 * and every return is chained from.
 */
function gapOfMonths(rows: SnapshotRow[]): SeriesGap | null {
  return seriesGapOf(rows.map((r) => ({ date: ymd(r.date), breakdown: r.breakdown })));
}

/**
 * The quantities the same sampled points rested on. A month end taken from the
 * reconstruction, on a line with no dated lot, is the value of today's quantity at
 * that month's price: a portfolio the reader may not have owned yet.
 */
function assumptionOfMonths(rows: SnapshotRow[]): SeriesAssumption | null {
  return seriesAssumptionOf(rows.map((r) => ({ date: ymd(r.date), breakdown: r.breakdown })));
}

// breakdown.byCat as this page reads it: one number per category, signed, missing
// keys absent. The euro figures of this page are chart coordinates and ratios, not
// amounts anything is paid from, so they leave the shared Decimal reading here.
function readByCat(breakdown: unknown): Partial<Record<WealthCategory, number>> {
  const out: Partial<Record<WealthCategory, number>> = {};
  for (const [key, value] of Object.entries(readByCatDecimal(breakdown))) {
    out[key as WealthCategory] = value.toNumber();
  }
  return out;
}

function sumCats(byCat: Partial<Record<WealthCategory, number>>, keys: WealthCategory[]): number {
  return keys.reduce((acc, k) => acc + (byCat[k] ?? 0), 0);
}

/**
 * Percentage below the running peak of the net series (dd <= 0).
 *
 * No ratio while the running peak is not positive, and a null rather than a zero. A net
 * worth is the one series of this app that starts in the red for a whole class of reader:
 * a first flat bought on credit is a debt of two hundred thousand against a deposit, and
 * the years it takes to climb back to nothing are years this returned 0 % for, which the
 * tile prints as "at your high" beside a fall the reader lived through. Dividing by the
 * negative peak instead would flip the sign and read as a rise.
 */
function computeDrawdown(series: SeriesPoint[]): Drawdown {
  const points: DrawdownPoint[] = [];
  let peak = -Infinity;
  for (const p of series) {
    if (p.total > peak) peak = p.total;
    const dd = peak > 0 ? round2(((p.total - peak) / peak) * 100) : null;
    points.push({ date: p.date, dd });
  }
  return summarizeDrawdown(points);
}

/** The last point and the deepest of a drawdown series, both null when none has a ratio. */
function summarizeDrawdown(points: DrawdownPoint[]): Drawdown {
  const measured = points.map((p) => p.dd).filter((dd): dd is number => dd !== null);
  return {
    current: points.length > 0 ? points[points.length - 1]!.dd : null,
    max: measured.length > 0 ? Math.min(...measured) : null,
    series: points,
  };
}

/** One rung of the ladder before it is dated: the figure itself, and what it stands for. */
interface Rung {
  amount: Decimal;
  share: number | null;
  custom: boolean;
}

/**
 * The default rungs with the reader's own slid in where it belongs.
 *
 * A figure landing exactly on a default takes that default over rather than adding a
 * second dot at the same place: two dots on one figure read as a rendering fault, not as
 * agreement between the reader and the distribution.
 */
function ladder(custom: Decimal | null): Rung[] {
  const rungs: Rung[] = MILESTONE_STEPS.map((step: MilestoneStep) => ({
    amount: new Decimal(step.threshold),
    share: step.share,
    custom: false,
  }));
  if (!custom) return rungs;
  const onDefault = rungs.find((rung) => rung.amount.eq(custom));
  if (onDefault) {
    onDefault.custom = true;
    return rungs;
  }
  rungs.push({ amount: custom, share: null, custom: true });
  rungs.sort((a, b) => a.amount.comparedTo(b.amount));
  return rungs;
}

function computeMilestones(
  snapshots: SnapshotRow[],
  rate: number,
  custom: Decimal | null,
): Milestone[] {
  // Read once rather than once per rung: the comparison below runs over the whole history
  // for every rung, and a daily history is thousands of points.
  const history = snapshots.map((s) => ({ date: s.date, net: new Decimal(s.net.toString()) }));
  const last = history[history.length - 1];
  const latestNet = last?.net ?? new Decimal(0);
  const latestDate = last?.date ?? new Date();

  return ladder(custom).map((rung) => {
    // The wire carries every amount of this response as a number, so the rung converts
    // here and only here; the comparisons above and below it stay in Decimal.
    const shape = { threshold: rung.amount.toNumber(), share: rung.share, custom: rung.custom };
    // reached = month of the first snapshot at or above the threshold.
    const first = history.find((s) => s.net.gte(rung.amount));
    if (first) {
      return { ...shape, reached: ym(first.date), projected: null };
    }
    // Project forward from the latest net at a constant annual growth rate. A net worth at
    // zero or in the red has no ratio to grow, so it gets no date rather than a division by
    // zero or a logarithm of a negative; `monthsToReach` holds that rule and the ceiling
    // that keeps a near-zero rate from dating a rung past what a Date can hold.
    const months = monthsToReach(latestNet, rung.amount, rate);
    const projected = months === null ? null : ym(addMonthsUtc(latestDate, months));
    return { ...shape, reached: null, projected };
  });
}

/**
 * A projection that lands further out than this gets no date at all.
 *
 * Not a taste: `rate` is any number the route accepts, and a rate a hair above zero sends
 * the logarithm below to a hundred and sixty million years. `Date.UTC` overflows there,
 * `toISOString` throws on the invalid date, and the whole of GET /analytics answered 500
 * for `?rate=0.000001` -- one query parameter, every chart of the page gone. A thousand
 * years is far past any figure worth printing and far inside what a Date can hold, so the
 * rung says nothing, which the ladder already draws as a dash.
 */
const PROJECTION_MONTHS_MAX = 12_000;

/**
 * The months from today's net worth to a rung, at a constant annual rate: the first month
 * the reader is **at or above** it, which is the same rule `reached` reads off the history.
 *
 * The rounding is the whole of this function. Read to the nearest month instead, a rung is
 * dated the month before it is crossed roughly half the time -- on the owner's own ladder,
 * two of the five projected rungs were: 317 400 euros was dated on a month the same model
 * puts him at 316 782, and 750 400 on a month it puts him at 750 076. A date under a figure
 * says "this is when you have it", and half a ladder saying it a month early is a promise
 * the model itself does not make. So the crossing month is the first one at or above, and
 * the two halves of that column now answer the same question.
 *
 * In Decimal and not in doubles, because `ln` of a ratio of two amounts is exactly where a
 * double loses the last digits that decide which side of a month boundary the answer falls.
 * The six-decimal rounding before the ceiling is for the rung that lands exactly on a month:
 * without it a logarithm one ulp over an integer costs a whole month.
 *
 * Null when the rung is out of reach in any readable time (see `PROJECTION_MONTHS_MAX`).
 */
export function monthsToReach(net: Decimal, rung: Decimal, rate: number): number | null {
  if (!net.gt(0) || rate <= 0) return null;
  const growth = new Decimal(rate).div(100).plus(1);
  const months = rung.div(net).ln().div(growth.ln()).mul(12);
  if (!months.isFinite()) return null;
  const whole = months.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).ceil();
  if (whole.lt(0) || whole.gt(PROJECTION_MONTHS_MAX)) return null;
  return whole.toNumber();
}

/**
 * The days a chain of monthly returns actually spans: from the month end its first
 * return is measured from to the month end of its last one.
 *
 * A chained return of index i compares month i to month i-1, so the chain starts at the
 * point BEFORE the first non-null return and ends on the point of the last one. Null
 * months inside carry the index forward (the drawdown does the same), so they stay
 * inside the span: they are time the reader lived through, not time removed.
 *
 * Null when nothing is chained, and null rather than zero: no elapsed time is no rate.
 */
export function ttwrSpanDays(months: { date: Date }[], returns: (number | null)[]): number | null {
  const first = returns.findIndex((r) => r !== null);
  if (first < 1) return null;
  let last = -1;
  for (let i = returns.length - 1; i >= first; i -= 1) {
    if (returns[i] !== null) {
      last = i;
      break;
    }
  }
  if (last < 0) return null;
  const from = months[first - 1]!.date.getTime();
  const to = months[last]!.date.getTime();
  return to > from ? (to - from) / 86_400_000 : null;
}

/**
 * Whether the last chained return covers less than a whole month, which is the running
 * month of a live book: the series is sampled to one point a month and its last point is
 * today, so on any day but the last of the month that trailing return is a stub.
 *
 * Measured on the interval and not on the day of the month, because the sampling only
 * promises the LAST point of each calendar month and a history can be stored on the
 * first: the demonstration book carries month starts for its seeded years, and a point on
 * the 1st closes a whole month of the point on the 1st before it. What the deviation
 * needs to know is whether a month of time elapsed, so that is what is asked.
 *
 * The day of the month is clamped to the length of the following month, or a point on a
 * 31st would call the 28 February after it partial when it is a whole month.
 */
export function trailingMonthIsPartial(months: { date: Date }[]): boolean {
  if (months.length < 2) return false;
  const prev = months[months.length - 2]!.date;
  const last = months[months.length - 1]!.date;
  const year = prev.getUTCFullYear();
  const month = prev.getUTCMonth();
  const daysInNext = new Date(Date.UTC(year, month + 2, 0)).getUTCDate();
  const aMonthOn = Date.UTC(year, month + 1, Math.min(prev.getUTCDate(), daysInNext));
  return last.getTime() < aMonthOn;
}

/** `YYYY-MM` plus n calendar months, so a cashflow grid can step over a missing month. */
function addMonthKey(key: string, n: number): string {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  return ym(new Date(Date.UTC(year, month - 1 + n, 1)));
}

// Sample standard deviation (n-1). Callers ensure at least 2 points.
function stdev(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  return Math.sqrt(variance);
}

// Monthly IRR by bisection: find i where NPV(cashflows) = 0. Returns null if no
// sign change can be bracketed or the search does not converge.
function solveIrr(cashflows: number[]): number | null {
  const npv = (i: number) => cashflows.reduce((acc, cf, k) => acc + cf / Math.pow(1 + i, k), 0);
  // Start the lower bracket at -90%/month and walk it toward 0 until the NPV is
  // finite: for a long history, (1+i)^k underflows near -100%/month and blows the
  // NPV up to Infinity, which would otherwise abort the solve.
  let lo = -0.9; // -90% monthly (practically -100% annual)
  let hi = 1.0; // 100% monthly, expanded below if needed
  let fLo = npv(lo);
  let shrink = 0;
  while (!Number.isFinite(fLo) && shrink < 40) {
    lo /= 2;
    fLo = npv(lo);
    shrink += 1;
  }
  let fHi = npv(hi);
  let expand = 0;
  while (fLo * fHi > 0 && hi < 100 && expand < 20) {
    hi *= 2;
    fHi = npv(hi);
    expand += 1;
  }
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
  let mid = 0;
  for (let iter = 0; iter < 200; iter += 1) {
    mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-7) return mid;
    // Only the low end of the bracket carries its NPV forward: the sign test above
    // reads fLo alone, so tracking fHi past this point would be dead bookkeeping.
    if (fLo * fMid < 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return mid;
}

// Drawdown on the TWR performance index (excluding contributions). I starts at 100 and
// compounds by each monthly return; null months carry the index forward.
function computePerfDrawdown(months: { date: Date }[], returns: (number | null)[]): Drawdown {
  const points: DrawdownPoint[] = [];
  let index = 100;
  let peak = 100;
  months.forEach((m, i) => {
    const r = returns[i];
    if (r !== null && i > 0) index *= 1 + r;
    if (index > peak) peak = index;
    // The index starts at 100 and only ever multiplies by (1 + r), so its peak is
    // positive on every point: unlike the net worth above, this series has no under-water
    // era and the null branch of the summary is unreachable here.
    points.push({ date: ymd(m.date), dd: round2((index / peak - 1) * 100) });
  });
  return summarizeDrawdown(points);
}

function addMonthsUtc(date: Date, months: number): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  return d;
}

function ym(date: Date): string {
  return date.toISOString().slice(0, 7);
}
