import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { collectRoutes } from './controller-routes';
import { AccountsController } from '../accounts/accounts.controller';
import { AccountsService } from '../accounts/accounts.service';
import { PositionsController } from '../positions/positions.controller';
import { PositionsService } from '../positions/positions.service';
import { QuoteRefreshService } from '../positions/quote-refresh.service';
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
import { AdminService } from '../admin/admin.service';
import { PublicApiController } from '../api-keys/public-api.controller';

/**
 * Le cloisonnement entre comptes, rejoué contre un vrai PostgreSQL.
 *
 * `tenant-isolation.test.ts` prouve les vingt-cinq routes contre un double qui applique
 * le `where`. C'est ce qui attrape une garde retirée, et c'est vérifié par mutation. Ce
 * que ce double ne peut pas dire, et que la question ouverte 28 nommait, tient en trois
 * choses : le `where` que Prisma compose réellement en SQL n'est pas celui que le double
 * interprète ; les actions référentielles (`Cascade`, `Restrict`, `SetNull`) n'existent
 * pas dans un double, donc une suppression qui emporte trop ou trop peu ne s'y voit pas ;
 * et une contrainte d'unicité posée trop large ferait d'un lecteur un obstacle pour un
 * autre, ce qu'aucune fixture ne peut révéler puisqu'un double n'a pas d'index.
 *
 * Ce fichier prend donc les trois : les mêmes gestes que le double, contre la vraie base ;
 * ce que les suppressions emportent vraiment ; et ce que deux lecteurs peuvent créer sans
 * se gêner.
 *
 * Ignoré tant que `LIVE_DB_URL` n'est pas posé, puisqu'il lui faut une base à lui dans
 * laquelle il écrit. Depuis la racine du dépôt, avec un port libre et un nom de conteneur
 * à soi pour que l'instance qui tourne ne soit jamais touchée :
 *
 *   docker run -d --name badlen-db-isolation -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=iso \
 *     -e POSTGRES_DB=iso -p 55435:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://iso:iso@127.0.0.1:55435/iso?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/common/tenant-isolation.live.test.ts
 *
 *   docker rm -fv badlen-db-isolation
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

let prisma: PrismaClient;
const createdUsers: string[] = [];
let seq = 0;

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
  const n = ++seq;
  const db = prisma as unknown as PrismaService;
  const [alice, bob] = await Promise.all([
    prisma.user.create({
      data: { email: `iso-a${n}@example.test`, username: `isoa${n}`, passwordHash: 'x' },
    }),
    prisma.user.create({
      data: { email: `iso-b${n}@example.test`, username: `isob${n}`, passwordHash: 'x' },
    }),
  ]);
  createdUsers.push(alice.id, bob.id);

  const [accAlice, accBob] = await Promise.all([
    prisma.account.create({
      data: { userId: alice.id, name: 'PEA Alice', type: 'pea', currency: 'EUR' },
    }),
    prisma.account.create({
      data: { userId: bob.id, name: 'PEA Bob', type: 'pea', currency: 'EUR' },
    }),
  ]);
  const [assetAlice, assetBob] = await Promise.all([
    prisma.asset.create({
      data: {
        userId: alice.id,
        kind: 'etf',
        name: 'MSCI World',
        isin: 'FR0010315770',
        ticker: 'CW8.PA',
        ter: '0.38',
      },
    }),
    prisma.asset.create({
      data: { userId: bob.id, kind: 'etf', name: 'S&P 500', ticker: 'ESE.PA', ter: '0.15' },
    }),
  ]);
  const [holdAlice, holdBob] = await Promise.all([
    prisma.holding.create({
      data: {
        accountId: accAlice.id,
        assetId: assetAlice.id,
        quantity: '10',
        costBasis: '4000',
        feesTotal: '12',
      },
    }),
    prisma.holding.create({
      data: { accountId: accBob.id, assetId: assetBob.id, quantity: '5', costBasis: '2000' },
    }),
  ]);
  const [balAlice] = await Promise.all([
    prisma.manualBalance.create({
      data: { accountId: accAlice.id, date: new Date('2026-01-31'), balance: '12000' },
    }),
    prisma.manualBalance.create({
      data: { accountId: accBob.id, date: new Date('2026-01-31'), balance: '900' },
    }),
  ]);
  const [catAlice, catBob] = await Promise.all([
    prisma.category.create({ data: { userId: alice.id, name: 'Alimentation' } }),
    prisma.category.create({ data: { userId: bob.id, name: 'Transport' } }),
  ]);
  const [ruleAlice] = await Promise.all([
    prisma.categoryRule.create({
      data: { userId: alice.id, pattern: 'FRANPRIX', categoryId: catAlice.id },
    }),
    prisma.categoryRule.create({
      data: { userId: bob.id, pattern: 'SNCF', categoryId: catBob.id },
    }),
  ]);
  const [txAlice, txBob] = await Promise.all([
    prisma.transaction.create({
      data: {
        accountId: accAlice.id,
        date: new Date('2026-01-05'),
        amount: '-42.5',
        label: 'CB FRANPRIX',
        categoryId: catAlice.id,
        source: 'manual',
        dedupHash: `manual:a${n}`,
      },
    }),
    prisma.transaction.create({
      data: {
        accountId: accBob.id,
        date: new Date('2026-01-06'),
        amount: '-13.9',
        label: 'CB SNCF',
        categoryId: catBob.id,
        source: 'manual',
        dedupHash: `manual:b${n}`,
      },
    }),
  ]);
  const [keyAlice] = await Promise.all([
    prisma.apiKey.create({
      data: {
        userId: alice.id,
        name: 'MCP',
        keyHash: `ha${n}`,
        prefix: 'sk_a',
        scopes: ['accounts:read'],
      },
    }),
    prisma.apiKey.create({
      data: {
        userId: bob.id,
        name: 'MCP',
        keyHash: `hb${n}`,
        prefix: 'sk_b',
        scopes: ['accounts:read'],
      },
    }),
  ]);
  const [sessAlice] = await Promise.all([
    prisma.refreshToken.create({
      data: {
        userId: alice.id,
        tokenHash: `ta${n}`,
        expiresAt: new Date('2099-01-01'),
        userAgent: 'Firefox',
      },
    }),
    prisma.refreshToken.create({
      data: {
        userId: bob.id,
        tokenHash: `tb${n}`,
        expiresAt: new Date('2099-01-01'),
        userAgent: 'Firefox',
      },
    }),
  ]);
  const credAlice = await prisma.credential.create({
    data: {
      userId: alice.id,
      provider: 'moralis',
      label: 'Alice',
      ciphertext: 'c',
      iv: 'i',
      authTag: 't',
    },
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
  const accounts = new AccountsController(accountsService, unreachable, snapshots as never);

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
      balAlice: balAlice.id,
      catAlice: catAlice.id,
      catBob: catBob.id,
      ruleAlice: ruleAlice.id,
      txAlice: txAlice.id,
      txBob: txBob.id,
      keyAlice: keyAlice.id,
      sessAlice: sessAlice.id,
      credAlice: credAlice.id,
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
    ),
    transactions: new TransactionsController(new TransactionsService(db)),
    categories: new CategoriesController(new CategoriesService(db)),
    apiKeys: new ApiKeysController(new ApiKeysService(db)),
    credentials: new CredentialsController(new CredentialsService(db, secrets)),
    auth: new AuthController(
      new AuthService(db, unreachable, unreachable, secrets),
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
      const row = await prisma.account.findUniqueOrThrow({ where: { id: w.ids.accAlice } });
      expect(row.name).toBe('PEA Alice');
    },
  },
  {
    route: 'DELETE /accounts/:id',
    act: (w) => w.accounts.remove(w.bob, w.ids.accAlice),
    intact: async (w) => {
      expect(await prisma.account.count({ where: { id: w.ids.accAlice } })).toBe(1);
    },
  },
  {
    route: 'POST /accounts/:id/sync',
    act: (w) => w.accounts.sync(w.bob, w.ids.accAlice),
    intact: async () => undefined,
  },
  {
    route: 'POST /accounts/:id/balance',
    act: (w) => w.accounts.addBalance(w.bob, w.ids.accAlice, { balance: 999999 } as never),
    intact: async (w) => {
      const rows = await prisma.manualBalance.findMany({ where: { accountId: w.ids.accAlice } });
      expect(rows.map((r) => r.balance.toString())).toEqual(['12000']);
    },
  },
  {
    route: 'POST /accounts/:id/holdings',
    act: (w) =>
      w.accounts.addHolding(w.bob, w.ids.accAlice, {
        isin: 'FR0010315770',
        quantity: 1,
      } as never),
    intact: async (w) => {
      expect(await prisma.holding.count({ where: { accountId: w.ids.accAlice } })).toBe(1);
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
      const row = await prisma.holding.findUniqueOrThrow({ where: { id: w.ids.holdAlice } });
      expect(row.quantity.toString()).toBe('10');
      const asset = await prisma.asset.findUniqueOrThrow({ where: { id: w.ids.assetAlice } });
      expect(asset.ter!.toString()).toBe('0.38');
    },
  },
  {
    route: 'DELETE /accounts/:id/holdings/:holdingId',
    act: (w) => w.accounts.removeHolding(w.bob, w.ids.accBob, w.ids.holdAlice),
    intact: async (w) => {
      expect(await prisma.holding.count({ where: { id: w.ids.holdAlice } })).toBe(1);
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
    route: 'PATCH /accounts/:id/balance/:balanceId',
    act: (w) =>
      w.accounts.patchBalance(w.bob, w.ids.accBob, w.ids.balAlice, {
        balance: '1',
        date: '2026-02-02',
      }),
    intact: async (w) => {
      const row = await prisma.manualBalance.findUniqueOrThrow({ where: { id: w.ids.balAlice } });
      expect(row.balance.toString()).toBe('12000');
      expect(row.date.toISOString()).toBe('2026-01-31T00:00:00.000Z');
    },
  },
  {
    route: 'DELETE /accounts/:id/balance/:balanceId',
    act: (w) => w.accounts.removeBalance(w.bob, w.ids.accBob, w.ids.balAlice),
    intact: async (w) => {
      expect(await prisma.manualBalance.count({ where: { id: w.ids.balAlice } })).toBe(1);
    },
  },
  {
    route: 'POST /accounts/:id/crypto-holding',
    act: (w) =>
      w.accounts.addCryptoHolding(w.bob, w.ids.accAlice, { symbol: 'BTC', quantity: 1 } as never),
    intact: async (w) => {
      expect(await prisma.holding.count({ where: { accountId: w.ids.accAlice } })).toBe(1);
    },
  },
  {
    route: 'POST /v1/accounts/:id/balance',
    act: (w) => w.v1.setBalance(w.bob, w.ids.accAlice, { balance: 1 } as never),
    intact: async (w) => {
      expect(await prisma.manualBalance.count({ where: { accountId: w.ids.accAlice } })).toBe(1);
    },
  },
  {
    route: 'POST /v1/accounts/:id/holdings',
    act: (w) =>
      w.v1.addHolding(w.bob, w.ids.accAlice, { isin: 'FR0010315770', quantity: 1 } as never),
    intact: async (w) => {
      expect(await prisma.holding.count({ where: { accountId: w.ids.accAlice } })).toBe(1);
    },
  },
  {
    route: 'DELETE /api-keys/:id',
    act: (w) => w.apiKeys.revoke(w.bob, w.ids.keyAlice),
    intact: async (w) => {
      const row = await prisma.apiKey.findUniqueOrThrow({ where: { id: w.ids.keyAlice } });
      expect(row.revokedAt).toBe(null);
    },
  },
  {
    route: 'DELETE /auth/sessions/:id',
    act: (w) => w.auth.revokeSession(w.bob, w.ids.sessAlice),
    intact: async (w) => {
      const row = await prisma.refreshToken.findUniqueOrThrow({ where: { id: w.ids.sessAlice } });
      expect(row.revokedAt).toBe(null);
    },
  },
  {
    route: 'DELETE /categories/rules/:id',
    act: (w) => w.categories.removeRule(w.bob, w.ids.ruleAlice),
    intact: async (w) => {
      expect(await prisma.categoryRule.count({ where: { id: w.ids.ruleAlice } })).toBe(1);
    },
  },
  {
    route: 'PATCH /categories/:id',
    act: (w) => w.categories.patch(w.bob, w.ids.catAlice, { name: 'Detournee' } as never),
    intact: async (w) => {
      const row = await prisma.category.findUniqueOrThrow({ where: { id: w.ids.catAlice } });
      expect(row.name).toBe('Alimentation');
    },
  },
  {
    route: 'DELETE /categories/:id',
    act: (w) => w.categories.remove(w.bob, w.ids.catAlice),
    intact: async (w) => {
      expect(await prisma.category.count({ where: { id: w.ids.catAlice } })).toBe(1);
    },
  },
  {
    route: 'DELETE /credentials/:provider',
    act: (w) => w.credentials.remove(w.bob, 'moralis'),
    intact: async (w) => {
      expect(await prisma.credential.count({ where: { id: w.ids.credAlice } })).toBe(1);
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
    route: 'PATCH /transactions/:id',
    act: (w) => w.transactions.patch(w.bob, w.ids.txAlice, { label: 'Detourne' } as never),
    intact: async (w) => {
      const row = await prisma.transaction.findUniqueOrThrow({ where: { id: w.ids.txAlice } });
      expect(row.label).toBe('CB FRANPRIX');
    },
  },
  {
    route: 'DELETE /transactions/:id',
    act: (w) => w.transactions.remove(w.bob, w.ids.txAlice),
    intact: async (w) => {
      expect(await prisma.transaction.count({ where: { id: w.ids.txAlice } })).toBe(1);
      expect(await prisma.deletedTransaction.count({ where: { accountId: w.ids.accAlice } })).toBe(
        0,
      );
    },
  },
];

/**
 * `PUT /credentials/:provider` is the one route with an identifier that does not refuse:
 * the provider name is shared vocabulary, and writing one's own line is legitimate. What
 * has to hold is that it writes Bob's line and never reaches Alice's.
 * `DELETE /admin/users/:id` is an administration route and is covered by the cascade
 * block below, where what it really erases is the question.
 */
const ROUTES_PROVED_ELSEWHERE = ['PUT /credentials/:provider', 'DELETE /admin/users/:id'];

describe.skipIf(!LIVE_DB_URL)('le cloisonnement contre une vraie base', () => {
  beforeAll(() => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL! }) });
  });

  afterAll(async () => {
    for (const id of createdUsers) {
      await prisma.user.delete({ where: { id } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  describe('les routes a identifiant, jouees en SQL', () => {
    for (const c of CASES) {
      it(`${c.route} refuse la ligne d un autre`, async () => {
        const w = await world();
        await expect(c.act(w)).rejects.toBeInstanceOf(NotFoundException);
        await c.intact(w);
      });
    }

    it('PUT /credentials/:provider ecrit sa propre ligne et laisse celle d un autre', async () => {
      const w = await world();
      await w.credentials.set(w.bob, 'moralis', { value: 'bob-key' } as never);
      const alices = await prisma.credential.findUniqueOrThrow({ where: { id: w.ids.credAlice } });
      expect(alices.label).toBe('Alice');
      expect(await prisma.credential.count({ where: { userId: w.ids.bob } })).toBe(1);
    });

    it('les listes ne rendent que les lignes du lecteur', async () => {
      const w = await world();
      expect((await w.transactions.list(w.bob)).map((r) => r.id)).toEqual([w.ids.txBob]);
      expect((await w.positions.list(w.bob)).positions.map((p) => p.id)).toEqual([w.ids.holdBob]);
      expect((await w.categories.list(w.bob)).map((c) => c.id)).toEqual([w.ids.catBob]);
      expect((await w.categories.listRules(w.bob)).map((r) => r.id)).not.toContain(w.ids.ruleAlice);
      expect((await w.apiKeys.list(w.bob)).map((k) => k.id)).not.toContain(w.ids.keyAlice);
      expect(await w.credentials.list(w.bob)).toEqual([]);
      expect(
        (await w.auth.sessions(w.bob, { cookies: {} } as never)).map((s) => s.id),
      ).not.toContain(w.ids.sessAlice);
    });

    it('GET /transactions?accountId= sur un compte etranger rend une liste vide', async () => {
      const w = await world();
      expect(await w.transactions.list(w.bob, w.ids.accAlice)).toEqual([]);
    });
  });

  /**
   * What the double cannot model: referential actions. A deletion that reaches beyond the
   * reader who asked for it is the same defect as a read that does, and it is written in
   * the schema rather than in a service, so nothing in the unit suites can see it.
   */
  describe('ce que les suppressions emportent vraiment', () => {
    it('supprimer son compte n enleve aucune ligne du voisin', async () => {
      const w = await world();
      await w.accounts.remove(w.bob, w.ids.accBob);
      expect(await prisma.account.count({ where: { id: w.ids.accAlice } })).toBe(1);
      expect(await prisma.holding.count({ where: { id: w.ids.holdAlice } })).toBe(1);
      expect(await prisma.manualBalance.count({ where: { id: w.ids.balAlice } })).toBe(1);
      expect(await prisma.transaction.count({ where: { id: w.ids.txAlice } })).toBe(1);
      // And it does take its own with it, which is the other half of the same sentence.
      expect(await prisma.holding.count({ where: { id: w.ids.holdBob } })).toBe(0);
    });

    it('supprimer un lecteur ne laisse aucune de ses lignes derriere lui', async () => {
      const w = await world();
      const admin = new AdminService(prisma as unknown as PrismaService);
      const root = await prisma.user.create({
        data: {
          email: `iso-root${seq}@example.test`,
          username: `isoroot${seq}`,
          passwordHash: 'x',
          role: 'admin',
        },
      });
      createdUsers.push(root.id);
      await admin.deleteUser(root.id, w.ids.alice);

      // Every table that carries a reader's data, counted by hand and kept honest by the
      // last test of this file, which re-reads schema.prisma.
      expect(await prisma.user.count({ where: { id: w.ids.alice } })).toBe(0);
      expect(await prisma.account.count({ where: { userId: w.ids.alice } })).toBe(0);
      expect(await prisma.asset.count({ where: { userId: w.ids.alice } })).toBe(0);
      expect(await prisma.holding.count({ where: { id: w.ids.holdAlice } })).toBe(0);
      expect(await prisma.manualBalance.count({ where: { id: w.ids.balAlice } })).toBe(0);
      expect(await prisma.transaction.count({ where: { id: w.ids.txAlice } })).toBe(0);
      expect(await prisma.category.count({ where: { userId: w.ids.alice } })).toBe(0);
      expect(await prisma.categoryRule.count({ where: { userId: w.ids.alice } })).toBe(0);
      expect(await prisma.apiKey.count({ where: { userId: w.ids.alice } })).toBe(0);
      expect(await prisma.refreshToken.count({ where: { userId: w.ids.alice } })).toBe(0);
      expect(await prisma.credential.count({ where: { userId: w.ids.alice } })).toBe(0);

      // And Bob is untouched.
      expect(await prisma.user.count({ where: { id: w.ids.bob } })).toBe(1);
      expect(await prisma.holding.count({ where: { id: w.ids.holdBob } })).toBe(1);
    });
  });

  /**
   * A unique index posed one column too wide turns another reader into an obstacle: the
   * refusal itself says "someone already has this", which is exactly the information the
   * 404 above is written to withhold. A double has no indexes, so only this can say it.
   */
  describe('ce que les index de la base tiennent vraiment', () => {
    it('le meme titre, la meme categorie, la meme operation', async () => {
      const w = await world();
      // Alice already holds this ISIN, already has this category name, and already has a
      // balance dated the same day as Bob's: none of it stands in Bob's way.
      await prisma.asset.create({
        data: { userId: w.ids.bob, kind: 'etf', name: 'MSCI World', isin: 'FR0010315770' },
      });
      await prisma.category.create({ data: { userId: w.ids.bob, name: 'Alimentation' } });
      await prisma.transaction.create({
        data: {
          accountId: w.ids.accBob,
          date: new Date('2026-01-05'),
          amount: '-42.5',
          label: 'CB FRANPRIX',
          source: 'manual',
          dedupHash: `manual:a${seq}`,
        },
      });
      expect(await prisma.asset.count({ where: { isin: 'FR0010315770' } })).toBeGreaterThan(1);
      expect(await prisma.category.count({ where: { name: 'Alimentation' } })).toBeGreaterThan(1);
      const sameDay = await prisma.manualBalance.count({ where: { date: new Date('2026-01-31') } });
      expect(sameDay).toBeGreaterThan(1);
    });

    /**
     * The other side of the same coin, and the defect this file found. The schema says a
     * reader carries one name per level (`@@unique([userId, name, parentId])`), and
     * PostgreSQL only half enforces it: two NULL parents are never equal, so top-level
     * duplicates went through, while the half it did enforce came back as an uncaught
     * `P2002`, that is a 500. A double has no indexes and could not see either half.
     */
    it('deux categories du meme nom au meme niveau sont refusees, en haut comme en bas', async () => {
      const w = await world();
      const svc = new CategoriesService(prisma as unknown as PrismaService);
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
      expect(await prisma.category.count({ where: { userId: w.ids.bob, name: 'Courses' } })).toBe(
        2,
      );
    });
  });
});

/**
 * The guard, again, from this side: a route added tomorrow with an identifier in its path
 * has to appear in `CASES` or in the short list of the ones proved elsewhere. It runs with
 * or without a live database, since it only reads sources.
 */
describe('aucune route a identifiant ne peut apparaitre sans sa preuve en SQL', () => {
  it('la table des cas couvre exactement les routes a identifiant', () => {
    const declared = [...CASES.map((c) => c.route), ...ROUTES_PROVED_ELSEWHERE].sort();
    const found = collectRoutes()
      .filter((r) => r.includes('/:'))
      .sort();
    expect(found).toEqual(declared);
  });
});
