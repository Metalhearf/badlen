import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';

/**
 * Ce que la colonne fait vraiment d'un montant, contre un vrai PostgreSQL.
 *
 * `line-creation.test.ts` prouve la moitié qui dépend de nous : la forme acceptée, la
 * conversion d'un nombre, et la chaîne passée telle quelle au client Prisma. L'autre
 * moitié n'appartient pas au code et aucun double ne peut la trancher, parce qu'elle
 * est écrite dans le type de la colonne : est-ce qu'une chaîne de dix-huit décimales y
 * arrive entière, qu'est-ce qu'une décimale de trop devient, et qu'est-ce qui se passe
 * quand un montant est plus large que sa colonne. Les trois décisions de cette section
 * reposent sur ces trois réponses, donc les trois sont mesurées ici plutôt que supposées.
 *
 * Ignoré tant que `LIVE_DB_URL` n'est pas posé. Depuis la racine du dépôt, avec un port
 * libre et un conteneur à soi pour que l'instance qui tourne ne soit jamais touchée :
 *
 *   docker run -d --name badlen-db-decimals -e POSTGRES_USER=dec -e POSTGRES_PASSWORD=dec \
 *     -e POSTGRES_DB=dec -p 55437:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://dec:dec@127.0.0.1:55437/dec?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/accounts/decimal-columns.live.test.ts
 *
 *   docker rm -fv badlen-db-decimals
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const unreachable = null as never;

let prisma: PrismaClient;
let accounts: AccountsService;
let userId = '';
let accountId = '';

/** The stored value as PostgreSQL itself prints it, not as Prisma re-renders it. */
async function stored(table: string, column: string, id: string): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<{ v: string }[]>(
    `SELECT "${column}"::text AS v FROM "${table}" WHERE id = $1`,
    id,
  );
  return rows[0]!.v;
}

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  accounts = new AccountsService(
    prisma as unknown as PrismaService,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
  );
  const user = await prisma.user.create({
    data: { email: `decimals-${Date.now()}@example.test`, passwordHash: 'x', username: 'dec' },
  });
  userId = user.id;
  const account = await prisma.account.create({
    data: { userId, name: 'Grimoire', type: 'crypto_wallet', currency: 'EUR' },
  });
  accountId = account.id;
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe.skipIf(!LIVE_DB_URL)('Ce que la colonne garde vraiment', () => {
  it('garde les dix-huit decimales d une quantite ecrite en chaine', async () => {
    const asset = await prisma.asset.create({
      data: { userId, kind: 'crypto', name: 'BTC', ticker: 'BTC', currency: 'EUR' },
    });
    const exact = '0.123456789012345678';
    const holding = await prisma.holding.create({
      data: { accountId, assetId: asset.id, quantity: exact },
    });
    // Decimal(38,18): the eighteenth decimal is the last one the column has room for,
    // and the reason the pattern stops there rather than at an arbitrary count.
    expect(await stored('Holding', 'quantity', holding.id)).toBe(exact);
  });

  it('arrondit une decimale de trop au lieu de refuser, ce qui justifie le nombre quantifie', async () => {
    // The asymmetry written into DecimalInput rests on this: PostgreSQL does not refuse
    // a value with more decimals than the column keeps, it rounds it, silently. So a
    // JSON number quantized on the way in lands exactly where it would have landed;
    // what changes is only that the rounding is now decided somewhere visible.
    const row = await accounts.addBalance(userId, accountId, {
      balance: '33.333' as string,
      date: '2026-03-02',
    });
    expect(await stored('ManualBalance', 'balance', row.id)).toBe('33.33');
  });

  it('rejette un montant plus large que sa colonne, ce que la forme attrape desormais', async () => {
    // Thirty-seven integer digits on a Decimal(38,2). Before the pattern was bounded,
    // this body reached PostgreSQL and came back as a numeric overflow, which the API
    // has nothing to catch: a 500 for what is plainly a bad request.
    await expect(
      accounts.addBalance(userId, accountId, { balance: '9'.repeat(37), date: '2026-03-03' }),
    ).rejects.toThrow(/overflow|numeric/i);
  });
});
