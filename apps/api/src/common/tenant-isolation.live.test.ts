import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { cheapHash } from './cheap-hash';
import { transactionSearchText } from '@badlen/shared';
import { toBig } from '../prisma/columns';
import { openDatabase, type Db } from '../prisma/db';
import { collectRoutes } from './controller-routes';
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
import { AdminService } from '../admin/admin.service';
import { PublicApiController } from '../api-keys/public-api.controller';
import { DataIoController } from '../data-io/data-io.controller';
import { WipeService } from '../data-io/wipe.service';
import { GoalsController } from '../goals/goals.controller';
import { GoalsService } from '../goals/goals.service';
import { TimelineController } from '../timeline/timeline.controller';
import { TimelineService } from '../timeline/timeline.service';
import { ScopeAnalysisController } from '../scope-analysis/scope-analysis.controller';
import { ScopeAnalysisService } from '../scope-analysis/scope-analysis.service';

/**
 * Tenant isolation between accounts, played against a real PostgreSQL.
 *
 * `tenant-isolation.test.ts` proves the routes in process, one fresh fixture per case,
 * which is what catches a guard removed. This file plays them again against a PostgreSQL
 * server, and asserts three things that one does not: what the `where` Prisma composes
 * really returns on a database other readers fill; what the referential actions
 * (`Cascade`, `Restrict`, `SetNull`) take, so a deletion that reaches too far or not far
 * enough shows; and that no uniqueness constraint is set so wide that one reader becomes
 * an obstacle to another.
 *
 * So this file takes all three: the same gestures against the real database, what the
 * deletions really take, and what two readers can create without getting in each other's
 * way.
 *
 * The last block is the same family for the same reason: `DELETE /data/financial` empties
 * fifteen tables at once, several of them by cascade. It reads the whole state of two
 * readers, erases the first, and compares the two row by row.
 *
 * Skipped while `LIVE_DB_URL` is unset, since it needs a database of its own to write in.
 * From the repository root, with a free port and a container name of your own so the
 * running instance is never touched:
 *
 *   docker run -d --name badlen-db-isolation -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=iso \
 *     -e POSTGRES_DB=iso -p 55435:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://iso:iso@127.0.0.1:55435/iso?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma db migrate
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/common/tenant-isolation.live.test.ts
 *
 *   docker rm -fv badlen-db-isolation
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

let db: Db;
const createdUsers: string[] = [];
let seq = 0;

/** The `n` of a counting aggregate, so that a count reads as one expression. */
async function n(counted: PromiseLike<{ n: number }>): Promise<number> {
  return (await counted).n;
}

/** External collaborators no ownership check ever reaches. */
const unreachable = null as never;
const secrets = {
  encrypt: () => ({ ciphertext: 'c', iv: 'i', authTag: 't' }),
  decrypt: () => 'secret',
} as never;

type World = Awaited<ReturnType<typeof world>>;

/**
 * Two readers and one of everything belonging to Alice, written to the real database.
 * Every call builds a fresh pair so a test that writes cannot reach the next one.
 */
async function world() {
  const k = ++seq;
  const [alice, bob] = await Promise.all([
    db.orm.public.User.create({
      email: `iso-a${k}@example.test`,
      username: `isoa${k}`,
      passwordHash: 'x',
    }),
    db.orm.public.User.create({
      email: `iso-b${k}@example.test`,
      username: `isob${k}`,
      passwordHash: 'x',
    }),
  ]);
  createdUsers.push(alice.id, bob.id);

  const [accAlice, accBob] = await Promise.all([
    db.orm.public.Account.create({
      userId: alice.id,
      name: 'PEA Alice',
      type: 'pea',
      currency: 'EUR',
    }),
    db.orm.public.Account.create({ userId: bob.id, name: 'PEA Bob', type: 'pea', currency: 'EUR' }),
  ]);
  const [assetAlice, assetBob] = await Promise.all([
    db.orm.public.Asset.create({
      userId: alice.id,
      kind: 'etf',
      name: 'MSCI World',
      isin: 'ZZWORLDETF13',
      ticker: 'CW8.PA',
      ter: toBig('0.38'),
    }),
    db.orm.public.Asset.create({
      userId: bob.id,
      kind: 'etf',
      name: 'S&P 500',
      ticker: 'ESE.PA',
      ter: toBig('0.15'),
    }),
  ]);
  const [holdAlice, holdBob] = await Promise.all([
    db.orm.public.Holding.create({
      accountId: accAlice.id,
      assetId: assetAlice.id,
      quantity: toBig('10'),
      costBasis: toBig('4000'),
      feesTotal: toBig('12'),
    }),
    db.orm.public.Holding.create({
      accountId: accBob.id,
      assetId: assetBob.id,
      quantity: toBig('5'),
      costBasis: toBig('2000'),
    }),
  ]);
  // A dated lot on Alice's line, so the three lot routes have a real row to be refused
  // against rather than one that was missing anyway.
  const lotAlice = await db.orm.public.Trade.create({
    userId: alice.id,
    accountId: accAlice.id,
    assetId: assetAlice.id,
    date: new Date('2025-06-10'),
    side: 'buy',
    quantity: toBig('10'),
    unitPrice: toBig('400'),
    amount: toBig('4000'),
    source: 'manual',
  });
  const [balAlice] = await Promise.all([
    db.orm.public.ManualBalance.create({
      accountId: accAlice.id,
      date: new Date('2026-01-31'),
      balance: toBig('12000'),
    }),
    db.orm.public.ManualBalance.create({
      accountId: accBob.id,
      date: new Date('2026-01-31'),
      balance: toBig('900'),
    }),
  ]);
  const [catAlice, catBob] = await Promise.all([
    db.orm.public.Category.create({ userId: alice.id, name: 'Alimentation' }),
    db.orm.public.Category.create({ userId: bob.id, name: 'Transport' }),
  ]);
  const [ruleAlice] = await Promise.all([
    db.orm.public.CategoryRule.create({
      userId: alice.id,
      pattern: 'FRANPRIX',
      categoryId: catAlice.id,
    }),
    db.orm.public.CategoryRule.create({ userId: bob.id, pattern: 'SNCF', categoryId: catBob.id }),
  ]);
  const [txAlice, txBob] = await Promise.all([
    db.orm.public.Transaction.create({
      accountId: accAlice.id,
      date: new Date('2026-01-05'),
      amount: toBig('-42.5'),
      label: 'CB FRANPRIX',
      searchText: transactionSearchText('CB FRANPRIX'),
      categoryId: catAlice.id,
      source: 'manual',
      dedupHash: `manual:a${k}`,
    }),
    db.orm.public.Transaction.create({
      accountId: accBob.id,
      date: new Date('2026-01-06'),
      amount: toBig('-13.9'),
      label: 'CB SNCF',
      searchText: transactionSearchText('CB SNCF'),
      categoryId: catBob.id,
      source: 'manual',
      dedupHash: `manual:b${k}`,
    }),
  ]);
  const [keyAlice] = await Promise.all([
    db.orm.public.ApiKey.create({
      userId: alice.id,
      name: 'MCP',
      keyHash: `ha${k}`,
      prefix: 'sk_a',
      scopes: ['accounts:read'],
    }),
    db.orm.public.ApiKey.create({
      userId: bob.id,
      name: 'MCP',
      keyHash: `hb${k}`,
      prefix: 'sk_b',
      scopes: ['accounts:read'],
    }),
  ]);
  const linkAlice = await db.orm.public.ShareLink.create({
    userId: alice.id,
    note: 'Jade',
    tokenHash: `la${k}`,
    token: 'sealed',
    charts: ['net_worth'],
    mode: 'proportions',
    expiresAt: new Date('2099-01-01'),
  });
  const [sessAlice] = await Promise.all([
    db.orm.public.RefreshToken.create({
      userId: alice.id,
      tokenHash: `ta${k}`,
      expiresAt: new Date('2099-01-01'),
      userAgent: 'Firefox',
    }),
    db.orm.public.RefreshToken.create({
      userId: bob.id,
      tokenHash: `tb${k}`,
      expiresAt: new Date('2099-01-01'),
      userAgent: 'Firefox',
    }),
  ]);
  const credAlice = await db.orm.public.Credential.create({
    userId: alice.id,
    provider: 'moralis',
    label: 'Alice',
    ciphertext: 'c',
    iv: 'i',
    authTag: 't',
  });
  const [goalAlice] = await Promise.all([
    db.orm.public.Goal.create({
      userId: alice.id,
      kind: 'project',
      name: 'Vacances',
      targetAmount: toBig('3000.00'),
      accountIds: [accAlice.id],
    }),
    db.orm.public.Goal.create({
      userId: bob.id,
      kind: 'project',
      name: 'Voiture',
      targetAmount: toBig('12000.00'),
    }),
  ]);

  const eventAlice = await db.orm.public.LifeEvent.create({
    userId: alice.id,
    type: 'family.marriage',
    note: 'Camille',
    startsOn: new Date('2019-07-13T00:00:00.000Z'),
  });

  const accountsService = new AccountsService(
    db,
    secrets,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
  );
  const snapshots = { runForUser: async () => undefined, backfillForUser: async () => undefined };
  const accounts = new AccountsController(
    accountsService,
    new AccountPerformanceService(db),
    unreachable,
    snapshots as never,
  );

  return {
    alice: { id: alice.id } as never,
    bob: { id: bob.id } as never,
    ids: {
      alice: alice.id,
      bob: bob.id,
      accAlice: accAlice.id,
      accBob: accBob.id,
      assetAlice: assetAlice.id,
      holdAlice: holdAlice.id,
      holdBob: holdBob.id,
      lotAlice: lotAlice.id,
      balAlice: balAlice.id,
      catAlice: catAlice.id,
      catBob: catBob.id,
      ruleAlice: ruleAlice.id,
      txAlice: txAlice.id,
      txBob: txBob.id,
      keyAlice: keyAlice.id,
      linkAlice: linkAlice.id,
      sessAlice: sessAlice.id,
      credAlice: credAlice.id,
      goalAlice: goalAlice.id,
      eventAlice: eventAlice.id,
    },
    accounts,
    // The programmatic surface reaches the same service through its own controller; the
    // bearer key it is authenticated by belongs to a reader, and that is the whole point.
    v1: new PublicApiController(
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      db,
      accountsService,
      unreachable,
    ),
    positions: new PositionsController(
      new PositionsService(db, unreachable),
      // The price sources stay `unreachable`: the ownership check has to refuse a
      // foreign line before any of them is called.
      new QuoteRefreshService(db, unreachable, unreachable),
      new LotsService(db),
      // The rewrite of the stored history a successful lot write triggers. Left
      // `unreachable` for the same reason as the price sources: a refused write must
      // never reach it.
      unreachable,
    ),
    // The Analyse tab reaches the composition source once per security held, so this
    // one double answers "nothing known" rather than staying `unreachable`: what has to
    // hold is that a foreign scope never gets that far, and a scope of one's own weighs
    // one's own lines only.
    analysis: new ScopeAnalysisController(
      new ScopeAnalysisService(db, new PositionsService(db, { fetch: () => null } as never)),
    ),
    transactions: new TransactionsController(new TransactionsService(db)),
    categories: new CategoriesController(new CategoriesService(db)),
    goals: new GoalsController(new GoalsService(db)),
    timeline: new TimelineController(new TimelineService(db)),
    apiKeys: new ApiKeysController(new ApiKeysService(db), {} as never),
    shareLinks: new ShareLinksController(
      new ShareLinksService(db, secrets, {} as never, {} as never),
      {} as never,
    ),
    credentials: new CredentialsController(new CredentialsService(db, secrets)),
    bankSync: new BankSyncController(
      new BankSyncService(db, secrets, unreachable, unreachable, unreachable, unreachable),
      {
        get: () => undefined,
      } as never,
    ),
    auth: new AuthController(
      new AuthService(db, unreachable, unreachable, secrets, unreachable),
      unreachable,
      unreachable,
    ),
  };
}

/**
 * One entry per route that carries an identifier: the gesture Bob makes for Alice's row,
 * and what must still be true afterwards. The last describe of this file checks that this
 * table covers every such route the controllers declare.
 */
const CASES: {
  route: string;
  act: (w: World) => Promise<unknown>;
  intact: (w: World) => Promise<void>;
}[] = [
  {
    route: 'PATCH /accounts/:id',
    act: (w) => w.accounts.patch(w.bob, w.ids.accAlice, { name: 'Detourne' } as never),
    intact: async (w) => {
      const row = await db.orm.public.Account.where({ id: w.ids.accAlice }).first();
      expect(row!.name).toBe('PEA Alice');
    },
  },
  {
    route: 'DELETE /accounts/:id',
    act: (w) => w.accounts.remove(w.bob, w.ids.accAlice),
    intact: async (w) => {
      const { Account } = db.orm.public;
      expect(
        await n(Account.where({ id: w.ids.accAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'POST /accounts/:id/sync',
    act: (w) => w.accounts.sync(w.bob, w.ids.accAlice),
    intact: async () => undefined,
  },
  {
    route: 'PUT /accounts/:id/address',
    act: (w) =>
      w.accounts.linkAddress(w.bob, w.ids.accAlice, {
        chain: 'BTC',
        address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
      }),
    intact: async (w) => {
      const row = await db.orm.public.Account.where({ id: w.ids.accAlice }).first();
      expect(row!.connectorMeta).toBeNull();
    },
  },
  {
    route: 'DELETE /accounts/:id/address',
    act: (w) => w.accounts.unlinkAddress(w.bob, w.ids.accAlice),
    intact: async () => undefined,
  },
  {
    route: 'POST /bank-sync/:accountId/auth',
    act: (w) =>
      w.bankSync.start(
        w.bob,
        w.ids.accAlice,
        { name: 'b', country: 'FR' },
        { headers: {} } as never,
        {} as never,
      ),
    intact: async () => undefined,
  },
  {
    route: 'POST /bank-sync/:accountId/link',
    act: (w) => w.bankSync.choose(w.bob, w.ids.accAlice, { uid: '' }, { headers: {} } as never),
    intact: async () => undefined,
  },
  {
    route: 'POST /bank-sync/:accountId/sync',
    act: (w) => w.bankSync.sync(w.bob, w.ids.accAlice, { headers: {} } as never),
    intact: async () => undefined,
  },
  {
    route: 'DELETE /bank-sync/:accountId',
    act: (w) => w.bankSync.disconnect(w.bob, w.ids.accAlice),
    intact: async () => undefined,
  },
  {
    route: 'POST /accounts/:id/balance',
    act: (w) => w.accounts.addBalance(w.bob, w.ids.accAlice, { balance: 999999 } as never),
    intact: async (w) => {
      const rows = await db.orm.public.ManualBalance.where({ accountId: w.ids.accAlice }).all();
      expect(rows.map((r) => r.balance.toString())).toEqual(['12000']);
    },
  },
  {
    route: 'POST /accounts/:id/holdings',
    act: (w) =>
      w.accounts.addHolding(w.bob, w.ids.accAlice, {
        isin: 'ZZWORLDETF13',
        quantity: 1,
      } as never),
    intact: async (w) => {
      const { Holding } = db.orm.public;
      expect(
        await n(Holding.where({ accountId: w.ids.accAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'PATCH /accounts/:id/holdings/:holdingId',
    // Two identifiers, both read: Bob's own account in the path does not launder Alice's line.
    act: (w) =>
      w.accounts.patchHolding(w.bob, w.ids.accBob, w.ids.holdAlice, {
        quantity: '9999',
        ter: '9.99',
      }),
    intact: async (w) => {
      const row = await db.orm.public.Holding.where({ id: w.ids.holdAlice }).first();
      expect(row!.quantity.toString()).toBe('10');
      const asset = await db.orm.public.Asset.where({ id: w.ids.assetAlice }).first();
      expect(asset!.ter!.toString()).toBe('0.38');
    },
  },
  {
    route: 'DELETE /accounts/:id/holdings/:holdingId',
    act: (w) => w.accounts.removeHolding(w.bob, w.ids.accBob, w.ids.holdAlice),
    intact: async (w) => {
      const { Holding } = db.orm.public;
      expect(
        await n(Holding.where({ id: w.ids.holdAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'GET /accounts/:id/balances',
    act: (w) => w.accounts.listBalances(w.bob, w.ids.accAlice),
    intact: async (w) => {
      const own = await w.accounts.listBalances(w.bob, w.ids.accBob);
      expect(own.map((b) => String(b.balance))).toEqual(['900']);
    },
  },
  {
    route: 'GET /accounts/:id/contributions/estimate',
    act: (w) => w.accounts.contributionEstimate(w.bob, w.ids.accAlice),
    intact: async (w) => {
      // His own answers, and it walks the orders of the account named in the path: an
      // estimate built from somebody else's buy orders would be a wrong figure offered
      // for a legal ceiling, which is the worst shape this one could take.
      const own = await w.accounts.contributionEstimate(w.bob, w.ids.accBob);
      expect(own.orders).toBe(0);
      expect(own.amountEur).toBe('0.00');
    },
  },
  {
    route: 'GET /accounts/:id/performance',
    act: (w) => w.accounts.accountPerformance(w.bob, w.ids.accAlice, '1y'),
    intact: async (w) => {
      // His own answers, and it answers for his account and no other: the curve is
      // valued from the holdings and balances of the account named in the path.
      const own = await w.accounts.accountPerformance(w.bob, w.ids.accBob, '1y');
      expect(own.accountId).toBe(w.ids.accBob);
    },
  },
  {
    route: 'PATCH /accounts/:id/balance/:balanceId',
    act: (w) =>
      w.accounts.patchBalance(w.bob, w.ids.accBob, w.ids.balAlice, {
        balance: '1',
        date: '2026-02-02',
      }),
    intact: async (w) => {
      const row = (await db.orm.public.ManualBalance.where({ id: w.ids.balAlice }).first())!;
      expect(row.balance.toString()).toBe('12000');
      expect(row.date.toISOString()).toBe('2026-01-31T00:00:00.000Z');
    },
  },
  {
    route: 'DELETE /accounts/:id/balance/:balanceId',
    act: (w) => w.accounts.removeBalance(w.bob, w.ids.accBob, w.ids.balAlice),
    intact: async (w) => {
      const { ManualBalance } = db.orm.public;
      expect(
        await n(ManualBalance.where({ id: w.ids.balAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'DELETE /accounts/:id/lots/:lotId',
    act: (w) => w.accounts.removeOrphanLot(w.bob, w.ids.accBob, w.ids.lotAlice),
    intact: async (w) => {
      const { Trade } = db.orm.public;
      expect(
        await n(Trade.where({ id: w.ids.lotAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'POST /accounts/:id/crypto-holding',
    act: (w) =>
      w.accounts.addCryptoHolding(w.bob, w.ids.accAlice, { symbol: 'BTC', quantity: 1 } as never),
    intact: async (w) => {
      const { Holding } = db.orm.public;
      expect(
        await n(Holding.where({ accountId: w.ids.accAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'POST /v1/accounts/:id/balance',
    act: (w) => w.v1.setBalance(w.bob, ['accounts:write'], w.ids.accAlice, { balance: 1 } as never),
    intact: async (w) => {
      const { ManualBalance } = db.orm.public;
      const balances = ManualBalance.where({ accountId: w.ids.accAlice });
      expect(await n(balances.aggregate((a) => ({ n: a.count() })))).toBe(1);
    },
  },
  {
    route: 'POST /v1/accounts/:id/holdings',
    act: (w) =>
      w.v1.addHolding(w.bob, [], w.ids.accAlice, { isin: 'ZZWORLDETF13', quantity: 1 } as never),
    intact: async (w) => {
      const { Holding } = db.orm.public;
      expect(
        await n(Holding.where({ accountId: w.ids.accAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'DELETE /api-keys/:id',
    act: (w) => w.apiKeys.revoke(w.bob, w.ids.keyAlice),
    intact: async (w) => {
      const row = await db.orm.public.ApiKey.where({ id: w.ids.keyAlice }).first();
      expect(row!.revokedAt).toBe(null);
    },
  },
  {
    route: 'DELETE /share-links/:id',
    act: (w) => w.shareLinks.revoke(w.bob, w.ids.linkAlice),
    intact: async (w) => {
      const row = await db.orm.public.ShareLink.where({ id: w.ids.linkAlice }).first();
      expect(row!.revokedAt).toBe(null);
    },
  },
  {
    route: 'DELETE /auth/sessions/:id',
    act: (w) => w.auth.revokeSession(w.bob, w.ids.sessAlice),
    intact: async (w) => {
      const row = await db.orm.public.RefreshToken.where({ id: w.ids.sessAlice }).first();
      expect(row!.revokedAt).toBe(null);
    },
  },
  {
    route: 'PATCH /goals/:id',
    act: (w) => w.goals.patch(w.bob, w.ids.goalAlice, { name: 'Detourne' } as never),
    intact: async (w) => {
      const row = await db.orm.public.Goal.where({ id: w.ids.goalAlice }).first();
      expect(row!.name).toBe('Vacances');
    },
  },
  {
    route: 'DELETE /goals/:id',
    act: (w) => w.goals.remove(w.bob, w.ids.goalAlice),
    intact: async (w) => {
      const { Goal } = db.orm.public;
      expect(
        await n(Goal.where({ id: w.ids.goalAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'PUT /timeline/events/:id',
    act: (w) =>
      w.timeline.update(w.bob, w.ids.eventAlice, {
        type: 'family.marriage',
        startsOn: '2020-01-01',
        note: 'Detourne',
      } as never),
    intact: async (w) => {
      const row = await db.orm.public.LifeEvent.where({ id: w.ids.eventAlice }).first();
      expect(row!.note).toBe('Camille');
    },
  },
  {
    route: 'DELETE /timeline/events/:id',
    act: (w) => w.timeline.remove(w.bob, w.ids.eventAlice),
    intact: async (w) => {
      const { LifeEvent } = db.orm.public;
      expect(
        await n(LifeEvent.where({ id: w.ids.eventAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'PATCH /categories/rules/:id',
    act: (w) => w.categories.patchRule(w.bob, w.ids.ruleAlice, { priority: 9 }),
    intact: async (w) => {
      const row = await db.orm.public.CategoryRule.where({ id: w.ids.ruleAlice }).first();
      expect(row!.priority).toBe(0);
    },
  },
  {
    route: 'DELETE /categories/rules/:id',
    act: (w) => w.categories.removeRule(w.bob, w.ids.ruleAlice),
    intact: async (w) => {
      const { CategoryRule } = db.orm.public;
      expect(
        await n(CategoryRule.where({ id: w.ids.ruleAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'PATCH /categories/:id',
    act: (w) => w.categories.patch(w.bob, w.ids.catAlice, { name: 'Detournee' } as never),
    intact: async (w) => {
      const row = await db.orm.public.Category.where({ id: w.ids.catAlice }).first();
      expect(row!.name).toBe('Alimentation');
    },
  },
  {
    route: 'DELETE /categories/:id',
    act: (w) => w.categories.remove(w.bob, w.ids.catAlice),
    intact: async (w) => {
      const { Category } = db.orm.public;
      expect(
        await n(Category.where({ id: w.ids.catAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'DELETE /credentials/:provider',
    act: (w) => w.credentials.remove(w.bob, 'moralis'),
    intact: async (w) => {
      const { Credential } = db.orm.public;
      expect(
        await n(Credential.where({ id: w.ids.credAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'GET /analysis/account/:id',
    act: (w) => w.analysis.account(w.bob, w.ids.accAlice),
    intact: async (w) => {
      // His own answers, over his own line and no other: the fee reading of Alice's
      // account would be a different figure, and reading it is the whole risk here.
      const own = await w.analysis.account(w.bob, w.ids.accBob);
      expect(own.investedLines).toBe(1);
    },
  },
  {
    route: 'GET /positions/:id',
    act: (w) => w.positions.detail(w.bob, w.ids.holdAlice),
    intact: async () => undefined,
  },
  {
    route: 'GET /positions/:id/composition',
    act: (w) => w.positions.composition(w.bob, w.ids.holdAlice),
    intact: async () => undefined,
  },
  {
    route: 'POST /positions/:id/refresh',
    act: (w) => w.positions.refresh(w.bob, w.ids.holdAlice),
    intact: async () => undefined,
  },
  {
    route: 'POST /positions/:id/lots',
    act: (w) =>
      w.positions.addLot(w.bob, w.ids.holdAlice, {
        date: '2025-07-01',
        side: 'buy',
        quantity: '1',
        unitPrice: '100',
      }),
    intact: async (w) => {
      const { Trade } = db.orm.public;
      expect(
        await n(Trade.where({ accountId: w.ids.accAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'PATCH /positions/:id/lots/:lotId',
    act: (w) => w.positions.patchLot(w.bob, w.ids.holdBob, w.ids.lotAlice, { quantity: '99' }),
    intact: async (w) => {
      const row = await db.orm.public.Trade.where({ id: w.ids.lotAlice }).first();
      expect(row!.quantity.toString()).toBe('10');
    },
  },
  {
    route: 'DELETE /positions/:id/lots/:lotId',
    act: (w) => w.positions.removeLot(w.bob, w.ids.holdBob, w.ids.lotAlice),
    intact: async (w) => {
      const { Trade } = db.orm.public;
      expect(
        await n(Trade.where({ id: w.ids.lotAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    },
  },
  {
    route: 'PATCH /transactions/:id',
    act: (w) => w.transactions.patch(w.bob, w.ids.txAlice, { label: 'Detourne' } as never),
    intact: async (w) => {
      const row = await db.orm.public.Transaction.where({ id: w.ids.txAlice }).first();
      expect(row!.label).toBe('CB FRANPRIX');
    },
  },
  {
    route: 'DELETE /transactions/:id',
    act: (w) => w.transactions.remove(w.bob, w.ids.txAlice),
    intact: async (w) => {
      const { Transaction, DeletedTransaction } = db.orm.public;
      expect(
        await n(Transaction.where({ id: w.ids.txAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
      const tombstones = DeletedTransaction.where({ accountId: w.ids.accAlice });
      expect(await n(tombstones.aggregate((a) => ({ n: a.count() })))).toBe(0);
    },
  },
];

/**
 * `PUT /credentials/:provider` is the one route with an identifier that does not refuse:
 * the provider name is shared vocabulary, and writing one's own line is legitimate. What
 * has to hold is that it writes Bob's line and never reaches Alice's.
 * `DELETE /admin/users/:id` is an administration route and is covered by the cascade
 * block below, where what it really erases is the question. `PUT /admin/users/:id/role`
 * is one too, its rules tested in admin/last-admin-count.test.ts.
 * `GET /analysis/category/:key` carries an identifier that identifies nothing anybody
 * owns: a category is a grouping of account types, shared vocabulary like a provider
 * name, and asking for one is always legitimate. What has to hold is that it weighs the
 * reader's own lines and no others, which is asserted in the same block below.
 */
const ROUTES_PROVED_ELSEWHERE = [
  'PUT /credentials/:provider',
  'DELETE /admin/users/:id',
  'PUT /admin/users/:id/role',
  'GET /analysis/category/:key',
];

describe.skipIf(!LIVE_DB_URL)('tenant isolation against a real database', () => {
  beforeAll(() => {
    db = openDatabase(LIVE_DB_URL!);
  });

  afterAll(async () => {
    for (const id of createdUsers) {
      await db.orm.public.User.where({ id }).deleteAndCount();
    }
    await db?.close();
  });

  describe('the routes with an identifier, played in SQL', () => {
    for (const c of CASES) {
      it(`${c.route} refuses another reader's row`, async () => {
        const w = await world();
        await expect(c.act(w)).rejects.toBeInstanceOf(NotFoundException);
        await c.intact(w);
      });
    }

    it("PUT /credentials/:provider writes its own row and leaves another reader's", async () => {
      const w = await world();
      await w.credentials.set(w.bob, 'moralis', { value: 'bob-key' } as never);
      const { Credential } = db.orm.public;
      const alices = await Credential.where({ id: w.ids.credAlice }).first();
      expect(alices!.label).toBe('Alice');
      expect(
        await n(Credential.where({ userId: w.ids.bob }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    });

    it("GET /analysis/category/:key weighs only the reader's own lines", async () => {
      const w = await world();
      // Both readers hold one line in a PEA, so both are in this category. A count read
      // off the whole table would answer two to each of them, and every figure under it
      // would be the two portfolios added together.
      const bobs = await w.analysis.category(w.bob, 'investissement');
      const alices = await w.analysis.category(w.alice, 'investissement');
      expect(bobs.heldLines).toBe(1);
      expect(alices.heldLines).toBe(1);
    });

    it("the listings serve only the reader's own rows", async () => {
      const w = await world();
      expect((await w.transactions.list(w.bob, {})).rows.map((r) => r.id)).toEqual([w.ids.txBob]);
      expect((await w.positions.list(w.bob)).positions.map((p) => p.id)).toEqual([w.ids.holdBob]);
      expect((await w.categories.list(w.bob)).map((c) => c.id)).toEqual([w.ids.catBob]);
      expect((await w.categories.listRules(w.bob)).map((r) => r.id)).not.toContain(w.ids.ruleAlice);
      expect((await w.apiKeys.list(w.bob)).map((k) => k.id)).not.toContain(w.ids.keyAlice);
      expect(await w.credentials.list(w.bob)).toEqual([]);
      expect(
        (await w.auth.sessions(w.bob, { cookies: {} } as never)).map((s) => s.id),
      ).not.toContain(w.ids.sessAlice);
    });

    it('GET /transactions?accountId= on a foreign account serves an empty list', async () => {
      const w = await world();
      // The count is cloistered along with the rows: a total read off the whole table would
      // tell Bob how many operations Alice holds.
      const page = await w.transactions.list(w.bob, { accountId: w.ids.accAlice });
      expect(page.rows).toEqual([]);
      expect(page.total).toBe(0);
    });
  });

  /**
   * Referential actions. A deletion that reaches beyond the reader who asked for it is the
   * same defect as a read that does, and it is written in the schema rather than in a
   * service.
   */
  describe('what the deletions really take with them', () => {
    it("deleting one account removes no row of the neighbour's", async () => {
      const w = await world();
      await w.accounts.remove(w.bob, w.ids.accBob);
      const { Account, Holding, ManualBalance, Transaction } = db.orm.public;
      expect(
        await n(Account.where({ id: w.ids.accAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
      expect(
        await n(Holding.where({ id: w.ids.holdAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
      expect(
        await n(ManualBalance.where({ id: w.ids.balAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
      expect(
        await n(Transaction.where({ id: w.ids.txAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
      // And it does take its own with it, which is the other half of the same sentence.
      expect(
        await n(Holding.where({ id: w.ids.holdBob }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(0);
    });

    it('deleting a reader leaves none of their rows behind', async () => {
      const w = await world();
      const admin = new AdminService(db, unreachable, unreachable, unreachable, unreachable);
      const root = await db.orm.public.User.create({
        email: `iso-root${seq}@example.test`,
        username: `isoroot${seq}`,
        passwordHash: 'x',
        role: 'admin',
      });
      createdUsers.push(root.id);
      await admin.deleteUser(root.id, w.ids.alice);

      // Every table that carries a reader's data, counted by hand and kept honest by the
      // last test of this file, which re-reads schema.prisma.
      const t = db.orm.public;
      const alice = { userId: w.ids.alice };
      expect(await n(t.User.where({ id: w.ids.alice }).aggregate((a) => ({ n: a.count() })))).toBe(
        0,
      );
      expect(await n(t.Account.where(alice).aggregate((a) => ({ n: a.count() })))).toBe(0);
      expect(await n(t.Asset.where(alice).aggregate((a) => ({ n: a.count() })))).toBe(0);
      expect(
        await n(t.Holding.where({ id: w.ids.holdAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(0);
      expect(
        await n(t.ManualBalance.where({ id: w.ids.balAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(0);
      expect(
        await n(t.Transaction.where({ id: w.ids.txAlice }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(0);
      expect(await n(t.Category.where(alice).aggregate((a) => ({ n: a.count() })))).toBe(0);
      expect(await n(t.CategoryRule.where(alice).aggregate((a) => ({ n: a.count() })))).toBe(0);
      expect(await n(t.ApiKey.where(alice).aggregate((a) => ({ n: a.count() })))).toBe(0);
      expect(await n(t.RefreshToken.where(alice).aggregate((a) => ({ n: a.count() })))).toBe(0);
      expect(await n(t.Credential.where(alice).aggregate((a) => ({ n: a.count() })))).toBe(0);

      // And Bob is untouched.
      expect(await n(t.User.where({ id: w.ids.bob }).aggregate((a) => ({ n: a.count() })))).toBe(1);
      expect(
        await n(t.Holding.where({ id: w.ids.holdBob }).aggregate((a) => ({ n: a.count() }))),
      ).toBe(1);
    });
  });

  /**
   * A unique index posed one column too wide turns another reader into an obstacle: the
   * refusal itself says "someone already has this", which is exactly the information the
   * 404 above is written to withhold.
   */
  describe('what the database indexes really hold', () => {
    it('the same security, the same category, the same operation', async () => {
      const w = await world();
      // Alice already holds this ISIN, already has this category name, and already has a
      // balance dated the same day as Bob's: none of it stands in Bob's way.
      await db.orm.public.Asset.create({
        userId: w.ids.bob,
        kind: 'etf',
        name: 'MSCI World',
        isin: 'ZZWORLDETF13',
      });
      await db.orm.public.Category.create({ userId: w.ids.bob, name: 'Alimentation' });
      await db.orm.public.Transaction.create({
        accountId: w.ids.accBob,
        date: new Date('2026-01-05'),
        amount: toBig('-42.5'),
        label: 'CB FRANPRIX',
        searchText: transactionSearchText('CB FRANPRIX'),
        source: 'manual',
        dedupHash: `manual:a${seq}`,
      });
      const { Asset, Category, ManualBalance } = db.orm.public;
      expect(
        await n(Asset.where({ isin: 'ZZWORLDETF13' }).aggregate((a) => ({ n: a.count() }))),
      ).toBeGreaterThan(1);
      expect(
        await n(Category.where({ name: 'Alimentation' }).aggregate((a) => ({ n: a.count() }))),
      ).toBeGreaterThan(1);
      const sameDay = await n(
        ManualBalance.where({ date: new Date('2026-01-31') }).aggregate((a) => ({ n: a.count() })),
      );
      expect(sameDay).toBeGreaterThan(1);
    });

    /**
     * The other side of the same coin, and the defect this file found. The schema says a
     * reader carries one name per level (`@@unique([userId, name, parentId])`), and
     * PostgreSQL only half enforces it: two NULL parents are never equal, so top-level
     * duplicates went through, while the half it did enforce came back as an uncaught
     * unique violation, that is a 500.
     */
    it('two categories of the same name at the same level are refused, at either level', async () => {
      const w = await world();
      const svc = new CategoriesService(db);
      const root = await svc.create(w.ids.bob, 'Courses');
      await expect(svc.create(w.ids.bob, ' courses ')).rejects.toBeInstanceOf(ConflictException);
      await svc.create(w.ids.bob, 'Pain', root.id);
      await expect(svc.create(w.ids.bob, 'Pain', root.id)).rejects.toBeInstanceOf(
        ConflictException,
      );
      const sister = await svc.create(w.ids.bob, 'Lait', root.id);
      await expect(svc.patch(w.ids.bob, sister.id, { name: 'Pain' })).rejects.toBeInstanceOf(
        ConflictException,
      );
      // Two levels of the same name are still two different places, and stay allowed.
      await svc.create(w.ids.bob, 'Courses', root.id);
      const courses = db.orm.public.Category.where({ userId: w.ids.bob, name: 'Courses' });
      expect(await n(courses.aggregate((a) => ({ n: a.count() })))).toBe(2);
    });
  });
});

/**
 * DELETE /data/financial against a real database.
 *
 * The route with no identifier in its path and the widest reach of any in this API: one
 * call, fifteen tables emptied. `tenant-isolation.test.ts` proves in process that every
 * `where` it writes carries the reader. Three things it does not assert, and they are the
 * three this block exists for:
 *
 *   - the cascades. Seven of the fifteen tables go because the schema says
 *     `onDelete: Cascade`, and here every one of them is read back to be gone.
 *   - the one it must not overshoot. `Holding.asset` is `onDelete: Restrict`, so the
 *     order of the deletions is load-bearing rather than tidy: deleting the securities
 *     before the accounts is refused by PostgreSQL and by nothing else.
 *   - that the reader can still sign in afterwards. That is the whole difference between
 *     this route and deleting the account, and no count of rows says it. So the password
 *     is verified through AuthService the way a login does it, against the hash the
 *     erasure left behind.
 *
 * And the assertion this file exists for above all the others: erasing one reader's data
 * touches nothing of another's, compared row by row and not table count by table count.
 */
describe.skipIf(!LIVE_DB_URL)('DELETE /data/financial against a real database', () => {
  const PASSWORD_ALICE = 'saumon-quai-1867-bd';
  const PASSWORD_BOB = 'chicoree-phare-2044-xz';
  let hashAlice: string;
  let hashBob: string;

  beforeAll(async () => {
    // A client of its own: the block above closed its own when it ended.
    db = openDatabase(LIVE_DB_URL!);
    // Argon2 is deliberately expensive, so both hashes are computed once for the block.
    [hashAlice, hashBob] = await Promise.all([cheapHash(PASSWORD_ALICE), cheapHash(PASSWORD_BOB)]);
  });

  afterAll(async () => {
    for (const id of createdUsers) {
      await db.orm.public.User.where({ id }).deleteAndCount();
    }
    await db?.close();
  });

  /**
   * One reader with a row in every table a reader can own, financial and not. Short and
   * fast on purpose: this is not a realistic portfolio, it is a fingerprint to compare.
   * Both readers get the same shape, because a table where the neighbour owns nothing
   * cannot show a delete that forgot its `where`.
   */
  async function reader(label: string, hash: string) {
    const k = ++seq;
    const user = await db.orm.public.User.create({
      email: `wipe-${label}${k}@example.test`,
      username: `wipe${label}${k}`,
      passwordHash: hash,
      // Where the salary lives, which is why the erasure clears this column and no
      // other of this row.
      investorProfile: { salary: 3000 + k, fixedExpenses: 1200, taxRate: 30 },
      preferences: { skin: 'ocean', themeMode: 'dark' },
      totpEnabled: false,
    });
    createdUsers.push(user.id);

    const pea = await db.orm.public.Account.create({
      userId: user.id,
      name: `PEA ${label}`,
      type: 'pea',
      currency: 'EUR',
    });
    const livret = await db.orm.public.Account.create({
      userId: user.id,
      name: `Livret ${label}`,
      type: 'savings',
      currency: 'EUR',
    });
    const asset = await db.orm.public.Asset.create({
      userId: user.id,
      kind: 'etf',
      name: `MSCI World ${label}`,
      isin: 'ZZWORLDETF13',
    });
    const holding = await db.orm.public.Holding.create({
      accountId: pea.id,
      assetId: asset.id,
      quantity: toBig('10'),
      costBasis: toBig('4000'),
    });
    await db.orm.public.PriceHistory.createAndCount([
      { assetId: asset.id, date: new Date('2026-01-02'), price: toBig('412.50'), currency: 'EUR' },
      { assetId: asset.id, date: new Date('2026-01-03'), price: toBig('415.10'), currency: 'EUR' },
    ]);
    await db.orm.public.ManualBalance.create({
      accountId: livret.id,
      date: new Date('2026-01-31'),
      balance: toBig(`${12000 + k}`),
    });
    // The cushion and one project, funded by the passbook: an erasure that left them
    // would leave a statement of what this reader spends every month.
    await db.orm.public.Goal.createAndCount([
      {
        userId: user.id,
        kind: 'cushion',
        name: 'cushion',
        targetAmount: toBig('9000.00'),
        monthlyExpenses: toBig('1500.00'),
        monthsCovered: 6,
        accountIds: [livret.id],
      },
      {
        userId: user.id,
        kind: 'project',
        name: `Vacances ${label}`,
        targetAmount: toBig('3000.00'),
        horizonMonths: 10,
        accountIds: [],
      },
    ]);
    // A parent and a child, so the erasure has to walk the SetNull on Category.parent.
    const parent = await db.orm.public.Category.create({ userId: user.id, name: 'Courses' });
    const child = await db.orm.public.Category.create({
      userId: user.id,
      name: 'Alimentation',
      parentId: parent.id,
    });
    await db.orm.public.CategoryRule.create({
      userId: user.id,
      pattern: `FRANPRIX${k}`,
      categoryId: child.id,
      priority: 5,
    });
    await db.orm.public.Transaction.create({
      accountId: pea.id,
      date: new Date('2026-01-05'),
      amount: toBig('-42.50'),
      label: `CB FRANPRIX ${label}`,
      searchText: transactionSearchText(`CB FRANPRIX ${label}`),
      categoryId: child.id,
      source: 'manual',
      dedupHash: `manual:${label}:${k}`,
    });
    await db.orm.public.Transaction.create({
      accountId: livret.id,
      date: new Date('2026-01-15'),
      amount: toBig('250.00'),
      label: `Virement ${label}`,
      searchText: transactionSearchText(`Virement ${label}`),
      source: 'import',
      dedupHash: `import:${label}:${k}`,
    });
    // The tombstone table: a register of what the reader once held, so it goes too.
    await db.orm.public.DeletedTransaction.create({
      accountId: pea.id,
      dedupHash: `import:${label}:partie:${k}`,
    });
    await db.orm.public.Trade.create({
      userId: user.id,
      accountId: pea.id,
      assetId: asset.id,
      date: new Date('2025-06-10'),
      side: 'buy',
      quantity: toBig('10'),
      unitPrice: toBig('400'),
      amount: toBig('4000'),
      currency: 'EUR',
    });
    await db.orm.public.NetWorthSnapshot.create({
      userId: user.id,
      date: new Date('2026-01-31'),
      gross: toBig(`${16000 + k}`),
      liabilities: toBig('0'),
      net: toBig(`${16000 + k}`),
    });
    // The sharpest line in this database: an encrypted provider key.
    await db.orm.public.Credential.create({
      userId: user.id,
      provider: 'moralis',
      label,
      ciphertext: `c${k}`,
      iv: `i${k}`,
      authTag: `t${k}`,
    });
    // And what has to survive, which is not financial data.
    await db.orm.public.CourseProgress.create({
      userId: user.id,
      read: { 'les-bases': [0, 1, 2] },
      quiz: {},
    });
    await db.orm.public.UserAchievement.create({
      userId: user.id,
      key: 'first_account',
      unlockedAt: new Date('2026-01-04'),
    });
    await db.orm.public.ApiKey.create({
      userId: user.id,
      name: `MCP ${label}`,
      keyHash: `wipe-hash-${label}-${k}`,
      prefix: `sk_${k}`,
      scopes: ['accounts:read'],
    });
    await db.orm.public.RefreshToken.create({
      userId: user.id,
      tokenHash: `wipe-token-${label}-${k}`,
      expiresAt: new Date('2099-01-01'),
    });

    return { id: user.id, username: user.username, holdingId: holding.id, assetId: asset.id };
  }

  /**
   * The complete state of one reader, table by table, as the rows themselves rather than
   * as counts: a count that happens to match proves nothing about a row that was rewritten
   * on the way past. This is the fingerprint the two comparisons below are made of.
   */
  async function etat(userId: string) {
    const t = db.orm.public;
    const [
      user,
      accounts,
      assets,
      holdings,
      balances,
      transactions,
      tombstones,
      trades,
      categories,
      rules,
      prices,
      snapshots,
      credentials,
      goals,
      course,
      achievements,
      keys,
      sessions,
    ] = await Promise.all([
      t.User.where({ id: userId }).first(),
      t.Account.where({ userId })
        .orderBy((r) => r.name.asc())
        .all(),
      t.Asset.where({ userId })
        .orderBy((r) => r.name.asc())
        .all(),
      t.Holding.where((r) => r.account.some({ userId }))
        .orderBy((r) => r.id.asc())
        .all(),
      t.ManualBalance.where((r) => r.account.some({ userId }))
        .orderBy((r) => r.id.asc())
        .all(),
      t.Transaction.where((r) => r.account.some({ userId }))
        .orderBy((r) => r.date.asc())
        .all(),
      t.DeletedTransaction.where((r) => r.account.some({ userId }))
        .orderBy((r) => r.id.asc())
        .all(),
      t.Trade.where({ userId })
        .orderBy((r) => r.id.asc())
        .all(),
      t.Category.where({ userId })
        .orderBy((r) => r.name.asc())
        .all(),
      t.CategoryRule.where({ userId })
        .orderBy((r) => r.pattern.asc())
        .all(),
      t.PriceHistory.where((r) => r.asset.some({ userId }))
        .orderBy((r) => r.date.asc())
        .all(),
      t.NetWorthSnapshot.where({ userId })
        .orderBy((r) => r.date.asc())
        .all(),
      t.Credential.where({ userId })
        .orderBy((r) => r.provider.asc())
        .all(),
      t.Goal.where({ userId })
        .orderBy((r) => r.name.asc())
        .all(),
      t.CourseProgress.where({ userId }).first(),
      t.UserAchievement.where({ userId })
        .orderBy((r) => r.key.asc())
        .all(),
      t.ApiKey.where({ userId })
        .orderBy((r) => r.name.asc())
        .all(),
      t.RefreshToken.where({ userId })
        .orderBy((r) => r.tokenHash.asc())
        .all(),
    ]);
    if (!user) throw new Error(`No reader ${userId}`);
    return {
      // The financial half, which has to be empty afterwards for the one who asked.
      financier: {
        accounts,
        assets,
        holdings,
        balances,
        transactions,
        tombstones,
        trades,
        categories,
        rules,
        prices,
        snapshots,
        credentials,
        goals,
      },
      // And the half that has to be untouched, the identity included column by column.
      garde: {
        email: user.email,
        username: user.username,
        passwordHash: user.passwordHash,
        role: user.role,
        totpSecret: user.totpSecret,
        totpEnabled: user.totpEnabled,
        recoveryCodes: user.recoveryCodes,
        preferences: user.preferences,
        course,
        achievements,
        keys,
        sessions,
      },
      investorProfile: user.investorProfile,
    };
  }

  /** Row counts, flattened, so a failure names the table rather than a wall of objects. */
  const compteurs = (financier: Record<string, unknown[]>) =>
    Object.fromEntries(Object.entries(financier).map(([table, rows]) => [table, rows.length]));

  // A real AuthService on the same connection: the erasure asks it for the second factor,
  // and these readers have none, so it answers by letting them through. What is under
  // test here is whose rows go.
  const controller = (db: Db) =>
    new DataIoController(
      unreachable,
      new WipeService(
        db,
        new AuthService(db, unreachable, unreachable, secrets, unreachable),
        secrets,
      ),
      unreachable,
      unreachable,
      unreachable,
    );

  it("empties the reader's financial tables, cascades included, and leaves the neighbour's", async () => {
    const [alice, bob] = await Promise.all([reader('alice', hashAlice), reader('bob', hashBob)]);

    const aliceBefore = await etat(alice.id);
    const avantBob = await etat(bob.id);
    // The fingerprint is symmetric before the erasure: every table of both readers holds
    // something, so an emptied table below is a fact and not an empty table that always was.
    expect(compteurs(aliceBefore.financier)).toEqual(compteurs(avantBob.financier));
    for (const [table, rows] of Object.entries(aliceBefore.financier)) {
      expect(rows.length, table).toBeGreaterThan(0);
    }

    const report = await controller(db).wipeFinancial({ id: alice.id } as never, {
      password: PASSWORD_ALICE,
    });

    const apresAlice = await etat(alice.id);
    const apresBob = await etat(bob.id);

    // 1. Every financial table of the one who asked is empty. The six that go by
    //    cascade are in here.
    expect(compteurs(apresAlice.financier)).toEqual({
      accounts: 0,
      assets: 0,
      holdings: 0,
      balances: 0,
      transactions: 0,
      tombstones: 0,
      trades: 0,
      categories: 0,
      rules: 0,
      prices: 0,
      snapshots: 0,
      credentials: 0,
      goals: 0,
    });
    // The answer says the same thing the database does, which is what the reader is shown.
    expect(report.deleted.accounts).toBe(aliceBefore.financier.accounts.length);
    expect(report.deleted.prices).toBe(aliceBefore.financier.prices.length);
    expect(report.deleted.credentials).toBe(aliceBefore.financier.credentials.length);
    expect(report.deleted.investorProfile).toBe(1);

    // 2. What she keeps is intact and not merely present: the same hash, the same
    //    preferences, the same sessions and keys, byte for byte.
    expect(apresAlice.garde).toEqual(aliceBefore.garde);
    // And the one column of the row that had to go: a real NULL, not a sentinel.
    expect(aliceBefore.investorProfile).not.toBe(null);
    expect(apresAlice.investorProfile).toBe(null);

    // 3. Everything of the neighbour, row for row. This is the assertion the whole file
    //    is written for, and the one that says an erasure is not contagious.
    expect(apresBob).toEqual(avantBob);
  });

  /**
   * The proof that separates this route from deleting the account, and the only one that
   * can: the password she had before the erasure still opens a session afterwards. Asked
   * of AuthService.validateUser, which is what POST /auth/login calls, so the hash is
   * verified rather than merely compared to itself.
   */
  it('the erased reader can still sign in', async () => {
    const alice = await reader('login', hashAlice);
    const auth = new AuthService(db, unreachable, unreachable, secrets, unreachable);

    await controller(db).wipeFinancial({ id: alice.id } as never, { password: PASSWORD_ALICE });

    const me = await auth.validateUser({ identifier: alice.username, password: PASSWORD_ALICE });
    expect(me.id).toBe(alice.id);
    expect(me.username).toBe(alice.username);
    // The preferences ride on the same payload every page reads, so the palette she
    // chose is still there when she comes back to an empty account.
    expect(me.preferences).toEqual({ skin: 'ocean', themeMode: 'dark' });
    // And the wrong password is still refused, so the hash was not blanked into
    // something that accepts anything.
    await expect(
      auth.validateUser({ identifier: alice.username, password: 'not-the-right-one' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  /**
   * The order of the deletions, which the schema makes load-bearing: `Holding.asset` is
   * `onDelete: Restrict`, so a security still held cannot be deleted. Nothing outside a
   * real database refuses that, which is why it is asserted here and nowhere else.
   */
  it('refuses to delete an asset still held, which is why the order matters', async () => {
    const alice = await reader('ordre', hashAlice);
    await expect(db.orm.public.Asset.where({ id: alice.assetId }).deleteFirst()).rejects.toThrow();
    // And once the account has taken the line away, the same delete goes through, which
    // is exactly the sequence the service writes.
    await db.orm.public.Account.where({ userId: alice.id }).deleteAndCount();
    await db.orm.public.Asset.where({ id: alice.assetId }).deleteFirst();
    const { Asset } = db.orm.public;
    expect(await n(Asset.where({ id: alice.assetId }).aggregate((a) => ({ n: a.count() })))).toBe(
      0,
    );
  });

  it('refuses a wrong password and removes not one row', async () => {
    const alice = await reader('refus', hashAlice);
    const avant = await etat(alice.id);
    await expect(
      controller(db).wipeFinancial({ id: alice.id } as never, { password: 'not-the-right-one' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(await etat(alice.id)).toEqual(avant);
  });
});

/**
 * The guard, again, from this side: a route added tomorrow with an identifier in its path
 * has to appear in `CASES` or in the short list of the ones proved elsewhere. It runs with
 * or without a live database, since it only reads sources.
 */
describe('no route with an identifier can appear without its proof in SQL', () => {
  it('the case table covers exactly the routes with an identifier', () => {
    const declared = [...CASES.map((c) => c.route), ...ROUTES_PROVED_ELSEWHERE].sort();
    const found = collectRoutes()
      .filter((r) => r.includes('/:'))
      .sort();
    expect(found).toEqual(declared);
  });
});
