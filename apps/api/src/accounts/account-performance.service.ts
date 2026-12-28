import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BigNumber } from '@prisma/orm-postgres/runtime';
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
import { toDecimal } from '../prisma/columns';
import { DB, type Db } from '../prisma/db';
import { msg } from '../common/errors';
import {
  historyValuer,
  priceSeriesOf,
  type HistoryBalance,
  type HistoryHolding,
  type HistoryPrice,
  type PriceSeries,
} from '../common/history-valuation';
import { LOT_WALK, type LotRow, signedAmount } from '../common/lot-quantity';
import { startOfUtcDay, ymd } from '../common/date-utc';
import type { AskedPeriod } from './period-param';
import { VALUATION_CURRENCY } from '../common/valuation-currency';
import { latestPriceMap, lotsOfCountedLines } from './counted-cost';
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

/** `AccountPerformance` without its curve, for a table that needs one figure per row. */
interface AccountVariation {
  accountId: string;
  /** As in `AccountPerformance`: no `pct` may be shown without it. */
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
   * Whether the money moved in and out is on file with dates. False makes `change.pct` and
   * `change.contributions` meaningless: the euro difference is then a variation of value,
   * not a performance.
   */
  flowsKnown: boolean;
  series: AccountSeriesPoint[];
  change: WindowChange | null;
  seriesGap: SeriesGap | null;
  seriesAssumption: SeriesAssumption | null;
}

/** One band of a category's composition: one account, or the fold that stands for the rest. */
interface CompositionBand {
  /** The account's id, or `STACK_FOLD_KEY`. */
  key: string;
  /** Null on the fold. */
  name: string | null;
  /** Kept apart from the name: it is what tells two same-named accounts apart in a legend. */
  institution: string | null;
  /** How many accounts the band stands for: one, except on the fold. */
  accounts: number;
  /** True for a closed account, which the legend badges: its band is still drawn. */
  archived: boolean;
  /**
   * The first drawn day from which this band rests on a figure nothing will ever update:
   * an archived account valued only by a typed, non-zero balance, which the valuer holds
   * flat for ever. An archived account still holding a line keeps receiving quotes.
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
  /** `accountCategoryOf` asks the kind as well as the type. */
  realEstateKind: string | null;
  name: string;
  institution: string | null;
  archivedAt: Date | null;
}

/**
 * One account's value over time, and its performance over a window.
 *
 * Stored points stop at the category, so accounts are valued through `historyValuer`, the
 * rule the stored history is written with, and the curves agree at every level. The
 * performance is `computeWindowChange` (Modified Dietz) over the account's dated lots,
 * the same function and flows as the wealth curve's pill.
 */
@Injectable()
export class AccountPerformanceService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async forAccount(
    userId: string,
    accountId: string,
    period: AskedPeriod,
  ): Promise<AccountPerformance> {
    // Scoped by user: an account id is guessable.
    const account = await this.db.orm.public.Account.where({ id: accountId, userId })
      .select('id', 'type')
      .first();
    if (!account) throw new NotFoundException(msg('account.notFound'));

    const [facts] = await this.factsOf([account]);
    const { series, records } = await curveOf(facts!);
    // Cut before measuring: the change reads the period's end off the last point it is handed.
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
   * Every account of one reader over one window, with the tables read once for the set and
   * each account valued on the days its change reads. Nothing on file gives `change: null`, not zero.
   */
  async forAllAccounts(userId: string, window: TimeWindow): Promise<AccountVariations> {
    const accounts = await this.db.orm.public.Account.where({ userId }).select('id', 'type').all();
    const start = windowStart(new Date(), window);
    // Quotes from the day after the start on: `measuredPoints` reads the last day before it.
    const since = start ? new Date(startOfUtcDay(start).getTime() + 86_400_000) : undefined;
    const facts = await this.factsOf(accounts, since && { userId, day: since });

    const rows: AccountVariation[] = [];
    for (const [i, it] of facts.entries()) {
      if (i % 20 === 19) await breathe();
      const points =
        measuredPoints(it, start) ??
        (await curveOf((await this.factsOf([accounts[i]!]))[0]!)).series;
      const { flowsKnown, change } = variationOf(it, points, start);
      rows.push({ accountId: it.id, flowsKnown, change });
    }
    return { window, accounts: rows };
  }

  /**
   * A category's curve taken apart into its accounts, on the drawn `dates` (ascending; the
   * valuer walks forwards only). Null when fewer than two bands would carry anything.
   *
   * Past `MAX_STACK_BANDS`, the bands with the largest peak keep their own and the rest
   * fold into one: on the peak, because an account emptied halfway is still most of the
   * drawing (see `rankBands`).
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

    const times = dates.map((d) => Date.parse(`${d}T00:00:00.000Z`));
    const facts = await this.factsOf(accounts, { userId, day: new Date(times[0]!) });
    const pace = pacer();
    const curves: BandCurve[] = [];
    for (const [i, it] of facts.entries()) {
      const account = accounts[i]!;
      const valueDay = valuerOf(it);
      let peak = new Decimal(0);
      const values: Decimal[] = [];
      for (const t of times) {
        await pace();
        let value = new Decimal(0);
        for (const part of valueDay(t).parts) value = value.plus(part.value);
        if (value.abs().gt(peak)) peak = value.abs();
        values.push(value);
      }
      curves.push({ account, values, peak, staleFrom: staleFromOf(account, it, dates) });
    }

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
        // Both marks name one account's figure, which a sum of several does not have.
        archived: false,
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
   * What a set of categories was worth day by day, valued from the dated facts, for the
   * categories stored points cannot answer: a snapshot files an account by its type alone,
   * the application by type and kind. Stored points are left as written.
   *
   * `dates` are the drawn days, ascending. Gross leaves out negative categories, as
   * `sumOfCategories` does.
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
      valueDay: valuerOf(it),
    }));

    // Days on the outside: each valuer walks forwards only.
    const pace = pacer();
    const curve: { date: string; gross: string; net: string; incomplete: boolean }[] = [];
    for (const date of dates) {
      const time = Date.parse(`${date}T00:00:00.000Z`);
      const byCategory = new Map<string, Decimal>();
      let unpriced = 0;
      for (const { category, valueDay } of valuers) {
        await pace();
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
      // An unpriced line weighs zero, which would otherwise draw as a fall.
      curve.push({ date, gross: gross.toFixed(2), net: net.toFixed(2), incomplete: unpriced > 0 });
    }
    return curve;
  }

  /**
   * What the reader owed on each day against their real estate: the outstanding balance of
   * every loan linked to an `immobilier` account, unsigned, valued by the rule the stored
   * history is written with. Null when no loan is linked to a property.
   */
  async securedDebtOf(userId: string, dates: string[]): Promise<Decimal[] | null> {
    const accounts = await this.db.orm.public.Account.where({ userId })
      .select('id', 'type', 'realEstateKind', 'linkedAccountId')
      .all();
    const properties = new Set(
      accounts.filter((a) => accountCategoryOf(a) === 'immobilier').map((a) => a.id),
    );
    const loans = accounts.filter(
      (a) => isLiabilityAccount(a.type) && a.linkedAccountId && properties.has(a.linkedAccountId),
    );
    if (loans.length === 0) return null;
    const valuers = (await this.factsOf(loans)).map(valuerOf);
    const pace = pacer();
    const owedByDay: Decimal[] = [];
    for (const date of dates) {
      const time = Date.parse(`${date}T00:00:00.000Z`);
      let owed = new Decimal(0);
      for (const valueDay of valuers) {
        await pace();
        for (const part of valueDay(time).parts) owed = owed.minus(part.value);
      }
      owedByDay.push(owed);
    }
    return owedByDay;
  }

  /** One reader's accounts in these categories, by `accountCategoryOf` (type and kind). */
  private async accountsIn(userId: string, categories: string[]): Promise<CompositionAccount[]> {
    const accounts = await this.db.orm.public.Account.where({ userId })
      .orderBy((a) => a.name.asc())
      .select('id', 'type', 'realEstateKind', 'name', 'institution', 'archivedAt')
      .all();
    return accounts.filter((a) => categories.includes(accountCategoryOf(a)));
  }

  /**
   * The four tables the walk reads, in a fixed number of queries whatever the set, split per
   * account. With `from`, quotes start at its day, plus the one each security stood on then:
   * enough for any day from there on.
   */
  private async factsOf(
    accounts: { id: string; type: string }[],
    from?: { userId: string; day: Date },
  ): Promise<AccountFacts[]> {
    const ids = accounts.map((a) => a.id);
    if (ids.length === 0) return [];

    const holdings = await this.db.orm.public.Holding.where((h) => h.accountId.in(ids))
      .select('accountId', 'assetId', 'quantity', 'entryDate', 'createdAt', 'worthlessAt')
      .all();
    const balances = await this.db.orm.public.ManualBalance.where((b) => b.accountId.in(ids))
      .orderBy((b) => b.date.asc())
      .select('accountId', 'date', 'balance', 'changeKind')
      .all();
    const assetIds = [...new Set(holdings.map((h) => h.assetId))];
    // One series per security, shared by every account holding it.
    const before: HistoryPrice[] =
      from && assetIds.length > 0
        ? [...(await latestPriceMap(this.db, from.userId, from.day))].map(([assetId, p]) => ({
            assetId,
            ...p,
          }))
        : [];
    const prices = priceSeriesOf(
      assetIds.length > 0
        ? before.concat(
            await this.db.orm.public.PriceHistory.where({ currency: VALUATION_CURRENCY })
              .where((p) => p.assetId.in(assetIds))
              .with((q) => from && q.where((p) => p.date.gte(from.day)))
              .orderBy((p) => p.date.asc())
              .select('assetId', 'date', 'price')
              .all(),
          )
        : [],
    );
    // Lots answer both the units held on a day and the money moved.
    const lots = await this.db.orm.public.Trade.where((t) => t.accountId.in(ids))
      .orderBy(LOT_WALK)
      .select('accountId', 'assetId', 'date', 'side', 'quantity', 'amount')
      .all();

    // Split in one pass per table: a filter per account costs accounts × rows.
    const facts = new Map(
      accounts.map((a) => [
        a.id,
        {
          id: a.id,
          type: a.type,
          holdings: [] as typeof holdings,
          balances: [] as typeof balances,
          prices,
          lots: [] as typeof lots,
        },
      ]),
    );
    for (const h of holdings) facts.get(h.accountId)!.holdings.push(h);
    for (const b of balances) facts.get(b.accountId)?.balances.push(b);
    for (const l of lots) facts.get(l.accountId)?.lots.push(l);
    return [...facts.values()];
  }
}

/** Everything one account's curve is built from, read from the four tables that hold it. */
interface AccountFacts {
  id: string;
  type: string;
  holdings: HistoryHolding[];
  balances: (Omit<HistoryBalance, 'accountType' | 'balance'> & {
    balance: BigNumber;
    changeKind: string | null;
  })[];
  /** Every security of the set, not only this account's: read through its holdings. */
  prices: PriceSeries;
  lots: Pick<LotRow, 'accountId' | 'assetId' | 'date' | 'side' | 'quantity' | 'amount'>[];
}

/** The type rides with each balance because a loan's stated balance comes back negative. */
function valuerOf(facts: AccountFacts) {
  return historyValuer({
    holdings: facts.holdings,
    balances: facts.balances.map((b) => ({ ...b, accountType: facts.type })),
    prices: facts.prices,
    lots: facts.lots,
  });
}

/** Peak, then last day, name and id: a total order, so the fold never swaps two equal bands. */
function rankBands(a: BandCurve, b: BandCurve): number {
  const peak = b.peak.comparedTo(a.peak);
  if (peak !== 0) return peak;
  const last = b.values[b.values.length - 1]!.abs().comparedTo(
    a.values[a.values.length - 1]!.abs(),
  );
  if (last !== 0) return last;
  return a.account.name.localeCompare(b.account.name) || a.account.id.localeCompare(b.account.id);
}

/** See `CompositionBand.staleFrom`. */
function staleFromOf(
  account: CompositionAccount,
  facts: AccountFacts,
  dates: string[],
): string | null {
  if (account.archivedAt === null) return null;
  if (facts.holdings.length > 0) return null;
  // Ascending, as `factsOf` reads them: the last is the newest figure on file.
  const last = facts.balances[facts.balances.length - 1];
  if (!last || toDecimal(last.balance).isZero()) return null;
  const stated = ymd(last.date);
  return dates.find((d) => d > stated) ?? null;
}

/** Hands the event loop back, so a long walk lets other readers' requests in. */
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Breathes once every `every` calls: for a walk as long as the reader's history. */
function pacer(every = 1000) {
  let calls = 0;
  return () => (++calls % every === 0 ? breathe() : undefined);
}

/** Every day a price of the account's securities or a balance is on file, ascending. */
function daysOf(facts: AccountFacts): number[] {
  const days = new Set(facts.balances.map((b) => b.date.getTime()));
  for (const assetId of new Set(facts.holdings.map((h) => h.assetId)))
    for (const [t] of facts.prices.get(assetId) ?? []) days.add(t);
  return [...days].sort((a, b) => a - b);
}

/** One day of the curve, or null when nothing is valued that day. */
function pointOf(valueDay: ReturnType<typeof valuerOf>, t: number) {
  const day = valueDay(t);
  if (day.parts.length === 0) return null;
  let value = new Decimal(0);
  for (const part of day.parts) value = value.plus(part.value);
  const point = {
    date: ymd(new Date(t)),
    value: value.toFixed(2),
    incomplete: day.unpricedHoldings > 0,
  };
  return { day, point };
}

/**
 * The points `computeWindowChange` reads, the baseline and the last, valued alone. Null when
 * one of them falls on an empty day: the point before it is then found on the whole curve.
 */
function measuredPoints(facts: AccountFacts, start: Date | null): AccountSeriesPoint[] | null {
  const days = daysOf(facts);
  const valueDay = valuerOf(facts);
  // The last day at or before the start, compared by date as `computeWindowChange` does.
  const limit = start === null ? -Infinity : startOfUtcDay(start).getTime() + 86_400_000;
  let i = -1;
  while (i + 1 < days.length && days[i + 1]! < limit) i++;
  let base: AccountSeriesPoint | undefined;
  if (i >= 0) {
    base = pointOf(valueDay, days[i]!)?.point;
    if (!base) return null;
  } else {
    for (i = 0; i < days.length && !base; i++) base = pointOf(valueDay, days[i]!)?.point;
    i--;
  }
  if (!base) return [];
  if (i === days.length - 1) return [base];
  const end = pointOf(valueDay, days.at(-1)!)?.point;
  return end ? [base, end] : null;
}

/**
 * One account's value on every day a price of its securities or a balance is on file, and
 * what each figure rests on.
 */
async function curveOf(facts: AccountFacts): Promise<{
  series: AccountSeriesPoint[];
  records: { date: string; breakdown: unknown }[];
}> {
  const valueDay = valuerOf(facts);
  const pace = pacer();

  const series: AccountSeriesPoint[] = [];
  // Shaped like a stored point's breakdown, so `seriesGapOf` rolls both up the same way.
  const records: { date: string; breakdown: unknown }[] = [];
  for (const t of daysOf(facts)) {
    await pace();
    const valued = pointOf(valueDay, t);
    if (!valued) continue;
    const { day, point } = valued;
    const date = point.date;
    series.push(point);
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

/** Unqualified cash steps under this share of the closing value leave an account's return known. */
const UNQUALIFIED_TOLERANCE = 0.01;

/** What the curve did over the window, net of buys (money in) and sells (money out). */
function variationOf(
  facts: AccountFacts,
  series: AccountSeriesPoint[],
  start: Date | null,
): { flowsKnown: boolean; change: WindowChange | null } {
  const dated = recordsDatedFlows(facts.type);
  // No flows on a typed-balance account: the change is then a raw difference, hence `flowsKnown`.
  const flows: PeriodFlow[] = dated
    ? lotsOfCountedLines(facts.lots, facts.holdings, (id) => facts.prices.has(id)).map((t) => ({
        date: t.date,
        amount: signedAmount(t).toString(),
      }))
    : [];

  const steps = typedCashFlows(dated ? facts.balances : [], series, start);
  flows.push(...steps.flows);

  // A stated cash pocket (0,5 % of a PEA) with a step nobody qualified would blank the
  // percentage of an account whose every order is dated; below this share of the closing
  // value the step cannot move the figure visibly, so the account keeps its return.
  const closing = new Decimal(series.at(-1)?.value ?? 0);
  const negligible = steps.unqualifiedAmount.lte(closing.abs().mul(UNQUALIFIED_TOLERANCE));
  const flowsKnown = dated && (!steps.unqualified || negligible);
  return { flowsKnown, change: computeWindowChange(series, start, new Date(), flows) };
}

/**
 * The steps of one account's typed cash (balances ascending) inside a measured series. A
 * step is a flow only when the reader called it a transfer; one inside the span they never
 * qualified leaves the flows unknown. The account's own variation and the wealth pill both
 * read it, so the two subtract the same money.
 */
export function typedCashFlows(
  balances: { date: Date; balance: BigNumber; changeKind: string | null }[],
  series: { date: string }[],
  start: Date | null,
): { flows: PeriodFlow[]; unqualified: boolean; unqualifiedAmount: Decimal } {
  const first = series[0]?.date;
  const last = series.at(-1)?.date;
  const flows: PeriodFlow[] = [];
  let unqualified = false;
  let unqualifiedAmount = new Decimal(0);
  let previous = new Decimal(0);
  for (const b of balances) {
    const balance = toDecimal(b.balance);
    const step = balance.minus(previous);
    previous = balance;
    const day = ymd(b.date);
    const inside = first !== undefined && last !== undefined && day > first && day <= last;
    if (step.isZero() || !inside || (start !== null && b.date <= start)) continue;
    if (b.changeKind === 'transfer') flows.push({ date: b.date, amount: step.toString() });
    else if (b.changeKind !== 'earnings') {
      unqualified = true;
      unqualifiedAmount = unqualifiedAmount.plus(step.abs());
    }
  }
  return { flows, unqualified, unqualifiedAmount };
}
