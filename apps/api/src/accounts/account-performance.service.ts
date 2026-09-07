import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  accountCategoryOf,
  computeWindowChange,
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
import { LOT_ORDER, type LotRow } from '../common/lot-quantity';
import { ymd } from '../common/date-utc';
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

/** What one account answers about its own performance over a window. */
export interface AccountPerformance {
  window: TimeWindow;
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
   * it: two accounts of one category carrying the same name is ordinary -- two Livret A,
   * two PEL -- and the institution is the only thing that tells them apart in a legend.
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
   * The one case this application can prove: an account that was archived while its whole
   * value was a balance somebody typed, and whose last typed figure is not zero. From the
   * day after that figure the band is held flat for ever -- the valuer holds the last
   * stated balance, by design, and no new one is coming on a closed account -- so a band
   * a reader can name is drawn as solid as a measured one for years. An account settled
   * before it was archived falls to zero and tells no such story, which is why a last
   * figure of zero is left unmarked.
   *
   * Deliberately not claimed of an archived account that still holds a line: its quotes
   * keep arriving and its band keeps moving, so the figure is a valuation of held units
   * and not a held-flat memory. The cash pocket of such an account is the one part of this
   * that stays unsaid, and it is a part of a band rather than a band.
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
 * there is no per-account curve to read: this service values the account instead, through
 * `historyValuer`, which is the same rule the stored history itself is written with. The
 * whole point of it being that function and not a second one is that a reader following a
 * total down from the wealth curve to a category to their PEA must not meet three curves
 * that disagree.
 *
 * The performance is `computeWindowChange` from the shared package, Modified Dietz, the
 * same function the wealth curve's variation pill rests on and with the same flows: the
 * dated lots of the account, a buy being money in and a sell money out. There is one
 * definition of performance in this application, and the day it is corrected it has to be
 * corrected once.
 *
 * Three callers of that one walk now, and the third is `compositionOf`: a category's curve
 * taken apart into the accounts filed under it. It is the same valuer over the same days
 * for the same reason as the other two -- a reader stepping from Livrets to their Livret A
 * must not be shown two figures -- and the four tables are still read once for the whole
 * set.
 */
@Injectable()
export class AccountPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async forAccount(
    userId: string,
    accountId: string,
    window: TimeWindow,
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
    const { flowsKnown, change } = variationOf(facts!, series, window);

    const start = windowStart(new Date(), window);
    const startStr = start ? ymd(start) : null;
    const visible = startStr ? series.filter((s) => s.date >= startStr) : series;
    const visibleDates = new Set(visible.map((s) => s.date));
    const visibleRecords = records.filter((r) => visibleDates.has(r.date));

    return {
      window,
      accountId: account.id,
      flowsKnown,
      series: visible,
      change,
      seriesGap: seriesGapOf(visibleRecords),
      seriesAssumption: seriesAssumptionOf(visibleRecords),
    };
  }

  /**
   * Every account of one reader, measured over the same window, in one pass.
   *
   * The alternative is the table above asking `forAccount` once per row, and that is
   * four database round trips per account for a screen that draws one figure from each:
   * a reader with thirty accounts would pay a hundred and twenty. Here the four tables
   * are read once for the whole set and split by account in memory, and each account is
   * then valued by exactly the walk above -- same valuer, same days, same flows -- so the
   * figure a row carries and the figure its Performance tab draws are one answer.
   *
   * An account the reader has nothing on file for comes back with `change: null` rather
   * than a zero, which is what a table has to draw as an empty cell.
   */
  async forAllAccounts(userId: string, window: TimeWindow): Promise<AccountVariations> {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      select: { id: true, type: true },
    });
    const facts = await this.factsOf(accounts);

    return {
      window,
      accounts: facts.map((it) => {
        const { series } = curveOf(it);
        const { flowsKnown, change } = variationOf(it, series, window);
        return { accountId: it.id, flowsKnown, change };
      }),
    };
  }

  /**
   * A category's curve taken apart into the accounts filed under it, on the days that
   * curve is drawn on.
   *
   * The question the reader asks of a category is which of their accounts it is made of:
   * Livrets is an LDDS, a Livret A and an LEP, and Actions & Fonds is a bit of PEA beside
   * a bit of life insurance. The stored history cannot answer it -- a point breaks a day
   * down by category and by nothing finer -- so the accounts are valued here, by
   * `historyValuer`, which is the rule that history is written with. The sum of the bands
   * is therefore the category's own curve rather than a second reading of it.
   *
   * `dates` are the days the caller is drawing, ascending, and they are the whole grid:
   * the valuer walks forwards only (see its own docblock), and answering on the drawn days
   * rather than on a grid of its own is what puts a band under every point of the curve it
   * decomposes and no band anywhere else.
   *
   * Null rather than an empty answer whenever there is nothing to decompose: fewer than
   * two accounts on file, or fewer than two that ever carry anything over the drawn days.
   * That is the rule `DashboardService` already applies to the wealth stack one level up,
   * and the reason is the same one written there -- a single band the width of the curve
   * is not a decomposition, and a legend of zeros is three dead rows on a screen where the
   * reader is reading their own figures.
   *
   * **Which accounts keep a band of their own, past `MAX_STACK_BANDS`.** The ones that
   * take up the most of the drawing: each band is ranked by the largest figure it ever
   * reaches over the drawn days, unsigned, and the top `MAX_STACK_BANDS - 1` keep their
   * name while the rest are added into one folded band. Ranked on the peak and not on the
   * last day, deliberately: an account that held four fifths of the category until it was
   * emptied is worth nothing today and is most of what the reader is looking at, so
   * ranking on today's figure would fold away the very band that explains the shape of the
   * curve. Ties are broken by the last day, then by name, then by id, so the same window
   * never folds a different account between two renders.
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
   * points -- for the categories those points cannot be read for.
   *
   * A snapshot files an account under `ACCOUNT_CATEGORY`, by its type alone, and the
   * application files it under `accountCategoryOf`, by its type and its kind. The two
   * disagree about exactly the pair `storedHistoryKnowsCategory` names, and summing the
   * stored breakdown for either of them does not round, it answers a different question:
   * `papier` is a key no stored point has ever carried, so it sums to a flat zero under a
   * heading that names a real holding, and `immobilier` sums to the walls plus the shares
   * the reader clicked away from the walls to look at. That flat zero is what this method
   * exists to not draw.
   *
   * It rewrites nothing. The stored points stay as they were written, `WEALTH_CATEGORIES`
   * keeps its eight members and the net-worth stack keeps counting the shares with the
   * walls -- which is what `accountCategoryOf` asks for, and for the reason it gives: a
   * band re-split inside the history would appear on the day of a deployment instead of
   * the day of a purchase. A curve valued here has no such seam. It is built from the
   * dated facts themselves -- the stated balances, the lots, the price rows -- so the
   * shares appear on the day the reader bought them, over the whole history, on every
   * render, with nothing stored and nothing to migrate.
   *
   * `historyValuer` and not a valuation of its own, for the reason the whole file exists:
   * it is the rule the stored history is itself written with, so this curve and the stored
   * one answer the same way about everything they agree about, and a reader stepping from
   * their wealth down to Pierre-papier does not meet two arithmetics.
   *
   * `dates` are the days the caller draws, ascending -- the same grid as the stored points,
   * so every figure on the screen still lines up day for day.
   *
   * Gross and net are split by the same rule the stored reading uses (`sumOfCategories`):
   * per category, with the negative ones left out of the gross. Both figures are the same
   * number for the two categories this serves today, and the rule is followed anyway so
   * that the day it serves a category holding a debt it does not have to be decided again.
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
   * One reader's accounts, filed the way that reader sees them filed.
   *
   * `accountCategoryOf` and not `ACCOUNT_CATEGORY[type]`, which is the correction the
   * wealth screen's own list and its allocation ring already carry: the coarse table
   * answers from the type alone, so it filed a share of paper real estate with a set of
   * walls. Asked by type, `compositionOf` decomposed Immobilier into the walls *and* the
   * share the reader had just seen listed under Pierre-papier, and decomposed Pierre-papier
   * into nothing at all.
   *
   * Every account read and then filtered here rather than a `where` on the type: the
   * membership rule is a function of the row and belongs in the one place that holds it,
   * and turning it into a query would be a second spelling of it that agrees until the
   * next refinement. The table is one row per envelope the reader owns.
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
    const lots = await this.prisma.trade.findMany({
      where: { accountId: { in: ids } },
      orderBy: LOT_ORDER,
      select: {
        accountId: true,
        assetId: true,
        date: true,
        side: true,
        quantity: true,
        amount: true,
      },
    });

    const pricesOf = (own: typeof holdings) => {
      const wanted = new Set(own.map((h) => h.assetId));
      return prices.filter((p) => wanted.has(p.assetId));
    };
    return accounts.map((account) => {
      const own = holdings.filter((h) => h.accountId === account.id);
      return {
        id: account.id,
        type: account.type,
        holdings: own,
        balances: balances.filter((b) => b.accountId === account.id),
        prices: pricesOf(own),
        lots: lots.filter((l) => l.accountId === account.id),
      };
    });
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
 * the same.
 *
 * The peak first, because that is what "most of the drawing" means over a window rather
 * than on its last day. Then the last day, then the name, then the id: a comparator that
 * ends on a total order is what keeps the fold from swapping two equal accounts between
 * two renders, which on screen would be a band changing colour for no reason.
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
 * update again, or null.
 *
 * See `CompositionBand.staleFrom` for what this claims and what it deliberately does not.
 * The three conditions, all of them provable from what is on file: the account is closed,
 * its whole value is a balance somebody typed (it holds no line whose quotes would keep
 * arriving), and the last figure typed is not zero -- a settled account falls to zero and
 * its band disappears rather than lying.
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
  window: TimeWindow,
): { flowsKnown: boolean; change: WindowChange | null } {
  const flowsKnown = recordsDatedFlows(facts.type);
  // An account carrying a typed balance has none on file. Handing in an empty list
  // leaves `computeWindowChange` measuring the raw difference between two values,
  // which is exactly why `flowsKnown` travels with the answer: that difference is
  // the variation of a value and the surface must not call it a performance.
  const flows: PeriodFlow[] = flowsKnown
    ? facts.lots.map((t) => {
        const amount = new Decimal(t.amount.toString()).abs();
        return { date: t.date, amount: (t.side === 'sell' ? amount.neg() : amount).toString() };
      })
    : [];

  return { flowsKnown, change: computeWindowChange(series, window, new Date(), flows) };
}
