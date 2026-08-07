import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { pctChange, subtractAmounts, sumAmounts } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { VALUATION_CURRENCY } from '../common/valuation-currency';

/**
 * What happened inside a perimeter, month by month.
 *
 * The product records two different things and calls neither of them a movement, which is
 * why this service exists rather than a filter on an existing list:
 *
 *  - a `Transaction` is a cash flow on an account: a salary, a rent, a transfer, a fee. It
 *    carries a signed euro amount and a category, and `/transactions` is where it is read.
 *  - a `Trade` is a dated order on a security: so many units at such a price on such a day.
 *    It carries no sign, because a purchase is not a loss; its direction is `side`.
 *
 * Both are movements of the reader's money and neither is a subset of the other. So the
 * answer here is the union of the two over the accounts asked for, and which of the two a
 * perimeter actually holds is left to the data rather than decided by a rule: a current
 * account brings back cash flows, a PEA brings back orders, and a category holding both
 * brings back both, interleaved in one calendar.
 *
 * Grouped here and not in the browser, for one reason: a month's own figures are sums of
 * amounts, and an amount summed in JavaScript is a cent waiting to be lost. The months
 * come back with their totals already computed in Decimal, and the caller only names them.
 */
@Injectable()
export class MovementsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The newest `limit` movements of these accounts, newest month first.
   *
   * `limit` is a ceiling on movements and not on months: the last month of the answer may
   * be a partial one, and `total` is what lets the caller say so instead of drawing a
   * month that looks complete and is not.
   */
  async list(
    userId: string,
    { accountIds, limit }: { accountIds: string[]; limit: number },
  ): Promise<MovementsAnswer> {
    // An empty perimeter is a real question with an empty answer: a category whose accounts
    // were all archived away, or a reader who owns none. Asked of the database it would be
    // `IN ()`, so it is answered here.
    if (accountIds.length === 0) return { months: [], total: 0 };

    // Both reads are scoped to the caller as well as to the accounts named, so an id
    // borrowed from another reader's URL matches nothing rather than coming back. The
    // account row is the owner of a transaction; a trade carries `userId` itself.
    const where = {
      cash: { accountId: { in: accountIds }, account: { userId } },
      lots: { accountId: { in: accountIds }, userId },
    };

    const [cash, lots, cashTotal, lotTotal] = await Promise.all([
      this.prisma.transaction.findMany({
        where: where.cash,
        // The same three keys the operations list orders on, and for the same reason: a
        // day ties on every operation it carries and a `createMany` ties on `createdAt`,
        // so without `id` the newest N would not be a stable N.
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        select: {
          id: true,
          date: true,
          amount: true,
          currency: true,
          label: true,
          type: true,
          fee: true,
          tax: true,
          note: true,
          categoryId: true,
          category: { select: { name: true } },
          account: { select: { id: true, name: true } },
        },
      }),
      this.prisma.trade.findMany({
        where: where.lots,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        select: {
          id: true,
          date: true,
          side: true,
          quantity: true,
          unitPrice: true,
          amount: true,
          fee: true,
          assetId: true,
          securityName: true,
          asset: { select: { name: true } },
          account: { select: { id: true, name: true } },
        },
      }),
      this.prisma.transaction.count({ where: where.cash }),
      this.prisma.trade.count({ where: where.lots }),
    ]);

    // Where an order is corrected, and the reason this service reads holdings at all: a lot
    // is edited on the line that holds it, and the line is a `Holding` the lot never names.
    // One statement over the accounts in scope, not one per lot.
    const lines = lots.length
      ? await this.prisma.holding.findMany({
          where: { accountId: { in: accountIds }, account: { userId } },
          select: { id: true, accountId: true, assetId: true },
        })
      : [];
    const lineOf = new Map(lines.map((h) => [`${h.accountId} ${h.assetId}`, h.id]));

    const latest = await this.latestPrices(lots);

    const rows = [
      ...cash.map((t) => this.cashRow(t)),
      ...lots.map((l) => this.lotRow(l, lineOf, latest)),
    ]
      // Newest first over both kinds at once. The two reads each brought back their own
      // newest `limit`, so the newest `limit` of the union is the head of the merge.
      .sort((x, y) => (x.date === y.date ? 0 : x.date < y.date ? 1 : -1))
      .slice(0, limit);

    return { months: groupByMonth(rows), total: cashTotal + lotTotal };
  }

  /**
   * The last known euro price of every security these orders touch.
   *
   * Two statements rather than one read of the series: the group tells which day is the
   * last one per security, the second read fetches those rows only. The positions screen
   * reads whole series because it draws them; this one wants one figure per line, and a
   * month of movements must not cost a portfolio's price history.
   *
   * `VALUATION_CURRENCY` and never a currency written here: a line quoted in dollars has
   * euro rows for nobody, and it comes back with no price at all rather than with a figure
   * this build has no rate to convert.
   */
  private async latestPrices(
    lots: Array<{ assetId: string | null }>,
  ): Promise<Map<string, Decimal>> {
    const assetIds = [...new Set(lots.flatMap((l) => (l.assetId ? [l.assetId] : [])))];
    if (assetIds.length === 0) return new Map();

    const last = await this.prisma.priceHistory.groupBy({
      by: ['assetId'],
      where: { assetId: { in: assetIds }, currency: VALUATION_CURRENCY },
      _max: { date: true },
    });
    const days = last.flatMap((g) => (g._max.date ? [g._max.date] : []));
    if (days.length === 0) return new Map();

    const rows = await this.prisma.priceHistory.findMany({
      where: { assetId: { in: assetIds }, currency: VALUATION_CURRENCY, date: { in: days } },
      select: { assetId: true, date: true, price: true },
    });
    // A day that is the newest for one security is an ordinary day for another, so the
    // rows are matched back on the pair rather than on the security alone.
    const byPair = new Map(
      rows.map((r) => [`${r.assetId} ${r.date.toISOString()}`, new Decimal(r.price.toString())]),
    );
    const out = new Map<string, Decimal>();
    for (const g of last) {
      const price = g._max.date && byPair.get(`${g.assetId} ${g._max.date.toISOString()}`);
      if (price) out.set(g.assetId, price);
    }
    return out;
  }

  /** A cash flow, in the shape the operations list already hands the browser. */
  private cashRow(t: PersistedCash): MovementRow {
    return {
      kind: 'transaction',
      id: t.id,
      date: t.date.toISOString().slice(0, 10),
      label: t.label,
      amount: t.amount.toString(),
      accountId: t.account.id,
      accountName: t.account.name,
      // Everything the edit form of an operation prefills from, so the row a reader clicks
      // is the row the form opens on and nothing has to be fetched again to open it.
      currency: t.currency,
      type: t.type,
      fee: t.fee?.toString() ?? null,
      tax: t.tax?.toString() ?? null,
      note: t.note,
      categoryId: t.categoryId,
      categoryName: t.category?.name ?? null,
    };
  }

  /**
   * A dated order, and what it has done since.
   *
   * `perfSince` is the one figure on this list that answers the word "performance", and it
   * is only ever set on a purchase: the units bought that day at that price against the
   * last price known for the security. That is the same comparison the lot table of a line
   * already shows, from the same two numbers, so the two cannot disagree.
   *
   * A sale gets none, deliberately. What a sale earned is a realized gain, and a realized
   * gain is the average cost of the units sold subtracted from the proceeds: this product
   * books it in exactly one place, `lotBooks`, per line and never per lot. Deriving a
   * second per-lot figure here would put two answers about one sale on two screens, which
   * is the drift that walk was written to end. So the column is silent on a sale rather
   * than filled with the only cheap figure available, the sale price against today's price
   * -- which answers what waiting would have been worth, not what the sale did.
   */
  private lotRow(
    l: PersistedLot,
    lineOf: Map<string, string>,
    latest: Map<string, Decimal>,
  ): MovementRow {
    const sell = l.side === 'sell';
    const unit = new Decimal(l.unitPrice.toString());
    const last = l.assetId ? latest.get(l.assetId) : undefined;
    return {
      kind: 'lot',
      id: l.id,
      date: l.date.toISOString().slice(0, 10),
      // The asset first, so this list names a line the way every other screen names it.
      // A restored file can carry a lot that resolved to no security at all; such a lot
      // has no name and the caller says so rather than printing an empty cell.
      label: l.asset?.name ?? l.securityName ?? null,
      // Gross, unsigned, as the column stores it. A purchase is money moved into a
      // position and not money gone, so signing it negative would file it beside the
      // month's spending and make any sum of the two a nonsense.
      amount: l.amount.toString(),
      accountId: l.account.id,
      accountName: l.account.name,
      side: sell ? 'sell' : 'buy',
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      fee: l.fee?.toString() ?? null,
      /** Where this order is corrected: the line it belongs to, or null when it is on none. */
      holdingId: (l.assetId && lineOf.get(`${l.account.id} ${l.assetId}`)) || null,
      // `pctChange` and not a subtraction written here: it is the one place this codebase
      // turns two amounts into a percentage, and it already answers zero-base.
      perfSince: sell || !last || unit.isZero() ? null : round2(pctChange(unit, last)),
    };
  }
}

/** One month of movements, newest first inside it, with what the month did. */
export interface MovementMonth {
  /** `2026-05`. The month is named by the caller, in the reader's own language. */
  month: string;
  movements: MovementRow[];
  /**
   * What the month's cash flows add up to, signed, or null when the month holds none.
   * Only cash: adding a purchase into a net of salaries and bills would answer nothing.
   */
  cashNet: string | null;
  /** What the month's orders put into positions, purchases less sales; null when none. */
  invested: string | null;
}

/** A cash flow of the perimeter, or a dated order on one of its securities. */
export type MovementRow = CashMovementRow | LotMovementRow;

interface MovementCommon {
  id: string;
  /** ISO day. */
  date: string;
  /** A decimal string, never a number: these amounts do not pass through a float. */
  amount: string;
  accountId: string;
  accountName: string;
}

/** A cash flow, carrying every field its edit form reads. */
export interface CashMovementRow extends MovementCommon {
  kind: 'transaction';
  label: string;
  currency: string;
  type: string | null;
  fee: string | null;
  tax: string | null;
  note: string | null;
  categoryId: string | null;
  categoryName: string | null;
}

/** A dated order on a security, carrying the line it is corrected on. */
export interface LotMovementRow extends MovementCommon {
  kind: 'lot';
  /** Null on an order that resolved to no security, which a restored file can carry. */
  label: string | null;
  side: 'buy' | 'sell';
  quantity: string;
  unitPrice: string;
  fee: string | null;
  holdingId: string | null;
  /** Percent since this purchase, two decimals. Null on a sale; see `lotRow`. */
  perfSince: number | null;
}

/** The months, and how many movements the perimeter holds in all. */
export interface MovementsAnswer {
  months: MovementMonth[];
  /**
   * Every movement of the perimeter, whether it came back or not. This is what tells the
   * caller its oldest month may be a partial one: a list of months that stops mid-history
   * with nothing saying so reads as a reader's whole past.
   */
  total: number;
}

/** What `cashRow` reads. Structural, so a test hands over strings and dates and nothing else. */
interface PersistedCash {
  id: string;
  date: Date;
  amount: { toString(): string };
  currency: string;
  label: string;
  type: string | null;
  fee: { toString(): string } | null;
  tax: { toString(): string } | null;
  note: string | null;
  categoryId: string | null;
  category: { name: string } | null;
  account: { id: string; name: string };
}

/** What `lotRow` reads, on the same terms. */
interface PersistedLot {
  id: string;
  date: Date;
  side: string;
  quantity: { toString(): string };
  unitPrice: { toString(): string };
  amount: { toString(): string };
  fee: { toString(): string } | null;
  assetId: string | null;
  securityName: string | null;
  asset: { name: string } | null;
  account: { id: string; name: string };
}

/**
 * The rows cut into calendar months, in the order they arrived.
 *
 * The rows are already newest first, so the months come out newest first and each month
 * keeps that order inside it: nothing is re-sorted here, which is what keeps the answer's
 * order the single decision made by the two `orderBy` above.
 */
export function groupByMonth(rows: MovementRow[]): MovementMonth[] {
  const months: MovementMonth[] = [];
  const at = new Map<string, MovementMonth>();
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    let bucket = at.get(month);
    if (!bucket) {
      bucket = { month, movements: [], cashNet: null, invested: null };
      at.set(month, bucket);
      months.push(bucket);
    }
    bucket.movements.push(row);
  }
  for (const bucket of months) {
    const cash = bucket.movements.flatMap((m) => (m.kind === 'transaction' ? [m.amount] : []));
    // A sale takes money back out of the positions a purchase put it into, so it counts
    // against the month's investment rather than beside it.
    const lots = bucket.movements.flatMap((m) =>
      m.kind === 'lot' ? [m.side === 'sell' ? subtractAmounts('0', m.amount) : m.amount] : [],
    );
    bucket.cashNet = cash.length ? sumAmounts(cash) : null;
    bucket.invested = lots.length ? sumAmounts(lots) : null;
  }
  return months;
}

/** A percentage to two places, which is the precision this list prints one at. */
function round2(pct: number): number {
  return Number(new Decimal(pct).toFixed(2));
}
