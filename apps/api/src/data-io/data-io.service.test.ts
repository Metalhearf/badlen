import { describe, it, expect, vi } from 'vitest';
import { DataIoController } from './data-io.controller';
import { DataIoService, type DataExport } from './data-io.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AchievementsService } from '../achievements/achievements.service';
import type { AuthUser } from '../auth/decorators';

/** Stands for a Prisma Decimal column: the export must read it through toString(), never Number(). */
class Dec {
  constructor(private readonly v: string) {}
  toString() {
    return this.v;
  }
}

const MINE = 'user-mine';
const THEIRS = 'user-theirs';

const ASSET_ETF = {
  id: 'asset-etf',
  userId: MINE,
  kind: 'etf',
  isin: 'IE00B4L5Y983',
  ticker: 'IWDA',
  coingeckoId: null,
  name: 'iShares Core MSCI World',
  currency: 'EUR',
};
const ASSET_BTC = {
  id: 'asset-btc',
  userId: MINE,
  kind: 'crypto',
  isin: null,
  ticker: 'BTC',
  coingeckoId: 'bitcoin',
  name: 'Bitcoin',
  currency: 'EUR',
};
// Held by nobody in this fixture: it exists only to prove the price scoping filters.
const ASSET_ORPHAN = { ...ASSET_ETF, id: 'asset-orphan', userId: THEIRS, name: 'Someone else' };

const ACCOUNTS = [
  {
    id: 'acc-pea',
    userId: MINE,
    name: 'PEA',
    type: 'pea',
    institution: 'Boursorama',
    currency: 'EUR',
    syncMode: 'manual',
    connectorMeta: null,
    archivedAt: null,
    openedAt: new Date('2019-04-01T00:00:00.000Z'),
    costBasis: null,
    loanOriginalPrincipal: null,
    loanRatePct: null,
    loanTermMonths: null,
    linkedAccountId: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    details: null,
    createdAt: new Date('2019-04-01T00:00:00.000Z'),
    holdings: [
      { id: 'h1', asset: ASSET_ETF, quantity: new Dec('12.5'), costBasis: new Dec('1234.56') },
    ],
    manualBalances: [],
    transactions: [
      {
        id: 't1',
        date: new Date('2024-03-02T00:00:00.000Z'),
        amount: new Dec('-500.00'),
        currency: 'EUR',
        label: 'Versement',
        type: 'transfer',
        categoryId: 'cat-epargne',
        source: null,
      },
    ],
    // A line the user deleted: the row is gone, this gravestone is all that is left of it.
    deletedTransactions: [
      {
        id: 'd1',
        dedupHash: '2024-02-01|-19.9|abonnement',
        deletedAt: new Date('2024-04-05T10:00:00.000Z'),
      },
      {
        id: 'd2',
        dedupHash: 'manual:5f0c4f6e-2b4a-4a1b-9f0e-0f1c2d3e4a5b',
        deletedAt: new Date('2024-04-06T10:00:00.000Z'),
      },
    ],
    trades: [
      {
        id: 'tr1',
        asset: ASSET_ETF,
        isin: 'IE00B4L5Y983',
        securityName: 'iShares Core MSCI World',
        date: new Date('2024-03-02T00:00:00.000Z'),
        side: 'buy',
        quantity: new Dec('6.00000000'),
        unitPrice: new Dec('82.4100'),
        amount: new Dec('494.46'),
        fee: new Dec('1.95'),
        currency: 'EUR',
        source: 'manual',
      },
    ],
  },
  {
    id: 'acc-maison',
    userId: MINE,
    name: 'Maison',
    type: 'real_estate',
    institution: null,
    currency: 'EUR',
    syncMode: 'manual',
    connectorMeta: null,
    archivedAt: null,
    openedAt: new Date('2021-06-15T00:00:00.000Z'),
    costBasis: new Dec('310000.00'),
    loanOriginalPrincipal: null,
    loanRatePct: null,
    loanTermMonths: null,
    linkedAccountId: null,
    realEstateKind: 'residence_principale',
    areaSqm: 92,
    address: '12 rue des Lilas',
    builtYear: 1974,
    details: { dpe: 'D' },
    createdAt: new Date('2021-06-15T00:00:00.000Z'),
    holdings: [],
    manualBalances: [
      {
        id: 'b1',
        date: new Date('2024-01-01T00:00:00.000Z'),
        balance: new Dec('325000.00'),
        currency: 'EUR',
      },
    ],
    transactions: [],
    deletedTransactions: [],
    trades: [
      // Asset-less lot (a fully sold line keeps only its ISIN), plus a crypto lot whose
      // asset is reachable through a trade and nothing else.
      {
        id: 'tr2',
        asset: ASSET_BTC,
        isin: null,
        securityName: 'Bitcoin',
        date: new Date('2023-11-04T00:00:00.000Z'),
        side: 'buy',
        quantity: new Dec('0.05000000'),
        unitPrice: new Dec('31000.00000000'),
        amount: new Dec('1550.00'),
        fee: null,
        currency: 'EUR',
        source: 'manual',
      },
    ],
  },
  {
    id: 'acc-pret',
    userId: MINE,
    name: 'Pret immobilier',
    type: 'loan',
    institution: 'CIC',
    currency: 'EUR',
    syncMode: 'manual',
    connectorMeta: null,
    archivedAt: new Date('2025-02-01T09:30:00.000Z'),
    openedAt: new Date('2021-06-15T00:00:00.000Z'),
    costBasis: null,
    loanOriginalPrincipal: new Dec('240000.00'),
    loanRatePct: new Dec('1.2500'),
    loanTermMonths: 300,
    linkedAccountId: 'acc-maison',
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    details: null,
    createdAt: new Date('2021-06-15T00:00:00.000Z'),
    holdings: [],
    manualBalances: [],
    transactions: [],
    deletedTransactions: [],
    trades: [],
  },
  // Never reachable: a different user's account.
  {
    id: 'acc-theirs',
    userId: THEIRS,
    name: 'Compte du voisin',
    type: 'checking',
    institution: null,
    currency: 'EUR',
    syncMode: 'manual',
    connectorMeta: null,
    archivedAt: null,
    openedAt: null,
    costBasis: null,
    loanOriginalPrincipal: null,
    loanRatePct: null,
    loanTermMonths: null,
    linkedAccountId: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    details: null,
    createdAt: new Date('2020-01-01T00:00:00.000Z'),
    holdings: [{ id: 'h9', asset: ASSET_ORPHAN, quantity: new Dec('3'), costBasis: null }],
    manualBalances: [],
    transactions: [],
    deletedTransactions: [],
    trades: [],
  },
];

const PRICES = [
  {
    assetId: 'asset-etf',
    date: new Date('2024-03-01T00:00:00.000Z'),
    price: new Dec('82.4100'),
    currency: 'EUR',
  },
  {
    assetId: 'asset-etf',
    date: new Date('2024-03-02T00:00:00.000Z'),
    price: new Dec('82.9000'),
    currency: 'EUR',
  },
  {
    assetId: 'asset-btc',
    date: new Date('2024-03-01T00:00:00.000Z'),
    price: new Dec('58000.00000000'),
    currency: 'EUR',
  },
  // Belongs to the other user's asset: must never surface.
  {
    assetId: 'asset-orphan',
    date: new Date('2024-03-01T00:00:00.000Z'),
    price: new Dec('1.0000'),
    currency: 'EUR',
  },
];

/**
 * A fake Prisma that honours the `userId` and `assetId in` filters rather than ignoring
 * them, so "another user's rows never appear" is proven by the query and not by the
 * fixture happening to hold nothing else.
 */
function makeService() {
  const prisma = {
    user: {
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id === MINE
            ? {
                investorProfile: { birthYear: 1986, homeowner: true },
                preferences: { palette: 'foret', theme: 'dark', privacyMode: false },
              }
            : { investorProfile: null, preferences: null },
        ),
      ),
    },
    category: {
      findMany: vi.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          [
            { id: 'cat-epargne', userId: MINE, name: 'Epargne', parentId: null },
            { id: 'cat-livret', userId: MINE, name: 'Livret A', parentId: 'cat-epargne' },
            { id: 'cat-theirs', userId: THEIRS, name: 'Courses', parentId: null },
          ].filter((c) => c.userId === where.userId),
        ),
      ),
    },
    account: {
      findMany: vi.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(ACCOUNTS.filter((a) => a.userId === where.userId)),
      ),
    },
    netWorthSnapshot: {
      findMany: vi.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          [
            {
              userId: MINE,
              date: new Date('2024-03-01T00:00:00.000Z'),
              gross: new Dec('336234.56'),
              liabilities: new Dec('210000.00'),
              net: new Dec('126234.56'),
              breakdown: { immobilier: '325000.00' },
            },
            {
              userId: THEIRS,
              date: new Date('2024-03-01T00:00:00.000Z'),
              gross: new Dec('1.00'),
              liabilities: new Dec('0.00'),
              net: new Dec('1.00'),
              breakdown: null,
            },
          ].filter((s) => s.userId === where.userId),
        ),
      ),
    },
    userAchievement: {
      findMany: vi.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          [
            {
              userId: MINE,
              key: 'data_exported',
              unlockedAt: new Date('2024-02-01T08:00:00.000Z'),
              seenAt: null,
            },
            {
              userId: THEIRS,
              key: 'first_account',
              unlockedAt: new Date('2024-02-01T08:00:00.000Z'),
              seenAt: null,
            },
          ].filter((a) => a.userId === where.userId),
        ),
      ),
    },
    priceHistory: {
      findMany: vi.fn(({ where }: { where: { assetId: { in: string[] } } }) =>
        Promise.resolve(PRICES.filter((p) => where.assetId.in.includes(p.assetId))),
      ),
    },
  };
  const service = new DataIoService(prisma as unknown as PrismaService);
  return { service, prisma };
}

const DERIVED_KEYS = ['snapshots', 'prices', 'achievements'] as const;

describe('DataIoService.export', () => {
  it('carries what is lost forever in both scopes', async () => {
    const { service } = makeService();
    for (const scope of ['personal', 'full'] as const) {
      const out = await service.export(MINE, scope);

      expect(out.schemaVersion).toBe(2);
      expect(out.scope).toBe(scope);
      expect(out.investorProfile).toEqual({ birthYear: 1986, homeowner: true });
      expect(out.preferences).toEqual({
        palette: 'foret',
        theme: 'dark',
        privacyMode: false,
      });
      expect(out.categories).toEqual([
        { name: 'Epargne', parentName: null },
        { name: 'Livret A', parentName: 'Epargne' },
      ]);
      expect(out.accounts.map((a) => a.name)).toEqual(['PEA', 'Maison', 'Pret immobilier']);
    }
  });

  it('exports the hand-entered account columns, the property link included', async () => {
    const { service } = makeService();
    const out = await service.export(MINE, 'personal');

    const maison = out.accounts.find((a) => a.name === 'Maison')!;
    expect(maison.realEstateKind).toBe('residence_principale');
    expect(maison.areaSqm).toBe(92);
    expect(maison.address).toBe('12 rue des Lilas');
    expect(maison.builtYear).toBe(1974);
    expect(maison.details).toEqual({ dpe: 'D' });
    expect(maison.openedAt).toBe('2021-06-15');
    expect(maison.costBasis).toBe('310000.00');

    const pret = out.accounts.find((a) => a.name === 'Pret immobilier')!;
    // An id would mean nothing to a restore: the link travels as the account's name.
    expect(pret.linkedAccountName).toBe('Maison');
    expect(pret.loanOriginalPrincipal).toBe('240000.00');
    expect(pret.loanRatePct).toBe('1.2500');
    expect(pret.loanTermMonths).toBe(300);
    expect(pret.archivedAt).toBe('2025-02-01T09:30:00.000Z');
  });

  it('exports trades under their account, amounts as strings', async () => {
    const { service } = makeService();
    const out = await service.export(MINE, 'personal');

    const trades = out.accounts.find((a) => a.name === 'PEA')!.trades;
    expect(trades).toEqual([
      {
        asset: {
          kind: 'etf',
          isin: 'IE00B4L5Y983',
          ticker: 'IWDA',
          coingeckoId: null,
          name: 'iShares Core MSCI World',
          currency: 'EUR',
        },
        isin: 'IE00B4L5Y983',
        securityName: 'iShares Core MSCI World',
        date: '2024-03-02',
        side: 'buy',
        quantity: '6.00000000',
        unitPrice: '82.4100',
        amount: '494.46',
        fee: '1.95',
        currency: 'EUR',
        source: 'manual',
      },
    ]);
    // Never through Number(): the string keeps every decimal the column holds.
    for (const v of [trades[0].quantity, trades[0].unitPrice, trades[0].amount]) {
      expect(typeof v).toBe('string');
    }
  });

  it('carries the deletions in personal: nothing recomputes a removal', async () => {
    const { service } = makeService();
    for (const scope of ['personal', 'full'] as const) {
      const out = await service.export(MINE, scope);
      const pea = out.accounts.find((a) => a.name === 'PEA')!;
      expect(pea.deletedTransactions).toEqual([
        { dedupHash: '2024-02-01|-19.9|abonnement', deletedAt: '2024-04-05T10:00:00.000Z' },
        {
          dedupHash: 'manual:5f0c4f6e-2b4a-4a1b-9f0e-0f1c2d3e4a5b',
          deletedAt: '2024-04-06T10:00:00.000Z',
        },
      ]);
      // An account nobody deleted anything on carries the key, empty.
      expect(out.accounts.find((a) => a.name === 'Maison')!.deletedTransactions).toEqual([]);
    }
  });

  it('leaves every recomputable table out of personal', async () => {
    const { service, prisma } = makeService();
    const out = await service.export(MINE, 'personal');

    for (const key of DERIVED_KEYS) {
      expect(key in out).toBe(false);
      expect(out[key]).toBeUndefined();
    }
    // Absent, not merely empty: the queries are not even run.
    expect(prisma.netWorthSnapshot.findMany).not.toHaveBeenCalled();
    expect(prisma.userAchievement.findMany).not.toHaveBeenCalled();
    expect(prisma.priceHistory.findMany).not.toHaveBeenCalled();
  });

  it('adds the recomputable tables in full, and only those', async () => {
    const { service } = makeService();
    const personal = await service.export(MINE, 'personal');
    const full = await service.export(MINE, 'full');

    expect(
      Object.keys(full)
        .filter((k) => !(k in personal))
        .sort(),
    ).toEqual(['achievements', 'prices', 'snapshots']);
    expect(full.accounts).toEqual(personal.accounts);
    expect(full.snapshots).toEqual([
      {
        date: '2024-03-01',
        gross: '336234.56',
        liabilities: '210000.00',
        net: '126234.56',
        breakdown: { immobilier: '325000.00' },
      },
    ]);
    expect(full.achievements).toEqual([
      { key: 'data_exported', unlockedAt: '2024-02-01T08:00:00.000Z', seenAt: null },
    ]);
  });

  it('limits prices to the assets the user reaches, through a holding or a trade', async () => {
    const { service, prisma } = makeService();
    const out = await service.export(MINE, 'full');

    const asked = prisma.priceHistory.findMany.mock.calls[0]![0].where.assetId.in;
    expect([...asked].sort()).toEqual(['asset-btc', 'asset-etf']);

    expect(out.prices!.map((p) => p.asset.name).sort()).toEqual([
      'Bitcoin',
      'iShares Core MSCI World',
    ]);
    // Bitcoin is held by no holding: it is reachable only through a trade.
    expect(out.prices!.find((p) => p.asset.coingeckoId === 'bitcoin')!.points).toEqual([
      { date: '2024-03-01', price: '58000.00000000', currency: 'EUR' },
    ]);
    expect(out.prices!.find((p) => p.asset.ticker === 'IWDA')!.points).toEqual([
      { date: '2024-03-01', price: '82.4100', currency: 'EUR' },
      { date: '2024-03-02', price: '82.9000', currency: 'EUR' },
    ]);
  });

  it("never lets another user's rows into the payload", async () => {
    const { service } = makeService();
    const out = await service.export(MINE, 'full');
    const serialised = JSON.stringify(out);

    for (const trace of ['Compte du voisin', 'Someone else', 'asset-orphan', 'Courses', THEIRS]) {
      expect(serialised).not.toContain(trace);
    }
    expect(out.snapshots).toHaveLength(1);
    expect(out.achievements).toHaveLength(1);
  });

  it('scopes prices per reader rather than per table', async () => {
    const { service } = makeService();
    // The same PriceHistory table, seen from the other side: each reader gets their own
    // assets and nothing more, which is the whole point of the filter.
    const out = await service.export(THEIRS, 'full');
    expect(out.prices!.map((p) => p.asset.name)).toEqual(['Someone else']);
    expect(out.prices![0]!.points).toEqual([
      { date: '2024-03-01', price: '1.0000', currency: 'EUR' },
    ]);
    expect(JSON.stringify(out)).not.toContain('iShares');
  });
});

describe('DataIoController.export', () => {
  function makeController() {
    const { service, prisma } = makeService();
    const achievements = { record: vi.fn().mockResolvedValue(undefined) };
    const controller = new DataIoController(
      service,
      achievements as unknown as AchievementsService,
    );
    return { controller, achievements, prisma };
  }

  const user = { id: MINE } as AuthUser;

  it('honours scope=full', async () => {
    const { controller } = makeController();
    const out = (await controller.export(user, 'full')) as DataExport;
    expect(out.scope).toBe('full');
    expect(out.prices).toBeDefined();
  });

  it.each([undefined, '', 'personal', 'FULL', 'everything', 'full ', '1'])(
    'falls back to personal for scope=%p',
    async (scope) => {
      const { controller } = makeController();
      const out = (await controller.export(user, scope)) as DataExport;
      expect(out.scope).toBe('personal');
      for (const key of DERIVED_KEYS) expect(key in out).toBe(false);
    },
  );

  it('records the backup achievement whatever the scope', async () => {
    const { controller, achievements } = makeController();
    await controller.export(user, 'full');
    expect(achievements.record).toHaveBeenCalledWith(MINE, 'data_exported');
  });
});
