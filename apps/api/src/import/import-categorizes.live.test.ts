import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { transactionSearchText } from '@badlen/shared';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { ImportService } from './import.service';
import { CategoriesService } from '../categories/categories.service';
import { TransactionsService } from '../transactions/transactions.service';

/**
 * What a batch comes out filed as, against a real PostgreSQL.
 *
 * The defect this closes was measured on a current account: a month sent through
 * `POST /v1/import` landed with every one of its operations uncategorized, while the
 * months entered the usual way were filed, so the budget of that month was empty. The
 * docblock of `canonicalTransactionSchema` refuses a `category` field on the canonical
 * line and gives this as the reason: filing is the app's own rules' work, "over every
 * operation however it arrived". That promise was not kept on this path.
 *
 * `import.service.test.ts` holds which rows the import hands the categorizer. This holds
 * what a reader actually ends up with, which a fake cannot say: the seeded tree, the
 * `@@unique([userId, seedKey])` index behind it, the rule ordering read out of the
 * database, and the categories the run creates on the way.
 *
 * Ignored until `LIVE_DB_URL` is set. From the repository root, with a free port and a
 * container of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-import-cat -e POSTGRES_USER=ic -e POSTGRES_PASSWORD=ic \
 *     -e POSTGRES_DB=ic -p 55492:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://ic:ic@127.0.0.1:55492/ic?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/import/import-categorizes.live.test.ts
 *
 *   docker rm -fv badlen-db-import-cat
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

let prisma: PrismaClient;
let imports: ImportService;
let categories: CategoriesService;
let transactions: TransactionsService;
const users: string[] = [];

beforeAll(() => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  categories = new CategoriesService(prisma as unknown as PrismaService);
  transactions = new TransactionsService(prisma as unknown as PrismaService);
  imports = new ImportService(prisma as unknown as PrismaService, transactions);
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  for (const id of users) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  await prisma.$disconnect();
});

/** A reader with the default tree and a current account, as signing up leaves them. */
async function reader() {
  const n = `${process.pid}-${users.length}`;
  const user = await prisma.user.create({
    data: { email: `ic-${n}@example.test`, passwordHash: 'x', username: `ic${n}` },
  });
  users.push(user.id);
  await categories.list(user.id, 'fr');
  const account = await prisma.account.create({
    data: { userId: user.id, name: 'Compte courant', type: 'checking', currency: 'EUR' },
  });
  return { userId: user.id, accountId: account.id };
}

async function categoryId(userId: string, name: string): Promise<string> {
  const row = await prisma.category.findFirstOrThrow({ where: { userId, name } });
  return row.id;
}

/** Every operation of an account, by label, under the path a reader would see. */
async function filed(accountId: string): Promise<Record<string, string | null>> {
  const rows = await prisma.transaction.findMany({
    where: { accountId },
    select: {
      label: true,
      category: { select: { name: true, parent: { select: { name: true } } } },
    },
  });
  return Object.fromEntries(
    rows.map((r) => [
      r.label,
      r.category ? `${r.category.parent?.name ?? ''} > ${r.category.name}` : null,
    ]),
  );
}

describe.skipIf(!LIVE_DB_URL)('a statement arriving through POST /v1/import', () => {
  it("comes out filed, by the reader's own rules first and in priority order", async () => {
    const { userId, accountId } = await reader();
    // Two rules on the same merchant: the newer one is also the stronger, so it is the
    // one the batch has to be filed by.
    await categories.createRule(userId, 'NUAGEBOX', await categoryId(userId, 'Jeux vidéo'));
    await categories.createRule(
      userId,
      'nuagebox.com',
      await categoryId(userId, 'Hébergement et services en ligne'),
      5,
    );

    const res = await imports.importCanonical(userId, accountId, [
      { date: '2026-09-02', amount: '2850.00', label: 'VIR SEPA SALAIRE SEPTEMBRE' },
      { date: '2026-09-05', amount: '-95.00', label: 'PRLV EDF FACTURE' },
      { date: '2026-09-11', amount: '-14.95', label: 'CARTE 09/09/26 NUAGEBOX.COM CB*0000' },
      { date: '2026-09-18', amount: '-60.00', label: 'VIR M DURAND' },
    ]);

    expect(res).toMatchObject({ received: 4, imported: 4, categorized: 3 });
    expect(await filed(accountId)).toEqual({
      'VIR SEPA SALAIRE SEPTEMBRE': 'Revenus > Salaire',
      'PRLV EDF FACTURE': 'Logement > Énergie',
      'CARTE 09/09/26 NUAGEBOX.COM CB*0000': 'Numérique > Hébergement et services en ligne',
      // The ruleset names no pattern for a transfer to a person, and an operation filed
      // nowhere is the honest answer rather than a guess.
      'VIR M DURAND': null,
    });
  });

  /**
   * The month that arrived before any of this, and the rule written after it.
   *
   * The catch-up is `autoCategorize` with no `overwrite`, which is the one the two
   * buttons on screen already press: it reads the operations filed nowhere and leaves
   * every other one exactly as it is. Held here on the line that matters most, a line
   * the reader filed themselves into a category no rule would ever choose for it.
   */
  it('and a month imported before it is caught up without the reader filing being touched', async () => {
    const { userId, accountId } = await reader();
    const byHand = await categoryId(userId, 'Jeux vidéo');
    const september = [
      { label: 'PRLV EDF FACTURE', amount: '-95.00', categoryId: byHand },
      { label: 'VIR SEPA SALAIRE SEPTEMBRE', amount: '2850.00', categoryId: null },
      { label: 'CB MONOPRIX 0911', amount: '-31.90', categoryId: null },
    ];
    for (const [i, row] of september.entries()) {
      await prisma.transaction.create({
        data: {
          accountId,
          date: new Date(Date.UTC(2026, 8, 2 + i)),
          amount: row.amount,
          label: row.label,
          searchText: transactionSearchText(row.label),
          source: 'import',
          categoryId: row.categoryId,
          dedupHash: `ic-${accountId}-${i}`,
        },
      });
    }

    const run = await transactions.autoCategorize(userId);

    expect(run).toMatchObject({ scanned: 2, categorized: 2 });
    expect(await filed(accountId)).toEqual({
      // The rules would send this one to Logement > Énergie. The reader said otherwise,
      // and the catch-up never saw it.
      'PRLV EDF FACTURE': 'Numérique > Jeux vidéo',
      'VIR SEPA SALAIRE SEPTEMBRE': 'Revenus > Salaire',
      'CB MONOPRIX 0911': 'Vie quotidienne > Alimentation',
    });
  });
});
