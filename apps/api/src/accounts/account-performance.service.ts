import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  accountCategoryOf,
  computeWindowChange,
  isLiabilityAccount,
  MAX_STACK_BANDS,
  STACK_FOLD_KEY,
  recordsDatedFlows,
  windowStart,
  type PeriodFlow,
  type TimeWindow,
  type WindowChange,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { msg } from '../common/errors';
import {
  historyValuer,
  type HistoryBalance,
  type HistoryHolding,
  type HistoryPrice,
} from '../common/history-valuation';
import { type LotRow, readLots, signedAmount } from '../common/lot-quantity';
import { ymd } from '../common/date-utc';
import type { AskedPeriod } from './period-param';
import { VALUATION_CURRENCY } from '../common/valuation-currency';
import {
  seriesAssumptionOf,
  seriesGapOf,
  type SeriesAssumption,
  type SeriesGap,
} from './snapshot-pricing';

/** One day of one account's own curve. `incomplete` has the meaning it has everywhere. */
interface AccountSeriesPoint {
  date: string;
  value: string;
  incomplete: boolean;
}

/**
 * What one account answers about its own variation over a window, and nothing else.
 *
 * The head of `AccountPerformance` without its curve: a table listing thirty accounts
 * needs one figure per row and would carry thirty curves nobody draws across the wire.
 */
interface AccountVariation {
  accountId: string;
  /** The same meaning as below, and the same consequence: no `pct` may be shown without it. */
  flowsKnown: boolean;
  change: WindowChange | null;
}

/** Every account of one reader, measured over one window. */
export interface AccountVariations {
  window: TimeWindow;
  accounts: AccountVariation[];
}

/** What one account answers about its own performance over a period. */
export interface AccountPerformance {
  /** The shortcut that was asked for, and null when two days were named instead. */
  window: TimeWindow | null;
  accountId: string;
  /**
   * Whether the money the reader moved in and out of this account is on file with dates,
   * and therefore whether a return can be stated at all. False makes `change.pct` and
   * `change.contributions` meaningless, which is why the surface withholds both and says
   * so; the euro difference between the two ends of the curve stays true either way, and
   * it is the variation of a value rather than a performance.
   */
  flowsKnown: boolean;
  series: AccountSeriesPoint[];
  change: WindowChange | null;
  seriesGap: SeriesGap | null;
  seriesAssumption: SeriesAssumption | null;
}

/**
 * One band of a category's composition: one account, or the fold that stands for the rest.
 *
 * Not exported: it is reached through `AccountComposition` and through the payload the
 * dashboard puts it in, and an export nothing imports is a line the dead-code report has
 * to be told to ignore.
 */
interface CompositionBand {
  /** The account's id, or `STACK_FOLD_KEY`. */
  key: string;
  /** The account's own name, and null on the fold, which has no one account to name. */
  name: string | null;
  /**
   * Who holds it, when the reader said. Sent apart from the name and never joined into
   * it: two accounts of one category carrying the same name is ordinary, two Livret A,
   * two PEL, and the institution is the only thing that tells them apart in a legend.
   */
  institution: string | null;
  /** How many accounts the band stands for: one, except on the fold. */
  accounts: number;
  /** True for a closed account, which the legend badges: its band is still drawn. */
  archived: boolean;
  /**
   * The first drawn day from which this band rests on a figure nothing will ever update,
   * and null when it rests on a measurement throughout.
   *
   * The one case this application can prove: an account archived while its whole value was
   * a typed balance, whose last typed figure is not zero. The valuer holds the last stated
   * balance and none is coming on a closed account, so the band is drawn as solid as a
   * measured one for years. A settled account falls to zero and tells no such story.
   *
   * Not claimed of an archived account still holding a line: its quotes keep arriving, so
   * the figure is a valuation of held units and not a held-flat memory.
   */
  staleFrom: string | null;
}

/** A category's curve taken apart into the accounts filed under it. */
export interface AccountComposition {
  bands: CompositionBand[];
  /** Per drawn day, what each band that carried something was worth. Zeros are left out. */
  byDate: Record<string, Record<string, string>>;
}

/** One account's own band over the drawn days, before anything is folded. */
interface BandCurve {
  account: CompositionAccount;
  values: Decimal[];
  /** The most the band is ever worth on screen, unsigned: how much of the drawing it takes. */
  peak: Decimal;
  staleFrom: string | null;
}

/** The columns a band needs of the account it names. */
interface CompositionAccount {
  id: string;
  type: string;
  /** Read because a category is `accountCategoryOf`, which asks the kind as well as the type. */
  realEstateKind: string | null;
  name: string;
  institution: string | null;
  archivedAt: Date | null;
}

/**
 * One account's value over time, and its performance over a window.
 *
 * The stored net-worth history breaks a day down by category and by nothing finer, so
 * there is no per-account curve to read: this service values the account through
 * `historyValuer`, the rule the stored history is itself written with, so a reader
 * following a total down from the wealth curve to a category to their PEA does not meet
 * three curves that disagree.
 *
 * The performance is `computeWindowChange` from the shared package, Modified Dietz, the
 * same function the wealth curve's variation pill rests on and with the same flows: the
 * dated lots of the account, a buy money in and a sell money out. There is one definition
 * of performance here, and it has to be corrected once.
 */
@Injectable()
export class AccountPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async forAccount(
    userId: string,
    accountId: string,
    period: AskedPeriod,
  ): Promise<AccountPerformance> {
    // Scoped by user on the way in, like every other route that takes an identifier:
    // an account id is guessable and belongs to exactly one reader.
    const account = await this.prisma.account.findFirst({
      where: { id: accountId, userId },
      select: { id: true, type: true },
    });
    if (!account) throw new NotFoundException(msg('account.notFound'));

    const [facts] = await this.factsOf([account]);
    const { series, records } = curveOf(facts!);
    // Cut at the period's upper end before anything is measured: the change reads the
    // end of the period off the last point it is handed, so a plage ending in March must
    // not be measured to today's.
    const endStr = period.end ? ymd(period.end) : null;
    const measured = endStr ? series.filter((s) => s.date <= endStr) : series;
    const { flowsKnown, change } = variationOf(facts!, measured, period.start);

    const startStr = period.start ? ymd(period.start) : null;
    const visible = startStr ? measured.filter((s) => s.date >= startStr) : measured;
    const visibleDates = new Set(visible.map((s) => s.date));
    const visibleRecords = records.filter((r) => visibleDates.has(r.date));

    return {
      window: period.window,
      accountId: account.id,
      flowsKnown,
      series: visible,
      change,
      seriesGap: seriesGapOf(visibleRecords),
      seriesAssumption: seriesAssumptionOf(visibleRecords),
    };
  }

  /**
   * Every account of one reader, measured over the same window, in one pass: the tables
   * are read once for the whole set and split by account in memory, rather than four round
   * trips per row. Each account is then valued by exactly the walk above, so the figure a
   * row carries and the figure its Performance tab draws are one answer.
   *
   * An account with nothing on file comes back with `change: null` rather than a zero,
   * which is what a table draws as an empty cell.
   */
  async forAllAccounts(userId: string, window: TimeWindow): Promise<AccountVariations> {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      select: { id: true, type: true },
    });
    const facts = await this.factsOf(accounts);
    const start = windowStart(new Date(), window);

    return {
      window,
      accounts: facts.map((it) => {
        const { series } = curveOf(it);
        const { flowsKnown, change } = variationOf(it, series, start);
        return { accountId: it.id, flowsKnown, change };
      }),
    };
  }

  /**
   * A category's curve taken apart into the accounts filed under it, on the days that
   * curve is drawn on.
   *
   * A stored point breaks a day down by category and by nothing finer, so the accounts are
   * valued here by `historyValuer`, the rule that history is written with, and the sum of
   * the bands is the category's own curve rather than a second reading of it.
   *
   * `dates` are the days the caller draws, ascending, and they are the whole grid: the
   * valuer walks forwards only, and answering on the drawn days puts a band under every
   * point of the curve it decomposes and no band anywhere else.
   *
   * Null rather than an empty answer when there is nothing to decompose, the rule
   * `DashboardService` applies to the wealth stack one level up: a single band the width
   * of the curve is not a decomposition.
   *
   * Past `MAX_STACK_BANDS`, the accounts keeping a band of their own are those taking up
   * the most of the drawing: ranked by the largest figure they ever reach over the drawn
   * days, unsigned, the rest added into one folded band. On the peak and not on the last
   * day, because an account emptied halfway through is worth nothing today and is most of
   * what the reader is looking at. Ties break by the last day, then the name, then the id,
   * so the same window never folds a different account between two renders.
   */
  async compositionOf(
    userId: string,
    categories: string[],
    dates: string[],
  ): Promise<AccountComposition | null> {
    // One point is a value, not a history, and the caller draws no curve for it either.
    if (dates.length < 2) return null;
    const accounts = await this.accountsIn(userId, categories);
    if (accounts.length < 2) return null;

    const facts = await this.factsOf(accounts);
    const times = dates.map((d) => Date.parse(`${d}T00:00:00.000Z`));
    const curves: BandCurve[] = facts.map((it, i) => {
      const account = accounts[i]!;
      const valueDay = historyValuer({
        holdings: it.holdings,
        balances: it.balances.map((b) => ({ ...b, accountType: it.type })),
        prices: it.prices,
        lots: it.lots,
      });
      let peak = new Decimal(0);
      const values = times.map((t) => {
        let value = new Decimal(0);
        for (const part of valueDay(t).parts) value = value.plus(part.value);
        if (value.abs().gt(peak)) peak = value.abs();
        return value;
      });
      return { account, values, peak, staleFrom: staleFromOf(account, it, dates) };
    });

    // A band nobody can see is a row of zeros in the legend, not a band.
    const carrying = curves.filter((c) => !c.peak.isZero());
    if (carrying.length < 2) return null;

    const ranked = [...carrying].sort(rankBands);
    const named = ranked.length > MAX_STACK_BANDS ? ranked.slice(0, MAX_STACK_BANDS - 1) : ranked;
    const folded = ranked.slice(named.length);

    const bands: CompositionBand[] = named.map((c) => ({
      key: c.account.id,
      name: c.account.name,
      institution: c.account.institution,
      accounts: 1,
      archived: c.account.archivedAt !== null,
      staleFrom: c.staleFrom,
    }));
    if (folded.length > 0) {
      bands.push({
        key: STACK_FOLD_KEY,
        name: null,
        institution: null,
        accounts: folded.length,
        // A fold of closed accounts is not a closed account, and a fold that mixes them
        // is neither: the badge belongs to a band that names one account.
        archived: false,
        // Nor is the mark: it says one named figure is a memory, and a sum of several has
        // no one figure to point at. What the fold hides it hides, which is the price of
        // folding and the reason the cap is ten rather than four.
        staleFrom: null,
      });
    }

    const byDate: Record<string, Record<string, string>> = {};
    dates.forEach((date, i) => {
      const row: Record<string, string> = {};
      for (const c of named) {
        const value = c.values[i]!;
        if (!value.isZero()) row[c.account.id] = value.toFixed(2);
      }
      if (folded.length > 0) {
        let rest = new Decimal(0);
        for (const c of folded) rest = rest.plus(c.values[i]!);
        if (!rest.isZero()) row[STACK_FOLD_KEY] = rest.toFixed(2);
      }
      byDate[date] = row;
    });

    return { bands, byDate };
  }

  /**
   * What a set of categories was worth day by day, valued rather than read off the stored
   * points, for the categories those points cannot be read for.
   *
   * A snapshot files an account by its type alone and the application files it by its type
   * and its kind, so summing the stored breakdown for either half of that disagreeing pair
   * answers a different question: one is a key no stored point ever carried and sums to a
   * flat zero under a heading naming a real holding, the other sums to the walls plus the
   * shares the reader clicked away from them.
   *
   * It rewrites nothing. The stored points stay as written, and the net-worth stack keeps
   * counting the shares with the walls, because a band re-split inside the history would
   * appear on the day of a deployment instead of the day of a purchase. A curve valued
   * here is built from the dated facts, so the shares appear on the day they were bought,
   * with nothing stored and nothing to migrate.
   *
   * `historyValuer` and not a valuation of its own, so this curve and the stored one
   * answer the same way about everything they agree about.
   *
   * `dates` are the days the caller draws, ascending, the same grid as the stored points.
   * Gross and net are split by the rule the stored reading uses (`sumOfCategories`): per
   * category, with the negative ones left out of the gross, so the day this serves a
   * category holding a debt it does not have to be decided again.
   */
  async curveOfCategories(
    userId: string,
    categories: string[],
    dates: string[],
  ): Promise<{ date: string; gross: string; net: string; incomplete: boolean }[]> {
    const accounts = await this.accountsIn(userId, categories);
    const facts = await this.factsOf(accounts);
    const valuers = facts.map((it, i) => ({
      category: accountCategoryOf(accounts[i]!),
      valueDay: historyValuer({
        holdings: it.holdings,
        balances: it.balances.map((b) => ({ ...b, accountType: it.type })),
        prices: it.prices,
        lots: it.lots,
      }),
    }));

    // Day by day on the outside and account by account on the inside, so each valuer sees
    // the days in the order it requires (it walks forwards only; see its own docblock).
    return dates.map((date) => {
      const time = Date.parse(`${date}T00:00:00.000Z`);
      const byCategory = new Map<string, Decimal>();
      let unpriced = 0;
      for (const { category, valueDay } of valuers) {
        const day = valueDay(time);
        unpriced += day.unpricedHoldings;
        let own = byCategory.get(category) ?? new Decimal(0);
        for (const part of day.parts) own = own.plus(part.value);
        byCategory.set(category, own);
      }
      let gross = new Decimal(0);
      let net = new Decimal(0);
      for (const value of byCategory.values()) {
        net = net.plus(value);
        if (value.isPositive()) gross = gross.plus(value);
      }
      // The same claim a stored point makes about itself, made about this day instead: a
      // line no price row reaches weighs zero in the figure, and a curve that does not say
      // so draws the hole exactly as it draws a fall.
      return { date, gross: gross.toFixed(2), net: net.toFixed(2), incomplete: unpriced > 0 };
    });
  }

  /**
   * What the reader owed on each day against their real estate: the outstanding balance of
   * every loan linked to an `immobilier` account, unsigned, valued by the rule the stored
   * history is written with. Null when no loan is linked to a property.
   */
  async securedDebtOf(userId: string, dates: string[]): Promise<Decimal[] | null> {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      select: { id: true, type: true, realEstateKind: true, linkedAccountId: true },
    });
    const properties = new Set(
      accounts.filter((a) => accountCategoryOf(a) === 'immobilier').map((a) => a.id),
    );
    const loans = accounts.filter(
      (a) => isLiabilityAccount(a.type) && a.linkedAccountId && properties.has(a.linkedAccountId),
    );
    if (loans.length === 0) return null;
    const valuers = (await this.factsOf(loans)).map((it) =>
      historyValuer({
        holdings: it.holdings,
        balances: it.balances.map((b) => ({ ...b, accountType: it.type })),
        prices: it.prices,
        lots: it.lots,
      }),
    );
    return dates.map((date) => {
      const time = Date.parse(`${date}T00:00:00.000Z`);
      let owed = new Decimal(0);
      for (const valueDay of valuers) {
        for (const part of valueDay(time).parts) owed = owed.minus(part.value);
      }
      return owed;
    });
  }

  /**
   * One reader's accounts, filed the way that reader sees them filed: `accountCategoryOf`
   * and not the coarse table, which answers from the type alone and would file a share of
   * paper real estate with a set of walls.
   *
   * Every account read and then filtered here rather than a `where` on the type: the
   * membership rule is a function of the row, and a query would be a second spelling of it
   * that agrees until the next refinement. The table is one row per envelope.
   */
  private async accountsIn(userId: string, categories: string[]): Promise<CompositionAccount[]> {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        type: true,
        realEstateKind: true,
        name: true,
        institution: true,
        archivedAt: true,
      },
    });
    return accounts.filter((a) => categories.includes(accountCategoryOf(a)));
  }

  /**
   * The four tables the walk reads, for a set of accounts, in four queries whatever the
   * size of the set. The prices are asked for once over every security the set holds and
   * then handed to each account already narrowed to its own: the valuer indexes them by
   * security, so passing the whole set would be correct and would also make every account
   * carry the memory of every other one's quotes.
   */
  private async factsOf(accounts: { id: string; type: string }[]): Promise<AccountFacts[]> {
    const ids = accounts.map((a) => a.id);
    if (ids.length === 0) return [];

    const holdings = await this.prisma.holding.findMany({
      where: { accountId: { in: ids } },
      select: {
        accountId: true,
        assetId: true,
        quantity: true,
        entryDate: true,
        createdAt: true,
        worthlessAt: true,
      },
    });
    const balances = await this.prisma.manualBalance.findMany({
      where: { accountId: { in: ids } },
      orderBy: { date: 'asc' },
      select: { accountId: true, date: true, balance: true },
    });
    const assetIds = [...new Set(holdings.map((h) => h.assetId))];
    const prices =
      assetIds.length > 0
        ? await this.prisma.priceHistory.findMany({
            where: { assetId: { in: assetIds }, currency: VALUATION_CURRENCY },
            orderBy: { date: 'asc' },
            select: { assetId: true, date: true, price: true },
          })
        : [];
    // One read of the lot table for the two questions it answers here: how many units an
    // account held on a past day, and how much money the reader moved through it and when.
    const lots = await readLots(this.prisma, {
      where: { accountId: { in: ids } },
      order: 'walk',
      select: {
        accountId: true,
        assetId: true,
        date: true,
        side: true,
        quantity: true,
        amount: true,
      },
    });

    // Split in one pass per table: a filter per account costs accounts × rows.
    const facts = new Map(
      accounts.map((a) => [
        a.id,
        {
          id: a.id,
          type: a.type,
          holdings: [] as typeof holdings,
          balances: [] as typeof balances,
          prices: [] as typeof prices,
          lots: [] as typeof lots,
        },
      ]),
    );
    const holders = new Map<string, Set<AccountFacts>>();
    for (const h of holdings) {
      const own = facts.get(h.accountId)!;
      own.holdings.push(h);
      const set = holders.get(h.assetId) ?? new Set();
      holders.set(h.assetId, set.add(own));
    }
    for (const b of balances) facts.get(b.accountId)?.balances.push(b);
    for (const l of lots) facts.get(l.accountId)?.lots.push(l);
    for (const p of prices) for (const own of holders.get(p.assetId) ?? []) own.prices.push(p);
    return [...facts.values()];
  }
}

/** Everything one account's curve is built from, read from the four tables that hold it. */
interface AccountFacts {
  id: string;
  type: string;
  holdings: HistoryHolding[];
  balances: Omit<HistoryBalance, 'accountType'>[];
  prices: HistoryPrice[];
  lots: Pick<LotRow, 'accountId' | 'assetId' | 'date' | 'side' | 'quantity' | 'amount'>[];
}

/**
 * Which of two bands takes up more of the drawing, and a stable answer when they take up
 * the same. The peak first, because that is what "most of the drawing" means over a
 * window; then the last day, the name and the id, so the comparator ends on a total order
 * and the fold cannot swap two equal accounts between renders.
 */
function rankBands(a: BandCurve, b: BandCurve): number {
  const peak = b.peak.comparedTo(a.peak);
  if (peak !== 0) return peak;
  const last = b.values[b.values.length - 1]!.abs().comparedTo(
    a.values[a.values.length - 1]!.abs(),
  );
  if (last !== 0) return last;
  return a.account.name.localeCompare(b.account.name) || a.account.id.localeCompare(b.account.id);
}

/**
 * The first drawn day from which one account's band rests on a figure nothing will ever
 * update again, or null. See `CompositionBand.staleFrom` for what this claims. The three
 * conditions are provable from what is on file: the account is closed, its whole value is
 * a typed balance, and that last figure is not zero.
 */
function staleFromOf(
  account: CompositionAccount,
  facts: AccountFacts,
  dates: string[],
): string | null {
  if (account.archivedAt === null) return null;
  if (facts.holdings.length > 0) return null;
  // Ascending, as `factsOf` reads them: the last is the newest figure on file.
  const last = facts.balances[facts.balances.length - 1];
  if (!last || new Decimal(last.balance.toString()).isZero()) return null;
  const stated = ymd(last.date);
  return dates.find((d) => d > stated) ?? null;
}

/**
 * One account's value over the days it has anything to say about, and what each of those
 * figures rests on.
 *
 * The days are every day a price of one of its securities is stored and every day a
 * balance was stated on it. Both, because an account can carry lines and a stated balance
 * at once and the valuation of the day adds the two.
 */
function curveOf(facts: AccountFacts): {
  series: AccountSeriesPoint[];
  records: { date: string; breakdown: unknown }[];
} {
  const valueDay = historyValuer({
    holdings: facts.holdings,
    // The type travels with the balance for one reason: a loan's stated balance is a
    // debt and has to come back negative, which is the valuer's rule and not this
    // caller's.
    balances: facts.balances.map((b) => ({ ...b, accountType: facts.type })),
    prices: facts.prices,
    lots: facts.lots,
  });

  const days = [
    ...new Set([
      ...facts.prices.map((p) => p.date.getTime()),
      ...facts.balances.map((b) => b.date.getTime()),
    ]),
  ].sort((a, b) => a - b);

  const series: AccountSeriesPoint[] = [];
  // The same two records a stored point carries about what its figure rested on, built
  // here from the same counters the writer of a stored point uses, so the sentence under
  // the chart is rolled up by the one function that rolls up the stored ones.
  const records: { date: string; breakdown: unknown }[] = [];
  for (const t of days) {
    const day = valueDay(t);
    if (day.parts.length === 0) continue;
    let value = new Decimal(0);
    for (const part of day.parts) value = value.plus(part.value);
    const date = ymd(new Date(t));
    series.push({ date, value: value.toFixed(2), incomplete: day.unpricedHoldings > 0 });
    records.push({
      date,
      breakdown: {
        reconstructed: true,
        quantities: { assumed: day.assumedQuantities, dated: day.datedQuantities },
        pricing: {
          unpricedHoldings: day.unpricedHoldings,
          asOf: day.oldestPriceUsed === null ? null : ymd(new Date(day.oldestPriceUsed)),
        },
      },
    });
  }
  return { series, records };
}

/**
 * What that curve did over the window, once the money the reader moved is taken out.
 *
 * A buy is money in, a sell money out, and the stored amount is unsigned on both: the
 * same reading `DashboardService.contributions` does of the same table, because a
 * contribution is one thing whichever screen subtracts it.
 */
function variationOf(
  facts: AccountFacts,
  series: AccountSeriesPoint[],
  start: Date | null,
): { flowsKnown: boolean; change: WindowChange | null } {
  const flowsKnown = recordsDatedFlows(facts.type);
  // An account carrying a typed balance has none on file. Handing in an empty list
  // leaves `computeWindowChange` measuring the raw difference between two values,
  // which is exactly why `flowsKnown` travels with the answer: that difference is
  // the variation of a value and the surface must not call it a performance.
  const flows: PeriodFlow[] = flowsKnown
    ? facts.lots.map((t) => ({ date: t.date, amount: signedAmount(t).toString() }))
    : [];

  return { flowsKnown, change: computeWindowChange(series, start, new Date(), flows) };
}
