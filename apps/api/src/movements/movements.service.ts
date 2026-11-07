import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  BALANCE_CHANGE_KINDS,
  pctChange,
  round2,
  subtractAmounts,
  sumAmounts,
  type BalanceChangeKind,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { VALUATION_CURRENCY } from '../common/valuation-currency';
import { lotSign, readLots } from '../common/lot-quantity';
import { ymd } from '../common/date-utc';

/**
 * What happened inside a perimeter, month by month: the union of cash flows
 * (`Transaction`), dated orders (`Trade`) and the steps between typed balances
 * (`ManualBalance`). Grouped here so each month's totals are summed in Decimal.
 */
@Injectable()
export class MovementsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The newest `limit` movements, newest month first; `total` tells a partial last month. */
  async list(
    userId: string,
    { accountIds, limit }: { accountIds: string[]; limit: number },
  ): Promise<MovementsAnswer> {
    // Answered here: the database would be asked `IN ()`.
    if (accountIds.length === 0) return { months: [], total: 0 };

    // Scoped to the caller too, so an id borrowed from another reader matches nothing.
    const where = {
      cash: { accountId: { in: accountIds }, account: { userId } },
      lots: { accountId: { in: accountIds }, userId },
      balances: { accountId: { in: accountIds }, account: { userId } },
    };

    const [cash, lots, balances, cashTotal, lotTotal] = await Promise.all([
      this.prisma.transaction.findMany({
        where: where.cash,
        // `id` breaks ties on the day and on a `createMany`'s `createdAt`, for a stable top N.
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
      readLots(this.prisma, {
        where: where.lots,
        order: 'newest',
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
      // Whole: a step needs the balance before it, so a cut read would undercount `total`.
      this.prisma.manualBalance.findMany({
        where: where.balances,
        // Oldest first, per account: a step is read forward from the balance before it.
        orderBy: [{ accountId: 'asc' }, { date: 'asc' }],
        select: {
          id: true,
          date: true,
          balance: true,
          changeKind: true,
          account: { select: { id: true, name: true } },
        },
      }),
      this.prisma.transaction.count({ where: where.cash }),
      this.prisma.trade.count({ where: where.lots }),
    ]);

    // The holding a lot is edited on, which the lot never names; one statement for all.
    const lines = lots.length
      ? await this.prisma.holding.findMany({
          where: { accountId: { in: accountIds }, account: { userId } },
          select: { id: true, accountId: true, assetId: true },
        })
      : [];
    const lineOf = new Map(lines.map((h) => [`${h.accountId} ${h.assetId}`, h.id]));

    const latest = await this.latestPrices(lots);
    const steps = balanceSteps(balances);

    const rows = [
      ...cash.map((t) => this.cashRow(t)),
      ...lots.map((l) => this.lotRow(l, lineOf, latest)),
      ...steps.slice(0, limit),
    ]
      // Each source brought its newest `limit`, so the merge's head is the union's.
      .sort((x, y) => (x.date === y.date ? 0 : x.date < y.date ? 1 : -1))
      .slice(0, limit);

    return { months: groupByMonth(rows), total: cashTotal + lotTotal + steps.length };
  }

  /**
   * The last `VALUATION_CURRENCY` price of each security these orders touch, in two
   * statements rather than a read of whole series. A line with no euro price gets none.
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
    // Matched on the pair: one security's last day is an ordinary day for another.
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
      date: ymd(t.date),
      label: t.label,
      amount: t.amount.toString(),
      accountId: t.account.id,
      accountName: t.account.name,
      // What the edit form prefills from, so opening it fetches nothing.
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
   * A dated order. `perfSince` is set on purchases only, as in a line's lot table; a sale's
   * realized gain is booked once, per line, by `lotBooks`.
   */
  private lotRow(
    l: PersistedLot,
    lineOf: Map<string, string>,
    latest: Map<string, Decimal>,
  ): MovementRow {
    const sell = lotSign(l.side) === -1;
    const unit = new Decimal(l.unitPrice.toString());
    const last = l.assetId ? latest.get(l.assetId) : undefined;
    return {
      kind: 'lot',
      id: l.id,
      date: ymd(l.date),
      // A restored lot may resolve to no security; the caller then says so.
      label: l.asset?.name ?? l.securityName ?? null,
      // Unsigned: a purchase is money placed, not spent.
      amount: l.amount.toString(),
      accountId: l.account.id,
      accountName: l.account.name,
      side: sell ? 'sell' : 'buy',
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      fee: l.fee?.toString() ?? null,
      /** Where this order is corrected: the line it belongs to, or null when it is on none. */
      holdingId: (l.assetId && lineOf.get(`${l.account.id} ${l.assetId}`)) || null,
      perfSince: sell || !last || unit.isZero() ? null : round2(pctChange(unit, last)),
    };
  }
}

/** One month of movements, newest first inside it, with what the month did. */
interface MovementMonth {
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
  /** The part of `invested` on lines deleted since; null when none. */
  onDeletedLines: string | null;
  /** Steps a reader called earnings only; an unqualified step is in no total anywhere. */
  earned: string | null;
}

/** A cash flow, a dated order on a security, or a step between two typed balances. */
export type MovementRow = CashMovementRow | LotMovementRow | BalanceMovementRow;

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
interface CashMovementRow extends MovementCommon {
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
interface LotMovementRow extends MovementCommon {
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

/**
 * One account's balance between two typed days. `id` is the closing balance, whose column
 * holds the qualification: the step is a subtraction, not a stored row.
 */
interface BalanceMovementRow extends MovementCommon {
  kind: 'balance';
  /** The day the step opens on: the previous balance's day. */
  fromDate: string;
  /** The two figures the difference is a difference of, so the row can show its work. */
  from: string;
  to: string;
  /** What the reader said this step was, or null while nobody has said. */
  changeKind: BalanceChangeKind | null;
}

/** The months, and how many movements the perimeter holds in all. */
export interface MovementsAnswer {
  months: MovementMonth[];
  /** Every movement of the perimeter, so a cut history is said to be one. */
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

/** What `balanceSteps` reads, on the same terms as the two above. */
interface PersistedBalance {
  id: string;
  date: Date;
  balance: { toString(): string };
  changeKind: string | null;
  account: { id: string; name: string };
}

/**
 * Typed balances as steps, newest first, walked within each account and never across. An
 * account's first balance opens no step, and a zero step is dropped.
 */
function balanceSteps(rows: PersistedBalance[]): BalanceMovementRow[] {
  const steps: BalanceMovementRow[] = [];
  for (const [i, row] of rows.entries()) {
    const previous = rows[i - 1];
    if (!previous || previous.account.id !== row.account.id) continue;
    const from = previous.balance.toString();
    const to = row.balance.toString();
    const amount = subtractAmounts(to, from);
    if (new Decimal(amount).isZero()) continue;
    steps.push({
      kind: 'balance',
      // The closing balance's id, which is the row a qualification is written on.
      id: row.id,
      date: ymd(row.date),
      fromDate: ymd(previous.date),
      from,
      to,
      amount,
      accountId: row.account.id,
      accountName: row.account.name,
      // A value this build does not know is nobody's statement.
      changeKind: isChangeKind(row.changeKind) ? row.changeKind : null,
    });
  }
  return steps.sort((x, y) => (x.date === y.date ? 0 : x.date < y.date ? 1 : -1));
}

/** Whether a stored string is one of the two things a reader can have said. */
function isChangeKind(value: string | null): value is BalanceChangeKind {
  return value !== null && (BALANCE_CHANGE_KINDS as readonly string[]).includes(value);
}

/** Rows cut into calendar months, keeping their newest-first order. */
function groupByMonth(rows: MovementRow[]): MovementMonth[] {
  const months: MovementMonth[] = [];
  const at = new Map<string, MovementMonth>();
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    let bucket = at.get(month);
    if (!bucket) {
      bucket = {
        month,
        movements: [],
        cashNet: null,
        invested: null,
        onDeletedLines: null,
        earned: null,
      };
      at.set(month, bucket);
      months.push(bucket);
    }
    bucket.movements.push(row);
  }
  for (const bucket of months) {
    const cash = bucket.movements.flatMap((m) => (m.kind === 'transaction' ? [m.amount] : []));
    // A sale counts against the month's investment.
    const signed = (m: LotMovementRow) =>
      lotSign(m.side) === -1 ? subtractAmounts('0', m.amount) : m.amount;
    const lots = bucket.movements.flatMap((m) => (m.kind === 'lot' ? [signed(m)] : []));
    const orphaned = bucket.movements.flatMap((m) =>
      m.kind === 'lot' && m.holdingId === null ? [signed(m)] : [],
    );
    const earned = bucket.movements.flatMap((m) =>
      m.kind === 'balance' && m.changeKind === 'earnings' ? [m.amount] : [],
    );
    bucket.cashNet = cash.length ? sumAmounts(cash) : null;
    bucket.invested = lots.length ? sumAmounts(lots) : null;
    bucket.onDeletedLines = orphaned.length ? sumAmounts(orphaned) : null;
    bucket.earned = earned.length ? sumAmounts(earned) : null;
  }
  return months;
}
