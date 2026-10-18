import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { round2 } from '@badlen/shared';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  EtfCompositionService,
  type EtfComposition,
} from '../integrations/etf-composition.service';
import { msg } from '../common/errors';
import { VALUATION_CURRENCY, isValuationCurrency } from '../common/valuation-currency';
import { bringsItsCost, isDeclaredWorthless } from '../accounts/counted-cost';
import {
  heldPosition,
  lotAccumulator,
  lotBooks,
  lotKey,
  lotSeries,
  lotSide,
  readLots,
  signedQuantity,
  type LotBook,
} from '../common/lot-quantity';
import { ymd } from '../common/date-utc';

// Composition is refreshed at most once a week (funds turn over slowly).
const COMPOSITION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface CompositionResponse extends EtfComposition {
  fetchedAt: string;
}

/** The columns of an Asset the composition lookup reads, and no more. */
export interface CompositionAsset {
  id: string;
  userId: string;
  kind: string;
  ticker: string | null;
  composition: unknown;
  compositionFetchedAt: Date | null;
}

interface PositionRow {
  id: string; // holding id
  name: string;
  ticker: string | null;
  isin: string | null;
  kind: string; // 'etf' | 'crypto' | 'fund' | 'stock'
  accountId: string;
  accountName: string;
  accountType: string;
  accountOpenedAt: string | null;
  ter: number | null; // fund ongoing charges, annual %, user-entered
  /**
   * How many units are held and what one of them cost, both answered by the line's dated
   * lots as soon as it carries one and by what was typed while it carries none.
   * `quantityFromLots` says which, and the screen says it in words.
   *
   * The two travel together: a quantity from the lots beside a cost from the form gives a
   * unit cost that describes neither.
   */
  quantity: string;
  quantityFromLots: boolean;
  /**
   * What the held units cost in total, and what one of them cost. The total is what the
   * correction form's box holds, so it is sent rather than reconstructed from the rounded
   * unit cost: a product of two rounded figures is not the figure.
   */
  costBasis: string | null;
  costBasisUnit: string | null; // PRU = costBasis / quantity
  // Latest unit price ("cours") and the line's value, both null when no price is
  // known for the security. Null, not zero: a zero here would read as a line
  // that is worth nothing, which is a different fact from a line we cannot value.
  price: string | null;
  value: string | null;
  priceDate: string | null; // day the price is from (YYYY-MM-DD), so its age shows
  /**
   * The day the reader declared this line worth nothing, null when nothing was declared.
   * `price` stays null, since there is no quote and a zero one would read as a market
   * price of zero, while `value` is a real 0. The one case where a null price and a
   * non-null value go together, and what separates "worth nothing" from "we do not know".
   */
  worthlessAt: string | null;
  /**
   * The currency this line is quoted in, when it is not the one every total is
   * expressed in; null otherwise. It is the reason `price` is blank on such a line:
   * the quote exists and is stored, and nothing here converts it. Without this the
   * row is indistinguishable from one whose source was simply down.
   */
  quoteCurrency: string | null;
  /**
   * This line's share of what every line together is worth, in percent, unrounded: the
   * rule `splitAllocation` follows too, a percentage rounded once by whoever displays it.
   * Rounded here it would be rounded again by its reader, and a double rounding moves a
   * share by a tenth of a point.
   *
   * Null when the lines together are worth nothing, which is not a line that weighs
   * nothing: it is a book with no denominator. A zero would read as a negligible part of a
   * real book, and had the advice page congratulate a reader whose lines could not be
   * valued at all on how well spread they were.
   */
  weight: number | null;
  gainAbs: string | null;
  gainPct: number | null;
  /**
   * The cumulative brokerage this line has paid, in euros; null when nothing establishes
   * it. The same rule as the pair above weakened by one word: the fees stated on the
   * line's dated lots once every one of them states a fee, the amount typed on the line
   * when none does, and null in between (`heldFees`). `feesFromLots` says which, and the
   * typed amount is kept underneath.
   *
   * `quantityFromLots` cannot answer for this figure, which is why there are two flags: a
   * lot always carries a quantity and an amount and only carries a fee when whoever filed
   * it had one, which is the state an import without a fee column leaves every line in.
   *

   * Brokerage cost only: the fund's ongoing charges are the `ter` field above, a percentage
   * of the Asset, and the two are filled in through two distinct fields of the repair form
   * ("Frais payés" and "Frais courants (TER, %)"). This is not "TER + fees", as this said:
   * nothing adds a TER into it, here or at the write, and the fees page proves it by reading
   * `feesTotal` and `ter` off this same row as disjoint quantities, one summed into the fees
   * already paid, the other multiplied by `value` into a forward annual cost.
   */
  feesTotal: string | null;
  /** True when a lot of this line states a fee, so the typed amount is not the answer. */
  feesFromLots: boolean;
  spark: string[]; // quantity*price since acquisition, downsampled, oldest -> newest
  /**
   * What the correction form prefills with: the stored columns, as the strings they are.
   * The figures above are the lots' own as soon as the line carries one, and the amounts
   * among them are stated to the cent, so editing from them would write the lots'
   * quantity into the stated column the first time somebody saved the form.
   */
  editable: {
    /**
     * The stated quantity, always, even on a line whose lots have taken over: it is what
     * comes back the day the last lot is deleted, and the screen shows it while the lots
     * are in charge so the reader can see what they typed is still there.
     */
    quantity: string;
    costBasis: string | null;
    feesTotal: string | null;
    ter: string | null;
    /**
     * The day the reader stated this line entered the portfolio (YYYY-MM-DD), null
     * when they stated nothing. Where the rebuilt history of this line begins, so a
     * migrated portfolio can get its past back without a compulsory field on the
     * add form.
     */
    entryDate: string | null;
  };
}

/**
 * One dated order on a security: the Trade table, which is also what the lot list of a
 * position's detail shows and what the realized gain is walked from.
 *
 * Deliberately not the Transaction table, which is a signed amount of cash on an account.
 * The two are different quantities: `amount` here is the gross cost or the gross proceeds
 * of an order, always positive, with the direction carried by `side`. Put in one list
 * they would be added up by eye, and the sum would mean nothing.
 */
export interface Movement {
  date: string;
  side: 'buy' | 'sell';
  /**
   * The security the order is on: the asset's name, or the name the lot carried
   * when it never resolved to one. Null when it carried neither, which a restored
   * file can produce.
   */
  name: string | null;
  accountName: string;
  quantity: string;
  unitPrice: string;
  /** Gross cost (buy) or gross proceeds (sell), in the account's currency. */
  amount: string;
}

export interface PositionsResponse {
  /**
   * `realized` and `total` are null when the reader has no dated lot at all, because a
   * zero would claim "you sold nothing at a gain" to everybody who typed their lines by
   * hand. With lots on file a zero is a real zero.
   *
   * `realized` is over every round trip the lots describe and not only over the lines the
   * table below lists: a security sold out years ago has no holding left, and one an
   * import never matched to an `Asset` row has no line at all (see `bookKey`). Both are
   * money that changed hands.
   *
   * `unrealized` is the sum of the per-line gains as this response states them, to the
   * cent, and deliberately not the exact sum rounded. A valuation becomes an amount
   * the moment this response states it, so each line is rounded exactly once and adding
   * those amounts rounds nothing a second time. Rounding the exact sum instead quantises
   * the same money twice, and the card and the Total row of the table under it then differ
   * by a cent on one screen.
   */
  summary: { unrealized: string; realized: string | null; total: string | null };
  positions: PositionRow[];
  /**
   * The most recent dated orders, newest first, capped at MOVEMENTS_SHOWN. Empty
   * for most readers: nothing in the product writes a Trade, so they arrive only
   * with the demonstration seed or a restored backup. The same fact is why
   * `summary.realized` is null.
   */
  movements: Movement[];
  /** What the totals rest on: how many lines are priced, how many are not, the
   * oldest price date involved, and the currencies some of the unpriced lines are
   * quoted in. */
  pricing: {
    pricedHoldings: number;
    unpricedHoldings: number;
    /** Lines the reader declared worth nothing: valued, at zero, on purpose. */
    worthlessHoldings: number;
    asOf: string | null;
    /** The oldest date per asset kind, so each kind can be held to its own
     * cadence at display instead of one threshold covering a coin and a fund. */
    asOfByKind: Record<string, string>;
    foreignCurrency: string[];
  };
}

/**
 * One dated lot of a line, as the screen that edits it needs it. `id` is what the
 * correction and the deletion address, and the values come in two forms because a form
 * prefilled from the rounded ones would round the lot every time somebody opened it and
 * saved it back unchanged.
 */
interface PositionLot {
  id: string;
  date: string;
  type: 'buy' | 'sell';
  quantity: number;
  unitPrice: number;
  /** Gross cost (buy) or gross proceeds (sell): quantity times unit price, fee apart. */
  amount: number;
  /** The fee paid on this one order, null when none was stated. */
  fee: number | null;
  perfSince: number | null;
  editable: { quantity: string; unitPrice: string; fee: string | null };
}

export interface PositionDetail {
  history: { date: string; value: number }[];
  lots: PositionLot[];
}

const SPARK_POINTS = 40;

/** How many dated orders the page lists under the table. */
const MOVEMENTS_SHOWN = 10;

/**
 * A stored price row as the client hands it over. The amount keeps whatever Decimal it
 * arrived in and is converted where it is used, so grouping a long history costs nothing
 * per row.
 */
interface PriceRow {
  price: { toString(): string };
  date: Date;
}

/** Per-security positions: holdings valued at the latest EUR price, with per-line gain. */
@Injectable()
export class PositionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly composition: EtfCompositionService,
  ) {}

  /** Sector weightings + top holdings for a holding's ETF/fund, cached weekly on
   * the Asset. Returns null for non-fund holdings or when no data is available. */
  async getComposition(userId: string, holdingId: string): Promise<CompositionResponse | null> {
    const holding = await this.prisma.holding.findFirst({
      where: { id: holdingId, account: { userId } },
      include: { asset: true },
    });
    if (!holding) throw new NotFoundException(msg('holding.notFound'));
    return this.compositionForAsset(holding.asset);
  }

  /**
   * The same answer for a security whose ownership the caller has already established.
   * Split out for the Analyse tab, which would otherwise re-read each line's row to reach
   * the same asset. The cache, its week and the fall back to a stale copy are here rather
   * than at both call sites, or the second copy would refresh on its own schedule.
   */
  async compositionForAsset(asset: CompositionAsset): Promise<CompositionResponse | null> {
    if (!['etf', 'fund', 'stock'].includes(asset.kind) || !asset.ticker) return null;

    const cachedAt = asset.composition ? asset.compositionFetchedAt : null;
    // Whatever the row holds, stale or not: the answer to fall back to every time the
    // refresh below does not happen.
    const stored = cachedAt
      ? { ...(asset.composition as unknown as EtfComposition), fetchedAt: cachedAt.toISOString() }
      : null;
    if (cachedAt && Date.now() - cachedAt.getTime() < COMPOSITION_TTL_MS) return stored;

    // The refresh is a write and an outbound call made while serving a GET, and
    // `ReadOnlyGuard` exempts GET on the verb alone, so this is the only place that can
    // hold the demonstration account to what the product promises about it: nothing on
    // that shared account changes. Its screens keep the cache they have, unrefreshed.
    const owner = await this.prisma.user.findUnique({
      where: { id: asset.userId },
      select: { isDemo: true },
    });
    if (owner?.isDemo) return stored;

    const data = await this.composition.fetch(asset.ticker);
    if (!data) return stored;

    const now = new Date();
    await this.prisma.asset.update({
      where: { id: asset.id },
      data: { composition: data as unknown as object, compositionFetchedAt: now },
    });
    return { ...data, fetchedAt: now.toISOString() };
  }

  async computeForUser(userId: string): Promise<PositionsResponse> {
    // Positions = holdings only (ETF/crypto/fund/stock). Pure cash/manual accounts have no holdings.
    const holdings = await this.prisma.holding.findMany({
      where: { account: { userId } },
      include: { asset: true, account: true },
    });
    const byAsset = await this.pricesByAsset(userId);
    const lots = await readHeldLots(this.prisma, userId);
    const series = lotSeries(lots);
    const books = lotBooks(lots);

    const computed = holdings.map((h) => valueLine(h, byAsset.get(h.assetId) ?? [], books, series));
    const totalValue = computed.reduce((sum, c) => sum.plus(c.valueDec), new Decimal(0));
    weighLines(computed, totalValue);
    const unrealized = unrealizedOf(computed);

    const positions = computed
      .sort((a, b) => b.valueDec.comparedTo(a.valueDec))
      .map(({ valueDec: _valueDec, ...rest }) => rest);

    const realized = realizedOf(lots, books);
    const movements = await this.recentMovements(userId);
    return {
      summary: {
        // `unrealized` is already a whole number of cents: it is the sum of figures this
        // response states, so `toFixed(2)` writes it rather than rounds it. `realized`
        // has no published parts on any screen: it is over round trips whose lines are
        // gone, so it is rounded where it is stated, once.
        unrealized: unrealized.toFixed(2),
        realized: realized === null ? null : realized.toFixed(2),
        total: realized === null ? null : unrealized.plus(realized.toFixed(2)).toFixed(2),
      },
      positions,
      movements,
      pricing: pricingOf(positions),
    };
  }

  /**
   * The reader's euro price rows, newest first, grouped by security.
   *
   * Reused for both the latest price and the sparkline. This page is the one place that
   * genuinely needs the whole series: a sparkline since acquisition cannot be drawn from
   * the latest price alone.
   *
   * Grouped as they came, without turning each row into a Decimal: of the years of daily
   * prices read here, one row per line is valued and forty are drawn, so the conversion
   * happens where a number is actually needed and not 59 224 times.
   */
  private async pricesByAsset(userId: string): Promise<Map<string, PriceRow[]>> {
    const priceRows = await this.prisma.priceHistory.findMany({
      where: { asset: { userId }, currency: VALUATION_CURRENCY },
      orderBy: { date: 'desc' },
      select: { assetId: true, price: true, date: true },
    });
    const byAsset = new Map<string, PriceRow[]>();
    for (const r of priceRows) {
      const arr = byAsset.get(r.assetId) ?? [];
      arr.push(r);
      byAsset.set(r.assetId, arr);
    }
    return byAsset;
  }

  /**
   * The last MOVEMENTS_SHOWN dated orders, newest first.
   *
   * Its own statement rather than a slice of the walk above: that one reads every lot the
   * reader has, and hanging two joins on it to spell out ten rows would make the expensive
   * read more expensive. This one is bounded by `take` and lands on the userId index.
   *
   * `LOT_ORDER_DESC` breaks the tie down to the row, and here it also decides which orders
   * are listed at all: `take` cuts the list, and a tie left open at the cut shows a
   * different order on two loads of one page.
   */
  private async recentMovements(userId: string): Promise<Movement[]> {
    const trades = await readLots(this.prisma, {
      where: { userId },
      order: 'newest',
      take: MOVEMENTS_SHOWN,
      select: {
        date: true,
        side: true,
        quantity: true,
        unitPrice: true,
        amount: true,
        securityName: true,
        asset: { select: { name: true } },
        account: { select: { name: true } },
      },
    });
    return trades.map((t) => ({
      date: ymd(t.date),
      side: lotSide(t.side),
      // The asset first: a lot that resolved to one is named the way the table
      // above names it, so the two lists say the same word about the same line.
      name: t.asset?.name ?? t.securityName ?? null,
      accountName: t.account.name,
      quantity: new Decimal(t.quantity.toString()).toFixed(),
      unitPrice: new Decimal(t.unitPrice.toString()).toFixed(),
      amount: new Decimal(t.amount.toString()).toFixed(2),
    }));
  }

  /* The realized gain is not walked here. It is `lotBooks` in common/lot-quantity.ts,
   * keyed on the line, and it is the same walk that answers what each line still holds and
   * what it cost: a cost basis derived one way and a gain derived another is the
   * two-answers problem one level down. A second read keyed on `assetId` under a `where`
   * on `userId` matches a sale on a PEA against purchases made on a CTO whenever the same
   * fund is held twice, and gives the two lines one average cost.
   */

  async getPosition(userId: string, holdingId: string): Promise<PositionDetail> {
    const holding = await this.prisma.holding.findFirst({
      where: { id: holdingId, account: { userId } },
      include: { asset: true },
    });
    if (!holding) throw new NotFoundException(msg('holding.notFound'));

    const prices = await this.prisma.priceHistory.findMany({
      where: { assetId: holding.assetId, currency: VALUATION_CURRENCY },
      orderBy: { date: 'asc' },
      select: { date: true, price: true },
    });

    // Dated buy/sell lots from the Trade table; `perfSince` compares the lot unit price
    // to the latest known price.
    //
    // Scoped to this line's own account and not to every account holding the security.
    // This list is the surface the reader adds to, corrects and deletes from, so showing
    // one line the other's lots would have them delete a lot off a line they were not
    // looking at.
    const latest = prices.length ? new Decimal(prices[prices.length - 1]!.price.toString()) : null;
    const trades = await readLots(this.prisma, {
      where: { accountId: holding.accountId, assetId: holding.assetId },
      order: 'walk',
      select: {
        id: true,
        date: true,
        side: true,
        quantity: true,
        unitPrice: true,
        amount: true,
        fee: true,
      },
    });

    // Value over time, sampled at month-end (rows are asc so the last row of a month
    // wins).
    //
    // On a line with lots the curve begins at the first of them and each month is valued
    // at the quantity the lots say was held then. Multiplying today's quantity by every
    // price in the table would draw a line bought last month back to the fund's inception
    // at a quantity its owner never held.
    //
    // A line with no lot keeps that shape, because nothing says when it was bought. It is
    // an assumption, and the page names it as one.
    const points: Array<[number, Decimal]> = trades.map((t) => [
      t.date.getTime(),
      signedQuantity(t),
    ]);
    const heldAt = points.length ? lotAccumulator(points) : null;
    const stated = new Decimal(holding.quantity.toString());
    const from = points[0]?.[0];
    const byMonth = new Map<string, { date: string; value: number }>();
    for (const r of prices) {
      if (from !== undefined && r.date.getTime() < from) continue;
      const iso = ymd(r.date);
      const qty = heldAt ? heldAt(r.date.getTime()) : stated;
      byMonth.set(iso.slice(0, 7), {
        date: iso,
        value: round2(qty.mul(new Decimal(r.price.toString()))),
      });
    }
    const history = [...byMonth.values()];
    const lots: PositionLot[] = trades.map((t) => {
      const unit = new Decimal(t.unitPrice.toString());
      return {
        id: t.id,
        date: ymd(t.date),
        type: lotSide(t.side),
        quantity: Number(t.quantity.toString()),
        unitPrice: round2(unit),
        amount: round2(new Decimal(t.amount.toString())),
        fee: t.fee === null ? null : round2(new Decimal(t.fee.toString())),
        perfSince: latest && !unit.isZero() ? round2(latest.minus(unit).div(unit).mul(100)) : null,
        editable: {
          quantity: t.quantity.toString(),
          unitPrice: t.unitPrice.toString(),
          fee: t.fee === null ? null : t.fee.toString(),
        },
      };
    });
    return { history, lots };
  }
}

/** A holding with the two rows the page names it by. */
type HeldLine = Prisma.HoldingGetPayload<{ include: { asset: true; account: true } }>;

/**
 * Every dated lot of the reader, per line, oldest first. Everything a purchase
 * history can answer is read off this one statement (see lot-quantity.ts): the units
 * each line holds, what they cost, what selling has realized, the day the line was
 * acquired, and the quantity at each drawn day.
 *
 * One read and not three: a groupBy on the first buy per asset and a second pass for
 * the realized gain would both be keyed on the asset rather than on the line, which
 * gives a security held on two accounts the same acquisition day on both lines and
 * matches a sale on one against purchases made on the other.
 */
function readHeldLots(prisma: PrismaService, userId: string) {
  return readLots(prisma, {
    where: { account: { userId } },
    order: 'walk',
    select: {
      accountId: true,
      assetId: true,
      date: true,
      side: true,
      quantity: true,
      amount: true,
      // What a lot that never resolved to a security is still named by, and the only
      // select in the product that asks for it: the realized total below is the one
      // figure such a lot belongs in (see `bookKey`), and a page short of a sold-out
      // round trip states a gain the reader never made.
      isin: true,
      // The brokerage stated on each order, which is what the line's fees are made of as
      // soon as it carries a lot. Printed over the lot table since the table existed, and
      // read by nothing until it became the line's answer here.
      fee: true,
    },
  });
}

/** The lots one page load walks. */
type HeldLots = Awaited<ReturnType<typeof readHeldLots>>;

/**
 * A row of the response with the exact value kept beside the rounded one it carries.
 *
 * The weights divide by the whole and a weight is not an amount: dividing rounded values
 * by a rounded total would put the drift into the percentages too.
 *
 * The gain is not kept that way and must not be. A total summed from rounded rows is
 * not the rounded total, and it is the less accurate of the two as a measurement, but
 * `summary.unrealized` is published beside the very rows it is the total of, on one
 * screen. Accuracy nobody can check loses to a total that adds up. See
 * `PositionsResponse.summary`.
 */
interface ValuedLine extends PositionRow {
  valueDec: Decimal;
}

/**
 * The value of one line at each of forty past days, oldest to newest, downsampled to
 * keep the row light.
 *
 * On a line with lots it is drawn from the first of them and valued at the quantity
 * the lots say was held that day. On a line without any there is nothing to say when
 * it was bought or in what quantity, so it keeps the whole stored history at today's
 * quantity, which is an assumption and is named as one wherever it is drawn.
 *
 * The rows are picked before being valued: `downsample` selects positions in the
 * array and the valuation is per row, so the two orders give the same numbers while
 * this one multiplies forty prices per line instead of every price it ever had.
 */
function sparklineOf(
  prices: PriceRow[],
  line: Array<[number, Decimal]> | undefined,
  qty: Decimal,
  worthless: boolean,
): string[] {
  const acq = line?.[0]?.[0];
  const since = acq !== undefined ? prices.filter((r) => r.date.getTime() >= acq) : prices;
  const window = since.length ? since : prices;
  const heldAt = line ? lotAccumulator(line) : null;
  const spark = downsample([...window].reverse(), SPARK_POINTS).map((r) => {
    const at = heldAt ? heldAt(r.date.getTime()) : qty;
    return at.mul(new Decimal(r.price.toString())).toFixed(2);
  });
  // A declared-dead line ends at zero. Its stored prices stop on the last day the
  // security still quoted, so without this the curve ends on the value it had
  // before it died, next to a row that says the line is worth nothing. The fall
  // is the history the reader kept the line for.
  if (worthless) spark.push('0.00');
  return spark;
}

/** One holding, valued: the row the page draws, with its exact value still attached. */
function valueLine(
  h: HeldLine,
  prices: PriceRow[],
  books: Map<string, LotBook>,
  series: Map<string, Array<[number, Decimal]>>,
): ValuedLine {
  // The reader's declaration comes first and the quote never overrides it: the
  // last stored price of a delisted share is the price it had on the way down,
  // and showing that is the very thing this state exists to stop. Why an absent
  // column is not a declaration is `isDeclaredWorthless`'s to say.
  const worthless = isDeclaredWorthless(h);
  const latest = worthless ? undefined : prices[0]; // latest (rows are date desc)
  const price = latest ? new Decimal(latest.price.toString()) : new Decimal(0);
  // The lots decide as soon as the line has one, and they decide both figures: the
  // quantity and what it cost. Short of that the stated pair stands. `fromLots` travels
  // to the screen so it can say which of the two the row is made of, rather than leaving
  // the reader to notice numbers changing on their own.
  const { quantity: qty, costBasis, fees, fromLots, feesFromLots } = heldPosition(h, books);
  const value = qty.mul(price);

  const costBasisUnit = costBasis && qty.gt(0) ? costBasis.div(qty) : null;
  // Whether this line brings its cost at all is `bringsItsCost`'s answer, the same
  // one the account totals and the money-in of /performance read: without a price
  // there is no gain to state, because the whole cost basis against a zero value is
  // a made-up loss that would be summed into the unrealized total, and a declared-
  // dead line is the one place that same subtraction is not made up, the value
  // really is zero, so the whole cost really was lost, and hiding it would erase the
  // only thing the line is still kept for.
  const gainBase = bringsItsCost(h, latest !== undefined) ? costBasis : null;
  const gainAbs = gainBase ? value.minus(gainBase) : null;
  const gainPct =
    gainBase && gainBase.gt(0) ? value.minus(gainBase).div(gainBase).mul(100).toNumber() : null;

  return {
    id: h.id,
    name: h.asset.name,
    ticker: h.asset.ticker,
    isin: h.asset.isin,
    kind: h.asset.kind,
    accountId: h.accountId,
    accountName: h.account.name,
    accountType: h.account.type,
    accountOpenedAt: h.account.openedAt ? ymd(h.account.openedAt) : null,
    ter: h.asset.ter != null ? Number(h.asset.ter) : null,
    quantity: qty.toFixed(),
    quantityFromLots: fromLots,
    costBasis: costBasis ? costBasis.toFixed(2) : null,
    costBasisUnit: costBasisUnit ? costBasisUnit.toFixed(2) : null,
    // The price keeps every decimal it is stored with, where the amounts around it are
    // stated to the cent: a coin quoted at 0.00000012 is a real price and rounding it
    // to two decimals reads as a line that costs nothing.
    price: latest ? price.toFixed() : null,
    value: latest || worthless ? value.toFixed(2) : null,
    priceDate: latest ? ymd(latest.date) : null,
    worthlessAt: h.worthlessAt ? ymd(h.worthlessAt) : null,
    // Silent on a declared-dead line: the currency it quotes in is not why it is
    // worth nothing, and naming it would send the reader after a conversion that
    // would change nothing.
    quoteCurrency: worthless || isValuationCurrency(h.asset.currency) ? null : h.asset.currency,
    weight: null, // filled by weighLines, once the total is known
    gainAbs: gainAbs ? gainAbs.toFixed(2) : null,
    gainPct,
    feesTotal: fees === null ? null : fees.toFixed(2),
    feesFromLots,
    spark: sparklineOf(prices, series.get(lotKey(h.accountId, h.assetId)), qty, worthless),
    editable: {
      // The stored columns and never the derived pair above, on a line whose lots
      // answer: prefilling the correction form from the derivation would write the
      // lots' own figures into the stated columns the first time somebody saved the
      // form, and what the reader typed would be gone for good.
      quantity: h.quantity.toString(),
      costBasis: h.costBasis === null ? null : h.costBasis.toString(),
      feesTotal: h.feesTotal != null ? h.feesTotal.toString() : null,
      ter: h.asset.ter != null ? h.asset.ter.toString() : null,
      entryDate: h.entryDate ? ymd(h.entryDate) : null,
    },
    valueDec: value,
  };
}

/** Each line's share of the whole, once the whole is known. Null when there is no whole. */
function weighLines(lines: ValuedLine[], totalValue: Decimal): void {
  for (const c of lines) {
    c.weight = totalValue.gt(0) ? c.valueDec.div(totalValue).mul(100).toNumber() : null;
  }
}

/**
 * The unrealized gain of the page: the sum of `gainAbs`, the figure each row of this
 * response carries, and never the exact Decimal behind it. See
 * `PositionsResponse.summary` for why the total of a set of amounts is the sum of those
 * amounts.
 */
function unrealizedOf(lines: ValuedLine[]): Decimal {
  let unrealized = new Decimal(0);
  for (const c of lines) if (c.gainAbs !== null) unrealized = unrealized.plus(c.gainAbs);
  return unrealized;
}

/**
 * Realized gains from dated sell lots, read off the very books the cost basis of each
 * line came from: one average-cost walk answers both, so the gain already taken and the
 * cost still held can never describe two different histories. Null when there is no lot
 * at all to walk: unknown, not zero.
 */
function realizedOf(lots: HeldLots, books: Map<string, LotBook>): Decimal | null {
  if (!lots.length) return null;
  return [...books.values()].reduce((sum, b) => sum.plus(b.realized), new Decimal(0));
}

/** How old the page is, line by line and kind by kind, and what it could not value. */
function pricingOf(positions: PositionRow[]): PositionsResponse['pricing'] {
  // Oldest price date across the priced lines: the summary is that old in part.
  // Also per kind, because five days on a fund and five days on a coin are not
  // the same fact, and only the reader's side is in a position to say so.
  let asOf: string | null = null;
  const asOfByKind: Record<string, string> = {};
  for (const p of positions) {
    if (!p.priceDate) continue;
    if (!asOf || p.priceDate < asOf) asOf = p.priceDate;
    const seen = asOfByKind[p.kind];
    if (!seen || p.priceDate < seen) asOfByKind[p.kind] = p.priceDate;
  }
  return {
    pricedHoldings: positions.filter((p) => p.priceDate !== null).length,
    // A declared-dead line has no price date either, and it is not a hole: the
    // total counts it for the zero it really is. Counting it among the missing
    // would put a permanent "1 line could not be valued" under a figure that is
    // exactly right.
    unpricedHoldings: positions.filter((p) => p.priceDate === null && p.worthlessAt === null)
      .length,
    worthlessHoldings: positions.filter((p) => p.worthlessAt !== null).length,
    asOf,
    asOfByKind,
    // Only the lines that are actually missing from the total. A line quoted
    // elsewhere that somehow still carries a euro row is priced, and naming its
    // currency here would blame a hole that is not there.
    foreignCurrency: [
      ...new Set(
        positions.flatMap((p) =>
          p.priceDate === null && p.quoteCurrency ? [p.quoteCurrency] : [],
        ),
      ),
    ].sort(),
  };
}

/**
 * Pick at most `n` evenly spaced items from an array, always keeping the first
 * and last. Used to keep the sparkline light when the acquisition window spans
 * years of daily prices.
 */
function downsample<T>(values: T[], n: number): T[] {
  if (values.length <= n) return values;
  const step = (values.length - 1) / (n - 1);
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(values[Math.round(i * step)]!);
  return out;
}
