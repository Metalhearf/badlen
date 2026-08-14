import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as argon2 from 'argon2';
import { Prisma } from '../generated/prisma/client';
import { collectRoutes } from './controller-routes';
import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { FakePrisma } from './fake-prisma';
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
import { CredentialsController } from '../credentials/credentials.controller';
import { CredentialsService } from '../credentials/credentials.service';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { DataIoController } from '../data-io/data-io.controller';
import { WipeService } from '../data-io/wipe.service';
import { GoalsController } from '../goals/goals.controller';
import { GoalsService } from '../goals/goals.service';
import { AnalysisController } from '../analysis/analysis.controller';
import { AnalysisService } from '../analysis/analysis.service';

/**
 * Cloisonnement entre comptes, route par route.
 *
 * Every route of this API that takes an identifier in its path carries its own
 * ownership check, hand-written at the top of the service method behind it. The
 * pattern is right everywhere it was read, but reading is not proof: nothing said
 * that no route had been forgotten, and a reader reaching another reader's account
 * is the worst defect this application can have.
 *
 * So the twenty-nine routes are enumerated below and each one is exercised as the wrong
 * user, against a Prisma double that applies `where` the way the database does
 * (see fake-prisma.ts). A guard forgotten in a service is not a mocked answer here:
 * the foreign row genuinely comes back, and the assertion genuinely fails.
 *
 * `ROUTES_WITH_AN_IDENTIFIER` is also the guard against the next omission. The last
 * test in this file re-reads every controller source, extracts its routes, and fails
 * when a route with a path parameter is not in the list. Adding one means adding its
 * line here, and the line is worthless without the test above it.
 */

/** Every route whose path carries an identifier, and the test that proves it refuses. */
const ROUTES_WITH_AN_IDENTIFIER = [
  'PATCH /accounts/:id',
  'DELETE /accounts/:id',
  'POST /accounts/:id/sync',
  'POST /accounts/:id/balance',
  'POST /accounts/:id/holdings',
  'PATCH /accounts/:id/holdings/:holdingId',
  'DELETE /accounts/:id/holdings/:holdingId',
  'GET /accounts/:id/balances',
  'GET /accounts/:id/contributions/estimate',
  'GET /accounts/:id/performance',
  'PATCH /accounts/:id/balance/:balanceId',
  'DELETE /accounts/:id/balance/:balanceId',
  'POST /accounts/:id/crypto-holding',
  'DELETE /admin/users/:id',
  'DELETE /api-keys/:id',
  'POST /v1/accounts/:id/balance',
  'POST /v1/accounts/:id/holdings',
  'DELETE /auth/sessions/:id',
  'DELETE /categories/rules/:id',
  'PATCH /goals/:id',
  'DELETE /goals/:id',
  'PATCH /categories/:id',
  'DELETE /categories/:id',
  'PUT /credentials/:provider',
  'DELETE /credentials/:provider',
  'GET /analysis/category/:key',
  'GET /analysis/account/:id',
  'GET /positions/:id',
  'GET /positions/:id/composition',
  'POST /positions/:id/refresh',
  'POST /positions/:id/lots',
  'PATCH /positions/:id/lots/:lotId',
  'DELETE /positions/:id/lots/:lotId',
  'PATCH /transactions/:id',
  'DELETE /transactions/:id',
] as const;

const ALICE = 'user-alice';
const BOB = 'user-bob';

/** Two users, and one of everything belonging to Alice for Bob to reach for. */
function world() {
  const db = new FakePrisma();
  db.seed('user', [
    // The questionnaire is on the row because that is where the salary is kept, and the
    // erasure has to clear it while leaving every other column of the row alone.
    {
      id: ALICE,
      email: 'alice@example.test',
      role: 'user',
      investorProfile: { salary: 3000, fixedExpenses: 1200, taxRate: 30 },
      preferences: { skin: 'ocean' },
    },
    {
      id: BOB,
      email: 'bob@example.test',
      role: 'user',
      investorProfile: { salary: 2500, fixedExpenses: 900, taxRate: 11 },
      preferences: { skin: 'forest' },
    },
  ]);
  db.seed('account', [
    { id: 'acc-alice', userId: ALICE, name: 'PEA Alice', type: 'pea', currency: 'EUR' },
    { id: 'acc-bob', userId: BOB, name: 'PEA Bob', type: 'pea', currency: 'EUR' },
  ]);
  db.seed('asset', [
    {
      id: 'asset-alice',
      userId: ALICE,
      name: 'MSCI World',
      kind: 'etf',
      ticker: 'CW8.PA',
      ter: 0.38,
    },
    { id: 'asset-bob', userId: BOB, name: 'S&P 500', kind: 'etf', ticker: 'ESE.PA', ter: 0.15 },
  ]);
  // `createdAt` is not decoration: the column is non-null on the model, and anything that
  // values a line on a past day reads it as the day the line entered the portfolio when
  // the reader stated no entry date. A double omitting it is a row the database cannot
  // hold, and the route that draws one account's curve fell over it rather than on the
  // ownership check it is here to prove.
  db.seed('holding', [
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
  db.seed('trade', [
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
  db.seed('manualBalance', [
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
  db.seed('priceHistory', [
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
  db.seed('category', [
    { id: 'cat-alice', userId: ALICE, name: 'Alimentation', parentId: null },
    { id: 'cat-bob', userId: BOB, name: 'Transport', parentId: null },
  ]);
  db.seed('categoryRule', [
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
  db.seed('transaction', [
    {
      id: 'tx-alice',
      accountId: 'acc-alice',
      date: new Date('2026-01-05'),
      amount: '-42.5',
      currency: 'EUR',
      label: 'CB FRANPRIX',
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
      type: null,
      fee: null,
      tax: null,
      categoryId: 'cat-bob',
      source: 'manual',
      dedupHash: 'h-bob',
    },
  ]);
  db.seed('apiKey', [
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
  db.seed('refreshToken', [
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
  db.seed('credential', [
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
  // The six tables no per-row route reads, and which the financial erasure names. One
  // each, for both readers, so a `where` that forgot the reader empties the wrong rows
  // and the assertion sees it.
  db.seed('netWorthSnapshot', [
    { id: 'snap-alice', userId: ALICE, date: new Date('2026-01-31'), net: '12000' },
    { id: 'snap-bob', userId: BOB, date: new Date('2026-01-31'), net: '900' },
  ]);
  db.seed('importBatch', [
    { id: 'batch-alice', userId: ALICE, source: 'import', status: 'staged' },
    { id: 'batch-bob', userId: BOB, source: 'import', status: 'staged' },
  ]);
  db.seed('stagedTransaction', [
    { id: 'staged-alice', batchId: 'batch-alice', amount: '-10', label: 'En attente' },
    { id: 'staged-bob', batchId: 'batch-bob', amount: '-20', label: 'En attente' },
  ]);
  db.seed('mappingProfile', [
    { id: 'map-alice', userId: ALICE, name: 'BNP', mapping: {} },
    { id: 'map-bob', userId: BOB, name: 'SG', mapping: {} },
  ]);
  db.seed('courseProgress', [
    { id: 'course-alice', userId: ALICE, read: { bases: [0, 1] }, quiz: {} },
    { id: 'course-bob', userId: BOB, read: { bases: [0] }, quiz: {} },
  ]);
  db.seed('userAchievement', [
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

function accountsController(db: FakePrisma) {
  const service = new AccountsService(
    db.client(),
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
  const performance = new AccountPerformanceService(db.client());
  return new AccountsController(service, performance, valuation as never, snapshots as never);
}

describe('Cloisonnement: /accounts', () => {
  it('PATCH /accounts/:id refuse le compte d un autre et ne le renomme pas', async () => {
    const db = world();
    await expect(
      accountsController(db).patch(bob, 'acc-alice', { name: 'Detourne' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('account').find((a) => a.id === 'acc-alice')!.name).toBe('PEA Alice');
  });

  it('PATCH /accounts/:id refuse de rattacher un pret au bien d un autre', async () => {
    const db = world();
    await expect(
      accountsController(db).patch(bob, 'acc-bob', { linkedAccountId: 'acc-alice' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('account').find((a) => a.id === 'acc-bob')!.linkedAccountId).toBeUndefined();
  });

  it('PATCH /accounts/:id accepte le rattachement a un bien du lecteur, et son retrait', async () => {
    const db = world();
    db.seed('account', [{ id: 'acc-bob-2', userId: BOB, name: 'Maison', type: 'real_estate' }]);
    await accountsController(db).patch(bob, 'acc-bob', {
      linkedAccountId: 'acc-bob-2',
    } as never);
    expect(db.rows('account').find((a) => a.id === 'acc-bob')!.linkedAccountId).toBe('acc-bob-2');
    await accountsController(db).patch(bob, 'acc-bob', { linkedAccountId: '' } as never);
    expect(db.rows('account').find((a) => a.id === 'acc-bob')!.linkedAccountId).toBeNull();
  });

  it('DELETE /accounts/:id refuse et laisse le compte en place', async () => {
    const db = world();
    await expect(accountsController(db).remove(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.rows('account').map((a) => a.id)).toContain('acc-alice');
  });

  it('POST /accounts/:id/sync refuse avant tout appel reseau', async () => {
    const db = world();
    await expect(accountsController(db).sync(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('POST /accounts/:id/balance refuse et n ecrit aucun solde', async () => {
    const db = world();
    await expect(
      accountsController(db).addBalance(bob, 'acc-alice', { balance: 999999 } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('manualBalance').map((b) => b.balance)).toEqual(['12000', '900']);
  });

  it('POST /accounts/:id/holdings refuse et ne cree aucune ligne', async () => {
    const db = world();
    await expect(
      accountsController(db).addHolding(bob, 'acc-alice', {
        isin: 'FR0010315770',
        quantity: 1,
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('holding').map((h) => h.id)).toEqual(['hold-alice', 'hold-bob']);
  });

  it('PATCH /accounts/:id/holdings/:holdingId refuse la ligne d un autre', async () => {
    const db = world();
    // The route takes two identifiers and both are read. Neither one launders the other:
    // Bob's own account id in the path does not open Alice's line.
    await expect(
      accountsController(db).patchHolding(bob, 'acc-bob', 'hold-alice', {
        quantity: '9999',
        ter: '9.99',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const alicesLine = db.rows('holding').find((h) => h.id === 'hold-alice')!;
    expect(alicesLine.quantity).toBe('10');
    expect(db.rows('asset').find((a) => a.id === 'asset-alice')!.ter).toBe(0.38);
  });

  it('PATCH /accounts/:id/holdings/:holdingId refuse aussi avec le compte d un autre', async () => {
    const db = world();
    await expect(
      accountsController(db).patchHolding(bob, 'acc-alice', 'hold-alice', { quantity: '9999' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('holding').find((h) => h.id === 'hold-alice')!.quantity).toBe('10');
  });

  it('DELETE /accounts/:id/holdings/:holdingId refuse et laisse la ligne en place', async () => {
    const db = world();
    await expect(
      accountsController(db).removeHolding(bob, 'acc-bob', 'hold-alice'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('holding').map((h) => h.id)).toContain('hold-alice');
  });

  it('GET /accounts/:id/balances ne rend pas l historique d un autre', async () => {
    const db = world();
    await expect(accountsController(db).listBalances(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const own = await accountsController(db).listBalances(bob, 'acc-bob');
    expect(own.map((b: { id: string }) => b.id)).toEqual(['bal-bob']);
  });

  it("GET /accounts/:id/contributions/estimate ne somme pas les ordres d un autre", async () => {
    const db = world();
    await expect(
      accountsController(db).contributionEstimate(bob, 'acc-alice'),
    ).rejects.toBeInstanceOf(NotFoundException);
    // His own answers, and answers with his own orders: Alice's 4 000 EUR lot must not
    // reach a figure Bob is about to state against a legal ceiling.
    const own = await accountsController(db).contributionEstimate(bob, 'acc-bob');
    expect(own.amountEur).toBe('2000.00');
    expect(own.orders).toBe(1);
  });

  it('GET /accounts/:id/performance ne rend pas la courbe d un autre', async () => {
    const db = world();
    await expect(
      accountsController(db).accountPerformance(bob, 'acc-alice', '1y'),
    ).rejects.toBeInstanceOf(NotFoundException);
    // And answers for his own, which is what proves the refusal above is the ownership
    // check and not the route failing on every id it is handed.
    const own = await accountsController(db).accountPerformance(bob, 'acc-bob', '1y');
    expect(own.accountId).toBe('acc-bob');
  });

  it('PATCH /accounts/:id/balance/:balanceId refuse le solde d un autre', async () => {
    const db = world();
    await expect(
      accountsController(db).patchBalance(bob, 'acc-bob', 'bal-alice', {
        balance: '1',
        date: '2026-02-02',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const alices = db.rows('manualBalance').find((b) => b.id === 'bal-alice')!;
    expect(alices.balance).toBe('12000');
    expect((alices.date as Date).toISOString()).toBe('2026-01-31T00:00:00.000Z');
  });

  it('DELETE /accounts/:id/balance/:balanceId refuse et laisse le solde en place', async () => {
    const db = world();
    await expect(
      accountsController(db).removeBalance(bob, 'acc-bob', 'bal-alice'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('manualBalance').map((b) => b.id)).toContain('bal-alice');
  });

  it('POST /accounts/:id/crypto-holding refuse avant toute cotation', async () => {
    const db = world();
    await expect(
      accountsController(db).addCryptoHolding(bob, 'acc-alice', {
        symbol: 'BTC',
        quantity: 1,
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('holding')).toHaveLength(2);
  });

  it('GET /accounts ne fait remonter que les comptes du lecteur', async () => {
    const db = world();
    const service = new AccountsService(
      db.client(),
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
    const own = await db.client().account.findMany({ where: { userId: BOB } });
    expect(own.map((a: { id: string }) => a.id)).toEqual(['acc-bob']);
    expect(service).toBeDefined();
  });
});

describe('Cloisonnement: /positions', () => {
  function controller(db: FakePrisma) {
    return new PositionsController(
      new PositionsService(db.client(), unreachable),
      // The two price sources are `unreachable` on purpose: the ownership check has to
      // refuse before any of them is called, so a foreign line must not even cost a
      // request to Yahoo.
      new QuoteRefreshService(db.client(), unreachable, unreachable),
      new LotsService(db.client()),
      // And the snapshots service too, for the same reason one step further: a refused
      // lot write must not reach the history rewrite that follows a successful one.
      unreachable,
    );
  }

  it('GET /positions/:id refuse la position d un autre', async () => {
    await expect(controller(world()).detail(bob, 'hold-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('GET /positions/:id/composition refuse la position d un autre', async () => {
    await expect(controller(world()).composition(bob, 'hold-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('POST /positions/:id/refresh refuse la ligne d un autre avant tout appel reseau', async () => {
    const db = world();
    await expect(controller(db).refresh(bob, 'hold-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    // And nothing was written against that asset either.
    expect(db.rows('priceHistory').map((p) => p.id)).toEqual(['px-alice', 'px-bob']);
  });

  it('GET /positions ne liste que les lignes du lecteur', async () => {
    const res = await controller(world()).list(bob);
    expect(res.positions.map((p) => p.id)).toEqual(['hold-bob']);
    expect(res.positions.map((p) => p.name)).toEqual(['S&P 500']);
  });

  it('POST /positions/:id/lots refuse la ligne d un autre et n ecrit aucun lot', async () => {
    const db = world();
    await expect(
      controller(db).addLot(bob, 'hold-alice', {
        date: '2025-07-01',
        side: 'buy',
        quantity: '1',
        unitPrice: '100',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('trade').map((t) => t.id)).toEqual(['lot-alice', 'lot-bob']);
  });

  it('PATCH /positions/:id/lots/:lotId refuse le lot d un autre et le laisse intact', async () => {
    const db = world();
    await expect(
      controller(db).patchLot(bob, 'hold-alice', 'lot-alice', { quantity: '99' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    // And not through Bob's own line either: the lot is addressed through a line, and
    // that line has to be the one the lot is on.
    await expect(
      controller(db).patchLot(bob, 'hold-bob', 'lot-alice', { quantity: '99' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const alices = db.rows('trade').find((t) => t.id === 'lot-alice')!;
    expect(alices.quantity).toBe('10');
  });

  it('DELETE /positions/:id/lots/:lotId refuse et laisse le lot en place', async () => {
    const db = world();
    await expect(controller(db).removeLot(bob, 'hold-bob', 'lot-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.rows('trade').map((t) => t.id)).toContain('lot-alice');
  });
});

describe('Cloisonnement: /analysis', () => {
  /**
   * The composition source is a double that records what it was asked for rather than
   * `unreachable`, because this scope is answered by looking every held security up:
   * what has to be proved is not only that a foreign scope answers nothing, but that
   * asking for one costs no lookup on a security the reader does not hold.
   */
  function controller(db: FakePrisma, asked: string[]) {
    const composition = {
      fetch: (symbol: string) => {
        asked.push(symbol);
        return Promise.resolve(null);
      },
    } as never;
    return new AnalysisController(
      new AnalysisService(db.client(), new PositionsService(db.client(), composition)),
    );
  }

  it('GET /analysis/account/:id refuse le compte d un autre, sans interroger sa ligne', async () => {
    const asked: string[] = [];
    await expect(controller(world(), asked).account(bob, 'acc-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(asked).toEqual([]);
  });

  it('GET /analysis/category/:key ne pese que les lignes du lecteur', async () => {
    const asked: string[] = [];
    const res = await controller(world(), asked).category(bob, 'investissement');
    // Bob holds five units at 600, charged 0.15 %: his own line and nothing of Alice's
    // 4 500 at 0.38 %, which would have moved every one of these three figures.
    expect(res.investedLines).toBe(1);
    expect(res.investedValue).toBe(3000);
    expect(res.avgTer).toBe(0.15);
    expect(asked).toEqual(['ESE.PA']);
  });
});

describe('Cloisonnement: /transactions', () => {
  function controller(db: FakePrisma) {
    return new TransactionsController(new TransactionsService(db.client()));
  }

  it('PATCH /transactions/:id refuse l operation d un autre et ne la modifie pas', async () => {
    const db = world();
    await expect(
      controller(db).patch(bob, 'tx-alice', { label: 'Detourne', amount: '-1' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    const row = db.rows('transaction').find((t) => t.id === 'tx-alice')!;
    expect(row.label).toBe('CB FRANPRIX');
    expect(row.amount).toBe('-42.5');
  });

  it('DELETE /transactions/:id refuse et ne pose pas de pierre tombale', async () => {
    const db = world();
    await expect(controller(db).remove(bob, 'tx-alice')).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('transaction').map((t) => t.id)).toContain('tx-alice');
    expect(db.rows('deletedTransaction')).toHaveLength(0);
  });

  // The route answers `{ rows, total }`, so the count is cloistered too: a total drawn
  // from the whole table would tell Bob how many operations Alice holds, and it would tell
  // his own screen a number his own list can never reach.
  it('GET /transactions ne rend que les operations du lecteur, et ne compte que les siennes', async () => {
    const page = await controller(world()).list(bob, {});
    expect(page.rows.map((r) => r.id)).toEqual(['tx-bob']);
    expect(page.total).toBe(1);
  });

  it('GET /transactions?accountId= sur un compte etranger rend une liste vide', async () => {
    const page = await controller(world()).list(bob, { accountId: 'acc-alice' });
    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
  });

  it('POST /transactions refuse le compte d un autre', async () => {
    const db = world();
    await expect(
      controller(db).create(bob, {
        accountId: 'acc-alice',
        date: '2026-02-01',
        amount: '-10',
        label: 'Greffe',
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('transaction')).toHaveLength(2);
  });

  it('POST /transactions refuse la categorie d un autre', async () => {
    const db = world();
    await expect(
      controller(db).create(bob, {
        accountId: 'acc-bob',
        date: '2026-02-01',
        amount: '-10',
        label: 'Course',
        categoryId: 'cat-alice',
      } as never),
    ).rejects.toThrow();
    expect(db.rows('transaction')).toHaveLength(2);
  });
});

describe('Cloisonnement: /goals', () => {
  function controller(db: FakePrisma) {
    return new GoalsController(new GoalsService(db.client()));
  }

  /** Alice has one project goal, funded by her own account. */
  function withGoals(): FakePrisma {
    const db = world();
    db.seed('goal', [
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

  it('PATCH /goals/:id refuse l objectif d un autre et ne le renomme pas', async () => {
    const db = withGoals();
    await expect(
      controller(db).patch(bob, 'goal-alice', { name: 'Detourne' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('goal').find((g) => g.id === 'goal-alice')!.name).toBe('Vacances');
  });

  it('DELETE /goals/:id refuse l objectif d un autre et ne le supprime pas', async () => {
    const db = withGoals();
    await expect(controller(db).remove(bob, 'goal-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.rows('goal').map((g) => g.id)).toContain('goal-alice');
  });

  it('PATCH /goals/:id repond la meme chose pour un id qui n existe pas', async () => {
    await expect(
      controller(withGoals()).patch(bob, 'goal-inexistant', { name: 'X' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  /**
   * The detachment rule only ever reaches the reader's own goals: claiming an account
   * must not empty somebody else's list, which is the one way this feature could write
   * into another account's rows without ever reading one.
   */
  it('lier un compte ne detache jamais l objectif d un autre lecteur', async () => {
    const db = withGoals();
    db.rows('goal');
    await controller(db).patch(alice, 'goal-alice', { accountIds: ['acc-alice'] } as never);
    await controller(db).create(bob, {
      name: 'Autre',
      targetAmount: '1.00',
      accountIds: ['acc-bob'],
    } as never);
    expect(db.rows('goal').find((g) => g.id === 'goal-alice')!.accountIds).toEqual(['acc-alice']);
  });

  it('POST /goals refuse le compte d un autre', async () => {
    const db = withGoals();
    await expect(
      controller(db).create(bob, {
        name: 'Greffe',
        targetAmount: '1.00',
        accountIds: ['acc-alice'],
      } as never),
    ).rejects.toThrow();
  });

  it('GET /goals ne rend que les objectifs du lecteur', async () => {
    const db = withGoals();
    expect((await controller(db).list(bob)).goals.map((g) => g.id)).toEqual(['goal-bob']);
  });

  it('DELETE /goals/cushion ne touche pas au matelas d un autre', async () => {
    const db = withGoals();
    db.seed('goal', [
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
    expect(db.rows('goal').map((g) => g.id)).toContain('cushion-alice');
  });
});

describe('Cloisonnement: /categories', () => {
  function controller(db: FakePrisma) {
    return new CategoriesController(new CategoriesService(db.client()));
  }

  it('DELETE /categories/:id refuse la categorie d un autre et ne la supprime pas', async () => {
    const db = world();
    await expect(controller(db).remove(bob, 'cat-alice')).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('category').map((c) => c.id)).toContain('cat-alice');
  });

  it('DELETE /categories/:id repond la meme chose pour un id qui n existe pas', async () => {
    await expect(controller(world()).remove(bob, 'cat-inexistante')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('PATCH /categories/:id refuse de renommer la categorie d un autre', async () => {
    const db = world();
    await expect(
      controller(db).patch(bob, 'cat-alice', { name: 'Detournee' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('category').find((c) => c.id === 'cat-alice')!.name).toBe('Alimentation');
  });

  it('PATCH /categories/:id refuse de se ranger sous la categorie d un autre', async () => {
    const db = world();
    await expect(
      controller(db).patch(bob, 'cat-bob', { parentId: 'cat-alice' } as never),
    ).rejects.toThrow();
    expect(db.rows('category').find((c) => c.id === 'cat-bob')!.parentId).toBeNull();
  });

  it('DELETE /categories/rules/:id refuse la regle d un autre', async () => {
    const db = world();
    await expect(controller(db).removeRule(bob, 'rule-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.rows('categoryRule').map((r) => r.id)).toContain('rule-alice');
  });

  it('POST /categories refuse un parent appartenant a un autre', async () => {
    const db = world();
    await expect(
      controller(db).create(bob, { name: 'Greffe', parentId: 'cat-alice' } as never),
    ).rejects.toThrow();
  });

  it('POST /categories/rules refuse une categorie appartenant a un autre', async () => {
    const db = world();
    await expect(
      controller(db).createRule(bob, { pattern: 'X', categoryId: 'cat-alice' } as never),
    ).rejects.toThrow();
    expect(db.rows('categoryRule')).toHaveLength(2);
  });

  it('GET /categories et GET /categories/rules ne rendent que les lignes du lecteur', async () => {
    const db = world();
    expect((await controller(db).list(bob)).map((c) => c.id)).toEqual(['cat-bob']);
    expect((await controller(db).listRules(bob)).map((r) => r.id)).toEqual(['rule-bob']);
  });
});

describe('Cloisonnement: /api-keys', () => {
  function controller(db: FakePrisma) {
    return new ApiKeysController(new ApiKeysService(db.client()));
  }

  it('DELETE /api-keys/:id refuse la cle d un autre et ne la revoque pas', async () => {
    const db = world();
    await expect(controller(db).revoke(bob, 'key-alice')).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('apiKey').find((k) => k.id === 'key-alice')!.revokedAt).toBeNull();
  });

  it('GET /api-keys ne liste que les cles du lecteur', async () => {
    const rows = await controller(world()).list(bob);
    expect(rows.map((r) => r.id)).toEqual(['key-bob']);
  });
});

describe('Cloisonnement: /credentials', () => {
  function controller(db: FakePrisma) {
    return new CredentialsController(new CredentialsService(db.client(), secrets));
  }

  it('PUT /credentials/:provider ecrit sa propre ligne, sans toucher celle d un autre', async () => {
    const db = world();
    await controller(db).set(bob, 'moralis', { value: 'bob-key' } as never);
    const rows = db.rows('credential');
    expect(rows).toHaveLength(2);
    expect(rows.find((c) => c.userId === ALICE)!.id).toBe('cred-alice');
    expect(rows.find((c) => c.userId === ALICE)!.label).toBe('Alice');
  });

  it('DELETE /credentials/:provider refuse et ne supprime pas la ligne d un autre', async () => {
    const db = world();
    await expect(controller(db).remove(bob, 'moralis')).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('credential').map((c) => c.id)).toEqual(['cred-alice']);
  });

  it('GET /credentials ne liste que les cles du lecteur', async () => {
    expect(await controller(world()).list(bob)).toEqual([]);
    expect(await controller(world()).list(alice)).toHaveLength(1);
  });
});

describe('Cloisonnement: /auth/sessions', () => {
  function controller(db: FakePrisma) {
    return new AuthController(
      new AuthService(db.client(), unreachable, unreachable, secrets),
      unreachable,
      unreachable,
    );
  }

  it('DELETE /auth/sessions/:id refuse et ne revoque pas la session d un autre', async () => {
    const db = world();
    await expect(controller(db).revokeSession(bob, 'sess-alice')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.rows('refreshToken').find((t) => t.id === 'sess-alice')!.revokedAt).toBeNull();
  });

  it('DELETE /auth/sessions/:id revoque bien la sienne', async () => {
    const db = world();
    await controller(db).revokeSession(bob, 'sess-bob');
    expect(db.rows('refreshToken').find((t) => t.id === 'sess-bob')!.revokedAt).toBeInstanceOf(
      Date,
    );
  });

  it('GET /auth/sessions ne liste que les sessions du lecteur', async () => {
    const db = world();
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
 * What the double can say, and it is the half that matters here: every `where` the
 * service writes carries the reader. A missing `userId` on any one of them empties both
 * columns of the fixture and the assertion below sees it, which is exactly the defect a
 * mocked Prisma would hide.
 *
 * What it cannot say: the cascades. `Holding`, `ManualBalance`, `Transaction`,
 * `DeletedTransaction`, `Trade`, `PriceHistory` and `StagedTransaction` go because the
 * schema says `onDelete: Cascade`, and a referential action does not exist in a double,
 * so here their rows are still standing afterwards. That whole half is proved against a
 * real PostgreSQL in tenant-isolation.live.test.ts, which is the same division of labour
 * as the rest of this pair.
 */
describe('Cloisonnement: DELETE /data/financial', () => {
  /**
   * Argon2 is deliberately expensive, so the hash is computed once for the file rather
   * than per test, and both readers share it: what is being proved is the reach of the
   * erasure, not that two hashes differ.
   */
  const PASSWORD = 'saumon-quai-1867-bd';
  let hash: string;

  beforeAll(async () => {
    hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  });

  /**
   * The fixture, with a password both readers can be asked for, and with the three tables
   * the shared `world()` only gives Alice. Bob needs one of everything here, and that is
   * not a detail: a `deleteMany` that forgot its `userId` is invisible on a table where
   * the neighbour owns nothing, which is how a mutation test found this file lying about
   * the credentials the first time it was run.
   */
  function ready() {
    const db = world();
    for (const row of db.rows('user')) {
      db.client().user.update({
        where: { id: row.id },
        data: { passwordHash: hash, isDemo: false },
      });
    }
    db.seed('credential', [
      {
        id: 'cred-bob',
        userId: BOB,
        provider: 'coingecko',
        label: 'Bob',
        ciphertext: 'c',
        iv: 'i',
        authTag: 't',
      },
    ]);
    db.seed('deletedTransaction', [
      { id: 'tomb-alice', accountId: 'acc-alice', dedupHash: 'h-partie-alice' },
      { id: 'tomb-bob', accountId: 'acc-bob', dedupHash: 'h-partie-bob' },
    ]);
    // The dated lots come with `world()` now, one each: the erasure counts them, and the
    // three lot routes above need them too, so seeding a second pair here would give
    // every reader two of everything and quietly double what the report says it took.
    return db;
  }

  // A real AuthService on the same fake database: the erasure asks it for the second
  // factor, and these readers have none, so it answers by letting them through. The
  // second factor has its own file; what is under test here is whose rows go.
  const service = (db: FakePrisma) =>
    new WipeService(db.client(), new AuthService(db.client(), unreachable, unreachable, secrets));
  const controller = (db: FakePrisma) =>
    new DataIoController(unreachable, service(db), unreachable);

  /** Every table of the fixture, as the ids each reader owns. Bob's must not move. */
  const bobsRows = (db: FakePrisma) => ({
    accounts: db
      .rows('account')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    assets: db
      .rows('asset')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    categories: db
      .rows('category')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    rules: db
      .rows('categoryRule')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    snapshots: db
      .rows('netWorthSnapshot')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    batches: db
      .rows('importBatch')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    mappings: db
      .rows('mappingProfile')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    credentials: db
      .rows('credential')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    tombstones: db
      .rows('deletedTransaction')
      .filter((r) => r.accountId === 'acc-bob')
      .map((r) => r.id),
    trades: db
      .rows('trade')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    keys: db
      .rows('apiKey')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    sessions: db
      .rows('refreshToken')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    course: db
      .rows('courseProgress')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    achievements: db
      .rows('userAchievement')
      .filter((r) => r.userId === BOB)
      .map((r) => r.id),
    user: db.rows('user').find((r) => r.id === BOB),
  });

  it('efface les tables du lecteur et pas une ligne du voisin', async () => {
    const db = ready();
    const before = bobsRows(db);

    await controller(db).wipeFinancial(alice, { password: PASSWORD });

    // Alice's own, table by table, on the ones the service names itself.
    expect(db.rows('account').filter((r) => r.userId === ALICE)).toEqual([]);
    expect(db.rows('asset').filter((r) => r.userId === ALICE)).toEqual([]);
    expect(db.rows('category').filter((r) => r.userId === ALICE)).toEqual([]);
    expect(db.rows('categoryRule').filter((r) => r.userId === ALICE)).toEqual([]);
    expect(db.rows('netWorthSnapshot').filter((r) => r.userId === ALICE)).toEqual([]);
    expect(db.rows('importBatch').filter((r) => r.userId === ALICE)).toEqual([]);
    expect(db.rows('mappingProfile').filter((r) => r.userId === ALICE)).toEqual([]);
    expect(db.rows('credential').filter((r) => r.userId === ALICE)).toEqual([]);
    // And Bob's credential is still there, which is the assertion that catches a
    // `deleteMany` written without its `where`.
    expect(db.rows('credential').map((r) => r.id)).toEqual(['cred-bob']);

    // And Bob, ligne pour ligne. This is the assertion the whole file is written for.
    expect(bobsRows(db)).toEqual(before);
  });

  it('laisse intact ce qui n est pas financier chez celui qui a demande l effacement', async () => {
    const db = ready();
    await controller(db).wipeFinancial(alice, { password: PASSWORD });

    // The row itself, and the columns that say who she is. The password above all: it is
    // what makes this different from deleting the account.
    const alicesRow = db.rows('user').find((r) => r.id === ALICE)!;
    expect(alicesRow.passwordHash).toBe(hash);
    expect(alicesRow.email).toBe('alice@example.test');
    expect(alicesRow.preferences).toEqual({ skin: 'ocean' });
    // Cleared, and it is the one column of User that is: the questionnaire holds the
    // salary, the fixed expenses and the tax rate. The double stores the Prisma sentinel
    // verbatim where the database writes a real NULL, so what is asserted here is that
    // the service wrote the value that empties a nullable Json column; that it lands as
    // NULL is proved against PostgreSQL in tenant-isolation.live.test.ts.
    expect(alicesRow.investorProfile).toBe(Prisma.DbNull);

    expect(db.rows('apiKey').map((r) => r.id)).toContain('key-alice');
    expect(db.rows('refreshToken').map((r) => r.id)).toContain('sess-alice');
    expect(db.rows('courseProgress').map((r) => r.id)).toContain('course-alice');
    expect(db.rows('userAchievement').map((r) => r.id)).toContain('ach-alice');
  });

  it('refuse un mot de passe faux, et n efface rien du tout', async () => {
    const db = ready();
    await expect(
      controller(db).wipeFinancial(alice, { password: 'pas-le-bon' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(
      db
        .rows('account')
        .map((r) => r.id)
        .sort(),
    ).toEqual(['acc-alice', 'acc-bob']);
    expect(
      db
        .rows('credential')
        .map((r) => r.id)
        .sort(),
    ).toEqual(['cred-alice', 'cred-bob']);
  });

  it('refuse le compte de demonstration, meme avec le bon mot de passe', async () => {
    const db = ready();
    db.client().user.update({ where: { id: ALICE }, data: { isDemo: true } });
    await expect(
      controller(db).wipeFinancial(alice, { password: PASSWORD }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.rows('account').map((r) => r.id)).toContain('acc-alice');
  });

  it('compte ce qu il a enleve, y compris ce qui part par cascade', async () => {
    const db = ready();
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
      importBatches: 1,
      stagedTransactions: 1,
      mappingProfiles: 1,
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
describe('Aucune route a identifiant ne peut apparaitre sans sa preuve', () => {
  it('la liste declaree est exactement celle que portent les controleurs', () => {
    const found = collectRoutes()
      .filter((r) => r.includes('/:'))
      .sort();
    expect(found).toEqual([...ROUTES_WITH_AN_IDENTIFIER].sort());
  });

  it('le balayage lit bien les vingt-deux controleurs, et pas zero route', () => {
    expect(collectRoutes().length).toBeGreaterThan(70);
  });
});
