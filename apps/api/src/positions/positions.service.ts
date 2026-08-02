import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import {
  EtfCompositionService,
  type EtfComposition,
} from '../integrations/etf-composition.service';
import { msg } from '../common/errors';
import { VALUATION_CURRENCY, isValuationCurrency } from '../common/valuation-currency';
import { heldQuantity, lotAccumulator, lotKey, lotSeries, lotTotals } from '../common/lot-quantity';

// Composition is refreshed at most once a week (funds turn over slowly).
const COMPOSITION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface CompositionResponse extends EtfComposition {
  fetchedAt: string;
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
   * How many units are held, which is the signed sum of the line's dated lots as soon as
   * it has one and the stated quantity while it has none. `quantityFromLots` says which,
   * and the screen says it in words: a figure that stopped being the one somebody typed
   * has to announce itself rather than be noticed changing.
   */
  quantity: number;
  quantityFromLots: boolean;
  costBasisUnit: number | null; // PRU = costBasis / quantity
  // Latest unit price ("cours") and the line's value, both null when no price is
  // known for the security. Null, not zero: a zero here would read as a line
  // that is worth nothing, which is a different fact from a line we cannot value.
  price: number | null;
  value: number | null;
  priceDate: string | null; // day the price is from (YYYY-MM-DD), so its age shows
  /**
   * The day the reader declared this line worth nothing (YYYY-MM-DD), null when
   * nothing was declared. On such a line `price` stays null, because there is no
   * quote and inventing a zero one would read as a market price of zero, while
   * `value` is a real 0: the amount is known, it is simply nothing. That is the
   * one case where a null price and a non-null value go together, and it is what
   * separates "worth nothing" from "we do not know".
   */
  worthlessAt: string | null;
  /**
   * The currency this line is quoted in, when it is not the one every total is
   * expressed in; null otherwise. It is the reason `price` is blank on such a line:
   * the quote exists and is stored, and nothing here converts it. Without this the
   * row is indistinguishable from one whose source was simply down.
   */
  quoteCurrency: string | null;
  weight: number; // percent of total positions value
  gainAbs: number | null;
  gainPct: number | null;
  /**
   * The cumulative fees the reader typed on this line, in euros; null when they typed
   * nothing. Brokerage cost only: the fund's ongoing charges are the `ter` field above,
   * a percentage of the Asset, and the two are filled in through two distinct fields of
   * the repair form ("Frais payés" and "Frais courants (TER, %)"). This is not "TER +
   * fees", as this said: nothing adds a TER into it, here or at the write, and the fees
   * page proves it by reading `feesTotal` and `ter` off this same row as disjoint
   * quantities, one summed into the fees already paid, the other multiplied by `value`
   * into a forward annual cost. Informational, in that no other figure of the row is
   * computed from it.
   */
  feesTotal: number | null;
  spark: number[]; // quantity*price since acquisition, downsampled, oldest -> newest
  /**
   * What the correction form prefills with: the stored values, as the strings they are
   * in their Decimal columns. The numbers above are rounded for display (`costBasisUnit`
   * is a division, `quantity` a float), so editing from them would round the line every
   * time somebody opened the form and saved it back unchanged.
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
 * One dated order on a security: the Trade table, which is also what the lot list
 * of a position's detail shows and what the realized gain is walked from.
 *
 * Deliberately not the Transaction table. A transaction is a signed amount of cash
 * on an account — a deposit, a withdrawal, a dividend, a fee — and it belongs to
 * the Transactions page. The two are different quantities: `amount` here is the
 * gross cost or the gross proceeds of an order, always positive, with the
 * direction carried by `side`. Put in one list they would be added up by eye, and
 * the sum would mean nothing.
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
  quantity: number;
  unitPrice: number;
  /** Gross cost (buy) or gross proceeds (sell), in the account's currency. */
  amount: number;
}

export interface PositionsResponse {
  /**
   * `realized` and `total` are null when the reader has no dated lot at all: nothing
   * in the product writes one, so a zero here would claim "you sold nothing at a
   * gain" to everybody who typed their lines by hand. With lots on file a zero is a
   * real zero (bought and never sold).
   */
  summary: { unrealized: number; realized: number | null; total: number | null };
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
 * One dated lot of a line, as the screen that edits it needs it.
 *
 * `id` is what the correction and the deletion address, and it is why the values below
 * come in two forms: the numbers are rounded for display, the strings are the stored
 * Decimals, and a form prefilled from the rounded ones would round the lot every time
 * somebody opened it and saved it back unchanged.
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
    const asset = holding.asset;
    if (!['etf', 'fund', 'stock'].includes(asset.kind) || !asset.ticker) return null;

    const fresh =
      asset.composition &&
      asset.compositionFetchedAt &&
      Date.now() - asset.compositionFetchedAt.getTime() < COMPOSITION_TTL_MS;
    if (fresh) {
      const c = asset.composition as unknown as EtfComposition;
      return { ...c, fetchedAt: asset.compositionFetchedAt!.toISOString() };
    }

    const data = await this.composition.fetch(asset.ticker);
    if (!data) {
      // Fall back to any stale cache rather than showing nothing.
      if (asset.composition && asset.compositionFetchedAt) {
        const c = asset.composition as unknown as EtfComposition;
        return { ...c, fetchedAt: asset.compositionFetchedAt.toISOString() };
      }
      return null;
    }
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

    // EUR price rows, newest first. Reused for both the latest price and the sparkline.
    // This page is the one place that genuinely needs the whole series: a sparkline
    // since acquisition cannot be drawn from the latest price alone.
    const priceRows = await this.prisma.priceHistory.findMany({
      where: { asset: { userId }, currency: VALUATION_CURRENCY },
      orderBy: { date: 'desc' },
      select: { assetId: true, price: true, date: true },
    });
    // Grouped as they came, without turning each row into a Decimal: of the years of
    // daily prices read here, one row per line is valued and forty are drawn, so the
    // conversion happens where a number is actually needed and not 59 224 times.
    const byAsset = new Map<string, PriceRow[]>();
    for (const r of priceRows) {
      const arr = byAsset.get(r.assetId) ?? [];
      arr.push(r);
      byAsset.set(r.assetId, arr);
    }

    // Every dated lot of the reader, per line, oldest first. Three things are read off
    // it: the quantity each line is really held in (the lots decide, see lot-quantity.ts),
    // the day the line was acquired, so its sparkline starts at the purchase and not at
    // the first price ever stored, and the quantity at each of the drawn days, so the
    // curve ramps up with the purchases instead of holding today's quantity over a past
    // where the reader owned a fraction of it.
    //
    // One read where there used to be a groupBy on the first buy alone: the group was
    // keyed on the asset, so a security held on two accounts gave both lines the same
    // acquisition day, and it could not answer the quantity at a date at all.
    const lots = await this.prisma.trade.findMany({
      where: { account: { userId } },
      orderBy: { date: 'asc' },
      select: { accountId: true, assetId: true, date: true, side: true, quantity: true },
    });
    const series = lotSeries(lots);
    const totals = lotTotals(series);

    // First pass: value each holding.
    interface Computed extends PositionRow {
      valueDec: Decimal;
    }
    const computed: Computed[] = [];
    let totalValue = new Decimal(0);

    for (const h of holdings) {
      // The reader's declaration comes first and the quote never overrides it: the
      // last stored price of a delisted share is the price it had on the way down,
      // and showing that is the very thing this state exists to stop.
      // `?? null` for the same reason as in the valuation: an absent column means
      // nothing was ever declared, which is not the same as a declaration.
      const worthless = (h.worthlessAt ?? null) !== null;
      const prices = byAsset.get(h.assetId) ?? [];
      const latest = worthless ? undefined : prices[0]; // latest (rows are date desc)
      const price = latest ? new Decimal(latest.price.toString()) : new Decimal(0);
      // The lots decide as soon as the line has one; short of that the stated quantity
      // stands. `fromLots` travels to the screen so it can say which of the two the
      // figure is, rather than leaving the reader to notice a number changing on its own.
      const { quantity: qty, fromLots } = heldQuantity(h, totals);
      const value = qty.mul(price);
      totalValue = totalValue.plus(value);

      const costBasis = h.costBasis !== null ? new Decimal(h.costBasis.toString()) : null;
      const costBasisUnit = costBasis && qty.gt(0) ? costBasis.div(qty) : null;
      // Without a price there is no gain to state. Computing it against a zero
      // value would report the whole cost basis as a loss, which is a made-up
      // number, and it would be summed into the unrealized total. A declared-dead
      // line is the one place where that same subtraction is not made up: the value
      // really is zero, so the whole cost really was lost, and hiding it would erase
      // the only thing the line is still kept for.
      const gainBase = latest || worthless ? costBasis : null;
      const gainAbs = gainBase ? value.minus(gainBase) : null;
      const gainPct =
        gainBase && gainBase.gt(0) ? value.minus(gainBase).div(gainBase).mul(100).toNumber() : null;

      // Sparkline: the value of the line at each of forty past days, oldest -> newest,
      // downsampled to keep the row light.
      //
      // On a line with lots it is drawn from the first of them and valued at the quantity
      // the lots say was held that day, so the curve rises with the purchases. On a line
      // without any there is nothing to say when it was bought or in what quantity, so it
      // keeps the whole stored history at today's quantity, which is an assumption and is
      // named as one wherever it is drawn.
      //
      // The rows are picked before being valued, not after. `downsample` selects
      // positions in the array and the valuation is per row, so the two orders give
      // the very same forty numbers; doing it this way multiplies forty prices per
      // line instead of every price the line ever had.
      const line = series.get(lotKey(h.accountId, h.assetId));
      const acq = line?.[0]?.[0];
      const since = acq !== undefined ? prices.filter((r) => r.date.getTime() >= acq) : prices;
      const window = since.length ? since : prices;
      const heldAt = line ? lotAccumulator(line) : null;
      const spark = downsample([...window].reverse(), SPARK_POINTS).map((r) => {
        const at = heldAt ? heldAt(r.date.getTime()) : qty;
        return round2(at.mul(new Decimal(r.price.toString())));
      });
      // A declared-dead line ends at zero. Its stored prices stop on the last day the
      // security still quoted, so without this the curve ends on the value it had
      // before it died, next to a row that says the line is worth nothing. The fall
      // is the history the reader kept the line for.
      if (worthless) spark.push(0);

      computed.push({
        id: h.id,
        name: h.asset.name,
        ticker: h.asset.ticker,
        isin: h.asset.isin,
        kind: h.asset.kind,
        accountId: h.accountId,
        accountName: h.account.name,
        accountType: h.account.type,
        accountOpenedAt: h.account.openedAt ? h.account.openedAt.toISOString().slice(0, 10) : null,
        ter: h.asset.ter != null ? Number(h.asset.ter) : null,
        quantity: qty.toNumber(),
        quantityFromLots: fromLots,
        costBasisUnit: costBasisUnit ? round2(costBasisUnit) : null,
        price: latest ? round2(price) : null,
        value: latest || worthless ? round2(value) : null,
        priceDate: latest ? latest.date.toISOString().slice(0, 10) : null,
        worthlessAt: h.worthlessAt ? h.worthlessAt.toISOString().slice(0, 10) : null,
        // Silent on a declared-dead line: the currency it used to quote in is not
        // why it is worth nothing today, and naming it would send the reader after
        // a conversion that would change nothing.
        quoteCurrency: worthless || isValuationCurrency(h.asset.currency) ? null : h.asset.currency,
        weight: 0, // filled below once the total is known
        gainAbs: gainAbs ? round2(gainAbs) : null,
        gainPct,
        feesTotal: h.feesTotal != null ? round2(new Decimal(h.feesTotal.toString())) : null,
        spark,
        editable: {
          // The stored column and never `qty`, which is the lots' answer on a line that
          // has them: prefilling the correction form from the derived figure would write
          // the lots' sum into the stated column the first time somebody saved the form,
          // and the quantity the reader typed would be gone for good.
          quantity: h.quantity.toString(),
          costBasis: costBasis ? costBasis.toString() : null,
          feesTotal: h.feesTotal != null ? h.feesTotal.toString() : null,
          ter: h.asset.ter != null ? h.asset.ter.toString() : null,
          entryDate: h.entryDate ? h.entryDate.toISOString().slice(0, 10) : null,
        },
        valueDec: value,
      });
    }

    // Second pass: weights + summary.
    let unrealized = new Decimal(0);
    for (const c of computed) {
      c.weight = totalValue.gt(0) ? round2(c.valueDec.div(totalValue).mul(100)) : 0;
      if (c.gainAbs !== null) unrealized = unrealized.plus(c.gainAbs);
    }

    const positions = computed
      .sort((a, b) => b.valueDec.comparedTo(a.valueDec))
      .map(({ valueDec: _valueDec, ...rest }) => rest);

    // Realized gains from dated sell lots, computed with average cost. Null when
    // there is no lot to walk: unknown, not zero.
    const realized = await this.computeRealized(userId);
    const movements = await this.recentMovements(userId);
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
      summary: {
        unrealized: round2(unrealized),
        realized: realized === null ? null : round2(realized),
        total: realized === null ? null : round2(unrealized.plus(realized)),
      },
      positions,
      movements,
      pricing: {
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
      },
    };
  }

  /**
   * The last MOVEMENTS_SHOWN dated orders, newest first.
   *
   * Its own statement rather than a slice of the walk computeRealized already does:
   * that one reads every lot the reader has, and hanging two joins on it to spell
   * out ten rows would make the expensive read more expensive. This one is bounded
   * by `take` and lands on the userId index, so it costs the same on a portfolio of
   * three lots and on one of three thousand.
   *
   * `createdAt` breaks the tie so a day carrying several orders comes back in one
   * order and not in whichever one the planner felt like.
   */
  private async recentMovements(userId: string): Promise<Movement[]> {
    const trades = await this.prisma.trade.findMany({
      where: { userId },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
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
      date: t.date.toISOString().slice(0, 10),
      side: t.side === 'sell' ? ('sell' as const) : ('buy' as const),
      // The asset first: a lot that resolved to one is named the way the table
      // above names it, so the two lists say the same word about the same line.
      name: t.asset?.name ?? t.securityName ?? null,
      accountName: t.account.name,
      quantity: Number(t.quantity.toString()),
      unitPrice: round2(new Decimal(t.unitPrice.toString())),
      amount: round2(new Decimal(t.amount.toString())),
    }));
  }

  /**
   * Realized profit/loss from dated trades, using average cost per asset.
   * For each asset, trades are walked in date order while keeping a running
   * quantity and total cost. A buy adds to both. A sell books
   * sellProceeds - avgCost * soldQty (avgCost = totalCost / quantity before the
   * sell) then reduces quantity and cost proportionally. Sells with no prior
   * position (quantity <= 0) contribute nothing and are skipped.
   *
   * Answers null when there is no lot on file at all. Nothing in the product writes
   * one today (they arrive with a restored backup or the demo seed), so a reader who
   * typed their holdings by hand would otherwise be told their realized gain is
   * exactly zero, which is a statement about sells that were never recorded.
   */
  private async computeRealized(userId: string): Promise<Decimal | null> {
    const trades = await this.prisma.trade.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { assetId: true, side: true, quantity: true, amount: true, date: true },
    });
    if (trades.length === 0) return null;

    // Running average-cost state per asset (assetId null -> unresolved security, skipped).
    interface Book {
      qty: Decimal;
      cost: Decimal;
    }
    const books = new Map<string, Book>();
    let realized = new Decimal(0);

    for (const t of trades) {
      if (!t.assetId) continue; // no asset to attach the lot to
      const qty = new Decimal(t.quantity.toString());
      const amount = new Decimal(t.amount.toString()); // gross proceeds (sell) / cost (buy)
      const book = books.get(t.assetId) ?? { qty: new Decimal(0), cost: new Decimal(0) };

      if (t.side === 'sell') {
        // No prior position to sell against -> nothing realized.
        if (book.qty.lte(0)) {
          books.set(t.assetId, book);
          continue;
        }
        // Cap the sold quantity at what is held (defensive against noisy data).
        const soldQty = Decimal.min(qty, book.qty);
        if (soldQty.lte(0)) {
          books.set(t.assetId, book);
          continue;
        }
        const avgCost = book.cost.div(book.qty); // safe: book.qty > 0 here
        // Prorate the proceeds if the sold quantity was capped below the trade quantity.
        const proceeds = soldQty.equals(qty) ? amount : amount.div(qty).mul(soldQty);
        realized = realized.plus(proceeds.minus(avgCost.mul(soldQty)));
        // Reduce quantity and cost proportionally.
        book.cost = book.cost.minus(avgCost.mul(soldQty));
        book.qty = book.qty.minus(soldQty);
        if (book.qty.lte(0)) {
          book.qty = new Decimal(0);
          book.cost = new Decimal(0);
        }
      } else {
        // Buy: add quantity and the lot cost.
        book.qty = book.qty.plus(qty);
        book.cost = book.cost.plus(amount);
      }
      books.set(t.assetId, book);
    }

    return realized;
  }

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

    // Dated buy/sell lots from the Trade table (the "fil d'achats").
    // perfSince compares the lot unit price to the latest known price.
    //
    // Scoped to this line's own account, not to every account holding the security. The
    // same ETF on a PEA and on a securities account is two lines, each with its own
    // lots, and this list is the surface the reader adds to, corrects and deletes from:
    // showing one line the other's lots would have them delete a lot off a line they
    // were not looking at.
    const latest = prices.length ? new Decimal(prices[prices.length - 1]!.price.toString()) : null;
    const trades = await this.prisma.trade.findMany({
      where: { accountId: holding.accountId, assetId: holding.assetId },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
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
    // at the quantity the lots say was held then, which is what makes it start at the
    // purchase instead of at the first price ever stored for the security. It used to
    // multiply today's quantity by every price in the table, so a line bought last month
    // was drawn back to the fund's inception at a quantity its owner never held: a rise
    // of several hundred percent on a portfolio that did not exist.
    //
    // A line with no lot keeps that shape, because nothing says when it was bought. It is
    // an assumption, and the page names it as one.
    const points: Array<[number, Decimal]> = trades.map((t) => [
      t.date.getTime(),
      new Decimal(t.quantity.toString()).mul(t.side === 'sell' ? -1 : 1),
    ]);
    const heldAt = points.length ? lotAccumulator(points) : null;
    const stated = new Decimal(holding.quantity.toString());
    const from = points[0]?.[0];
    const byMonth = new Map<string, { date: string; value: number }>();
    for (const r of prices) {
      if (from !== undefined && r.date.getTime() < from) continue;
      const iso = r.date.toISOString().slice(0, 10);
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
        date: t.date.toISOString().slice(0, 10),
        type: t.side === 'sell' ? ('sell' as const) : ('buy' as const),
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

/** Round a Decimal to 2 places and return a plain number for JSON. */
function round2(d: Decimal): number {
  return Number(d.toFixed(2));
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
