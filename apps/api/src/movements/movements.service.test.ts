import { describe, expect, it } from 'vitest';
import { FakePrisma } from '../common/fake-prisma';
import { MovementsService, type MovementRow } from './movements.service';
import { MAX_PERIMETER_ACCOUNTS, perimeterIds } from './dto';

/**
 * A row read as the kind the case is about. A row of another kind stops here rather
 * than reading a field that shape does not have as `undefined`.
 */
function asKind<K extends MovementRow['kind']>(
  row: MovementRow,
  kind: K,
): Extract<MovementRow, { kind: K }> {
  if (row.kind !== kind) throw new Error(`expected a ${kind} row, got ${row.kind}`);
  return row as Extract<MovementRow, { kind: K }>;
}

/** The name a row shows. A balance step has none, and reads as null. */
const labelOf = (row: MovementRow) => (row.kind === 'balance' ? null : row.label);

/**
 * Les mouvements d'un périmètre, mois par mois.
 *
 * The three questions this list had to answer are the three groups below, and each one
 * was a decision that could have gone the other way:
 *
 *  - a movement is a cash flow OR a dated order, and the perimeter decides which of the
 *    two comes back by holding them, not a rule deciding which is allowed;
 *  - a month's figures are sums of same-kind amounts and never of both, because a
 *    purchase added into a net of salaries answers nothing;
 *  - "performance" belongs to a purchase and to nothing else on this list.
 *
 * Over a Prisma double that filters, orders and groups the way PostgreSQL would, so a
 * forgotten `userId` genuinely brings back the other reader's row.
 */

const JAN = new Date('2026-01-15T00:00:00.000Z');
const FEB_5 = new Date('2026-02-05T00:00:00.000Z');
const FEB_20 = new Date('2026-02-20T00:00:00.000Z');
const MAR = new Date('2026-03-10T00:00:00.000Z');

/**
 * A reader with a current account and a PEA, the second holding one line.
 *
 * Two accounts of two kinds on purpose: every assertion below about which movements a
 * perimeter brings back is only worth something if the perimeter could have brought back
 * the wrong ones.
 */
function reader() {
  const db = new FakePrisma();
  db.seed('user', [
    { id: 'u1', email: 'a@b.test', role: 'user' },
    { id: 'u2', email: 'c@d.test', role: 'user' },
  ]);
  db.seed('account', [
    { id: 'checking', userId: 'u1', name: 'Compte courant', type: 'checking' },
    { id: 'pea', userId: 'u1', name: 'PEA', type: 'pea' },
    { id: 'livret', userId: 'u1', name: 'Livret A', type: 'savings' },
    { id: 'livret2', userId: 'u1', name: 'LDDS', type: 'savings' },
    { id: 'theirs', userId: 'u2', name: 'Leur PEA', type: 'pea' },
  ]);
  db.seed('asset', [
    { id: 'etf', userId: 'u1', name: 'MSCI World', kind: 'etf', currency: 'EUR' },
    { id: 'usd', userId: 'u1', name: 'Nasdaq', kind: 'etf', currency: 'USD' },
  ]);
  db.seed('holding', [
    { id: 'line-etf', accountId: 'pea', assetId: 'etf', quantity: '10', costBasis: '1000' },
  ]);
  return { db, service: new MovementsService(db.client()) };
}

/** A cash flow, with the two ordering keys the real read breaks its ties on. */
function cash(id: string, accountId: string, date: Date, amount: string, label: string) {
  return {
    id,
    accountId,
    date,
    createdAt: date,
    amount,
    currency: 'EUR',
    label,
    type: null,
    fee: null,
    tax: null,
    note: null,
    categoryId: null,
    searchText: label.toLowerCase(),
    dedupHash: id,
  };
}

/** A dated order. `amount` is gross and unsigned, as the column stores it. */
function lot(
  id: string,
  accountId: string,
  date: Date,
  side: string,
  quantity: string,
  unitPrice: string,
  amount: string,
  assetId: string | null = 'etf',
) {
  return {
    id,
    userId: accountId === 'theirs' ? 'u2' : 'u1',
    accountId,
    assetId,
    securityName: assetId === null ? 'Titre disparu' : null,
    date,
    createdAt: date,
    side,
    quantity,
    unitPrice,
    amount,
    fee: null,
    currency: 'EUR',
  };
}

/** A dated balance, and what the reader said the step ending on it was. */
function balance(
  id: string,
  accountId: string,
  date: Date,
  amount: string,
  changeKind: string | null = null,
) {
  return { id, accountId, date, balance: amount, currency: 'EUR', changeKind, createdAt: date };
}

describe("l'écart entre deux soldes saisis est un mouvement daté", () => {
  it('rend la différence, signée, à la date du solde qui la ferme', async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '8000.00'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(answer.months.flatMap((m) => m.movements)).toEqual([
      {
        kind: 'balance',
        // The closing balance's own id: this is what the qualification is written on.
        id: 'b2',
        date: '2026-02-20',
        fromDate: '2026-01-15',
        from: '7500.00',
        to: '8000.00',
        amount: '500.00',
        accountId: 'livret',
        accountName: 'Livret A',
        changeKind: null,
      },
    ]);
    // One step and not two: the oldest balance opens nothing.
    expect(answer.total).toBe(1);
  });

  it("le solde le plus ancien n'est le mouvement de rien", async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [balance('b1', 'livret', JAN, '7500.00')]);

    await expect(service.list('u1', { accountIds: ['livret'], limit: 60 })).resolves.toEqual({
      months: [],
      total: 0,
    });
  });

  it('ne soustrait jamais le solde d’un compte à celui d’un autre', async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret2', FEB_20, '200.00'),
    ]);

    // Two accounts, one balance each: neither opens a step, and reading across them
    // would invent a movement of -7 300 euros nobody made.
    await expect(
      service.list('u1', { accountIds: ['livret', 'livret2'], limit: 60 }),
    ).resolves.toEqual({ months: [], total: 0 });
  });

  it('un solde re-saisi à l’identique ne bouge rien et ne dit rien', async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '7500.00'),
      balance('b3', 'livret', MAR, '7600.00'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    // The step from February to March, and nothing between January and February.
    expect(answer.months.flatMap((m) => m.movements).map((m) => [m.date, m.amount])).toEqual([
      ['2026-03-10', '100.00'],
    ]);
    expect(answer.total).toBe(1);
  });

  it('un écart négatif est rendu négatif', async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '7000.00'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(answer.months[0]!.movements[0]!.amount).toBe('-500.00');
  });

  it("rend ce que le lecteur a dit de l'écart, et rien quand il n'a rien dit", async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_5, '7600.00', 'earnings'),
      balance('b3', 'livret', MAR, '8600.00', 'transfer'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(
      answer.months.flatMap((m) => m.movements).map((m) => asKind(m, 'balance').changeKind),
    ).toEqual(['transfer', 'earnings']);
  });

  it("une valeur que ce build ne connaît pas n'est l'affirmation de personne", async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      // What an edited export can land in the column: read back as "nobody has said".
      balance('b2', 'livret', FEB_20, '7600.00', 'dividende'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(asKind(answer.months[0]!.movements[0]!, 'balance').changeKind).toBe(null);
  });

  it("l'écart d'un autre lecteur ne remonte pas", async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      { ...balance('b1', 'theirs', JAN, '7500.00'), accountId: 'theirs' },
      { ...balance('b2', 'theirs', FEB_20, '8000.00'), accountId: 'theirs' },
    ]);

    await expect(service.list('u1', { accountIds: ['theirs'], limit: 60 })).resolves.toEqual({
      months: [],
      total: 0,
    });
  });

  it('se mêle aux flux et aux ordres dans le même calendrier', async () => {
    const { db, service } = reader();
    db.seed('transaction', [cash('t1', 'checking', MAR, '2600.00', 'Salaire')]);
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '8000.00'),
    ]);

    const answer = await service.list('u1', {
      accountIds: ['checking', 'livret'],
      limit: 60,
    });

    expect(answer.months.map((m) => m.month)).toEqual(['2026-03', '2026-02']);
    expect(answer.months.flatMap((m) => m.movements).map((m) => m.kind)).toEqual([
      'transaction',
      'balance',
    ]);
    expect(answer.total).toBe(2);
  });
});

describe("ce qu'un mois a rapporté ne compte que les écarts qualifiés", () => {
  it("somme les intérêts du mois, et laisse l'écart muet en dehors", async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_5, '7600.00', 'earnings'),
      balance('b3', 'livret', FEB_20, '7650.00', 'earnings'),
      balance('b4', 'livret2', FEB_20, '1000.00'),
      balance('b5', 'livret2', MAR, '1500.00'),
    ]);

    const answer = await service.list('u1', {
      accountIds: ['livret', 'livret2'],
      limit: 60,
    });

    const february = answer.months.find((m) => m.month === '2026-02')!;
    expect(february.earned).toBe('150.00');
    // March holds one step and nobody has said what it was: no figure at all rather
    // than a zero, which would read as a month that earned nothing.
    expect(answer.months.find((m) => m.month === '2026-03')!.earned).toBe(null);
  });

  it("un versement n'est pas un gain", async () => {
    const { db, service } = reader();
    db.seed('manualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_5, '7510.00', 'earnings'),
      balance('b3', 'livret', FEB_20, '8510.00', 'transfer'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(answer.months[0]!.earned).toBe('10.00');
    // And it stays out of the two figures a month already had: a step is neither a cash
    // flow the reader made nor money put into a position.
    expect(answer.months[0]!.cashNet).toBe(null);
    expect(answer.months[0]!.invested).toBe(null);
  });
});

describe('un mouvement est un flux de trésorerie ou un ordre daté', () => {
  it('rend les deux, entrelacés dans un seul calendrier', async () => {
    const { db, service } = reader();
    db.seed('transaction', [cash('t1', 'checking', FEB_20, '2600.00', 'Virement salaire')]);
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const answer = await service.list('u1', { accountIds: ['checking', 'pea'], limit: 60 });

    expect(answer.months).toHaveLength(1);
    expect(answer.months[0]!.month).toBe('2026-02');
    // Newest first inside the month, whichever table the row came from.
    expect(answer.months[0]!.movements.map((m) => [m.kind, labelOf(m)])).toEqual([
      ['transaction', 'Virement salaire'],
      ['lot', 'MSCI World'],
    ]);
    expect(answer.total).toBe(2);
  });

  it("ne rend que ce que le périmètre porte, sans règle sur ce qu'il aurait le droit de porter", async () => {
    const { db, service } = reader();
    db.seed('transaction', [cash('t1', 'checking', FEB_20, '-95.00', 'Facture Volt de France')]);
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const onlyCash = await service.list('u1', { accountIds: ['checking'], limit: 60 });
    const onlyLots = await service.list('u1', { accountIds: ['pea'], limit: 60 });

    expect(onlyCash.months[0]!.movements.map((m) => m.kind)).toEqual(['transaction']);
    expect(onlyLots.months[0]!.movements.map((m) => m.kind)).toEqual(['lot']);
  });

  it('les mois viennent du plus récent au plus ancien', async () => {
    const { db, service } = reader();
    db.seed('transaction', [
      cash('t1', 'checking', JAN, '10.00', 'Janvier'),
      cash('t2', 'checking', MAR, '10.00', 'Mars'),
      cash('t3', 'checking', FEB_5, '10.00', 'Février'),
    ]);

    const answer = await service.list('u1', { accountIds: ['checking'], limit: 60 });

    expect(answer.months.map((m) => m.month)).toEqual(['2026-03', '2026-02', '2026-01']);
  });

  it('un périmètre vide est une question sans mouvement, pas une erreur', async () => {
    const { service } = reader();
    await expect(service.list('u1', { accountIds: [], limit: 60 })).resolves.toEqual({
      months: [],
      total: 0,
    });
  });

  it("porte le compte de chaque ligne, parce qu'une catégorie en mêle plusieurs", async () => {
    const { db, service } = reader();
    db.seed('transaction', [cash('t1', 'checking', FEB_20, '10.00', 'Ici')]);
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '1', '100', '100.00')]);

    const answer = await service.list('u1', { accountIds: ['checking', 'pea'], limit: 60 });

    expect(answer.months[0]!.movements.map((m) => m.accountName)).toEqual([
      'Compte courant',
      'PEA',
    ]);
  });
});

describe('le cloisonnement entre lecteurs tient sur les deux tables', () => {
  it('un identifiant emprunté à un autre lecteur ne ramène rien', async () => {
    const { db, service } = reader();
    db.seed('transaction', [cash('t1', 'theirs', FEB_20, '2600.00', 'Leur salaire')]);
    db.seed('trade', [lot('l1', 'theirs', FEB_5, 'buy', '5', '100', '500.00')]);

    const answer = await service.list('u1', { accountIds: ['theirs'], limit: 60 });

    expect(answer).toEqual({ months: [], total: 0 });
  });

  it('un périmètre mêlant les deux ne rend que les siens', async () => {
    const { db, service } = reader();
    db.seed('transaction', [
      cash('t1', 'checking', FEB_20, '10.00', 'À moi'),
      cash('t2', 'theirs', FEB_20, '99.00', 'À eux'),
    ]);

    const answer = await service.list('u1', { accountIds: ['checking', 'theirs'], limit: 60 });

    expect(answer.months[0]!.movements.map(labelOf)).toEqual(['À moi']);
    expect(answer.total).toBe(1);
  });
});

describe("les totaux d'un mois ne mélangent jamais les deux natures", () => {
  it('le net est celui des flux, la somme investie celle des ordres', async () => {
    const { db, service } = reader();
    db.seed('transaction', [
      cash('t1', 'checking', FEB_20, '2600.00', 'Salaire'),
      cash('t2', 'checking', FEB_5, '-420.00', 'Courses'),
    ]);
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [feb] = (await service.list('u1', { accountIds: ['checking', 'pea'], limit: 60 })).months;

    expect(feb!.cashNet).toBe('2180.00');
    expect(feb!.invested).toBe('500.00');
  });

  it('une vente reprend ce que les achats du mois ont posé', async () => {
    const { db, service } = reader();
    db.seed('trade', [
      lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00'),
      lot('l2', 'pea', FEB_20, 'sell', '2', '110', '220.00'),
    ]);

    const [feb] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months;

    expect(feb!.invested).toBe('280.00');
    // No cash flow in that month, so there is no net to print rather than a zero: a zero
    // would read as a month that broke even.
    expect(feb!.cashNet).toBeNull();
  });

  it("un mois sans ordre n'annonce aucune somme investie", async () => {
    const { db, service } = reader();
    db.seed('transaction', [cash('t1', 'checking', FEB_20, '-95.00', 'Facture Volt de France')]);

    const [feb] = (await service.list('u1', { accountIds: ['checking'], limit: 60 })).months;

    expect(feb!.cashNet).toBe('-95.00');
    expect(feb!.invested).toBeNull();
  });
});

describe('la performance est celle d un achat et de rien d autre', () => {
  /** Two euro closes on the line, the newer one being what a purchase is compared to. */
  const priced = (db: FakePrisma) =>
    db.seed('priceHistory', [
      { id: 'p1', assetId: 'etf', currency: 'EUR', date: JAN, price: '100' },
      { id: 'p2', assetId: 'etf', currency: 'EUR', date: MAR, price: '120' },
    ]);

  it('un achat se compare au dernier cours connu, pas au premier', async () => {
    const { db, service } = reader();
    priced(db);
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind).toBe('lot');
    expect(row!.kind === 'lot' && row!.perfSince).toBe(20);
  });

  it('une vente ne porte aucun pourcentage', async () => {
    const { db, service } = reader();
    priced(db);
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'sell', '5', '100', '500.00')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.side).toBe('sell');
    expect(row!.kind === 'lot' && row!.perfSince).toBeNull();
  });

  it('un flux de trésorerie ne porte pas la question', async () => {
    const { db, service } = reader();
    db.seed('transaction', [cash('t1', 'checking', FEB_20, '500.00', 'Versement PEA')]);

    const [row] = (await service.list('u1', { accountIds: ['checking'], limit: 60 })).months[0]!
      .movements;

    // The shape itself says so: a cash row has no such field to leave empty.
    expect(row!.kind).toBe('transaction');
    expect(row).not.toHaveProperty('perfSince');
  });

  it("une ligne cotée ailleurs qu'en euro reste sans performance", async () => {
    const { db, service } = reader();
    db.seed('priceHistory', [
      { id: 'p1', assetId: 'usd', currency: 'USD', date: MAR, price: '500' },
    ]);
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '1', '400', '400.00', 'usd')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.perfSince).toBeNull();
  });

  it("un jour qui est le dernier d'un titre reste un jour ordinaire pour un autre", async () => {
    const { db, service } = reader();
    db.seed('priceHistory', [
      // The euro line closes later than the other; matching the rows back on the security
      // alone would hand this purchase the other security's price.
      { id: 'p1', assetId: 'etf', currency: 'EUR', date: MAR, price: '120' },
      { id: 'p2', assetId: 'usd', currency: 'EUR', date: JAN, price: '999' },
      { id: 'p3', assetId: 'etf', currency: 'EUR', date: JAN, price: '90' },
    ]);
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.perfSince).toBe(20);
  });
});

describe('chaque ligne dit où elle se corrige', () => {
  it('un ordre porte la ligne détenue qui le contient', async () => {
    const { db, service } = reader();
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.holdingId).toBe('line-etf');
  });

  it("un ordre qui n'est sur aucune ligne le dit plutôt que de pointer ailleurs", async () => {
    const { db, service } = reader();
    db.seed('trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00', null)]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.holdingId).toBeNull();
    // Named by what the file carried, since no security answers for it.
    expect(labelOf(row!)).toBe('Titre disparu');
  });

  it("un flux porte tout ce que son formulaire d'édition relit", async () => {
    const { db, service } = reader();
    db.seed('category', [{ id: 'cat', userId: 'u1', name: 'Alimentation', parentId: null }]);
    db.seed('transaction', [
      { ...cash('t1', 'checking', FEB_20, '-42.00', 'Courses'), categoryId: 'cat', note: 'chez X' },
    ]);

    const [row] = (await service.list('u1', { accountIds: ['checking'], limit: 60 })).months[0]!
      .movements;

    expect(row).toMatchObject({
      kind: 'transaction',
      id: 't1',
      date: '2026-02-20',
      amount: '-42.00',
      label: 'Courses',
      accountId: 'checking',
      categoryId: 'cat',
      categoryName: 'Alimentation',
      note: 'chez X',
      currency: 'EUR',
    });
  });
});

describe('la page est bornée et le dit', () => {
  it("garde les plus récents des deux tables et compte l'ensemble", async () => {
    const { db, service } = reader();
    db.seed('transaction', [
      cash('t1', 'checking', MAR, '10.00', 'Mars'),
      cash('t2', 'checking', JAN, '10.00', 'Janvier'),
    ]);
    db.seed('trade', [
      lot('l1', 'pea', FEB_20, 'buy', '1', '100', '100.00'),
      lot('l2', 'pea', JAN, 'buy', '1', '100', '100.00'),
    ]);

    const answer = await service.list('u1', { accountIds: ['checking', 'pea'], limit: 2 });

    expect(answer.months.flatMap((m) => m.movements).map((m) => m.date)).toEqual([
      '2026-03-10',
      '2026-02-20',
    ]);
    // What the caller needs in order to say the oldest month it drew may be a partial one.
    expect(answer.total).toBe(4);
  });
});

describe('le périmètre lu dans une adresse', () => {
  it('laisse tomber les blancs et les doublons', () => {
    expect(perimeterIds('a, b ,,a,')).toEqual(['a', 'b']);
  });

  it('un périmètre absent est un périmètre vide', () => {
    expect(perimeterIds(undefined)).toEqual([]);
    expect(perimeterIds('')).toEqual([]);
  });

  it("plafonne ce qu'une adresse écrite à la main peut demander", () => {
    const many = Array.from({ length: MAX_PERIMETER_ACCOUNTS + 50 }, (_, i) => `a${i}`).join(',');
    expect(perimeterIds(many)).toHaveLength(MAX_PERIMETER_ACCOUNTS);
  });
});
