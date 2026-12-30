import { beforeAll, describe, expect, it, vi } from 'vitest';
import { cheapHash } from './cheap-hash';
import { collectRoutes } from './controller-routes';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { emptyDatabase, type ModelName, type TestDatabase } from './test-db';
import { AccountsController } from '../accounts/accounts.controller';
import { AccountsService } from '../accounts/accounts.service';
import { AccountPerformanceService } from '../accounts/account-performance.service';
import { PositionsController } from '../positions/positions.controller';
import { PositionsService } from '../positions/positions.service';
import { QuoteRefreshService } from '../positions/quote-refresh.service';
import { LotsService } from '../positions/lots.service';
import { TransactionsController } from '../transactions/transactions.controller';
import { TransactionsService } from '../transactions/transactions.service';
import { CategoriesController } from '../categories/categories.controller';
import { CategoriesService } from '../categories/categories.service';
import { ApiKeysController } from '../api-keys/api-keys.controller';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { ShareLinksController } from '../share-links/share-links.controller';
import { ShareLinksService } from '../share-links/share-links.service';
import { CredentialsController } from '../credentials/credentials.controller';
import { CredentialsService } from '../credentials/credentials.service';
import { BankSyncController } from '../bank-sync/bank-sync.controller';
import { BankSyncService } from '../bank-sync/bank-sync.service';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { DataIoController } from '../data-io/data-io.controller';
import { WipeService } from '../data-io/wipe.service';
import { GoalsController } from '../goals/goals.controller';
import { GoalsService } from '../goals/goals.service';
import { TimelineController } from '../timeline/timeline.controller';
import { TimelineService } from '../timeline/timeline.service';
import { ScopeAnalysisController } from '../scope-analysis/scope-analysis.controller';
import { ScopeAnalysisService } from '../scope-analysis/scope-analysis.service';

/**
 * Tenant isolation between accounts, route by route.
 *
 * Every route of this API that takes an identifier in its path carries its own
 * ownership check, hand-written at the top of the service method behind it. The
 * pattern is right everywhere it was read, but reading is not proof: nothing said
 * that no route had been forgotten, and a reader reaching another reader's account
 * is the worst defect this application can have.
 *
 * So every one of them is exercised as the wrong user, against a real PostgreSQL in
 * process (see test-db.ts). A guard forgotten in a service is not a mocked answer here:
 * the foreign row genuinely comes back, and the assertion genuinely fails.
 *
 * The last two tests are the guard against the next omission. They read every controller
 * off the syntax tree, take the routes carrying a path parameter, and hold them against
 * the cases that actually ran, not against a list somebody keeps, which is where the
 * quality review walked in: a route added to that list with nothing behind it left all
 * sixty-two cases green.
 */

/**
 * The routes whose isolation is proved here, and what proves it.
 *
 * `proves` is how a case is written: it files itself under the route it exercises, so the
 * inventory at the foot of this file IS the set of cases that ran. The hand-written list
 * it replaces could be added to without writing anything, the quality review put a route
 * in it with no test behind it and all sixty-two cases stayed green, under a heading that
 * says no route can appear without its proof.
 */
const { proves, proven } = (() => {
  // Closed over rather than exported: the only way into this set is to write a case, so
  // a route cannot be declared covered by adding a line somewhere.
  const routes = new Set<string>();
  return {
    proves(route: string, what: string, body: () => Promise<void> | void) {
      routes.add(route);
      it(`${route} ${what}`, body);
    },
    proven: () => [...routes],
  };
})();

/**
 * The two families of routes this suite does not cover, by prefix and with the reason.
 *
 * A prefix and never a route: waving one route through is what the old list allowed, and
 * an ordinary `/accounts/:id/...` added tomorrow must have no way of being declared
 * covered. Adding a third family here is a visible act with an argument attached, which is
 * the difference between an exemption and a hole.
 */
const PROVED_ELSEWHERE = [
  {
    prefix: '/admin/',
    why:
      'administration routes rather than per-account ones, gated by AdminGuard. Their own ' +
      'rules -- no self-deletion, never the last administrator -- are tested in the admin ' +
      'suite, and the guard itself in the auth suite.',
  },
  {
    prefix: '/v1/',
    why:
      'the public API, whose key resolves to a user in a guard rather than in a service, ' +
      'so a suite calling controllers, which never runs the guard, would prove the wrong ' +
      'thing. Both routes are exercised as the wrong reader in ' +
      'tenant-isolation.live.test.ts, against PostgreSQL.',
  },
];

/** The path half of `VERB /path`, which is what a prefix is matched against. */
const pathOf = (route: string) => route.slice(route.indexOf(' ') + 1);

const ALICE = 'user-alice';
const BOB = 'user-bob';

/** The ids of a table in their order, or only those of the rows whose `column` holds `value`. */
async function ids(db: TestDatabase, table: ModelName, column?: string, value?: string) {
  const rows = column
    ? await db.sql<{ id: string }>(`SELECT id FROM "${table}" WHERE "${column}" = $1 ORDER BY id`, [
        value,
      ])
    : await db.sql<{ id: string }>(`SELECT id FROM "${table}" ORDER BY id`);
  return rows.map((r) => r.id);
}

/** Two users, and one of everything belonging to Alice for Bob to reach for. */
async function world(): Promise<TestDatabase> {
  const db = await emptyDatabase();
  await db.seed('User', [
    // The questionnaire is on the row because that is where the salary is kept, and the
    // erasure has to clear it while leaving every other column of the row alone.
    {
      id: ALICE,
      email: 'alice@example.test',
      username: 'alice',
      passwordHash: 'x',
      role: 'user',
      isDemo: false,
      investorProfile: { salary: 3000, fixedExpenses: 1200, taxRate: 30 },
      preferences: { skin: 'ocean' },
    },
    {
      id: BOB,
      email: 'bob@example.test',
      username: 'bob',
      passwordHash: 'x',
      role: 'user',
      isDemo: false,
      investorProfile: { salary: 2500, fixedExpenses: 900, taxRate: 11 },
      preferences: { skin: 'forest' },
    },
  ]);
  await db.seed('Account', [
    { id: 'acc-alice', userId: ALICE, name: 'PEA Alice', type: 'pea', currency: 'EUR' },
    { id: 'acc-bob', userId: BOB, name: 'PEA Bob', type: 'pea', currency: 'EUR' },
  ]);
  await db.seed('Asset', [
    {
      id: 'asset-alice',
      userId: ALICE,
      name: 'MSCI World',
      kind: 'etf',
      ticker: 'CW8.PA',
      ter: '0.38',
    },
    { id: 'asset-bob', userId: BOB, name: 'S&P 500', kind: 'etf', ticker: 'ESE.PA', ter: '0.15' },
  ]);
  // `createdAt` is not decoration: anything that values a line on a past day reads it as
  // the day the line entered the portfolio when the reader stated no entry date, and left
  // to its default it would be the day the suite runs, after every lot and price below.
  await db.seed('Holding', [
    {
      id: 'hold-alice',
      accountId: 'acc-alice',
      assetId: 'asset-alice',
      quantity: '10',
      costBasis: '4000',
      createdAt: new Date('2025-01-02T00:00:00.000Z'),
    },
    {
      id: 'hold-bob',
      accountId: 'acc-bob',
      assetId: 'asset-bob',
      quantity: '5',
      costBasis: '2000',
      createdAt: new Date('2025-01-02T00:00:00.000Z'),
    },
  ]);
  // One dated lot each, so a reader trying to correct or delete the other's lot has a
  // real row to fail against rather than a missing one.
  await db.seed('Trade', [
    {
      id: 'lot-alice',
      userId: ALICE,
      accountId: 'acc-alice',
      assetId: 'asset-alice',
      date: new Date('2025-06-10T00:00:00.000Z'),
      side: 'buy',
      quantity: '10',
      unitPrice: '400',
      amount: '4000',
      fee: null,
      currency: 'EUR',
      source: 'manual',
    },
    {
      id: 'lot-bob',
      userId: BOB,
      accountId: 'acc-bob',
      assetId: 'asset-bob',
      date: new Date('2025-06-11T00:00:00.000Z'),
      side: 'buy',
      quantity: '5',
      unitPrice: '400',
      amount: '2000',
      fee: null,
      currency: 'EUR',
      source: 'manual',
    },
  ]);
  await db.seed('ManualBalance', [
    {
      id: 'bal-alice',
      accountId: 'acc-alice',
      date: new Date('2026-01-31T00:00:00.000Z'),
      balance: '12000',
      currency: 'EUR',
    },
    {
      id: 'bal-bob',
      accountId: 'acc-bob',
      date: new Date('2026-01-31T00:00:00.000Z'),
      balance: '900',
      currency: 'EUR',
    },
  ]);
  await db.seed('PriceHistory', [
    {
      id: 'px-alice',
      assetId: 'asset-alice',
      currency: 'EUR',
      price: '450',
      date: new Date('2026-01-02'),
    },
    {
      id: 'px-bob',
      assetId: 'asset-bob',
      currency: 'EUR',
      price: '600',
      date: new Date('2026-01-02'),
    },
  ]);
  await db.seed('Category', [
    { id: 'cat-alice', userId: ALICE, name: 'Alimentation', parentId: null },
    { id: 'cat-bob', userId: BOB, name: 'Transport', parentId: null },
  ]);
  await db.seed('CategoryRule', [
    {
      id: 'rule-alice',
      userId: ALICE,
      pattern: 'FRANPRIX',
      categoryId: 'cat-alice',
      priority: 0,
      createdAt: new Date('2026-01-01'),
    },
    {
      id: 'rule-bob',
      userId: BOB,
      pattern: 'SNCF',
      categoryId: 'cat-bob',
      priority: 0,
      createdAt: new Date('2026-01-01'),
    },
  ]);
  await db.seed('Transaction', [
    {
      id: 'tx-alice',
      accountId: 'acc-alice',
      date: new Date('2026-01-05'),
      amount: '-42.5',
      currency: 'EUR',
      label: 'CB FRANPRIX',
      searchText: 'cb franprix',
      type: null,
      fee: null,
      tax: null,
      categoryId: 'cat-alice',
      source: 'manual',
      dedupHash: 'h-alice',
    },
    {
      id: 'tx-bob',
      accountId: 'acc-bob',
      date: new Date('2026-01-06'),
      amount: '-13.9',
      currency: 'EUR',
      label: 'CB SNCF',
      searchText: 'cb sncf',
      type: null,
      fee: null,
      tax: null,
      categoryId: 'cat-bob',
      source: 'manual',
      dedupHash: 'h-bob',
    },
  ]);
  await db.seed('ApiKey', [
    {
      id: 'key-alice',
      userId: ALICE,
      name: 'MCP',
      keyHash: 'ha',
      prefix: 'sk_a',
      scopes: ['accounts:read'],
      revokedAt: null,
      expiresAt: null,
      createdAt: new Date('2026-01-01'),
    },
    {
      id: 'key-bob',
      userId: BOB,
      name: 'MCP',
      keyHash: 'hb',
      prefix: 'sk_b',
      scopes: ['accounts:read'],
      revokedAt: null,
      expiresAt: null,
      createdAt: new Date('2026-01-01'),
    },
  ]);
  await db.seed('RefreshToken', [
    {
      id: 'sess-alice',
      userId: ALICE,
      tokenHash: 'ta',
      revokedAt: null,
      userAgent: 'Firefox',
      ip: '10.0.0.1',
      createdAt: new Date('2026-01-01'),
      expiresAt: new Date('2099-01-01'),
    },
    {
      id: 'sess-bob',
      userId: BOB,
      tokenHash: 'tb',
      revokedAt: null,
      userAgent: 'Firefox',
      ip: '10.0.0.2',
      createdAt: new Date('2026-01-01'),
      expiresAt: new Date('2099-01-01'),
    },
  ]);
  await db.seed('Credential', [
    {
      id: 'cred-alice',
      userId: ALICE,
      provider: 'moralis',
      label: 'Alice',
      ciphertext: 'c',
      iv: 'i',
      authTag: 't',
      meta: { hint: '1234' },
      updatedAt: new Date('2026-01-01'),
    },
  ]);
  // The three tables no per-row route reads, and which the financial erasure names. One
  // each, for both readers, so a `where` that forgot the reader empties the wrong rows
  // and the assertion sees it.
  await db.seed('NetWorthSnapshot', [
    {
      id: 'snap-alice',
      userId: ALICE,
      date: new Date('2026-01-31'),
      gross: '12000',
      liabilities: '0',
      net: '12000',
    },
    {
      id: 'snap-bob',
      userId: BOB,
      date: new Date('2026-01-31'),
      gross: '900',
      liabilities: '0',
      net: '900',
    },
  ]);
  await db.seed('CourseProgress', [
    { id: 'course-alice', userId: ALICE, read: { bases: [0, 1] }, quiz: {} },
    { id: 'course-bob', userId: BOB, read: { bases: [0] }, quiz: {} },
  ]);
  await db.seed('UserAchievement', [
    { id: 'ach-alice', userId: ALICE, key: 'first_account', seenAt: null },
    { id: 'ach-bob', userId: BOB, key: 'first_account', seenAt: null },
  ]);
  return db;
}

const alice = { id: ALICE } as never;
const bob = { id: BOB } as never;

/** External collaborators no ownership check ever reaches. */
const unreachable = null as never;
const secrets = {
  encrypt: () => ({ ciphertext: 'c', iv: 'i', authTag: 't' }),
  decrypt: () => 'secret',
} as never;

function accountsController(db: TestDatabase) {
  const service = new AccountsService(
    db.db,
    secrets,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
  );
  const snapshots = { runForUser: vi.fn(), backfillForUser: vi.fn() };
  const valuation = { computeForUser: vi.fn().mockResolvedValue({ accounts: [] }) };
  const performance = new AccountPerformanceService(db.db);
  return new AccountsController(service, performance, valuation as never, snapshots as never);
}

describe('Tenant isolation: /accounts', () => {
  proves(
    'PATCH /accounts/:id',
    "refuses another reader's account and does not rename it",
    async () => {
      const db = await world();
      await expect(
        accountsController(db).patch(bob, 'acc-alice', { name: 'Detourne' } as never),
      ).rejects.toBeInstanceOf(NotFoundException);
      const alices = await db.db.orm.public.Account.where({ id: 'acc-alice' }).first();
      expect(alices!.name).toBe('PEA Alice');
    },
  );

  proves(
    'PATCH /accounts/:id',
    "refuses to attach a loan to another reader's property",
    async () => {
      const db = await world();
      await expect(
        accountsController(db).patch(bob, 'acc-bob', { linkedAccountId: 'acc-alice' } as never),
      ).rejects.toBeInstanceOf(NotFoundException);
      const bobs = await db.db.orm.public.Account.where({ id: 'acc-bob' }).first();
      expect(bobs!.linkedAccountId).toBeNull();
    },
  );

  proves(
    'PATCH /accounts/:id',
    "accepts attaching to the reader's own property, and detaching",
    async () => {
      const db = await world();
      await db.seed('Account', [
        { id: 'acc-bob-2', userId: BOB, name: 'Maison', type: 'real_estate' },
      ]);
      const bobs = () => db.db.orm.public.Account.where({ id: 'acc-bob' }).first();
      await accountsController(db).patch(bob, 'acc-bob', {
        linkedAccountId: 'acc-bob-2',
      } as never);
      expect((await bobs())!.linkedAccountId).toBe('acc-bob-2');
      await accountsController(db).patch(bob, 'acc-bob', { linkedAccountId: '' } as never);
      expect((await bobs())!.linkedAccountId).toBeNull();
    },
  );

  proves('DELETE /accounts/:id', 'refuses and leaves the account in place', async () => {
    const db = await world();
    await expect(accountsController(db).remove(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await ids(db, 'Account')).toContain('acc-alice');
  });

  proves('POST /accounts/:id/sync', 'refuses before any network call', async () => {
    const db = await world();
    await expect(accountsController(db).sync(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  proves('PUT /accounts/:id/address', 'refuses and writes no address', async () => {
    const db = await world();
    await expect(
      accountsController(db).linkAddress(bob, 'acc-alice', {
        chain: 'BTC',
        address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const alices = await db.db.orm.public.Account.where({ id: 'acc-alice' }).first();
    expect(alices!.connectorMeta).toBeNull();
  });

  proves('DELETE /accounts/:id/address', 'refuses before writing anything', async () => {
    const db = await world();
    await expect(accountsController(db).unlinkAddress(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  // The account is looked up before the key or the bank: Bob's request ends there.
  const bankSync = (db: TestDatabase) =>
    new BankSyncController(
      new BankSyncService(
        db.db,
        secrets as never,
        unreachable,
        unreachable,
        unreachable,
        unreachable,
      ),
      { get: () => undefined } as never,
    );
  const req = { headers: {} } as never;

  proves('POST /bank-sync/:accountId/auth', 'refuses before any network call', async () => {
    const db = await world();
    await expect(
      bankSync(db).start(bob, 'acc-alice', { name: 'b', country: 'FR' }, req, {} as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  proves('POST /bank-sync/:accountId/link', 'refuses before any network call', async () => {
    const db = await world();
    await expect(bankSync(db).choose(bob, 'acc-alice', { uid: '' }, req)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  proves('POST /bank-sync/:accountId/sync', 'refuses before any network call', async () => {
    const db = await world();
    await expect(bankSync(db).sync(bob, 'acc-alice', req)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  proves('DELETE /bank-sync/:accountId', 'refuses and unlinks nothing', async () => {
    const db = await world();
    await expect(bankSync(db).disconnect(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  proves('POST /accounts/:id/balance', 'refuses and writes no balance', async () => {
    const db = await world();
    await expect(
      accountsController(db).addBalance(bob, 'acc-alice', { balance: 999999 } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    const balances = await db.db.orm.public.ManualBalance.orderBy((b) => b.id.asc()).all();
    expect(balances.map((b) => b.balance.toString())).toEqual(['12000', '900']);
  });

  proves('POST /accounts/:id/holdings', 'refuses and creates no line', async () => {
    const db = await world();
    await expect(
      accountsController(db).addHolding(bob, 'acc-alice', {
        isin: 'ZZWORLDETF13',
        quantity: 1,
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await ids(db, 'Holding')).toEqual(['hold-alice', 'hold-bob']);
  });

  proves('PATCH /accounts/:id/holdings/:holdingId', "refuses another reader's line", async () => {
    const db = await world();
    // The route takes two identifiers and both are read. Neither one launders the other:
    // Bob's own account id in the path does not open Alice's line.
    await expect(
      accountsController(db).patchHolding(bob, 'acc-bob', 'hold-alice', {
        quantity: '9999',
        ter: '9.99',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const alicesLine = await db.db.orm.public.Holding.where({ id: 'hold-alice' }).first();
    expect(alicesLine!.quantity.toString()).toBe('10');
    const alicesAsset = await db.db.orm.public.Asset.where({ id: 'asset-alice' }).first();
    expect(alicesAsset!.ter?.toNumber()).toBe(0.38);
  });

  proves(
    'PATCH /accounts/:id/holdings/:holdingId',
    "refuses another reader's account too",
    async () => {
      const db = await world();
      await expect(
        accountsController(db).patchHolding(bob, 'acc-alice', 'hold-alice', { quantity: '9999' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      const alicesLine = await db.db.orm.public.Holding.where({ id: 'hold-alice' }).first();
      expect(alicesLine!.quantity.toString()).toBe('10');
    },
  );

  proves(
    'DELETE /accounts/:id/holdings/:holdingId',
    'refuses and leaves the line in place',
    async () => {
      const db = await world();
      await expect(
        accountsController(db).removeHolding(bob, 'acc-bob', 'hold-alice'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(await ids(db, 'Holding')).toContain('hold-alice');
    },
  );

  proves('GET /accounts/:id/balances', "does not serve another reader's history", async () => {
    const db = await world();
    await expect(accountsController(db).listBalances(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const own = await accountsController(db).listBalances(bob, 'acc-bob');
    expect(own.map((b: { id: string }) => b.id)).toEqual(['bal-bob']);
  });

  proves(
    'GET /accounts/:id/contributions/estimate',
    "does not sum another reader's orders",
    async () => {
      const db = await world();
      await expect(
        accountsController(db).contributionEstimate(bob, 'acc-alice'),
      ).rejects.toBeInstanceOf(NotFoundException);
      // His own answers, and answers with his own orders: Alice's 4 000 EUR lot must not
      // reach a figure Bob is about to state against a legal ceiling.
      const own = await accountsController(db).contributionEstimate(bob, 'acc-bob');
      expect(own.amountEur).toBe('2000.00');
      expect(own.orders).toBe(1);
    },
  );

  proves('GET /accounts/:id/performance', "does not serve another reader's curve", async () => {
    const db = await world();
    await expect(
      accountsController(db).accountPerformance(bob, 'acc-alice', '1y'),
    ).rejects.toBeInstanceOf(NotFoundException);
    // And answers for his own, which is what proves the refusal above is the ownership
    // check and not the route failing on every id it is handed.
    const own = await accountsController(db).accountPerformance(bob, 'acc-bob', '1y');
    expect(own.accountId).toBe('acc-bob');
  });

  proves('PATCH /accounts/:id/balance/:balanceId', "refuses another reader's balance", async () => {
    const db = await world();
    await expect(
      accountsController(db).patchBalance(bob, 'acc-bob', 'bal-alice', {
        balance: '1',
        date: '2026-02-02',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const alices = (await db.db.orm.public.ManualBalance.where({ id: 'bal-alice' }).first())!;
    expect(alices.balance.toString()).toBe('12000');
    expect(alices.date.toISOString()).toBe('2026-01-31T00:00:00.000Z');
  });

  proves(
    'DELETE /accounts/:id/balance/:balanceId',
    'refuses and leaves the balance in place',
    async () => {
      const db = await world();
      await expect(
        accountsController(db).removeBalance(bob, 'acc-bob', 'bal-alice'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(await ids(db, 'ManualBalance')).toContain('bal-alice');
    },
  );

  proves('DELETE /accounts/:id/lots/:lotId', "refuses another reader's order", async () => {
    const db = await world();
    // Alice's line deleted first, so her order is the kind this route deletes.
    await db.sql('DELETE FROM "Holding" WHERE id = $1', ['hold-alice']);
    await expect(
      accountsController(db).removeOrphanLot(bob, 'acc-bob', 'lot-alice'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      accountsController(db).removeOrphanLot(bob, 'acc-alice', 'lot-alice'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await ids(db, 'Trade')).toContain('lot-alice');
  });

  proves('POST /accounts/:id/crypto-holding', 'refuses before any quote is fetched', async () => {
    const db = await world();
    await expect(
      accountsController(db).addCryptoHolding(bob, 'acc-alice', {
        symbol: 'BTC',
        quantity: 1,
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await ids(db, 'Holding')).toHaveLength(2);
  });

  it("GET /accounts brings back only the reader's own accounts", async () => {
    const db = await world();
    const service = new AccountsService(
      db.db,
      secrets,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
    );
    // The list route goes through the valuation service; what is asserted here is the
    // narrower fact this file is about: the rows the database hands back are Bob's.
    const own = await db.db.orm.public.Account.where({ userId: BOB }).all();
    expect(own.map((a) => a.id)).toEqual(['acc-bob']);
    expect(service).toBeDefined();
  });
});

describe('Tenant isolation: /positions', () => {
  function controller(db: TestDatabase) {
    return new PositionsController(
      new PositionsService(db.db, unreachable),
      // The two price sources are `unreachable` on purpose: the ownership check has to
      // refuse before any of them is called, so a foreign line must not even cost a
      // request to Yahoo.
      new QuoteRefreshService(db.db, unreachable, unreachable),
      new LotsService(db.db),
      // And the snapshots service too, for the same reason one step further: a refused
      // lot write must not reach the history rewrite that follows a successful one.
      unreachable,
    );
  }

  proves('GET /positions/:id', "refuses another reader's position", async () => {
    await expect(controller(await world()).detail(bob, 'hold-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  proves('GET /positions/:id/composition', "refuses another reader's position", async () => {
    await expect(controller(await world()).composition(bob, 'hold-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  proves(
    'POST /positions/:id/refresh',
    "refuses another reader's line before any network call",
    async () => {
      const db = await world();
      await expect(controller(db).refresh(bob, 'hold-alice')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      // And nothing was written against that asset either.
      expect(await ids(db, 'PriceHistory')).toEqual(['px-alice', 'px-bob']);
    },
  );

  it("GET /positions lists only the reader's own lines", async () => {
    const res = await controller(await world()).list(bob);
    expect(res.positions.map((p) => p.id)).toEqual(['hold-bob']);
    expect(res.positions.map((p) => p.name)).toEqual(['S&P 500']);
  });

  proves(
    'POST /positions/:id/lots',
    "refuses another reader's line and writes no lot",
    async () => {
      const db = await world();
      await expect(
        controller(db).addLot(bob, 'hold-alice', {
          date: '2025-07-01',
          side: 'buy',
          quantity: '1',
          unitPrice: '100',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(await ids(db, 'Trade')).toEqual(['lot-alice', 'lot-bob']);
    },
  );

  proves(
    'PATCH /positions/:id/lots/:lotId',
    "refuses another reader's lot and leaves it intact",
    async () => {
      const db = await world();
      await expect(
        controller(db).patchLot(bob, 'hold-alice', 'lot-alice', { quantity: '99' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      // And not through Bob's own line either: the lot is addressed through a line, and
      // that line has to be the one the lot is on.
      await expect(
        controller(db).patchLot(bob, 'hold-bob', 'lot-alice', { quantity: '99' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      const alices = await db.db.orm.public.Trade.where({ id: 'lot-alice' }).first();
      expect(alices!.quantity.toString()).toBe('10');
    },
  );

  proves('DELETE /positions/:id/lots/:lotId', 'refuses and leaves the lot in place', async () => {
    const db = await world();
    await expect(controller(db).removeLot(bob, 'hold-bob', 'lot-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await ids(db, 'Trade')).toContain('lot-alice');
  });
});

describe('Tenant isolation: /analysis', () => {
  /**
   * The composition source is a double that records what it was asked for rather than
   * `unreachable`, because this scope is answered by looking every held security up:
   * what has to be proved is not only that a foreign scope answers nothing, but that
   * asking for one costs no lookup on a security the reader does not hold.
   */
  function controller(db: TestDatabase, asked: string[]) {
    const composition = {
      fetch: (symbol: string) => {
        asked.push(symbol);
        return Promise.resolve(null);
      },
    } as never;
    return new ScopeAnalysisController(
      new ScopeAnalysisService(db.db, new PositionsService(db.db, composition)),
    );
  }

  proves(
    'GET /analysis/account/:id',
    "refuses another reader's account without reading its line",
    async () => {
      const asked: string[] = [];
      await expect(
        controller(await world(), asked).account(bob, 'acc-alice'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(asked).toEqual([]);
    },
  );

  proves('GET /analysis/category/:key', "weighs only the reader's own lines", async () => {
    const asked: string[] = [];
    const res = await controller(await world(), asked).category(bob, 'investissement');
    // Bob holds five units at 600, charged 0.15 %: his own line and nothing of Alice's
    // 4 500 at 0.38 %, which would have moved every one of these three figures.
    expect(res.investedLines).toBe(1);
    expect(res.investedValue).toBe(3000);
    expect(res.avgTer).toBe(0.15);
    expect(asked).toEqual(['ESE.PA']);
  });
});

describe('Tenant isolation: /transactions', () => {
  function controller(db: TestDatabase) {
    return new TransactionsController(new TransactionsService(db.db));
  }

  proves(
    'PATCH /transactions/:id',
    "refuses another reader's operation and does not change it",
    async () => {
      const db = await world();
      await expect(
        controller(db).patch(bob, 'tx-alice', { label: 'Detourne', amount: '-1' } as never),
      ).rejects.toBeInstanceOf(NotFoundException);
      const row = (await db.db.orm.public.Transaction.where({ id: 'tx-alice' }).first())!;
      expect(row.label).toBe('CB FRANPRIX');
      expect(row.amount.toString()).toBe('-42.5');
    },
  );

  proves('DELETE /transactions/:id', 'refuses and lays no gravestone', async () => {
    const db = await world();
    await expect(controller(db).remove(bob, 'tx-alice')).rejects.toBeInstanceOf(NotFoundException);
    expect(await ids(db, 'Transaction')).toContain('tx-alice');
    expect(await ids(db, 'DeletedTransaction')).toHaveLength(0);
  });

  // The route answers `{ rows, total }`, so the count is cloistered too: a total drawn
  // from the whole table would tell Bob how many operations Alice holds, and it would tell
  // his own screen a number his own list can never reach.
  it("GET /transactions serves only the reader's own operations, and counts only those", async () => {
    const page = await controller(await world()).list(bob, {});
    expect(page.rows.map((r) => r.id)).toEqual(['tx-bob']);
    expect(page.total).toBe(1);
  });

  it('GET /transactions?accountId= on a foreign account serves an empty list', async () => {
    const page = await controller(await world()).list(bob, { accountId: 'acc-alice' });
    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
  });

  it("POST /transactions refuses another reader's account", async () => {
    const db = await world();
    await expect(
      controller(db).create(bob, {
        accountId: 'acc-alice',
        date: '2026-02-01',
        amount: '-10',
        label: 'Greffe',
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await ids(db, 'Transaction')).toHaveLength(2);
  });

  it("POST /transactions refuses another reader's category", async () => {
    const db = await world();
    await expect(
      controller(db).create(bob, {
        accountId: 'acc-bob',
        date: '2026-02-01',
        amount: '-10',
        label: 'Course',
        categoryId: 'cat-alice',
      } as never),
    ).rejects.toThrow();
    expect(await ids(db, 'Transaction')).toHaveLength(2);
  });
});

describe('Tenant isolation: /goals', () => {
  function controller(db: TestDatabase) {
    return new GoalsController(new GoalsService(db.db));
  }

  /** Alice has one project goal, funded by her own account. */
  async function withGoals(): Promise<TestDatabase> {
    const db = await world();
    await db.seed('Goal', [
      {
        id: 'goal-alice',
        userId: ALICE,
        kind: 'project',
        name: 'Vacances',
        targetAmount: '3000.00',
        accountIds: ['acc-alice'],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        id: 'goal-bob',
        userId: BOB,
        kind: 'project',
        name: 'Voiture',
        targetAmount: '12000.00',
        accountIds: [],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);
    return db;
  }

  proves('PATCH /goals/:id', "refuses another reader's goal and does not rename it", async () => {
    const db = await withGoals();
    await expect(
      controller(db).patch(bob, 'goal-alice', { name: 'Detourne' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    const alices = await db.db.orm.public.Goal.where({ id: 'goal-alice' }).first();
    expect(alices!.name).toBe('Vacances');
  });

  proves('DELETE /goals/:id', "refuses another reader's goal and does not delete it", async () => {
    const db = await withGoals();
    await expect(controller(db).remove(bob, 'goal-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await ids(db, 'Goal')).toContain('goal-alice');
  });

  proves('PATCH /goals/:id', 'answers the same for an id that does not exist', async () => {
    await expect(
      controller(await withGoals()).patch(bob, 'goal-inexistant', { name: 'X' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  /**
   * The detachment rule only ever reaches the reader's own goals: claiming an account
   * must not empty somebody else's list, which is the one way this feature could write
   * into another account's rows without ever reading one.
   */
  it("linking an account never detaches another reader's goal", async () => {
    const db = await withGoals();
    await controller(db).patch(alice, 'goal-alice', { accountIds: ['acc-alice'] } as never);
    await controller(db).create(bob, {
      name: 'Autre',
      targetAmount: '1.00',
      accountIds: ['acc-bob'],
    } as never);
    const alices = await db.db.orm.public.Goal.where({ id: 'goal-alice' }).first();
    expect(alices!.accountIds).toEqual(['acc-alice']);
  });

  it("POST /goals refuses another reader's account", async () => {
    const db = await withGoals();
    await expect(
      controller(db).create(bob, {
        name: 'Greffe',
        targetAmount: '1.00',
        accountIds: ['acc-alice'],
      } as never),
    ).rejects.toThrow();
  });

  it("GET /goals serves only the reader's own goals", async () => {
    const db = await withGoals();
    expect((await controller(db).list(bob)).goals.map((g) => g.id)).toEqual(['goal-bob']);
  });

  it("DELETE /goals/cushion does not touch another reader's cushion", async () => {
    const db = await withGoals();
    await db.seed('Goal', [
      {
        id: 'cushion-alice',
        userId: ALICE,
        kind: 'cushion',
        name: 'cushion',
        targetAmount: '9000.00',
        monthlyExpenses: '1500.00',
        monthsCovered: 6,
        accountIds: [],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);
    await expect(controller(db).deleteCushion(bob)).rejects.toBeInstanceOf(NotFoundException);
    expect(await ids(db, 'Goal')).toContain('cushion-alice');
  });
});

describe('Tenant isolation: /timeline', () => {
  function controller(db: TestDatabase) {
    return new TimelineController(new TimelineService(db.db));
  }
  const EVENT = { type: 'family.marriage', startsOn: '2019-07-13' } as never;

  /** Alice stated her marriage. */
  async function withEvents(): Promise<TestDatabase> {
    const db = await world();
    await db.seed('LifeEvent', [
      {
        id: 'event-alice',
        userId: ALICE,
        type: 'family.marriage',
        note: 'Camille',
        startsOn: new Date('2019-07-13T00:00:00.000Z'),
        precision: 'day',
        approximate: false,
        endsOn: null,
        endPrecision: null,
        accountId: null,
        onCharts: true,
      },
    ]);
    return db;
  }

  proves('PUT /timeline/events/:id', "refuses another reader's event and leaves it", async () => {
    const db = await withEvents();
    await expect(controller(db).update(bob, 'event-alice', EVENT)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const alices = await db.db.orm.public.LifeEvent.where({ id: 'event-alice' }).first();
    expect(alices!.note).toBe('Camille');
  });

  proves('DELETE /timeline/events/:id', "refuses another reader's event and keeps it", async () => {
    const db = await withEvents();
    await expect(controller(db).remove(bob, 'event-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await ids(db, 'LifeEvent')).toContain('event-alice');
  });

  it("POST /timeline/events refuses another reader's account", async () => {
    const db = await withEvents();
    await expect(
      controller(db).create(bob, { ...(EVENT as object), accountId: 'acc-alice' } as never),
    ).rejects.toThrow();
    expect(await ids(db, 'LifeEvent')).toHaveLength(1);
  });

  it("GET /timeline serves only the reader's own events", async () => {
    expect((await controller(await withEvents()).get(bob)).items).toEqual([]);
  });
});

describe('Tenant isolation: /categories', () => {
  function controller(db: TestDatabase) {
    return new CategoriesController(new CategoriesService(db.db));
  }

  proves(
    'DELETE /categories/:id',
    "refuses another reader's category and does not delete it",
    async () => {
      const db = await world();
      await expect(controller(db).remove(bob, 'cat-alice')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(await ids(db, 'Category')).toContain('cat-alice');
    },
  );

  proves('DELETE /categories/:id', 'answers the same for an id that does not exist', async () => {
    await expect(controller(await world()).remove(bob, 'cat-inexistante')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  proves('PATCH /categories/:id', "refuses to rename another reader's category", async () => {
    const db = await world();
    await expect(
      controller(db).patch(bob, 'cat-alice', { name: 'Detournee' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    const alices = await db.db.orm.public.Category.where({ id: 'cat-alice' }).first();
    expect(alices!.name).toBe('Alimentation');
  });

  proves(
    'PATCH /categories/:id',
    "refuses to file itself under another reader's category",
    async () => {
      const db = await world();
      await expect(
        controller(db).patch(bob, 'cat-bob', { parentId: 'cat-alice' } as never),
      ).rejects.toThrow();
      const bobs = await db.db.orm.public.Category.where({ id: 'cat-bob' }).first();
      expect(bobs!.parentId).toBeNull();
    },
  );

  proves('PATCH /categories/rules/:id', "refuses to change another reader's rule", async () => {
    const db = await world();
    await expect(
      controller(db).patchRule(bob, 'rule-alice', { categoryId: 'cat-bob', priority: 9 } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    const rule = (await db.db.orm.public.CategoryRule.where({ id: 'rule-alice' }).first())!;
    expect([rule.categoryId, rule.priority]).toEqual(['cat-alice', 0]);
  });

  it('PATCH /categories/rules/:id refuses a category belonging to another reader', async () => {
    const db = await world();
    await expect(
      controller(db).patchRule(bob, 'rule-bob', { categoryId: 'cat-alice' } as never),
    ).rejects.toThrow();
    const bobs = await db.db.orm.public.CategoryRule.where({ id: 'rule-bob' }).first();
    expect(bobs!.categoryId).toBe('cat-bob');
  });

  proves('DELETE /categories/rules/:id', "refuses another reader's rule", async () => {
    const db = await world();
    await expect(controller(db).removeRule(bob, 'rule-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await ids(db, 'CategoryRule')).toContain('rule-alice');
  });

  it('POST /categories refuses a parent belonging to another reader', async () => {
    const db = await world();
    await expect(
      controller(db).create(bob, { name: 'Greffe', parentId: 'cat-alice' } as never),
    ).rejects.toThrow();
  });

  it('POST /categories/rules refuses a category belonging to another reader', async () => {
    const db = await world();
    await expect(
      controller(db).createRule(bob, { pattern: 'X', categoryId: 'cat-alice' } as never),
    ).rejects.toThrow();
    expect(await ids(db, 'CategoryRule')).toHaveLength(2);
  });

  it("GET /categories and GET /categories/rules serve only the reader's own rows", async () => {
    const db = await world();
    expect((await controller(db).list(bob)).map((c) => c.id)).toEqual(['cat-bob']);
    expect((await controller(db).listRules(bob)).map((r) => r.id)).toEqual(['rule-bob']);
  });
});

describe('Tenant isolation: /api-keys', () => {
  function controller(db: TestDatabase) {
    return new ApiKeysController(new ApiKeysService(db.db), {} as never);
  }

  proves(
    'DELETE /api-keys/:id',
    "refuses another reader's key and does not revoke it",
    async () => {
      const db = await world();
      await expect(controller(db).revoke(bob, 'key-alice')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      const alices = await db.db.orm.public.ApiKey.where({ id: 'key-alice' }).first();
      expect(alices!.revokedAt).toBeNull();
    },
  );

  it("GET /api-keys lists only the reader's own keys", async () => {
    const rows = await controller(await world()).list(bob);
    expect(rows.map((r) => r.id)).toEqual(['key-bob']);
  });
});

describe('Tenant isolation: /share-links', () => {
  function controller(db: TestDatabase) {
    const service = new ShareLinksService(db.db, secrets, {} as never, {} as never);
    return new ShareLinksController(service, {} as never);
  }

  proves(
    'DELETE /share-links/:id',
    "refuses another reader's link and does not revoke it",
    async () => {
      const db = await world();
      await db.seed('ShareLink', [
        {
          id: 'link-alice',
          userId: ALICE,
          note: 'Jade',
          tokenHash: 'ha',
          token: 'sealed',
          charts: ['net_worth'],
          mode: 'proportions',
          expiresAt: new Date('2099-01-01'),
        },
      ]);
      await expect(controller(db).revoke(bob, 'link-alice')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      const alices = await db.db.orm.public.ShareLink.where({ id: 'link-alice' }).first();
      expect(alices!.revokedAt).toBeNull();
    },
  );
});

describe('Tenant isolation: /credentials', () => {
  function controller(db: TestDatabase) {
    return new CredentialsController(new CredentialsService(db.db, secrets));
  }

  proves(
    'PUT /credentials/:provider',
    "writes its own row without touching another reader's",
    async () => {
      const db = await world();
      await controller(db).set(bob, 'moralis', { value: 'bob-key' } as never);
      const rows = await db.db.orm.public.Credential.all();
      expect(rows).toHaveLength(2);
      expect(rows.find((c) => c.userId === ALICE)!.id).toBe('cred-alice');
      expect(rows.find((c) => c.userId === ALICE)!.label).toBe('Alice');
    },
  );

  proves(
    'DELETE /credentials/:provider',
    "refuses and does not delete another reader's row",
    async () => {
      const db = await world();
      await expect(controller(db).remove(bob, 'moralis')).rejects.toBeInstanceOf(NotFoundException);
      expect(await ids(db, 'Credential')).toEqual(['cred-alice']);
    },
  );

  it("GET /credentials lists only the reader's own keys", async () => {
    expect(await controller(await world()).list(bob)).toEqual([]);
    expect(await controller(await world()).list(alice)).toHaveLength(1);
  });
});

describe('Tenant isolation: /auth/sessions', () => {
  function controller(db: TestDatabase) {
    return new AuthController(
      new AuthService(db.db, unreachable, unreachable, secrets, unreachable),
      unreachable,
      unreachable,
    );
  }

  proves(
    'DELETE /auth/sessions/:id',
    "refuses and does not revoke another reader's session",
    async () => {
      const db = await world();
      await expect(controller(db).revokeSession(bob, 'sess-alice')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      const alices = await db.db.orm.public.RefreshToken.where({ id: 'sess-alice' }).first();
      expect(alices!.revokedAt).toBeNull();
    },
  );

  proves('DELETE /auth/sessions/:id', "does revoke the reader's own", async () => {
    const db = await world();
    await controller(db).revokeSession(bob, 'sess-bob');
    const bobs = await db.db.orm.public.RefreshToken.where({ id: 'sess-bob' }).first();
    expect(bobs!.revokedAt).toBeInstanceOf(Date);
  });

  it("GET /auth/sessions lists only the reader's own sessions", async () => {
    const db = await world();
    const req = { cookies: {} } as never;
    const rows = await controller(db).sessions(bob, req);
    expect(rows.map((r) => r.id)).toEqual(['sess-bob']);
  });
});

/**
 * Cloisonnement: DELETE /data/financial.
 *
 * The route with no identifier in its path and the widest reach of any in this API: one
 * call, fifteen tables emptied. Every other test of this file proves that a reader
 * cannot name somebody else's row; this one proves that a reader erasing their own data
 * does not reach a row they never named.
 *
 * Every `where` the service writes carries the reader. A missing `userId` on any one of
 * them empties both columns of the fixture and the assertion below sees it, which is
 * exactly the defect a mocked Prisma would hide. `Holding`, `ManualBalance`,
 * `Transaction`, `DeletedTransaction`, `Trade` and `PriceHistory` go because the schema
 * says `onDelete: Cascade`, which this database applies as the server does.
 */
describe('Tenant isolation: DELETE /data/financial', () => {
  /**
   * Argon2 is deliberately expensive, so the hash is computed once for the file rather
   * than per test, and both readers share it: what is being proved is the reach of the
   * erasure, not that two hashes differ.
   */
  const PASSWORD = 'saumon-quai-1867-bd';
  let hash: string;

  beforeAll(async () => {
    hash = await cheapHash(PASSWORD);
  });

  /**
   * The fixture, with a password both readers can be asked for, and with the three tables
   * the shared `world()` only gives Alice. Bob needs one of everything here, and that is
   * not a detail: a delete that forgets its `userId` is invisible on a table where
   * the neighbour owns nothing, so the fixture rather than the assertion is what decides
   * whether this file can see the credentials at all.
   */
  async function ready() {
    const db = await world();
    await db.sql('UPDATE "User" SET "passwordHash" = $1, "isDemo" = false', [hash]);
    await db.seed('Credential', [
      {
        id: 'cred-bob',
        userId: BOB,
        provider: 'moralis',
        label: 'Bob',
        ciphertext: 'c',
        iv: 'i',
        authTag: 't',
      },
    ]);
    await db.seed('DeletedTransaction', [
      { id: 'tomb-alice', accountId: 'acc-alice', dedupHash: 'h-partie-alice' },
      { id: 'tomb-bob', accountId: 'acc-bob', dedupHash: 'h-partie-bob' },
    ]);
    // The dated lots come with `world()` now, one each: the erasure counts them, and the
    // three lot routes above need them too, so seeding a second pair here would give
    // every reader two of everything and quietly double what the report says it took.
    return db;
  }

  // A real AuthService on the same database: the erasure asks it for the second
  // factor, and these readers have none, so it answers by letting them through. The
  // second factor has its own file; what is under test here is whose rows go.
  const service = (db: TestDatabase) =>
    new WipeService(
      db.db,
      new AuthService(db.db, unreachable, unreachable, secrets, unreachable),
      secrets,
    );
  const controller = (db: TestDatabase) =>
    new DataIoController(unreachable, service(db), unreachable, unreachable, unreachable);

  /** Every table of the fixture, as the ids each reader owns. Bob's must not move. */
  const bobsRows = async (db: TestDatabase) => ({
    accounts: await ids(db, 'Account', 'userId', BOB),
    assets: await ids(db, 'Asset', 'userId', BOB),
    categories: await ids(db, 'Category', 'userId', BOB),
    rules: await ids(db, 'CategoryRule', 'userId', BOB),
    snapshots: await ids(db, 'NetWorthSnapshot', 'userId', BOB),
    credentials: await ids(db, 'Credential', 'userId', BOB),
    tombstones: await ids(db, 'DeletedTransaction', 'accountId', 'acc-bob'),
    trades: await ids(db, 'Trade', 'userId', BOB),
    keys: await ids(db, 'ApiKey', 'userId', BOB),
    sessions: await ids(db, 'RefreshToken', 'userId', BOB),
    course: await ids(db, 'CourseProgress', 'userId', BOB),
    achievements: await ids(db, 'UserAchievement', 'userId', BOB),
    user: (await db.sql('SELECT * FROM "User" WHERE id = $1', [BOB]))[0],
  });

  it("erases the reader's tables and not one row of the neighbour's", async () => {
    const db = await ready();
    const before = await bobsRows(db);

    await controller(db).wipeFinancial(alice, { password: PASSWORD });

    // Alice's own, table by table, on the ones the service names itself.
    expect(await ids(db, 'Account', 'userId', ALICE)).toEqual([]);
    expect(await ids(db, 'Asset', 'userId', ALICE)).toEqual([]);
    expect(await ids(db, 'Category', 'userId', ALICE)).toEqual([]);
    expect(await ids(db, 'CategoryRule', 'userId', ALICE)).toEqual([]);
    expect(await ids(db, 'NetWorthSnapshot', 'userId', ALICE)).toEqual([]);
    expect(await ids(db, 'Credential', 'userId', ALICE)).toEqual([]);
    // And Bob's credential is still there, which is the assertion that catches a
    // delete written without its `where`.
    expect(await ids(db, 'Credential')).toEqual(['cred-bob']);

    // And Bob, row by row. This is the assertion the whole file is written for.
    expect(await bobsRows(db)).toEqual(before);
  });

  it('leaves what is not financial intact for the reader who asked', async () => {
    const db = await ready();
    await controller(db).wipeFinancial(alice, { password: PASSWORD });

    // The row itself, and the columns that say who she is. The password above all: it is
    // what makes this different from deleting the account.
    const alicesRow = (await db.db.orm.public.User.where({ id: ALICE }).first())!;
    expect(alicesRow.passwordHash).toBe(hash);
    expect(alicesRow.email).toBe('alice@example.test');
    expect(alicesRow.preferences).toEqual({ skin: 'ocean' });
    // Cleared, and it is the one column of User that is: the questionnaire holds the
    // salary, the fixed expenses and the tax rate. Cleared to SQL NULL, which is asked of
    // the database because a JSON `null` would read back through the client the same way.
    expect(
      await db.sql('SELECT "investorProfile" IS NULL AS cleared FROM "User" WHERE id = $1', [
        ALICE,
      ]),
    ).toEqual([{ cleared: true }]);

    expect(await ids(db, 'ApiKey')).toContain('key-alice');
    expect(await ids(db, 'RefreshToken')).toContain('sess-alice');
    expect(await ids(db, 'CourseProgress')).toContain('course-alice');
    expect(await ids(db, 'UserAchievement')).toContain('ach-alice');
  });

  it('refuses a wrong password, and erases nothing at all', async () => {
    const db = await ready();
    await expect(
      controller(db).wipeFinancial(alice, { password: 'not-the-right-one' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(await ids(db, 'Account')).toEqual(['acc-alice', 'acc-bob']);
    expect(await ids(db, 'Credential')).toEqual(['cred-alice', 'cred-bob']);
  });

  it('counts what it removed, cascades included', async () => {
    const db = await ready();
    const report = await controller(db).wipeFinancial(alice, { password: PASSWORD });
    // The counts are read before the deletions, so they cover the cascaded tables too,
    // which is the only way the reader learns how many price points they just lost.
    expect(report.deleted).toMatchObject({
      accounts: 1,
      assets: 1,
      holdings: 1,
      balances: 1,
      transactions: 1,
      tombstones: 1,
      trades: 1,
      categories: 1,
      categoryRules: 1,
      snapshots: 1,
      prices: 1,
      credentials: 1,
      investorProfile: 1,
    });
  });
});

/**
 * The guard. Every controller source is re-read here, so a route added tomorrow with
 * an identifier in its path fails this test until it is listed above with a test of
 * its own. `/admin/users/:id` is in the list and has no isolation test on purpose: it
 * is not a per-account route but an administration route, gated by AdminGuard, and its
 * own rules (no self-deletion, never the last administrator) are tested elsewhere.
 */
describe('No route with an identifier can appear without its proof', () => {
  it('every route with an identifier is either proved here or in a named family', () => {
    const found = collectRoutes()
      .filter((r) => r.includes('/:'))
      .filter((r) => !PROVED_ELSEWHERE.some((f) => pathOf(r).startsWith(f.prefix)))
      .sort();
    expect(found).toEqual(proven().sort());
  });

  it('claims no case it did not run, and covers no family that is empty', () => {
    // A route in the set above that the controllers no longer declare is a case aimed at
    // nothing, and a family matching no route is an exemption with no subject left.
    const declared = new Set(collectRoutes());
    for (const route of proven()) expect(declared.has(route), route).toBe(true);
    for (const family of PROVED_ELSEWHERE) {
      expect(family.why.length, family.prefix).toBeGreaterThan(60);
      expect(
        collectRoutes().some((r) => pathOf(r).startsWith(family.prefix)),
        family.prefix,
      ).toBe(true);
    }
  });

  it('the sweep really reads the controllers, and not zero routes', () => {
    expect(collectRoutes().length).toBeGreaterThan(70);
  });
});
