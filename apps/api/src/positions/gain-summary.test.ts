import { describe, expect, it } from 'vitest';
import { sumAmounts } from '@badlen/shared';
import { FakePrisma } from '../common/fake-prisma';
import { PositionsService } from './positions.service';

/**
 * The two figures at the head of the positions page: what the reader is up on what they
 * still hold, and what selling has already put in their pocket.
 *
 * Both were recomputed against a copy of a real portfolio by a SQL walk owing nothing to
 * this service, and both were out. Not by much, and that is the point: a gestionnaire de
 * patrimoine that is wrong by a cent is wrong in a way nobody can see, so it stays wrong.
 *
 *  - the unrealized total did not agree with the rows it is the total of. It has been both
 *    things: the sum of the rounded per-line gains, then the rounded sum, and now the sum
 *    again. See the case below and `PositionsResponse.summary` for the argument, what
 *    settled it is that both figures are on one screen, the card above the table and the
 *    Total row of the table itself, where they were a cent apart on the demonstration
 *    account (18 937,16 against 18 937,17);
 *  - the realized total left out every round trip whose security never resolved to an
 *    `Asset` row. A portfolio arbitraged in 2023 through three funds an import could not
 *    match had bought and sold each of them whole, and the page counted none of the money
 *    that changed hands: it printed a figure short of the truth and looked exact doing it.
 *
 * The lines here are the shapes those two defects need, with the arithmetic written out
 * beside each so the expected figure is a calculation and not a recording of what the code
 * currently answers.
 */

const USER = 'user-1';
const CREATED = new Date('2026-01-10T00:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const account = (id: string, name: string) => ({
  id,
  userId: USER,
  name,
  type: 'pea',
  currency: 'EUR',
  institution: null,
  archivedAt: null,
  openedAt: null,
  realEstateKind: null,
  areaSqm: null,
  address: null,
  builtYear: null,
  details: null,
  createdAt: CREATED,
});

const asset = (id: string, isin: string) => ({
  id,
  userId: USER,
  name: `Fonds ${id}`,
  kind: 'etf',
  isin,
  ticker: null,
  currency: 'EUR',
  ter: null,
  composition: null,
  compositionFetchedAt: null,
});

/** One held line, stated rather than walked: no lot, so the typed pair answers. */
const holding = (id: string, accountId: string, assetId: string, costBasis: string) => ({
  id,
  accountId,
  assetId,
  quantity: '1',
  costBasis,
  feesTotal: null,
  worthlessAt: null,
  entryDate: null,
  createdAt: CREATED,
});

/** One dated order. `assetId` is null on the ones an import never matched to a security. */
const trade = (
  id: string,
  accountId: string,
  assetId: string | null,
  isin: string | null,
  side: 'buy' | 'sell',
  iso: string,
  quantity: string,
  amount: string,
) => ({
  id,
  userId: USER,
  accountId,
  assetId,
  isin,
  securityName: isin ?? 'inconnu',
  date: day(iso),
  side,
  quantity,
  unitPrice: (Number(amount) / Number(quantity)).toString(),
  amount,
  fee: null,
  currency: 'EUR',
  source: 'import',
  createdAt: CREATED,
});

function service(db: FakePrisma) {
  return new PositionsService(db.client(), {} as never);
}

describe('the unrealized total of the positions page', () => {
  it('is the sum of the gains the rows themselves carry', async () => {
    const db = new FakePrisma();
    db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
    db.seed('account', [account('acc', 'PEA')]);
    db.seed('asset', [
      asset('a1', 'FR0000000001'),
      asset('a2', 'FR0000000002'),
      asset('a3', 'FR0000000003'),
    ]);
    // Three lines of one unit each, costing 10 and quoted at 10.005: every one of them is
    // up by exactly half a cent.
    db.seed('holding', [
      holding('h1', 'acc', 'a1', '10.00'),
      holding('h2', 'acc', 'a2', '10.00'),
      holding('h3', 'acc', 'a3', '10.00'),
    ]);
    db.seed(
      'priceHistory',
      ['a1', 'a2', 'a3'].map((id, i) => ({
        id: `px-${i}`,
        assetId: id,
        date: day('2026-05-31'),
        price: '10.005',
        currency: 'EUR',
      })),
    );

    const res = await service(db).computeForUser(USER);

    // Each row shows a cent, because half a cent has to be drawn as something.
    expect(res.positions.map((p) => p.gainAbs)).toEqual(['0.01', '0.01', '0.01']);
    // And the total is those three cents. The exact sum is 0.015, which rounds to two,
    // and two is what this used to answer, the more accurate of the two figures, and
    // the one that reads as an error, because the reader has the three rows in front of
    // them. A valuation becomes an amount when the response states it, `gainAbs` is
    // where that happens for a line, and adding amounts rounds nothing again.
    expect(res.summary.unrealized).toBe('0.03');
    // The other two stay null: no dated lot on file means nothing was sold, which is
    // unknown and not zero, and the combined total is unknown with it.
    expect(res.summary.realized).toBeNull();
    expect(res.summary.total).toBeNull();
  });

  it('leaves the rows and their total agreeing on a portfolio of sixty lines', async () => {
    const db = new FakePrisma();
    db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
    db.seed('account', [account('acc', 'PEA')]);
    // Sixty lines each half a cent out is the volume the old rule was defended on: it
    // put the tile thirty cents from the rows. The rule is the same at three lines and
    // at sixty, and so is the check.
    const ids = Array.from({ length: 60 }, (_, i) => `a${i}`);
    db.seed(
      'asset',
      ids.map((id, i) => asset(id, `FR000000${String(i).padStart(4, '0')}`)),
    );
    db.seed(
      'holding',
      ids.map((id, i) => holding(`h${i}`, 'acc', id, '10.00')),
    );
    db.seed(
      'priceHistory',
      ids.map((id, i) => ({
        id: `px-${i}`,
        assetId: id,
        date: day('2026-05-31'),
        price: '10.005',
        currency: 'EUR',
      })),
    );

    const res = await service(db).computeForUser(USER);

    const rows = res.positions.map((p) => p.gainAbs!);
    expect(rows).toHaveLength(60);
    expect(res.summary.unrealized).toBe(sumAmounts(rows));
    expect(res.summary.unrealized).toBe('0.60');
  });
});

describe('the realized total of the positions page', () => {
  it('counts a round trip whose security never resolved to a row', async () => {
    const db = new FakePrisma();
    db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
    db.seed('account', [account('acc', 'PEA')]);
    db.seed('asset', []);
    db.seed('holding', []);
    // Bought three units for 123.51, sold the three for 125.34. The line is gone, the
    // security was never matched, and the reader still made 1.83.
    db.seed('trade', [
      trade('t1', 'acc', null, 'ZZTESTLOT015', 'buy', '2023-08-24', '3', '123.51'),
      trade('t2', 'acc', null, 'ZZTESTLOT015', 'sell', '2023-09-11', '3', '125.34'),
    ]);

    const res = await service(db).computeForUser(USER);

    expect(res.summary.realized).toBe('1.83');
    // On no line, so on no row of the table: there is nothing left to hold.
    expect(res.positions).toEqual([]);
    expect(res.summary.unrealized).toBe('0.00');
  });

  it('keeps such a lot out of every other figure', async () => {
    const db = new FakePrisma();
    db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
    db.seed('account', [account('acc', 'PEA')]);
    db.seed('asset', [asset('a1', 'ZZTESTLOT015')]);
    // The held line quotes the same isin as the orphan lots below. It carries no lot of
    // its own, so its stated pair answers, and the orphan book must not reach it: a
    // quantity, a cost basis and a fee belong to a line, and those lots are on none.
    db.seed('holding', [holding('h1', 'acc', 'a1', '90.00')]);
    db.seed('priceHistory', [
      { id: 'px', assetId: 'a1', date: day('2026-05-31'), price: '100', currency: 'EUR' },
    ]);
    db.seed('trade', [
      trade('t1', 'acc', null, 'ZZTESTLOT015', 'buy', '2023-08-24', '3', '123.51'),
      trade('t2', 'acc', null, 'ZZTESTLOT015', 'sell', '2023-09-11', '3', '125.34'),
    ]);

    const row = (await service(db).computeForUser(USER)).positions[0]!;

    expect(row.quantity).toBe('1');
    expect(row.quantityFromLots).toBe(false);
    expect(row.costBasis).toBe('90.00');
    expect(row.gainAbs).toBe('10.00');
    expect(row.feesTotal).toBeNull();
  });

  it('never sells one account s units against another s', async () => {
    const db = new FakePrisma();
    db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
    db.seed('account', [account('acc-a', 'PEA'), account('acc-b', 'CTO')]);
    db.seed('asset', []);
    db.seed('holding', []);
    // The same isin on two envelopes. The sale on the second has nothing to sell against
    // there, so it books nothing: a book keyed on the isin alone would have matched it
    // against the first account's purchase and invented a gain.
    db.seed('trade', [
      trade('t1', 'acc-a', null, 'ZZTESTLOT015', 'buy', '2023-08-24', '3', '123.51'),
      trade('t2', 'acc-b', null, 'ZZTESTLOT015', 'sell', '2023-09-11', '3', '125.34'),
    ]);

    const res = await service(db).computeForUser(USER);

    expect(res.summary.realized).toBe('0.00');
  });

  it('is silent about a lot that names no security at all', async () => {
    const db = new FakePrisma();
    db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
    db.seed('account', [account('acc', 'PEA')]);
    db.seed('asset', []);
    db.seed('holding', []);
    // Neither an asset nor an isin: nothing left says what these were lots of, so they
    // are on no book. A zero here is a real zero, and the pair of them is why the whole
    // summary is null only when the reader has no lot at all.
    db.seed('trade', [
      trade('t1', 'acc', null, null, 'buy', '2023-08-24', '3', '123.51'),
      trade('t2', 'acc', null, null, 'sell', '2023-09-11', '3', '125.34'),
    ]);

    const res = await service(db).computeForUser(USER);

    expect(res.summary.realized).toBe('0.00');
  });
});
