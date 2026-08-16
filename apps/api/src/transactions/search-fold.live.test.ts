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
 * - The migrations' backfills. They are SQL, and the rows they repaired on the maintainer's
 *   database and on every self-hoster's were folded by that SQL rather than by
 *   `foldForSearch`. If the two ever disagree, those rows stop answering to the terms a
 *   reader types, silently and only on data nobody re-saves. So the shipped statements are
 *   run here, verbatim and in the order a database runs them, and their answer held
 *   against the shared function character for character. There are two of them now, and
 *   the second one exists because the first one shipped before the fold learned to space
 *   out a hyphen: that is the shape every later change to the fold has to take.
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

/**
 * Every migration that wrote `searchText`, oldest first.
 *
 * Two of them, and the order is the point: the first one folded the column out of `label`
 * and `note`, the second one maps the separators of what the first one left. A database
 * installed before 2026-08-17 has run both, in this order, and so does this test. Both
 * files left `prisma/migrations` that day, when the history was flattened into `0_init`,
 * and are kept in `prisma/retired-backfills` for exactly this reading.
 */
const MIGRATIONS = [
  '20260803120000_transaction_search_text',
  '20260814090000_search_text_separators',
].map((name) => join(__dirname, `../../prisma/retired-backfills/${name}.sql`));

/**
 * The backfills as they shipped, read out of the files that carried them rather than
 * retyped here: a second copy of a statement would agree with itself forever and prove
 * nothing about the one that ran on a reader's database. Scoped to one account on the way
 * out, because each statement rewrites the whole table by design and a live database holds
 * other tests' rows. A statement that already carries a `WHERE` of its own is narrowed with
 * an `AND`, so the scoping never quietly replaces a condition the migration meant to apply.
 */
function shippedBackfills(): string[] {
  return MIGRATIONS.map((path) => {
    const sql = readFileSync(path, 'utf8');
    const from = sql.indexOf('UPDATE "Transaction"');
    expect(from, `${path} still carries its backfill`).toBeGreaterThan(-1);
    const statement = sql.slice(from, sql.indexOf(';', from));
    return `${statement} ${/\bWHERE\b/.test(statement) ? 'AND' : 'WHERE'} "accountId" = $1`;
  });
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
  // The separators, in the two spellings a French statement really carries: the hyphen a
  // bank glues a compound word with, and the apostrophe. Both have to survive the two
  // backfills as a space, or a reader typing the words apart finds nothing.
  ['PRLV ASSURANCE-VIE LUXOR', "Contrat n°4, versement d'août"],
  ['Achat compte-titres', null],
  // No accent and no separator anywhere, so the fold has nothing to do but lowercase: the
  // case that fails if a step is applied twice or in the wrong order.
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

    for (const statement of shippedBackfills()) {
      await prisma.$executeRawUnsafe(statement, accountId);
    }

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

    // The separators, both ways round. The reader who types the hyphen and the reader who
    // types the space are looking for the same operation, and after the second backfill
    // they both reach it. `compte titres` is the case that would have passed had the
    // separator been dropped instead of spaced, so it is here as well as the other.
    expect(await found('assurance vie')).toEqual(['PRLV ASSURANCE-VIE LUXOR']);
    expect(await found('assurance-vie')).toEqual(['PRLV ASSURANCE-VIE LUXOR']);
    expect(await found('versement d aout')).toEqual(['PRLV ASSURANCE-VIE LUXOR']);
    expect(await found("versement d'août")).toEqual(['PRLV ASSURANCE-VIE LUXOR']);
    expect(await found('compte titres')).toEqual(['Achat compte-titres']);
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
