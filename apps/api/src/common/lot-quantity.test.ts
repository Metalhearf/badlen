import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { FakePrisma } from './fake-prisma';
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
function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
  db.seed('account', [account('acc-pea', 'PEA', 'pea')]);
  db.seed('asset', [
    {
      id: 'asset-cw8',
      userId: USER,
      name: 'MSCI World',
      kind: 'etf',
      isin: 'FR0010315770',
      ticker: 'CW8.PA',
      currency: 'EUR',
      ter: null,
    },
  ]);
  db.seed('holding', [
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
  db.seed('priceHistory', [
    { id: 'px-1', assetId: 'asset-cw8', date: day('2026-05-31'), price: '500', currency: 'EUR' },
  ]);
  return db;
}

function screens(db: FakePrisma) {
  const snapshots = { runForUser: vi.fn(), rewriteFrom: vi.fn(), backfillForUser: vi.fn() };
  const positions = new PositionsController(
    new PositionsService(db.client(), {} as never),
    {} as never,
    new LotsService(db.client()),
    snapshots as never,
  );
  const accounts = new AccountsController(
    new AccountsService(
      db.client(),
      { encrypt: () => ({}), decrypt: () => '' } as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    ),
    new AccountPerformanceService(db.client()),
    new ValuationService(db.client()),
    snapshots as never,
  );
  return {
    positions,
    accounts,
    valuation: new ValuationService(db.client()),
    // The cost-of-ownership page, which reads each line's fees off the position rows above.
    fees: new FeesService(db.client(), new PositionsService(db.client(), {} as never)),
  };
}

/** Two buys: six units on 2 February, six more on 2 March. Twelve, against ten stated. */
async function twelveInLots(api: PositionsController) {
  const first = await api.addLot(me, 'hold-pea', {
    date: '2026-02-02',
    side: 'buy',
    quantity: '6',
    unitPrice: '380',
  });
  const second = await api.addLot(me, 'hold-pea', {
    date: '2026-03-02',
    side: 'buy',
    quantity: '6',
    unitPrice: '400',
  });
  return [first.id, second.id];
}

describe('Sans aucun lot, la quantite saisie reste la verite', () => {
  it('la ligne est detenue dans la quantite saisie, et le dit', async () => {
    const db = world();
    const row = (await screens(db).positions.list(me)).positions[0]!;
    expect(row.quantity).toBe(10);
    expect(row.quantityFromLots).toBe(false);
    expect(row.value).toBe(5000);
  });

  it('la valorisation du compte compte la meme quantite', async () => {
    const db = world();
    const res = await screens(db).valuation.computeForUser(USER);
    expect(res.accounts[0]!.valueEur).toBe('5000.00');
  });

  it('et elle se corrige a la main, comme elle l a toujours fait', async () => {
    const db = world();
    await screens(db).accounts.patchHolding(me, 'acc-pea', 'hold-pea', { quantity: '11' });
    expect(db.rows('holding')[0]!.quantity).toBe('11');
  });
});

describe('Des qu un lot existe, la quantite se deduit des lots', () => {
  it('la ligne passe a la somme des lots, et le dit', async () => {
    const db = world();
    const { positions } = screens(db);
    await twelveInLots(positions);
    const row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe(12);
    expect(row.quantityFromLots).toBe(true);
    expect(row.value).toBe(6000);
  });

  it('la valorisation du compte suit, pour que les deux ecrans ne se contredisent pas', async () => {
    const db = world();
    const { positions, valuation } = screens(db);
    await twelveInLots(positions);
    expect((await valuation.computeForUser(USER)).accounts[0]!.valueEur).toBe('6000.00');
  });

  it('un seul lot suffit, meme s il ne decrit qu une partie de la ligne', async () => {
    // The decision, in the case that makes it visible: one lot of two units on a line
    // where ten were stated leaves the line held in two. It is the reason the switch is
    // announced before the first lot is saved rather than after.
    const db = world();
    const { positions } = screens(db);
    await positions.addLot(me, 'hold-pea', {
      date: '2026-02-02',
      side: 'buy',
      quantity: '2',
      unitPrice: '380',
    });
    const row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe(2);
    expect(row.quantityFromLots).toBe(true);
  });

  it('la quantite saisie est conservee intacte sous la reponse des lots', async () => {
    const db = world();
    const { positions } = screens(db);
    await twelveInLots(positions);
    // The column is untouched, and the row says so: the form shows what was typed beside
    // the figure the lots answer, so the reader can see it is still there.
    expect(db.rows('holding')[0]!.quantity).toBe('10');
    expect((await positions.list(me)).positions[0]!.editable.quantity).toBe('10');
  });

  it('la corriger a la main est refuse, et la reponse dit ou corriger', async () => {
    const db = world();
    const { positions, accounts } = screens(db);
    await twelveInLots(positions);
    await expect(
      accounts.patchHolding(me, 'acc-pea', 'hold-pea', { quantity: '11' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.rows('holding')[0]!.quantity).toBe('10');
  });

  it('le montant investi saisi est refuse lui aussi', async () => {
    // The rule is not about the quantity alone: everything a purchase history produces
    // comes from the lots, the cost of the held units included, so the amount typed by hand
    // stops being read and stops being accepted.
    const db = world();
    const { positions, accounts } = screens(db);
    await twelveInLots(positions);
    await expect(
      accounts.patchHolding(me, 'acc-pea', 'hold-pea', { costBasis: '4500.00' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.rows('holding')[0]!.costBasis).toBe('4000.00');
  });

  it('mais les champs qui ne viennent pas d un historique d achats se corrigent', async () => {
    // Three fields are not derived from a purchase history and stay editable whatever the
    // lots say: the fund's own charges, the entry date, and the declaration that the line is
    // worth nothing. A reader correcting a TER is not answered a 400.
    const db = world();
    const { positions, accounts } = screens(db);
    await twelveInLots(positions);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', {
      ter: '0.20',
      entryDate: '2025-01-15',
    });
    expect(db.rows('asset')[0]!.ter).toBe('0.20');
  });

  it('les frais saisis ne s ecrivent plus non plus, et la colonne garde ce qui y etait', async () => {
    // The fees are derived from the lots too, so this write is refused like the other two:
    // accepted, it would land in a column no total reads and the reader would watch their
    // correction change nothing anywhere. The repair form already shows the lots' figure
    // instead of a box on such a line (lot-switch.test.tsx holds that); this is the same
    // answer for every other caller.
    const db = world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '7.50' });
    await twelveInLots(positions);
    await expect(
      accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '9.90' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    // Refusing the write leaves the stated column at what was typed before the lots, which
    // is what comes back the day the last lot is deleted.
    expect(db.rows('holding')[0]!.feesTotal).toBe('7.50');
    // And the line still answers what its lots say, which is nothing: they carry no fee.
    expect((await positions.list(me)).positions[0]!.feesTotal).toBeNull();
  });

  it('une ligne que les lots disent soldee vaut zero, jamais moins', async () => {
    const db = world();
    const { positions } = screens(db);
    await twelveInLots(positions);
    await positions.addLot(me, 'hold-pea', {
      date: '2026-04-02',
      side: 'sell',
      quantity: '12',
      unitPrice: '460',
    });
    const row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe(0);
    expect(row.value).toBe(0);
  });
});

describe('Le dernier lot supprime rend la ligne a sa quantite saisie', () => {
  it('revient exactement a ce qui avait ete tape', async () => {
    const db = world();
    const { positions } = screens(db);
    const [first, second] = await twelveInLots(positions);
    await positions.removeLot(me, 'hold-pea', first!);
    // One lot left: still the lots' answer, six units.
    let row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe(6);
    expect(row.quantityFromLots).toBe(true);

    await positions.removeLot(me, 'hold-pea', second!);
    row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe(10);
    expect(row.quantityFromLots).toBe(false);
    expect(row.value).toBe(5000);
  });

  it('la valorisation revient avec elle', async () => {
    const db = world();
    const { positions, valuation } = screens(db);
    const ids = await twelveInLots(positions);
    for (const id of ids) await positions.removeLot(me, 'hold-pea', id!);
    expect((await valuation.computeForUser(USER)).accounts[0]!.valueEur).toBe('5000.00');
  });

  it('et elle se corrige de nouveau a la main', async () => {
    const db = world();
    const { positions, accounts } = screens(db);
    const ids = await twelveInLots(positions);
    for (const id of ids) await positions.removeLot(me, 'hold-pea', id!);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { quantity: '11' });
    expect(db.rows('holding')[0]!.quantity).toBe('11');
  });

  it('la courbe de la ligne repart du premier cours connu, comme avant les lots', async () => {
    // The other half of the return: the curve was bounded by the first lot while the lots
    // were in charge, and a line with none is drawn over the whole stored history again.
    const db = world();
    const { positions } = screens(db);
    db.seed('priceHistory', [
      { id: 'px-0', assetId: 'asset-cw8', date: day('2026-01-31'), price: '350', currency: 'EUR' },
    ]);
    const ids = await twelveInLots(positions);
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

describe('Les lots d une ligne ne comptent que pour elle', () => {
  it('un meme titre detenu sur deux comptes ne cumule pas leurs lots', async () => {
    // Two lines, one security. The lots of each are keyed on the account as well as on the
    // asset: a sum keyed on the security alone would credit both lines with both sets and
    // double the quantity on each, which is what the rebuilt history did before the reader
    // could type a lot at all.
    const db = world();
    db.seed('account', [account('acc-cto', 'CTO', 'cto')]);
    db.seed('holding', [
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
    await twelveInLots(positions); // twelve on the PEA line
    await positions.addLot(me, 'hold-cto', {
      date: '2026-03-02',
      side: 'buy',
      quantity: '4',
      unitPrice: '400',
    });
    const rows = (await positions.list(me)).positions;
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get('hold-pea')!.quantity).toBe(12);
    expect(byId.get('hold-cto')!.quantity).toBe(4);
  });

  it('et une ligne sans lot garde sa quantite saisie quand sa voisine en a', async () => {
    const db = world();
    db.seed('account', [account('acc-cto', 'CTO', 'cto')]);
    db.seed('holding', [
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
    await twelveInLots(positions);
    const byId = new Map((await positions.list(me)).positions.map((r) => [r.id, r]));
    expect(byId.get('hold-cto')!.quantity).toBe(3);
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
 * money-in came from the lots, the two pages answered figures with no relation — measured
 * at -15 712,00 EUR against +2 708,05 EUR on one line of the proof account.
 *
 * The identity is that the *total* of the positions page equals the performance page's
 * figure: a sale takes its proceeds out of the money-in, and takes only its cost out of the
 * book, so the difference between the two is exactly what the sale realized. Holding it
 * here is what keeps the two derivations from drifting apart again.
 */
describe('Positions et Performance disent le meme chiffre', () => {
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
  async function bothPages(db: FakePrisma, invested: string) {
    await db.client().netWorthSnapshot.deleteMany({});
    db.seed('netWorthSnapshot', [snapshot(invested)]);
    const positions = await screens(db).positions.list(me);
    const perf = await new AnalyticsService(db.client()).performance(USER);
    return { positions: positions.summary, perf: perf.summary, coverage: perf.lotCoverage };
  }

  it('sur des achats seuls', async () => {
    const db = world();
    await twelveInLots(screens(db).positions);
    // Twelve units at 500: the value the valuation would have written that day.
    const { positions, perf, coverage } = await bothPages(db, '6000.00');
    expect(coverage.linesWithoutLots).toBe(0);
    // 6000 of value against 4680 paid in.
    expect(positions.unrealized).toBe(1320);
    expect(positions.realized).toBe(0);
    expect(positions.total).toBe(1320);
    expect(perf.contributionsNet).toBe(4680);
    expect(perf.unrealizedGain).toBe(1320);
    expect(perf.unrealizedGain).toBe(positions.total);
  });

  it('et apres une vente, ou la difference entre les deux est exactement le realise', async () => {
    const db = world();
    const { positions: api } = screens(db);
    await twelveInLots(api);
    await api.addLot(me, 'hold-pea', {
      date: '2026-04-02',
      side: 'sell',
      quantity: '4',
      unitPrice: '460',
    });
    // Eight units left at 500.
    const { positions, perf } = await bothPages(db, '4000.00');
    // Average cost of 390 a unit: the sale realized 4 x 70, and the book keeps 8 x 390.
    expect(positions.realized).toBe(280);
    expect(positions.unrealized).toBe(880);
    expect(positions.total).toBe(1160);
    // The money-in lost the proceeds of the sale, not its cost: 4680 - 1840.
    expect(perf.contributionsNet).toBe(2840);
    expect(perf.unrealizedGain).toBe(1160);
    expect(perf.unrealizedGain).toBe(positions.total);
    // And the gap between the page's own figure and the latent half is the realized half.
    expect(perf.unrealizedGain! - positions.unrealized).toBe(positions.realized);
  });

  it('et sans aucun lot, les deux disent encore le meme chiffre', async () => {
    // The amount typed on the line is the same quantity as the sum of its buy lots, to the
    // date apart, so the money-in is read off it and the latent gain is exact: 5000 of
    // value against 4000 stated. Both pages compute it, from the same column, and agree.
    // What no amount can answer is what selling realized, so that half stays silent.
    const db = world();
    const { positions, perf, coverage } = await bothPages(db, '5000.00');
    expect(coverage.linesWithoutLots).toBe(1);
    expect(perf.contributionsNet).toBe(4000);
    expect(perf.contributionsSource).toBe('costBasis');
    expect(perf.unrealizedGain).toBe(1000);
    expect(perf.unrealizedGain).toBe(positions.unrealized);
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
  it('le lot arrive, les lots prennent la main, il repart, le prix de revient revient', async () => {
    const db = world();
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
    const ids = await twelveInLots(api);
    seen = await bothPages(db, '6000.00');
    expect(seen.coverage.linesWithoutLots).toBe(0);
    expect(seen.perf.contributionsNet).toBe(4680);
    expect(seen.perf.contributionsSource).toBe('lots');
    expect(seen.perf.unrealizedGain).toBe(1320);
    expect(db.rows('holding')[0]!.costBasis).toBe('4000.00');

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
 * reader typed. Both were stored, both were shown — the lot table printed its own sum right
 * above itself — and only the typed column was ever added up, by the cost-of-ownership page.
 * So a reader who recorded their orders saw one fees total over their lot table and another
 * on their fees page, with nothing saying which one counted.
 *
 * The rule of this domain settles it: as soon as a lot exists the fees come from the lots,
 * the typed column stops being read without being erased, and deleting the last lot hands
 * the line back to what was typed.
 *
 * Each case below types 30 on the line and its lots carry 4 and 6, so no assertion can pass
 * by accident.
 */
describe('Les frais suivent les lots comme le reste de la ligne', () => {
  /** Two buys again, this one paying 4 then 6 in brokerage. */
  async function tenInFees(api: PositionsController) {
    const first = await api.addLot(me, 'hold-pea', {
      date: '2026-02-02',
      side: 'buy',
      quantity: '6',
      unitPrice: '380',
      fee: '4.00',
    });
    const second = await api.addLot(me, 'hold-pea', {
      date: '2026-03-02',
      side: 'buy',
      quantity: '6',
      unitPrice: '400',
      fee: '6.00',
    });
    return [first.id, second.id];
  }

  /** The line's fees and the fees page's total, which must never disagree. */
  async function bothFees(db: FakePrisma) {
    const { positions, fees } = screens(db);
    const row = (await positions.list(me)).positions[0]!;
    const page = await fees.build(USER);
    return { line: row.feesTotal, page: page.holdingsFees, total: page.totalPaid };
  }

  it('sans lot, les frais saisis restent la verite, sur la ligne et sur la page Frais', async () => {
    const db = world();
    await screens(db).accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    const seen = await bothFees(db);
    expect(seen.line).toBe(30);
    expect(seen.page).toBe(30);
  });

  it('des qu un lot existe, les frais se deduisent des lots', async () => {
    const db = world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    await tenInFees(positions);

    const seen = await bothFees(db);
    expect(seen.line).toBe(10); // 4 + 6, the fees of the two orders
    expect(seen.line).not.toBe(30); // the typed amount, no longer read
    // The one figure this was all about: the fees page and the lot table now say the same
    // number, because they are the same sum.
    expect(seen.page).toBe(10);
    expect(seen.total).toBe(10);
    // And the typed column is intact underneath, exactly as the quantity and the amount are.
    expect(db.rows('holding')[0]!.feesTotal).toBe('30.00');
  });

  it('un lot sans frais laisse la ligne muette plutot que gratuite', async () => {
    // The lots answer, and what they say is that no fee was stated on the orders on file.
    // Falling back to the typed column here would put the two sources in competition on one
    // line; answering zero would claim the reader paid nothing to buy.
    const db = world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    await twelveInLots(positions);

    const seen = await bothFees(db);
    expect(seen.line).toBeNull();
    expect(seen.page).toBe(0);
  });

  it('le dernier lot supprime rend la ligne a ses frais saisis', async () => {
    const db = world();
    const { positions, accounts } = screens(db);
    await accounts.patchHolding(me, 'acc-pea', 'hold-pea', { feesTotal: '30.00' });
    const ids = await tenInFees(positions);

    // One lot left: still the lots' answer, the 4 of the order that remains.
    await positions.removeLot(me, 'hold-pea', ids[0]!);
    expect((await bothFees(db)).line).toBe(6);

    // The last one gone, and the 30 that was typed is the truth again, on both screens.
    await positions.removeLot(me, 'hold-pea', ids[1]!);
    const seen = await bothFees(db);
    expect(seen.line).toBe(30);
    expect(seen.page).toBe(30);
  });

  it('la page Frais date le courtage par lordre qui la paye', async () => {
    // The line's total is cumulative and carries no date, so the card showing what each
    // year cost can only be built from the orders. Built from the operations alone it drew
    // nothing here: this line has never carried one, and it has paid ten euros.
    const db = world();
    const { positions, fees } = screens(db);
    await tenInFees(positions);
    await positions.addLot(me, 'hold-pea', {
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

  it('les frais d une vente comptent aussi, meme sur une ligne soldee', async () => {
    // A sale costs brokerage like a purchase, and a line the lots say is empty has still
    // paid every fee it paid. The cost basis of such a line drops to zero; its fees do not.
    const db = world();
    const { positions } = screens(db);
    await tenInFees(positions);
    await positions.addLot(me, 'hold-pea', {
      date: '2026-04-02',
      side: 'sell',
      quantity: '12',
      unitPrice: '460',
      fee: '5.00',
    });

    const row = (await positions.list(me)).positions[0]!;
    expect(row.quantity).toBe(0);
    expect(row.costBasis).toBe(0);
    expect(row.feesTotal).toBe(15); // 4 + 6 + 5
  });
});
