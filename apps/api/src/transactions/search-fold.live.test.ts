import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { transactionSearchText } from '@badlen/shared';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { TransactionsService } from './transactions.service';

/**
 * The accent folding, against a real PostgreSQL, for the two halves no double can judge.
 *
 * `search.test.ts` proves the half that belongs to us: the query folds the reader's term,
 * the write paths fold what they store, and the two meet. It cannot prove either of these:
 *
 * - The migration's backfill. It is SQL, and the rows it repaired on the maintainer's database
 *   and on every self-hoster's were folded by that SQL rather than by `foldForSearch`. If
 *   the two ever disagree, those rows stop answering to the terms a reader types, silently
 *   and only on data nobody re-saves. So the shipped statement is run here, verbatim, and
 *   its answer held against the shared function character for character.
 * - The `contains`. Prisma turns it into a `LIKE` and PostgreSQL runs it; a fake that calls
 *   `String.includes` agrees with that today and is not what ships.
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

const MIGRATION = join(
  __dirname,
  '../../prisma/migrations/20260803120000_transaction_search_text/migration.sql',
);

/**
 * The backfill as it shipped, read out of the migration rather than retyped here: a second
 * copy of the statement would agree with itself forever and prove nothing about the one
 * that ran on a reader's database. Scoped to one account on the way out, because the
 * statement rewrites the whole table by design and a live database holds other tests' rows.
 */
function shippedBackfill(): string {
  const sql = readFileSync(MIGRATION, 'utf8');
  const from = sql.indexOf('UPDATE "Transaction"');
  expect(from, 'the migration still carries its backfill').toBeGreaterThan(-1);
  return sql.slice(from, sql.indexOf(';', from));
}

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
  // No accent anywhere, so the fold has nothing to do but lowercase: the case that fails
  // if a step is applied twice or in the wrong order.
  ['Virement salaire', 'Prime'],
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
  /**
   * The one assertion that stands between a changed fold and a database full of rows the
   * search can no longer find. Move `foldForSearch` and this goes red, which is the signal
   * that the rows already folded by the shipped migration need a new one.
   */
  it('remplit la colonne exactement comme la fonction partagee la remplirait', async () => {
    await prisma.transaction.createMany({
      data: TEXTS.map(([label, note], i) => ({
        accountId,
        date: new Date(Date.UTC(2026, 5, i + 1)),
        amount: '-10.00',
        currency: 'EUR',
        label,
        note,
        // Deliberately wrong, so the assertion can only pass if the SQL really wrote it.
        searchText: 'jamais replie',
        dedupHash: `fold-${i}`,
      })),
    });

    await prisma.$executeRawUnsafe(`${shippedBackfill()} WHERE "accountId" = $1`, accountId);

    const rows = await prisma.transaction.findMany({
      where: { accountId },
      select: { label: true, note: true, searchText: true },
      orderBy: { date: 'asc' },
    });
    expect(rows).toHaveLength(TEXTS.length);
    for (const row of rows) {
      expect(row.searchText, row.label).toBe(transactionSearchText(row.label, row.note));
    }
  });

  /**
   * And the reader's side of it, through the `LIKE` PostgreSQL really runs: the rows above
   * were folded by the migration, and the terms below are folded by the query. Nothing here
   * would fail if the two folds merely looked alike.
   */
  it('trouve les lignes remplies par la migration avec un terme sans accent', async () => {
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
  });

  /** A row written by the API, folded by the code rather than by the migration, same search. */
  it('trouve sans accent une operation que le service vient d ecrire', async () => {
    const created = await transactions.create(userId, {
      accountId,
      date: '2026-07-30',
      amount: '-42.00',
      label: 'Électricité Été',
      note: 'Rattrapage de février',
    });

    const page = await transactions.page(userId, { q: 'electricite ete' });

    expect(page.rows.map((r) => r.id)).toEqual([created.id]);
    expect((await transactions.page(userId, { q: 'RATTRAPAGE DE FEVRIER' })).rows).toHaveLength(1);
  });
});
