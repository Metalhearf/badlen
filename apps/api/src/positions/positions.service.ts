import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';

export interface PositionRow {
  id: string; // holding id
  name: string;
  ticker: string | null;
  isin: string | null;
  kind: string; // 'etf' | 'crypto' | 'fund' | 'stock'
  accountName: string;
  accountType: string;
  quantity: number;
  costBasisUnit: number | null; // PRU = costBasis / quantity
  price: number; // latest unit price ("cours")
  value: number;
  weight: number; // percent of total positions value
  gainAbs: number | null;
  gainPct: number | null;
  spark: number[]; // last ~30 points of quantity*price, oldest -> newest
}

export interface PositionsResponse {
  summary: { unrealized: number; realized: number; total: number };
  positions: PositionRow[];
}

export interface PositionDetail {
  history: { date: string; value: number }[];
  lots: { date: string; type: 'buy' | 'sell'; quantity: number; unitPrice: number; perfSince: number | null }[];
}

const SPARK_POINTS = 30;

/** Per-security positions: holdings valued at the latest EUR price, with per-line gain. */
@Injectable()
export class PositionsService {
  constructor(private readonly prisma: PrismaService) {}

  async computeForUser(userId: string): Promise<PositionsResponse> {
    // Positions = holdings only (ETF/crypto/fund/stock). Pure cash/manual accounts have no holdings.
    const holdings = await this.prisma.holding.findMany({
      where: { account: { userId } },
      include: { asset: true, account: true },
    });

    // EUR price rows, newest first. Reused for both the latest price and the sparkline.
    const priceRows = await this.prisma.priceHistory.findMany({
      where: { asset: { userId }, currency: 'EUR' },
      orderBy: { date: 'desc' },
      select: { assetId: true, price: true, date: true },
    });
    const byAsset = new Map<string, Decimal[]>();
    for (const r of priceRows) {
      const arr = byAsset.get(r.assetId) ?? [];
      arr.push(new Decimal(r.price.toString()));
      byAsset.set(r.assetId, arr);
    }

    // First pass: value each holding.
    interface Computed extends PositionRow {
      valueDec: Decimal;
    }
    const computed: Computed[] = [];
    let totalValue = new Decimal(0);

    for (const h of holdings) {
      const prices = byAsset.get(h.assetId) ?? [];
      const price = prices[0] ?? new Decimal(0); // latest (rows are date desc)
      const qty = new Decimal(h.quantity.toString());
      const value = qty.mul(price);
      totalValue = totalValue.plus(value);

      const costBasis = h.costBasis !== null ? new Decimal(h.costBasis.toString()) : null;
      const costBasisUnit = costBasis && qty.gt(0) ? costBasis.div(qty) : null;
      const gainAbs = costBasis ? value.minus(costBasis) : null;
      const gainPct =
        costBasis && costBasis.gt(0) ? value.minus(costBasis).div(costBasis).mul(100).toNumber() : null;

      // Sparkline: last ~30 unit prices (oldest -> newest) times current quantity.
      const spark = prices
        .slice(0, SPARK_POINTS)
        .reverse()
        .map((p) => round2(qty.mul(p)));

      computed.push({
        id: h.id,
        name: h.asset.name,
        ticker: h.asset.ticker,
        isin: h.asset.isin,
        kind: h.asset.kind,
        accountName: h.account.name,
        accountType: h.account.type,
        quantity: qty.toNumber(),
        costBasisUnit: costBasisUnit ? round2(costBasisUnit) : null,
        price: round2(price),
        value: round2(value),
        weight: 0, // filled below once the total is known
        gainAbs: gainAbs ? round2(gainAbs) : null,
        gainPct,
        spark,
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

    // Realized gains from dated sell lots, computed with average cost.
    const realized = await this.computeRealized(userId);
    return {
      summary: {
        unrealized: round2(unrealized),
        realized: round2(realized),
        total: round2(unrealized.plus(realized)),
      },
      positions,
    };
  }

  /**
   * Realized profit/loss from dated trades, using average cost per asset.
   * For each asset, trades are walked in date order while keeping a running
   * quantity and total cost. A buy adds to both. A sell books
   * sellProceeds - avgCost * soldQty (avgCost = totalCost / quantity before the
   * sell) then reduces quantity and cost proportionally. Sells with no prior
   * position (quantity <= 0) contribute nothing and are skipped.
   */
  private async computeRealized(userId: string): Promise<Decimal> {
    const trades = await this.prisma.trade.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { assetId: true, side: true, quantity: true, amount: true, date: true },
    });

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
    if (!holding) throw new NotFoundException('Position introuvable');

    const prices = await this.prisma.priceHistory.findMany({
      where: { assetId: holding.assetId, currency: 'EUR' },
      orderBy: { date: 'asc' },
      select: { date: true, price: true },
    });

    // Value over time = current quantity * historical unit price, sampled at month-end
    // (rows are asc so the last row of a month wins).
    const qty = new Decimal(holding.quantity.toString());
    const byMonth = new Map<string, { date: string; value: number }>();
    for (const r of prices) {
      const iso = r.date.toISOString().slice(0, 10);
      const monthKey = iso.slice(0, 7);
      byMonth.set(monthKey, { date: iso, value: round2(qty.mul(new Decimal(r.price.toString()))) });
    }
    const history = [...byMonth.values()];

    // Dated buy/sell lots from the Trade table (the reconstructed "fil d'achats").
    // perfSince compares the lot unit price to the latest known price.
    const latest = prices.length ? new Decimal(prices[prices.length - 1]!.price.toString()) : null;
    const trades = holding.assetId
      ? await this.prisma.trade.findMany({
          where: { asset: { id: holding.assetId }, account: { userId } },
          orderBy: { date: 'asc' },
          select: { date: true, side: true, quantity: true, unitPrice: true },
        })
      : [];
    const lots = trades.map((t) => {
      const unit = new Decimal(t.unitPrice.toString());
      return {
        date: t.date.toISOString().slice(0, 10),
        type: t.side === 'sell' ? ('sell' as const) : ('buy' as const),
        quantity: Number(t.quantity.toString()),
        unitPrice: round2(unit),
        perfSince:
          latest && !unit.isZero() ? round2(latest.minus(unit).div(unit).mul(100)) : null,
      };
    });
    return { history, lots };
  }
}

/** Round a Decimal to 2 places and return a plain number for JSON. */
function round2(d: Decimal): number {
  return Number(d.toFixed(2));
}
