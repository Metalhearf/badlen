import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { subtractAmounts } from '@badlen/shared';
import { lotBooks } from './lot-quantity';
import { emptyDatabase, type TestDatabase } from './test-db';
import { AccountsController } from '../accounts/accounts.controller';
import { AccountsService } from '../accounts/accounts.service';
import { ValuationService } from '../accounts/valuation.service';
import { AccountPerformanceService } from '../accounts/account-performance.service';
import { PositionsController } from '../positions/positions.controller';
import { PositionsService } from '../positions/positions.service';
import { LotsService } from '../positions/lots.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { FeesService } from '../fees/fees.service';

/**
 * Which of the two quantities a held line is worth counting.
 *
 * A reader states a quantity when they add a line. They record dated lots when they want
 * that line's history back. Both are hand-typed, neither is derived from the other, and
 * the moment both exist the same security carries two quantities. The decision taken is
 * that the lots make it: a line with no lot is held in the quantity that was stated, a
 * line with one is held in the signed sum of its lots, and the switch is announced on
 * screen rather than discovered as a figure moving on its own.
 *
 * Three directions, and the third is the one that gets forgotten:
 *
 *  1. no lot -> the stated quantity, everywhere, unchanged for anybody who never wanted
 *     to type a lot;
 *  2. one lot -> the lots' sum, in every total on every screen, because a net worth that
 *     disagreed with the positions page would be worse than either figure alone;
 *  3. the last lot deleted -> the stated quantity again, exactly as it was typed. Nothing
 *     ever writes to that column, which is what makes this direction free rather than a
 *     restore from somewhere.
 */

const USER = 'user-1';
const CREATED = new Date('2026-01-10T00:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const me = { id: USER } as never;

/** An account row with the columns the valuation reads, so it can be valued as well as owned. */
const account = (id: string, name: string, type: string) => ({
  id,
  userId: USER,
  name,
  type,
  currency: 'EUR',
  institution: null,
  costBasis: null,
  archivedAt: null,
  openedAt: null,
  realEstateKind: null,
  areaSqm: null,
  address: null,
  builtYear: null,
  details: null,
  createdAt: CREATED,
});

/**
 * One line, ten units stated, priced at 500. The lots typed on it below say twelve, so
 * every figure tells which of the two answered: 5000 for the stated quantity, 6000 for
 * the lots.
 */
async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [account('acc-pea', 'PEA', 'pea')]);
  await db.seed('Asset', [
    {
      id: 'asset-cw8',
      userId: USER,
      name: 'MSCI World',
      kind: 'etf',
      isin: 'ZZWORLDETF13',
      ticker: 'CW8.PA',
      currency: 'EUR',
      ter: null,
    },
  ]);
  await db.seed('Holding', [
    {
      id: 'hold-pea',
      accountId: 'acc-pea',
      assetId: 'asset-cw8',
      quantity: '10',
      costBasis: '4000.00',
      feesTotal: null,
      worthlessAt: null,
      entryDate: null,
      createdAt: CREATED,
    },
  ]);
  await db.seed('PriceHistory', [
    { id: 'px-1', assetId: 'asset-cw8', date: day('2026-05-31'), price: '500', currency: 'EUR' },
  ]);
  return db;
}

/** The PEA line as its columns hold it, past every screen. */
async function stated(db: TestDatabase) {
  return (await db.db.orm.public.Holding.where({ id: 'hold-pea' }).first())!;
}

function screens({ db }: TestDatabase) {
  const snapshots = { runForUser: vi.fn(), rewriteFrom: vi.fn(), backfillForUser: vi.fn() };
  const positions = new PositionsController(
    new PositionsService(db, {} as never),
    {} as never,
    new LotsService(db),
    snapshots as never,
  );
  const accounts = new AccountsController(
    new AccountsService(
      db,
      { encrypt: () => ({}), decrypt: () => '' } as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    ),
    new AccountPerformanceService(db),
    new ValuationService(db),
    snapshots as never,
  );
  return {
    positions,
    accounts,
    valuation: new ValuationService(db),
    // The cost-of-ownership page, which reads each line's fees off the position rows above.
    fees: new FeesService(db, new PositionsService(db, {} as never), new ValuationService(db)),
  };
}

/**
 * Two buys, six units on 2 February and six more on 2 March: twelve, against ten stated.
 *
 * Seeded rather than recorded through `addLot`, which now turns the stated figures into an
 * opening lot when the first order arrives (`lot-entry.test.ts`). A line holding stated
 * figures next to lots it did not produce is what every database that predates that has,
 * and this file is about how such a line is read.
 */
async function twelveInLots(db: TestDatabase) {
  const lot = (id: string, date: string, unitPrice: string) => ({
    id,
    userId: USER,
    accountId: 'acc-pea',
    assetId: 'asset-cw8',
    isin: 'ZZWORLDETF13',
    securityName: 'MSCI World',
    date: day(date),
    side: 'buy',
    quantity: '6',
    unitPrice,
    amount: (6 * Number(unitPrice)).toFixed(2),
    currency: 'EUR',
    source: 'manual',
    createdAt: day(date),
  });
  await db.seed('Trade', [lot('lot-1', '2026-02-02', '380'), lot('lot-2', '2026-03-02', '400')]);
  return ['lot-1', 'lot-2'];
}

/** The account and asset of the lines these tests hold, by holding id. */
const LINES: Record<string, { accountId: string }> = {
  'hold-pea': { accountId: 'acc-pea' },
  'hold-cto': { accountId: 'acc-cto' },
};

/**
 * An order on a line, written the way a database that predates the opening lot holds it:
 * the first one is seeded next to the stated figures, the following ones go through the
 * route, which is what they have always done.
 */
async function orderOn(
  db: TestDatabase,
  api: PositionsController,
  holdingId: string,
  dto: { date: string; side: string; quantity: string; unitPrice: string; fee?: string },
): Promise<{ id: string }> {
  const { accountId } = LINES[holdingId]!;
  const held = await db.db.orm.public.Trade.where({ accountId, assetId: 'asset-cw8' }).first();
  if (held) return api.addLot(me, holdingId, dto as never);
  const id = `first-${holdingId}-${dto.date}`;
  await db.seed('Trade', [
    {
      id,
      userId: USER,
      accountId,
      assetId: 'asset-cw8',
      isin: 'ZZWORLDETF13',
      securityName: 'MSCI World',
      date: day(dto.date),
      side: dto.side,
      quantity: dto.quantity,
      unitPrice: dto.unitPrice,
      amount: (Number(dto.quantity) * Number(dto.unitPrice)).toFixed(2),
      fee: dto.fee ?? null,
      currency: 'EUR',
      source: 'manual',
      createdAt: day(dto.date),
    },
  ]);
  return { id };
}

describe('With no lot at all, the stated quantity stays the truth', () => {
  it('the line is held in the stated quantity, and says so', async () => {
    const db = await world();
    const row = (await screens(db).positions.list(me)).positions[0]!;
    expect(row.quantity).toBe('10');
    expect(row.quantityFromLots).toBe(false);
    expect(row.value).toBe('5000.00');
  });

  it('the account valuation counts the same quantity', async () => {
    const db = await world();
    const res = await screens(db).valuation.computeForUser(USER);
    expect(res.accounts[0]!.valueEur).toBe('5000.00');
  });

  it('and it is still corrected by hand', async () => {
    const db = await world();
    await screens(db).accounts.patchHolding(me, 'acc-pea', 'hold-pea', { quantity: '11' });
    expect((await stated(db)).quantity.toString()).toBe('11');
  });
});

describe('As soon as one lot exists, the quantity comes from the lots', () => {
  it('the line moves to the sum of the lots, and says so', async () => {
    const db = await world();
    const { positions } = screens(db);
    await twelveInLots(db);
    const row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe('12');
    expect(row.quantityFromLots).toBe(true);
    expect(row.value).toBe('6000.00');
  });

  it('the account valuation follows, so the two screens cannot contradict each other', async () => {
    const db = await world();
    const { valuation } = screens(db);
    await twelveInLots(db);
    expect((await valuation.computeForUser(USER)).accounts[0]!.valueEur).toBe('6000.00');
  });

  it('one lot is enough, even when it describes only part of the line', async () => {
    // The decision, in the case that makes it visible: one lot of two units on a line
    // where ten were stated leaves the line held in two. It is the reason the switch is
    // announced before the first lot is saved rather than after.
    const db = await world();
    const { positions } = screens(db);
    await orderOn(db, positions, 'hold-pea', {
      date: '2026-02-02',
      side: 'buy',
      quantity: '2',
      unitPrice: '380',
    });
    const row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe('2');
    expect(row.quantityFromLots).toBe(true);
  });

  it("the stated quantity is kept intact under the lots' answer", async () => {
    const db = await world();
    const { positions } = screens(db);
    await twelveInLots(db);
    // The column is untouched, and the row says so: the form shows what was typed beside
    // the figure the lots answer, so the reader can see it is still there.
    expect((await stated(db)).quantity.toString()).toBe('10');
    expect((await positions.list(me)).positions[0]!.editable.quantity).toBe('10');
  });

  it('correcting it by hand is refused, and the answer says where to correct it', async () => {
    const db = await world();
    const { accounts } = screens(db);
    await twelveInLots(db);
    await expect(
      accounts.patchHolding(me, 'acc-pea', 'hold-pea', { quantity: '11' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await stated(db)).quantity.toString()).toBe('10');
  });

  it('the stated amount invested is refused too', async () => {
    // The rule is not about the quantity alone: everything a purchase history produces
    // comes from the lots, the cost of the held units included, so the amount typed by hand
    // stops being read and stops being accepted.
    const db = await world();
    const { accounts } = screens(db);
    await twelveInLots(db);
    await expect(
      accounts.patchHolding(me, 'acc-pea', 'hold-pea', { costBasis: '4500.00' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await stated(db)).costBasis?.toString()).toBe('4000');
  });

  it('but the fields that do not come from a purchase history are still corrected', async () => {
    // Three fields are not derived from a purchase history and stay editable whatever the
    // lots say: the fund's own charges, the entry date, and the declaration that the line is
    // worth nothing. A reader correcting a TER is not answered a 400.
    const db = await world();
    const { accounts } = screens(db);
    await twelveInLots(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', {
      ter: '0.20',
      entryDate: '2025-01-15',
    });
    const asset = await db.db.orm.public.Asset.where({ id: 'asset-cw8' }).first();
    expect(asset!.ter?.toString()).toBe('0.2');
  });

  it('the stated fees stop being written once a lot states one, and the column keeps what it held', async () => {
    // The fees are derived from the lots too, so this write is refused like the other two:
    // accepted, it would land in a column no total reads and the reader would watch their
    // correction change nothing anywhere. The repair form already shows the lots' figure
    // instead of a box on such a line (lotSwitch.test.tsx holds that); this is the same
    // answer for every other caller.
    const db = await world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '7.50' });
    await twelveInLots(db);
    await orderOn(db, positions, 'hold-pea', {
      date: '2026-04-02',
      side: 'buy',
      quantity: '1',
      unitPrice: '400',
      fee: '2.00',
    });
    await expect(
      accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '9.90' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    // Refusing the write leaves the stated column at what was typed before the lots, which
    // is what comes back the day no lot states a fee any more.
    expect((await stated(db)).feesTotal?.toString()).toBe('7.5');
    // And the line answers nothing: one order of the three states a fee, so neither source
    // is this line's brokerage. The refusal above is what keeps the box from being offered
    // over a figure no total would read.
    expect((await positions.list(me)).positions[0]!.feesTotal).toBeNull();
  });

  it('the stated fees are still written while no lot states any', async () => {
    // The quantity and the amount are refused on this very line, because every lot states
    // both. Not one of these lots states a fee, so the typed column is still the only
    // source of that figure and still the one every total reads: refusing the correction
    // here left the reader looking at a locked field over a number nobody could change.
    const db = await world();
    const { positions, accounts } = screens(db);
    await twelveInLots(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '9.90' });
    expect((await stated(db)).feesTotal?.toString()).toBe('9.9');
    const row = (await positions.list(me)).positions[0]!;
    expect(row.feesTotal).toBe('9.90');
    // The other two are still the lots', and the row says which of the two flags answered.
    expect(row.quantityFromLots).toBe(true);
    expect(row.feesFromLots).toBe(false);
  });

  it('a line the lots say is sold out is worth zero, never less', async () => {
    const db = await world();
    const { positions } = screens(db);
    await twelveInLots(db);
    await orderOn(db, positions, 'hold-pea', {
      date: '2026-04-02',
      side: 'sell',
      quantity: '12',
      unitPrice: '460',
    });
    const row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe('0');
    expect(row.value).toBe('0.00');
  });
});

describe('Deleting the last lot hands the line back to its stated quantity', () => {
  it('comes back to exactly what was typed', async () => {
    const db = await world();
    const { positions } = screens(db);
    const [first, second] = await twelveInLots(db);
    await positions.removeLot(me, 'hold-pea', first!);
    // One lot left: still the lots' answer, six units.
    let row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe('6');
    expect(row.quantityFromLots).toBe(true);

    await positions.removeLot(me, 'hold-pea', second!);
    row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe('10');
    expect(row.quantityFromLots).toBe(false);
    expect(row.value).toBe('5000.00');
  });

  it('the valuation comes back with it', async () => {
    const db = await world();
    const { positions, valuation } = screens(db);
    const ids = await twelveInLots(db);
    for (const id of ids) await positions.removeLot(me, 'hold-pea', id!);
    expect((await valuation.computeForUser(USER)).accounts[0]!.valueEur).toBe('5000.00');
  });

  it('and it is corrected by hand again', async () => {
    const db = await world();
    const { positions, accounts } = screens(db);
    const ids = await twelveInLots(db);
    for (const id of ids) await positions.removeLot(me, 'hold-pea', id!);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { quantity: '11' });
    expect((await stated(db)).quantity.toString()).toBe('11');
  });

  it("the line's curve starts again at the first known quote", async () => {
    // The other half of the return: the curve was bounded by the first lot while the lots
    // were in charge, and a line with none is drawn over the whole stored history again.
    const db = await world();
    const { positions } = screens(db);
    await db.seed('PriceHistory', [
      { id: 'px-0', assetId: 'asset-cw8', date: day('2026-01-31'), price: '350', currency: 'EUR' },
    ]);
    const ids = await twelveInLots(db);
    expect((await positions.detail(me, 'hold-pea')).history.map((p) => p.date)).toEqual([
      '2026-05-31',
    ]);
    for (const id of ids) await positions.removeLot(me, 'hold-pea', id!);
    expect((await positions.detail(me, 'hold-pea')).history.map((p) => p.date)).toEqual([
      '2026-01-31',
      '2026-05-31',
    ]);
  });
});

describe("A line's lots count for that line alone", () => {
  it('one security held on two accounts does not add their lots together', async () => {
    // Two lines, one security. The lots of each are keyed on the account as well as on the
    // asset: a sum keyed on the security alone would credit both lines with both sets and
    // double the quantity on each, which is what the rebuilt history did before the reader
    // could type a lot at all.
    const db = await world();
    await db.seed('Account', [account('acc-cto', 'CTO', 'cto')]);
    await db.seed('Holding', [
      {
        id: 'hold-cto',
        accountId: 'acc-cto',
        assetId: 'asset-cw8',
        quantity: '3',
        costBasis: '1200.00',
        feesTotal: null,
        worthlessAt: null,
        entryDate: null,
        createdAt: CREATED,
      },
    ]);
    const { positions } = screens(db);
    await twelveInLots(db); // twelve on the PEA line
    await orderOn(db, positions, 'hold-cto', {
      date: '2026-03-02',
      side: 'buy',
      quantity: '4',
      unitPrice: '400',
    });
    const rows = (await positions.list(me)).positions;
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get('hold-pea')!.quantity).toBe('12');
    expect(byId.get('hold-cto')!.quantity).toBe('4');
  });

  it('and a line with no lot keeps its stated quantity when its neighbour has some', async () => {
    const db = await world();
    await db.seed('Account', [account('acc-cto', 'CTO', 'cto')]);
    await db.seed('Holding', [
      {
        id: 'hold-cto',
        accountId: 'acc-cto',
        assetId: 'asset-cw8',
        quantity: '3',
        costBasis: '1200.00',
        feesTotal: null,
        worthlessAt: null,
        entryDate: null,
        createdAt: CREATED,
      },
    ]);
    const { positions } = screens(db);
    await twelveInLots(db);
    const byId = new Map((await positions.list(me)).positions.map((r) => [r.id, r]));
    expect(byId.get('hold-cto')!.quantity).toBe('3');
    expect(byId.get('hold-cto')!.quantityFromLots).toBe(false);
  });
});

/**
 * The two pages, on the same figure.
 *
 * Positions subtracts a cost from a value, line by line, and shows the gain still latent
 * beside the gain already realized. Performance subtracts the money that went in from the
 * value it became. Those are the same arithmetic seen from two ends, and they agree only if
 * both read the same purchase history: while the cost of a line came from a form and the
 * money-in came from the lots, the two pages answered figures with no relation, measured
 * at -15 712,00 EUR against +2 708,05 EUR on one line of the proof account.
 *
 * The identity is that the *total* of the positions page equals the performance page's
 * figure: a sale takes its proceeds out of the money-in, and takes only its cost out of the
 * book, so the difference between the two is exactly what the sale realized. Holding it
 * here is what keeps the two derivations from drifting apart again.
 */
describe('Positions and Performance say the same figure', () => {
  /** The month-end snapshot the valuation writes for this fixture: one invested line. */
  const snapshot = (invested: string) => ({
    id: 'snap-1',
    userId: USER,
    date: day('2026-05-31'),
    net: invested,
    gross: invested,
    liabilities: '0.00',
    breakdown: { byCat: { investissement: invested }, quantities: { assumed: 0, dated: 1 } },
  });

  /**
   * Both pages at the invested value of the moment. The snapshot is replaced rather than
   * added to, so the same base can be read again after a lot is typed or deleted and the
   * value on file is the one the valuation would have written for that state.
   */
  async function bothPages(db: TestDatabase, invested: string) {
    await db.sql('DELETE FROM "NetWorthSnapshot"');
    await db.seed('NetWorthSnapshot', [snapshot(invested)]);
    const positions = await screens(db).positions.list(me);
    const perf = await new AnalyticsService(db.db).performance(USER);
    return { positions: positions.summary, perf: perf.summary, coverage: perf.lotCoverage };
  }

  it('on buys alone', async () => {
    const db = await world();
    await twelveInLots(db);
    // Twelve units at 500: the value the valuation would have written that day.
    const { positions, perf, coverage } = await bothPages(db, '6000.00');
    expect(coverage.linesWithoutLots).toBe(0);
    // 6000 of value against 4680 paid in.
    expect(positions.unrealized).toBe('1320.00');
    expect(positions.realized).toBe('0.00');
    expect(positions.total).toBe('1320.00');
    expect(perf.contributionsNet).toBe(4680);
    expect(perf.unrealizedGain).toBe(1320);
    // One figure said twice, in the two shapes the two pages state it in.
    expect(positions.total).toBe(perf.unrealizedGain!.toFixed(2));
  });

  it('and after a sale, where the difference between the two is exactly the realized gain', async () => {
    const db = await world();
    const { positions: api } = screens(db);
    await twelveInLots(db);
    await orderOn(db, api, 'hold-pea', {
      date: '2026-04-02',
      side: 'sell',
      quantity: '4',
      unitPrice: '460',
    });
    // Eight units left at 500.
    const { positions, perf } = await bothPages(db, '4000.00');
    // Average cost of 390 a unit: the sale realized 4 x 70, and the book keeps 8 x 390.
    expect(positions.realized).toBe('280.00');
    expect(positions.unrealized).toBe('880.00');
    expect(positions.total).toBe('1160.00');
    // The money-in lost the proceeds of the sale, not its cost: 4680 - 1840.
    expect(perf.contributionsNet).toBe(2840);
    expect(perf.unrealizedGain).toBe(1160);
    expect(positions.total).toBe(perf.unrealizedGain!.toFixed(2));
    // And the gap between the page's own figure and the latent half is the realized half.
    expect(subtractAmounts(perf.unrealizedGain!, positions.unrealized)).toBe(positions.realized);
  });

  it('and with no lot at all, the two still say the same figure', async () => {
    // The amount typed on the line is the same quantity as the sum of its buy lots, to the
    // date apart, so the money-in is read off it and the latent gain is exact: 5000 of
    // value against 4000 stated. Both pages compute it, from the same column, and agree.
    // What no amount can answer is what selling realized, so that half stays silent.
    const db = await world();
    const { positions, perf, coverage } = await bothPages(db, '5000.00');
    expect(coverage.linesWithoutLots).toBe(1);
    expect(perf.contributionsNet).toBe(4000);
    expect(perf.contributionsSource).toBe('costBasis');
    expect(perf.unrealizedGain).toBe(1000);
    expect(positions.unrealized).toBe(perf.unrealizedGain!.toFixed(2));
    expect(positions.realized).toBeNull();
    expect(positions.total).toBeNull();
  });

  /**
   * The third direction, on the money-in this time.
   *
   * A cost basis and a set of lots are the same quantity measured twice, so the page has to
   * name which one it read and hand the line back to the other when that one goes. The
   * figures below differ by 680: the amount typed says 4000, the two lots say 4680, and a
   * page that kept reading the form after a lot arrived would be 680 out with nothing on
   * screen to say so.
   */
  it('the lot arrives, the lots take over, it goes, the cost basis comes back', async () => {
    const db = await world();
    const { positions: api } = screens(db);

    // No lot: the typed amount answers, and the returns have no dates to stand on.
    let seen = await bothPages(db, '5000.00');
    expect(seen.perf.contributionsNet).toBe(4000);
    expect(seen.perf.contributionsSource).toBe('costBasis');
    expect(seen.perf.tri).toBeNull();
    expect(seen.perf.ttwr).toBeNull();
    expect(seen.perf.volatility).toBeNull();
    expect(seen.perf.sharpe).toBeNull();

    // Two dated buys, twelve units at 500: the lots answer, amount included, and the typed
    // 4000 stops being read though it is still in its column.
    const ids = await twelveInLots(db);
    seen = await bothPages(db, '6000.00');
    expect(seen.coverage.linesWithoutLots).toBe(0);
    expect(seen.perf.contributionsNet).toBe(4680);
    expect(seen.perf.contributionsSource).toBe('lots');
    expect(seen.perf.unrealizedGain).toBe(1320);
    expect((await stated(db)).costBasis?.toString()).toBe('4000');

    // One lot left, and the lots still answer: the fallback is for a total absence.
    await api.removeLot(me, 'hold-pea', ids[0]!);
    seen = await bothPages(db, '3000.00');
    expect(seen.perf.contributionsNet).toBe(2400);
    expect(seen.perf.contributionsSource).toBe('lots');

    // The last one deleted, and the line is handed back to what was typed, exactly as it
    // was: this is the direction that gets forgotten, and nothing ever wrote to the column.
    await api.removeLot(me, 'hold-pea', ids[1]!);
    seen = await bothPages(db, '5000.00');
    expect(seen.coverage.linesWithoutLots).toBe(1);
    expect(seen.perf.contributionsNet).toBe(4000);
    expect(seen.perf.contributionsSource).toBe('costBasis');
    expect(seen.perf.unrealizedGain).toBe(1000);
    expect(seen.perf.tri).toBeNull();
    expect(seen.perf.ttwr).toBeNull();
  });
});

/**
 * The fees, which are the same decision one field further out.
 *
 * A lot carries the fee paid on that one order. The line carries a cumulative amount the
 * reader typed. Both were stored, both were shown, the lot table printing its own sum right
 * above itself, and only the typed column was ever added up, by the cost-of-ownership page.
 * So a reader who recorded their orders saw one fees total over their lot table and another
 * on their fees page, with nothing saying which one counted.
 *
 * The rule of this domain settles it: as soon as a lot states a fee the fees come from the
 * lots, the typed column stops being read without being erased, and the day no lot states
 * one any more the line is back to what was typed.
 *
 * "States a fee", and not "exists", which is the one word this rule cannot lose. A lot
 * always carries a quantity and an amount; its fee is a column an import fills only when
 * its file had one. Read as "the line has lots", the rule threw away the typed figure of
 * every line an ordinary broker export had created, which is to say most lines of most
 * imported portfolios, and the page whose subject is what a portfolio costs printed a
 * total that left them all out.
 *
 * Each case below types 30 on the line and its lots carry 4 and 6, so no assertion can pass
 * by accident.
 */
describe('The fees follow the lots like the rest of the line', () => {
  /** Two buys again, this one paying 4 then 6 in brokerage. */
  async function tenInFees(db: TestDatabase, api: PositionsController) {
    const first = await orderOn(db, api, 'hold-pea', {
      date: '2026-02-02',
      side: 'buy',
      quantity: '6',
      unitPrice: '380',
      fee: '4.00',
    });
    const second = await orderOn(db, api, 'hold-pea', {
      date: '2026-03-02',
      side: 'buy',
      quantity: '6',
      unitPrice: '400',
      fee: '6.00',
    });
    return [first.id, second.id];
  }

  /** The line's fees and the fees page's total, which must never disagree. */
  async function bothFees(db: TestDatabase) {
    const { positions, fees } = screens(db);
    const row = (await positions.list(me)).positions[0]!;
    const page = await fees.build(USER);
    return { line: row.feesTotal, page: page.holdingsFees, total: page.totalPaid };
  }

  it('with no lot, the stated fees stay the truth, on the line and on the fees page', async () => {
    const db = await world();
    await screens(db).accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    const seen = await bothFees(db);
    expect(seen.line).toBe('30.00');
    expect(seen.page).toBe(30);
  });

  it('as soon as one lot exists, the fees come from the lots', async () => {
    const db = await world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    await tenInFees(db, positions);

    const seen = await bothFees(db);
    expect(seen.line).toBe('10.00'); // 4 + 6, the fees of the two orders
    expect(seen.line).not.toBe('30.00'); // the typed amount, which this line does not read
    // The one figure at stake: the fees page and the lot table say the same number,
    // because they are the same sum.
    expect(seen.page).toBe(10);
    expect(seen.total).toBe(10);
    // And the typed column is intact underneath, exactly as the quantity and the amount are.
    expect((await stated(db)).feesTotal?.toString()).toBe('30');
  });

  it('lots silent about fees let the stated amount speak', async () => {
    // The lots say nothing about brokerage here: not one of them carries a fee, which is
    // what an import whose file had no fee column produces. There is no competition to
    // settle, because only one source has spoken, and it is the reader's own figure. Read
    // as "the line has lots, so the lots answer", this line went silent and the page it
    // feeds printed a total without a euro of it.
    const db = await world();
    const { accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    await twelveInLots(db);

    const seen = await bothFees(db);
    expect(seen.line).toBe('30.00');
    expect(seen.page).toBe(30);
    expect(seen.total).toBe(30);
  });

  it('orders stating a fee in part leave the total unknown rather than wrong', async () => {
    // The ordinary gesture: a line carrying a cumulative figure and lots that never stated
    // a fee, and one new order typed with the brokerage it cost. Read as "a lot states a
    // fee, so the lots answer", the line printed the price of that one order, here and on
    // the page that adds the lines up: 30 euros paid became 7.
    //
    // Nothing can answer it. The lots state the brokerage of one order out of three, and
    // the typed figure is cumulative over a history nothing dates, so adding them would
    // count again whatever of the 7 the 30 already holds. The line says it does not know,
    // and the page leaves it out rather than counting a figure that looks exact.
    const db = await world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    await twelveInLots(db);
    await orderOn(db, positions, 'hold-pea', {
      date: '2026-04-02',
      side: 'buy',
      quantity: '1',
      unitPrice: '400',
      fee: '7.00',
    });

    const seen = await bothFees(db);
    expect(seen.line).toBeNull();
    expect(seen.line).not.toBe('7.00'); // the last order, which is not what the line paid
    expect(seen.line).not.toBe('37.00'); // never both sources added together
    expect(seen.page).toBe(0);
    // The typed column is intact underneath, so stating what the silent orders cost is the
    // reader's way out and not a figure they have to find again.
    expect((await stated(db)).feesTotal?.toString()).toBe('30');
  });

  it('and the lots answer again once every order states its fee', async () => {
    // The way out of the state above, and the condition stated the other way round: the
    // lots are a complete account of the line's brokerage only when every one of them
    // states a fee, and from there the typed column stops being read, exactly as it does
    // for the quantity.
    const db = await world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    const [first, second] = await twelveInLots(db);
    await orderOn(db, positions, 'hold-pea', {
      date: '2026-04-02',
      side: 'buy',
      quantity: '1',
      unitPrice: '400',
      fee: '7.00',
    });
    await positions.patchLot(me, 'hold-pea', first!, { fee: '4.00' });
    await positions.patchLot(me, 'hold-pea', second!, { fee: '6.00' });

    const seen = await bothFees(db);
    expect(seen.line).toBe('17.00');
    expect(seen.page).toBe(17);
  });

  it('a lot stating a fee of zero is an answer, not a silence', async () => {
    // A platform export stating the order cost nothing is stating something. The typed
    // column stops being read against it, and the line reads free rather than unknown.
    const db = await world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    await orderOn(db, positions, 'hold-pea', {
      date: '2026-02-02',
      side: 'buy',
      quantity: '6',
      unitPrice: '380',
      fee: '0',
    });

    const seen = await bothFees(db);
    expect(seen.line).toBe('0.00');
    expect(seen.page).toBe(0);
  });

  it('a line with no fee figure at all stays silent', async () => {
    // Neither source has anything: no lot states a fee and nothing was typed. Null and
    // not zero, because "nobody ever said" is not "it was free".
    const db = await world();

    await twelveInLots(db);

    const seen = await bothFees(db);
    expect(seen.line).toBeNull();
    expect(seen.page).toBe(0); // a page total sums what it knows; the line stays unknown
  });

  it('deleting the last lot hands the line back to its stated fees', async () => {
    const db = await world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    const ids = await tenInFees(db, positions);

    // One lot left: still the lots' answer, the 4 of the order that remains.
    await positions.removeLot(me, 'hold-pea', ids[0]!);
    expect((await bothFees(db)).line).toBe('6.00');

    // The last one gone, and the 30 that was typed is the truth again, on both screens.
    await positions.removeLot(me, 'hold-pea', ids[1]!);
    const seen = await bothFees(db);
    expect(seen.line).toBe('30.00');
    expect(seen.page).toBe(30);
  });

  it('the fees page dates the brokerage by the order that paid it', async () => {
    // The line's total is cumulative and carries no date, so the card showing what each
    // year cost can only be built from the orders. Built from the operations alone it drew
    // nothing here: this line has never carried one, and it has paid ten euros.
    const db = await world();
    const { positions, fees } = screens(db);
    await tenInFees(db, positions);
    await orderOn(db, positions, 'hold-pea', {
      date: '2025-11-03',
      side: 'buy',
      quantity: '2',
      unitPrice: '350',
      fee: '3.00',
    });

    const page = await fees.build(USER);
    expect(page.byYear).toEqual([
      { year: 2025, fees: 3 },
      { year: 2026, fees: 10 },
    ]);
    // The years are that same brokerage seen one way, never a second helping of it.
    expect(page.holdingsFees).toBe(13);
    expect(page.totalPaid).toBe(13);
  });

  it("a sale's fees count too, even on a line sold out", async () => {
    // A sale costs brokerage like a purchase, and a line the lots say is empty has still
    // paid every fee it paid. The cost basis of such a line drops to zero; its fees do not.
    const db = await world();
    const { positions } = screens(db);
    await tenInFees(db, positions);
    await orderOn(db, positions, 'hold-pea', {
      date: '2026-04-02',
      side: 'sell',
      quantity: '12',
      unitPrice: '460',
      fee: '5.00',
    });

    const row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe('0');
    expect(row.costBasis).toBe('0.00');
    expect(row.feesTotal).toBe('15.00'); // 4 + 6 + 5
  });
});

describe('a sale restored with a negative amount', () => {
  it('realizes what it brought in, as `signedAmount` reads it', () => {
    const at = (date: string) => new Date(`${date}T00:00:00.000Z`);
    const books = lotBooks([
      {
        accountId: 'a',
        assetId: 's',
        date: at('2024-01-02'),
        side: 'buy',
        quantity: '10',
        amount: '2000',
        fee: null,
      },
      {
        accountId: 'a',
        assetId: 's',
        date: at('2025-01-02'),
        side: 'sell',
        quantity: '10',
        amount: '-2500',
        fee: null,
      },
    ] as never);
    expect(books.get('a s')?.realized.toString()).toBe('500');
  });
});
