import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import { param, type BigNumber } from '@prisma/orm-postgres/runtime';
import { Decimal } from 'decimal.js';
import { round2 } from '@badlen/shared';
import { toDecimal } from '../prisma/columns';
import type { Models } from '../prisma/contract';
import { DB, type Db } from '../prisma/db';
import {
  EtfCompositionService,
  type EtfComposition,
} from '../integrations/etf-composition.service';
import { msg } from '../common/errors';
import { VALUATION_CURRENCY, isValuationCurrency } from '../common/valuation-currency';
import { bringsItsCost, isDeclaredWorthless } from '../accounts/counted-cost';
import {
  LOT_NEWEST,
  LOT_WALK,
  heldPosition,
  lotAccumulator,
  lotBooks,
  lotKey,
  lotSeries,
  lotSide,
  signedQuantity,
  type LotBook,
} from '../common/lot-quantity';
import { ymd } from '../common/date-utc';
import { readConnectorMeta, toJson } from '../common/json';

// Composition is refreshed at most once a week (funds turn over slowly).
const COMPOSITION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// A symbol the source had nothing for, or failed on, is not asked again for an hour: a
// plain stock never has a composition, and every GET would otherwise ask once more.
const COMPOSITION_MISS_TTL_MS = 60 * 60 * 1000;
const COMPOSITION_MISSES_MAX = 10_000;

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
  contract: string | null; // a chain token's `<chain>:<contract>`
  kind: string; // 'etf' | 'crypto' | 'fund' | 'stock'
  accountId: string;
  accountName: string;
  accountType: string;
  accountOpenedAt: string | null;
  ter: number | null; // fund ongoing charges, annual %, user-entered
  /**
   * Units held and what one cost, both from the line's dated lots as soon as it carries
   * one, both typed while it carries none: a quantity from one beside a cost from the other
   * describes neither. `quantityFromLots` says which.
   */
  quantity: string;
  quantityFromLots: boolean;
  /** The total is sent, not rebuilt from the rounded unit cost, for the correction form. */
  costBasis: string | null;
  costBasisUnit: string | null; // PRU = costBasis / quantity
  // Null when no price is known, never zero: worth nothing is a different fact.
  price: string | null;
  value: string | null;
  priceDate: string | null; // day the price is from (YYYY-MM-DD), so its age shows
  /**
   * The day the reader declared this line worth nothing. `price` stays null (no quote)
   * while `value` is a real 0: the one row where those two go together.
   */
  worthlessAt: string | null;
  /**
   * The quote currency when it is not the valuation's, else null: why `price` is blank,
   * which otherwise looks like a source that was down.
   */
  quoteCurrency: string | null;
  /**
   * This line's share of the whole, in percent, unrounded: its reader rounds once
   * (`splitAllocation`'s rule). Null when the lines together are worth nothing, a book
   * with no denominator rather than a negligible part.
   */
  weight: number | null;
  gainAbs: string | null;
  gainPct: number | null;
  /**
   * The cumulative brokerage this line has paid, in euros, or null (`heldFees`): the lots'
   * fees once every one states a fee, the typed amount when none does. Its own flag,
   * `feesFromLots`, since a lot always carries a quantity but only sometimes a fee.
   *
   * Brokerage only: the fund's ongoing charges are `ter`, and nothing adds the two.
   */
  feesTotal: string | null;
  /** True when a lot of this line states a fee, so the typed amount is not the answer. */
  feesFromLots: boolean;
  spark: string[]; // quantity*price since acquisition, downsampled, oldest -> newest
  /**
   * What the correction form prefills with: the stored columns. Prefilling from the
   * lots' figures would write them into the stated columns on the first save.
   */
  editable: {
    /** The stated quantity, always: what comes back the day the last lot is deleted. */
    quantity: string;
    costBasis: string | null;
    feesTotal: string | null;
    ter: string | null;
    /** Where this line's rebuilt history begins, as the reader stated it, or null. */
    entryDate: string | null;
  };
}

/**
 * One dated order on a security: the Trade table, not Transaction. `amount` is the gross
 * cost or proceeds, always positive, with the direction in `side`; mixed with signed cash
 * the sum would mean nothing.
 */
export interface Movement {
  date: string;
  side: 'buy' | 'sell';
  /** The asset's name, or the name an unresolved lot carried; null when neither. */
  name: string | null;
  accountName: string;
  quantity: string;
  unitPrice: string;
  /** Gross cost (buy) or gross proceeds (sell), in the account's currency. */
  amount: string;
}

export interface PositionsResponse {
  /**
   * `realized` and `total` are null when the reader has no dated lot at all: a zero would
   * claim "you sold nothing at a gain" to everybody who typed lines by hand. `realized`
   * covers every round trip, sold-out and unmatched lines included (`bookKey`).
   *
   * `unrealized` is the sum of the per-line gains as stated, to the cent, not the exact
   * sum rounded, so the card and the table's Total row agree.
   */
  summary: { unrealized: string; realized: string | null; total: string | null };
  positions: PositionRow[];
  /**
   * The most recent dated orders, newest first, capped at MOVEMENTS_SHOWN. Empty for most
   * readers: nothing in the product writes a Trade outside the demo seed and a restore.
   */
  movements: Movement[];
  /** What the totals rest on: priced and unpriced lines, oldest price date, currencies. */
  pricing: {
    pricedHoldings: number;
    unpricedHoldings: number;
    /** Lines the reader declared worth nothing: valued, at zero, on purpose. */
    worthlessHoldings: number;
    asOf: string | null;
    /** The oldest date per asset kind, so a coin and a fund keep their own cadence. */
    asOfByKind: Record<string, string>;
    foreignCurrency: string[];
  };
}

/**
 * One dated lot of a line, as the screen that edits it needs it. `editable` keeps the
 * exact values, or saving the form unchanged would round the lot.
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
  /** The lot made from the figures typed on the line, not an order the reader placed. */
  opening: boolean;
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

/** A stored price row; converted to Decimal only where it is used. */
interface PriceRow {
  price: BigNumber;
  date: Date;
}

/** Per-security positions: holdings valued at the latest EUR price, with per-line gain. */
@Injectable()
export class PositionsService {
  /** Yahoo symbol -> time before which a miss is not asked again. */
  private readonly compositionMisses = new Map<string, number>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly composition: EtfCompositionService,
  ) {}

  /** Sector weightings + top holdings for a holding's ETF/fund, cached weekly on the Asset. */
  async getComposition(userId: string, holdingId: string): Promise<CompositionResponse | null> {
    const holding = await this.db.orm.public.Holding.where({ id: holdingId })
      .where((h) => h.account.some({ userId }))
      .include('asset')
      .first();
    if (!holding) throw new NotFoundException(msg('holding.notFound'));
    return this.compositionForAsset(holding.asset);
  }

  /**
   * The same answer for a security whose ownership the caller already established (the
   * Analyse tab). The cache and its fallback live here only, so one refresh schedule.
   */
  async compositionForAsset(asset: CompositionAsset): Promise<CompositionResponse | null> {
    if (!['etf', 'fund', 'stock'].includes(asset.kind) || !asset.ticker) return null;

    const cachedAt = asset.composition ? asset.compositionFetchedAt : null;
    // The fallback every time the refresh below does not happen.
    const stored = cachedAt
      ? { ...(asset.composition as unknown as EtfComposition), fetchedAt: cachedAt.toISOString() }
      : null;
    if (cachedAt && Date.now() - cachedAt.getTime() < COMPOSITION_TTL_MS) return stored;
    if (Date.now() < (this.compositionMisses.get(asset.ticker) ?? 0)) return stored;

    // A write and an outbound call during a GET: the demo account makes neither, since
    // the online demo has no network and its seeded composition is the one it shows.
    const owner = await this.db.orm.public.User.where({ id: asset.userId })
      .select('isDemo')
      .first();
    if (owner?.isDemo) return stored;

    const data = await this.composition.fetch(asset.ticker);
    if (!data) {
      // shortcut: forgets every miss at once past the cap, which only costs calls again.
      if (this.compositionMisses.size >= COMPOSITION_MISSES_MAX) this.compositionMisses.clear();
      this.compositionMisses.set(asset.ticker, Date.now() + COMPOSITION_MISS_TTL_MS);
      return stored;
    }

    const now = new Date();
    await this.db.orm.public.Asset.where({ id: asset.id }).updateAll({
      composition: toJson(data),
      compositionFetchedAt: now,
    });
    return { ...data, fetchedAt: now.toISOString() };
  }

  async computeForUser(userId: string): Promise<PositionsResponse> {
    const holdings = await this.db.orm.public.Holding.where((h) => h.account.some({ userId }))
      .include('asset')
      .include('account')
      .all();
    const lots = await readHeldLots(this.db, userId);
    const series = lotSeries(lots);
    const books = lotBooks(lots);
    const byLine = await this.pricesByLine(userId, holdings, series);

    const computed = holdings.map((h) => valueLine(h, byLine.get(h.id) ?? [], books, series));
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
        // `unrealized` already is whole cents; `realized` is rounded once, here.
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
   * Per holding, newest first, the euro rows `sparklineOf` keeps out of years of daily
   * prices: its window and its forty picks, done here so the rest never leaves the
   * database. The newest row is always among them, and it is the line's price.
   */
  private async pricesByLine(
    userId: string,
    holdings: { id: string; accountId: string; assetId: string }[],
    series: Map<string, Array<[number, Decimal]>>,
  ): Promise<Map<string, PriceRow[]>> {
    const byLine = new Map<string, PriceRow[]>();
    if (holdings.length === 0) return byLine;
    const since = holdings.map((h) => {
      const acq = series.get(lotKey(h.accountId, h.assetId))?.[0]?.[0];
      return acq === undefined ? null : new Date(acq).toISOString();
    });
    // Same window as sparklineOf: from the first lot, or every row when none is that recent.
    // Then `downsample`'s pick, inverted in integers: past SPARK_POINTS rows, row i has one
    // candidate pick k = round(i·(P−1)/(n−1)), and is kept when round(k·(n−1)/(P−1)) = i.
    const rows = await this.db.query(
      this.db.raw.sql`
      SELECT l.id AS "holdingId", w.date, w.price
      FROM unnest(
        ${param(
          holdings.map((h) => h.id),
          { codecId: 'pg/text@1' },
        )}::text[],
        ${param(
          holdings.map((h) => h.assetId),
          { codecId: 'pg/text@1' },
        )}::text[],
        ${param(since, { codecId: 'pg/text@1' })}::timestamp(3)[]
      ) AS l(id, "assetId", since)
      JOIN "Asset" a ON a.id = l."assetId" AND a."userId" = ${userId}
      CROSS JOIN LATERAL (
        SELECT max(date) AS last FROM "PriceHistory"
        WHERE "assetId" = a.id AND currency = ${VALUATION_CURRENCY}
      ) m
      CROSS JOIN LATERAL (
        SELECT date, price, row_number() OVER (ORDER BY date) - 1 AS i, count(*) OVER () AS n
        FROM "PriceHistory"
        WHERE "assetId" = a.id AND currency = ${VALUATION_CURRENCY}
          AND date >= CASE WHEN l.since <= m.last THEN l.since ELSE '-infinity' END
      ) w
      WHERE w.n <= ${SPARK_POINTS}::int
        OR w.i = (2 * ((2 * w.i * (${SPARK_POINTS}::int - 1) + w.n - 1) / (2 * (w.n - 1))) * (w.n - 1)
          + ${SPARK_POINTS}::int - 1) / (2 * (${SPARK_POINTS}::int - 1))
      ORDER BY w.date DESC`
        .returnsRow({
          holdingId: 'pg/text@1',
          date: 'pg/timestamp-date@1',
          price: 'pg/numeric-bignumber@1',
        })
        .build(),
    );
    for (const { holdingId, ...r } of rows) {
      const arr = byLine.get(holdingId) ?? [];
      arr.push(r);
      byLine.set(holdingId, arr);
    }
    return byLine;
  }

  /**
   * The last MOVEMENTS_SHOWN dated orders, newest first. Its own bounded statement rather
   * than a slice of the full walk, which would need two more joins.
   */
  private async recentMovements(userId: string): Promise<Movement[]> {
    const trades = await this.db.orm.public.Trade.where({ userId })
      .orderBy(LOT_NEWEST)
      .limit(MOVEMENTS_SHOWN)
      .select('date', 'side', 'quantity', 'unitPrice', 'amount', 'securityName')
      .include('asset', (a) => a.select('name'))
      .include('account', (a) => a.select('name'))
      .all();
    return trades.map((t) => ({
      date: ymd(t.date),
      side: lotSide(t.side),
      // Named like the table above names the line.
      name: t.asset?.name ?? t.securityName ?? null,
      // A refined include is typed nullable whatever the relation; `accountId` is required.
      accountName: t.account!.name,
      quantity: toDecimal(t.quantity).toFixed(),
      unitPrice: toDecimal(t.unitPrice).toFixed(),
      amount: toDecimal(t.amount).toFixed(2),
    }));
  }

  /* The realized gain is `lotBooks` in common/lot-quantity.ts, keyed on the line: a read
   * keyed on `assetId` would match a sale on a PEA against purchases on a CTO.
   */

  async getPosition(userId: string, holdingId: string): Promise<PositionDetail> {
    const holding = await this.db.orm.public.Holding.where({ id: holdingId })
      .where((h) => h.account.some({ userId }))
      .first();
    if (!holding) throw new NotFoundException(msg('holding.notFound'));

    const prices = await this.db.orm.public.PriceHistory.where({
      assetId: holding.assetId,
      currency: VALUATION_CURRENCY,
    })
      .orderBy((p) => p.date.asc())
      .select('date', 'price')
      .all();

    // This line's own account only: the reader deletes from this list, and must not
    // delete a lot off a line they are not looking at.
    // The declaration comes first, as on the row: a delisted share's last quote is not its value.
    const deadOn = holding.worthlessAt ?? null;
    const latest = deadOn
      ? new Decimal(0)
      : prices.length
        ? toDecimal(prices[prices.length - 1]!.price)
        : null;
    const trades = await this.db.orm.public.Trade.where({
      accountId: holding.accountId,
      assetId: holding.assetId,
    })
      .orderBy(LOT_WALK)
      .select('id', 'date', 'side', 'quantity', 'unitPrice', 'amount', 'fee', 'source')
      .all();

    // Month-end samples (rows asc, so a month's last row wins). With lots, from the first
    // one at the quantity held then; without, today's quantity over all prices, an
    // assumption the page names.
    const points: Array<[number, Decimal]> = trades.map((t) => [
      t.date.getTime(),
      signedQuantity(t),
    ]);
    const heldAt = points.length ? lotAccumulator(points) : null;
    const stated = toDecimal(holding.quantity);
    const from = points[0]?.[0];
    const byMonth = new Map<string, { date: string; value: number }>();
    for (const r of prices) {
      if (deadOn && r.date >= deadOn) break;
      if (from !== undefined && r.date.getTime() < from) continue;
      const iso = ymd(r.date);
      const qty = heldAt ? heldAt(r.date.getTime()) : stated;
      byMonth.set(iso.slice(0, 7), {
        date: iso,
        value: round2(qty.mul(toDecimal(r.price))),
      });
    }
    if (deadOn) byMonth.set(ymd(deadOn).slice(0, 7), { date: ymd(deadOn), value: 0 });
    const history = [...byMonth.values()];
    const lots: PositionLot[] = trades.map((t) => {
      const unit = toDecimal(t.unitPrice);
      return {
        id: t.id,
        date: ymd(t.date),
        type: lotSide(t.side),
        quantity: Number(t.quantity.toString()),
        unitPrice: round2(unit),
        amount: round2(toDecimal(t.amount)),
        fee: t.fee === null ? null : round2(toDecimal(t.fee)),
        opening: t.source === 'opening',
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
type HeldLine = Scalars<Models.public_Holding> & {
  asset: Scalars<Models.public_Asset>;
  account: Scalars<Models.public_Account>;
};

/**
 * Every dated lot of the reader, per line, oldest first, in one read keyed on the line
 * (see lot-quantity.ts): keyed on the asset, a security held on two accounts would share
 * one acquisition day and match sales across them.
 */
function readHeldLots(db: Db, userId: string) {
  return db.orm.public.Trade.where((t) => t.account.some({ userId }))
    .orderBy(LOT_WALK)
    .select(
      'accountId',
      'assetId',
      'date',
      'side',
      'quantity',
      'amount',
      // The name an unresolved lot still carries, for the realized total (`bookKey`).
      'isin',
      'fee',
    )
    .all();
}

/** The lots one page load walks. */
type HeldLots = Awaited<ReturnType<typeof readHeldLots>>;

/**
 * A row with its exact value beside the rounded one: weights divide by the whole and are
 * not amounts. The gain is deliberately not kept exact (`PositionsResponse.summary`).
 */
interface ValuedLine extends PositionRow {
  valueDec: Decimal;
}

/**
 * The value of one line at forty past days, oldest to newest. With lots, from the first
 * at the quantity held each day; without, today's quantity, an assumption named wherever
 * it is drawn. Rows are picked before being valued, so forty prices are multiplied.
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
    return at.mul(toDecimal(r.price)).toFixed(2);
  });
  // A declared-dead line ends at zero: its prices stop on the last day it quoted.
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
  // The declaration comes first: a delisted share's last price is the one on the way down.
  const worthless = isDeclaredWorthless(h);
  const latest = worthless ? undefined : prices[0]; // latest (rows are date desc)
  const price = latest ? toDecimal(latest.price) : new Decimal(0);
  // The lots decide quantity and cost together as soon as there is one; `fromLots` tells
  // the screen.
  const {
    quantity: qty,
    costBasis,
    fees,
    fromLots,
    feesFromLots,
  } = heldPosition(h, books, readConnectorMeta(h.account) !== null);
  const value = qty.mul(price);

  const costBasisUnit = costBasis && qty.gt(0) ? costBasis.div(qty) : null;
  // `bringsItsCost`: no gain without a price, except on a declared-dead line, whose loss
  // is real.
  const gainBase = bringsItsCost(h, latest !== undefined) ? costBasis : null;
  const gainAbs = gainBase ? value.minus(gainBase) : null;
  const gainPct =
    gainBase && gainBase.gt(0) ? value.minus(gainBase).div(gainBase).mul(100).toNumber() : null;

  return {
    id: h.id,
    name: h.asset.name,
    ticker: h.asset.ticker,
    isin: h.asset.isin,
    contract: h.asset.contract,
    kind: h.asset.kind,
    accountId: h.accountId,
    accountName: h.account.name,
    accountType: h.account.type,
    accountOpenedAt: h.account.openedAt ? ymd(h.account.openedAt) : null,
    ter: h.asset.ter != null ? h.asset.ter.toNumber() : null,
    quantity: qty.toFixed(),
    quantityFromLots: fromLots,
    costBasis: costBasis ? costBasis.toFixed(2) : null,
    costBasisUnit: costBasisUnit ? costBasisUnit.toFixed(2) : null,
    // Every stored decimal: a coin at 0.00000012 rounded to cents would cost nothing.
    price: latest ? price.toFixed() : null,
    value: latest || worthless ? value.toFixed(2) : null,
    priceDate: latest ? ymd(latest.date) : null,
    worthlessAt: h.worthlessAt ? ymd(h.worthlessAt) : null,
    // Silent on a declared-dead line: the currency is not why it is worth nothing.
    quoteCurrency: worthless || isValuationCurrency(h.asset.currency) ? null : h.asset.currency,
    weight: null, // filled by weighLines, once the total is known
    gainAbs: gainAbs ? gainAbs.toFixed(2) : null,
    gainPct,
    feesTotal: fees === null ? null : fees.toFixed(2),
    feesFromLots,
    spark: sparklineOf(prices, series.get(lotKey(h.accountId, h.assetId)), qty, worthless),
    editable: {
      // The stored columns, never the derived pair (see `editable` above).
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

/** The sum of each row's stated `gainAbs`, never the exact Decimal (`PositionsResponse.summary`). */
function unrealizedOf(lines: ValuedLine[]): Decimal {
  let unrealized = new Decimal(0);
  for (const c of lines) if (c.gainAbs !== null) unrealized = unrealized.plus(c.gainAbs);
  return unrealized;
}

/**
 * Realized gains, read off the same books each line's cost basis came from. Null when
 * there is no lot at all: unknown, not zero.
 */
function realizedOf(lots: HeldLots, books: Map<string, LotBook>): Decimal | null {
  if (!lots.length) return null;
  return [...books.values()].reduce((sum, b) => sum.plus(b.realized), new Decimal(0));
}

/** How old the page is, line by line and kind by kind, and what it could not value. */
function pricingOf(positions: PositionRow[]): PositionsResponse['pricing'] {
  // Oldest price date, overall and per kind: five days on a fund and on a coin differ.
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
    // A declared-dead line has no price date and is no hole: it counts for its real zero.
    unpricedHoldings: positions.filter((p) => p.priceDate === null && p.worthlessAt === null)
      .length,
    worthlessHoldings: positions.filter((p) => p.worthlessAt !== null).length,
    asOf,
    asOfByKind,
    // Only lines actually missing from the total.
    foreignCurrency: [
      ...new Set(
        positions.flatMap((p) =>
          p.priceDate === null && p.quoteCurrency ? [p.quoteCurrency] : [],
        ),
      ),
    ].sort(),
  };
}

/** At most `n` evenly spaced items, first and last kept. */
function downsample<T>(values: T[], n: number): T[] {
  if (values.length <= n) return values;
  const step = (values.length - 1) / (n - 1);
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(values[Math.round(i * step)]!);
  return out;
}
