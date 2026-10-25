import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { TransactionsService } from './transactions.service';

/**
 * The accent folding through the `LIKE` PostgreSQL really runs: `search.test.ts` fakes the
 * `contains` with `String.includes`, which agrees with it today and is not what ships.
 *
 * Ignored until `LIVE_DB_URL` is set. From the repository root, with a free port and a
 * container of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-search-fold -e POSTGRES_USER=fold \
 *     -e POSTGRES_PASSWORD=fold -e POSTGRES_DB=fold -p 55484:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://fold:fold@127.0.0.1:55484/fold?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/transactions/search-fold.live.test.ts
 *
 *   docker rm -fv badlen-db-search-fold
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

/** Label, note: the shapes the fold has to answer for, French statement first. */
const TEXTS: Array<[string, string | null]> = [
  ['Cinéma', null],
  ['CAFÉ DE LA GARE', null],
  ['Cafe du Coin', null],
  ['Taxe foncière', 'Résidence principale'],
  ['Restaurant Le Zinc', "Dîner d'équipe, à refacturer"],
  ['Au Cœur du Pain', null],
  ['Électroménager ÉTÉ', 'Régularisation annuelle'],
  ['Straße Æquilibre', 'Œuvre commune'],
  // The separators, in the two spellings a French statement really carries: the hyphen a
  // bank glues a compound word with, and the apostrophe. Both have to be stored as a space,
  // or a reader typing the words apart finds nothing.
  ['PRLV ASSURANCE-VIE LUXOR', "Contrat n°4, versement d'août"],
  ['Achat compte-titres', null],
];

let prisma: PrismaClient;
let transactions: TransactionsService;
let userId = '';
let accountId = '';

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  transactions = new TransactionsService(prisma as unknown as PrismaService);
  const user = await prisma.user.create({
    data: {
      email: `fold-${process.pid}@example.test`,
      passwordHash: 'x',
      username: `f${process.pid}`,
    },
  });
  userId = user.id;
  const account = await prisma.account.create({
    data: { userId, name: 'Compte courant', type: 'checking', currency: 'EUR' },
  });
  accountId = account.id;
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe.skipIf(!LIVE_DB_URL)('Le repli des accents contre un vrai PostgreSQL', () => {
  it('finds every row with an unaccented term', async () => {
    for (const [i, [label, note]] of TEXTS.entries()) {
      await transactions.create(userId, {
        accountId,
        date: `2026-06-${String(i + 1).padStart(2, '0')}`,
        amount: '-10.00',
        label,
        note: note ?? undefined,
      });
    }
    const found = async (q: string) =>
      (await transactions.page(userId, { q })).rows.map((r) => r.label);

    expect(await found('cinema')).toEqual(['Cinéma']);
    expect(await found('CINEMA')).toEqual(['Cinéma']);
    expect((await found('cafe')).sort()).toEqual(['CAFÉ DE LA GARE', 'Cafe du Coin']);
    expect((await found('café')).sort()).toEqual(['CAFÉ DE LA GARE', 'Cafe du Coin']);
    expect(await found('residence principale')).toEqual(['Taxe foncière']);
    expect(await found("diner d'equipe")).toEqual(['Restaurant Le Zinc']);
    expect(await found('coeur')).toEqual(['Au Cœur du Pain']);
    expect(await found('strasse aequilibre')).toEqual(['Straße Æquilibre']);

    // The separators, both ways round. The reader who types the hyphen and the reader who
    // types the space are looking for the same operation, and they both reach it. `compte
    // titres` is the case that would have passed had the separator been dropped instead of
    // spaced, so it is here as well as the other.
    expect(await found('assurance vie')).toEqual(['PRLV ASSURANCE-VIE LUXOR']);
    expect(await found('assurance-vie')).toEqual(['PRLV ASSURANCE-VIE LUXOR']);
    expect(await found('versement d aout')).toEqual(['PRLV ASSURANCE-VIE LUXOR']);
    expect(await found("versement d'août")).toEqual(['PRLV ASSURANCE-VIE LUXOR']);
    expect(await found('compte titres')).toEqual(['Achat compte-titres']);
  });
});
