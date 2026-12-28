import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { BigNumber } from '@prisma/orm-postgres/runtime';
import { Decimal } from 'decimal.js';
import { toBig, toDecimal } from '../prisma/columns';
import { DB, type Db, type Queryable } from '../prisma/db';
import { msg } from '../common/errors';
import { refuseArchived } from '../common/writable-account';
import { startOfUtcDay } from '../common/date-utc';
import type { Repair } from '../accounts/accounts.service';
import type { CreateLotDto, PatchLotDto } from './dto';
import { LOT_WALK, signedQuantity } from '../common/lot-quantity';

/** The day a lot is on, anchored where every other date in this application is. */
function lotDay(iso: string): Date {
  return startOfUtcDay(new Date(`${iso}T00:00:00.000Z`));
}

/** The gross cost of a buy or the gross proceeds of a sell, always positive. */
function grossAmount(quantity: string, unitPrice: string): string {
  return new Decimal(quantity).mul(new Decimal(unitPrice)).toFixed(2);
}

/**
 * The dated lots of one held line: adding one, correcting one, deleting one.
 *
 * Without them a lot can only arrive with the demonstration seed or with a restored
 * backup, which leaves a reader who typed their lines by hand no realized gain, no curve
 * starting at their purchase and a performance page made of dashes.
 *
 * Every write reports the day the stored history has to be recomputed from, the way the
 * four repair routes of AccountsService do, and for a reason of its own on top of
 * theirs: a lot is the thing the reconstruction reads to know what was held when, so
 * the first lot on a line and the last one off it change every point that line was ever
 * drawn on, not only the points after the lot's own date.
 */
@Injectable()
export class LotsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async create(
    userId: string,
    holdingId: string,
    dto: CreateLotDto,
  ): Promise<Repair<{ id: string }>> {
    const holding = await this.ownedHolding(userId, holdingId);
    const quantity = new Decimal(dto.quantity);
    // A lot of nothing records nothing and would sit in the table forever. The same
    // refusal as a held line of zero units, for the same reason.
    if (quantity.isZero()) throw new BadRequestException(msg('lot.quantityZero'));
    const { lines } = await this.db.orm.public.Holding.where({
      accountId: holding.accountId,
      assetId: holding.assetId,
    }).aggregate((a) => ({ lines: a.count() }));
    if (lines > 1) throw new ConflictException(msg('lot.twoLines'));
    const day = lotDay(dto.date);
    const lot = await this.db.transaction(async (tx) => {
      // Two orders on a line still typed would each find no lot and each write an opening one.
      const key = `badlen:line:${holding.accountId}:${holding.assetId}`;
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`.affectedCount().build(),
      );
      const opening = await this.openingLot(tx, holding, day, dto.unitPrice);
      const now = new Date();
      await this.refuseOversell(tx, holding, null, [
        ...(opening ? [{ ...opening, createdAt: now, side: 'buy' }] : []),
        { date: day, createdAt: new Date(now.getTime() + 1), side: dto.side, quantity },
      ]);
      // Written first, so it is also the first of the two when a day ties.
      if (opening) {
        await tx.orm.public.Trade.create({
          userId,
          accountId: holding.accountId,
          assetId: holding.assetId,
          isin: holding.asset.isin,
          securityName: holding.asset.name,
          date: opening.date,
          side: 'buy',
          quantity: toBig(opening.quantity),
          unitPrice: toBig(opening.unitPrice),
          amount: toBig(opening.amount),
          currency: holding.account.currency,
          source: 'opening',
        });
      }
      return tx.orm.public.Trade.select('id').create({
        userId,
        accountId: holding.accountId,
        assetId: holding.assetId,
        isin: holding.asset.isin,
        securityName: holding.asset.name,
        date: day,
        side: dto.side,
        quantity: toBig(dto.quantity),
        unitPrice: toBig(dto.unitPrice),
        amount: toBig(grossAmount(dto.quantity, dto.unitPrice)),
        fee: toBig(dto.fee ?? null),
        currency: holding.account.currency,
        source: 'manual',
      });
    });
    return { result: lot, from: this.rewriteFrom(holding, day) };
  }

  /**
   * The typed position as a lot, when the first dated order is about to replace it.
   *
   * A line with lots is answered by them alone, so an order added to a line typed as 10
   * units would leave 5, not 15. The typed quantity and cost become a purchase on the day
   * the line began (or on the order's day, if that is earlier), and the order adds to it.
   * Without a typed cost the unit price of the order stands in, which is the one figure
   * the reader just gave rather than a zero that would read as a free gift.
   */
  private async openingLot(
    q: Queryable,
    holding: {
      accountId: string;
      assetId: string;
      quantity: BigNumber;
      costBasis: BigNumber | null;
      entryDate: Date | null;
      createdAt: Date;
    },
    orderDay: Date,
    orderUnitPrice: string,
  ) {
    const typed = toDecimal(holding.quantity);
    if (!typed.gt(0)) return null;
    const { lots } = await q.orm.public.Trade.where({
      accountId: holding.accountId,
      assetId: holding.assetId,
    }).aggregate((a) => ({ lots: a.count() }));
    if (lots > 0) return null;
    const began = startOfUtcDay(holding.entryDate ?? holding.createdAt);
    const cost = holding.costBasis === null ? null : toDecimal(holding.costBasis);
    return {
      date: began < orderDay ? began : orderDay,
      quantity: typed.toFixed(8),
      unitPrice: (cost ? cost.div(typed) : new Decimal(orderUnitPrice)).toFixed(8),
      amount: (cost ?? typed.mul(new Decimal(orderUnitPrice))).toFixed(2),
    };
  }

  async update(
    userId: string,
    holdingId: string,
    lotId: string,
    dto: PatchLotDto,
  ): Promise<Repair<{ id: string }>> {
    const holding = await this.ownedHolding(userId, holdingId);
    const lot = await this.ownedLot(holding, lotId);
    // The four fields that make up the quantity and the amount are resolved together:
    // the gross amount is a product of two of them, so correcting either one alone
    // still has to rewrite it, and a body that names neither must not touch it.
    //
    // That last clause is the reason `rewritesAmount` exists rather than the amount being
    // recomputed unconditionally. On a lot whose stored amount really is the product of
    // its two columns, re-deriving it changes nothing and the distinction is invisible. A
    // restored lot need not be such a lot: a real portfolio carries thirty-one crypto buys
    // whose exchange booked an amount 8.70 above the product of the quantity and the unit
    // price it also recorded, up to 2.16 on one order, and the cost basis of a line is
    // walked from `amount`. Recomputing it while correcting the day of one of them would
    // move that line's cost basis, and therefore its unrealized gain, on a form the reader
    // opened to fix a date.
    const rewritesAmount = dto.quantity !== undefined || dto.unitPrice !== undefined;
    const quantity = dto.quantity ?? lot.quantity.toFixed();
    const unitPrice = dto.unitPrice ?? lot.unitPrice.toFixed();
    const side = dto.side ?? lot.side;
    const qty = new Decimal(quantity);
    if (qty.isZero()) throw new BadRequestException(msg('lot.quantityZero'));
    const day = dto.date === undefined ? lot.date : lotDay(dto.date);
    await this.refuseOversell(this.db, holding, lot.id, [
      { ...lot, date: day, side, quantity: qty },
    ]);

    const updated = await this.db.orm.public.Trade.where({ id: lot.id })
      .select('id')
      .updateFirst({
        date: day,
        side,
        quantity: toBig(quantity),
        unitPrice: toBig(unitPrice),
        ...(rewritesAmount ? { amount: toBig(grossAmount(quantity, unitPrice)) } : {}),
        // Sent in both states: an emptied box is how the reader says no fee was paid,
        // and an omitted key would leave the old figure in place.
        ...(dto.fee === undefined ? {} : { fee: toBig(dto.fee) }),
      });
    // Gone since `ownedLot` read it: a lot deleted meanwhile.
    if (!updated) throw new NotFoundException(msg('lot.notFound'));
    // A lot moved from one day to another made both stale, so the walk starts at the
    // earlier of the two.
    const earlier = lot.date < day ? lot.date : day;
    return { result: updated, from: this.rewriteFrom(holding, earlier) };
  }

  async remove(userId: string, holdingId: string, lotId: string): Promise<Repair<{ ok: true }>> {
    const holding = await this.ownedHolding(userId, holdingId);
    const lot = await this.ownedLot(holding, lotId);
    // Deleting a buy can leave the line's sells selling more than it ever bought, which
    // is the same impossible quantity a sell typed too large would produce.
    await this.refuseOversell(this.db, holding, lot.id, null);
    const deleted = await this.db.orm.public.Trade.where({ id: lot.id }).deleteFirst();
    if (!deleted) throw new NotFoundException(msg('lot.notFound'));
    return { result: { ok: true }, from: this.rewriteFrom(holding, lot.date) };
  }

  /**
   * The day the stored history has to be recomputed from after a lot changed.
   *
   * Never later than where the line's own history begins, whatever day the lot is on.
   * A line with no lot is drawn at today's quantity from the day it entered the
   * portfolio; the first lot on it replaces every one of those points with the quantity
   * the lots say was held, and deleting the last one puts them all back. Starting at
   * the lot's date would leave the earlier half of the line drawn under the other rule.
   */
  private rewriteFrom(holding: { entryDate: Date | null; createdAt: Date }, day: Date): Date {
    const start = startOfUtcDay(holding.entryDate ?? holding.createdAt);
    return day < start ? day : start;
  }

  /**
   * Refuse a change after which the line's lots, walked by date as `lotBooks` walks them,
   * sell on some day more than they had bought by then: the books would drop that sale.
   * `without` is the lot taken out, `add` the one put in its place or beside the others.
   */
  private async refuseOversell(
    q: Queryable,
    holding: { accountId: string; assetId: string },
    without: string | null,
    add: { date: Date; createdAt: Date; side: string; quantity: Decimal.Value }[] | null,
  ): Promise<void> {
    const lots = await q.orm.public.Trade.where({
      accountId: holding.accountId,
      assetId: holding.assetId,
    })
      .orderBy(LOT_WALK)
      .select('id', 'date', 'createdAt', 'side', 'quantity')
      .all();
    const walk: { date: Date; createdAt: Date; side: string; quantity: Decimal.Value }[] = lots
      .filter((l) => l.id !== without)
      .map((l) => ({ ...l, quantity: toDecimal(l.quantity) }));
    for (const one of add ?? []) {
      const at = walk.findIndex(
        (l) => l.date > one.date || (+l.date === +one.date && l.createdAt > one.createdAt),
      );
      walk.splice(at < 0 ? walk.length : at, 0, one);
    }
    let held = new Decimal(0);
    for (const lot of walk) {
      held = held.plus(signedQuantity(lot));
      if (held.isNegative()) throw new BadRequestException(msg('lot.oversold'));
    }
  }

  /**
   * The held line the lot hangs off, checked on its owner. The asset comes along because
   * a lot names the security it is on by isin and name as well as by id: a line deleted
   * later leaves its lots behind, and those two columns are all that is left to say what
   * they were lots of.
   */
  private async ownedHolding(userId: string, holdingId: string) {
    const holding = await this.db.orm.public.Holding.where({ id: holdingId })
      .where((h) => h.account.some({ userId }))
      .select('id', 'accountId', 'assetId', 'quantity', 'costBasis', 'entryDate', 'createdAt')
      .include('account', (a) => a.select('currency', 'archivedAt'))
      .include('asset', (a) => a.select('isin', 'name'))
      .first();
    if (!holding) throw new NotFoundException(msg('holding.notFound'));
    // A refined include is typed nullable whatever the relation; both keys are required.
    const account = holding.account!;
    refuseArchived(account);
    return { ...holding, account, asset: holding.asset! };
  }

  /**
   * One lot of that line. Addressed through the line rather than on its own id: a lot
   * belongs to an account and a security, and a reader reaching one of their own lots
   * through another of their own lines is asking for a path that means nothing.
   */
  private async ownedLot(holding: { accountId: string; assetId: string }, lotId: string) {
    const lot = await this.db.orm.public.Trade.where({
      id: lotId,
      accountId: holding.accountId,
      assetId: holding.assetId,
    })
      .select('id', 'date', 'createdAt', 'side', 'quantity', 'unitPrice')
      .first();
    if (!lot) throw new NotFoundException(msg('lot.notFound'));
    return lot;
  }
}
