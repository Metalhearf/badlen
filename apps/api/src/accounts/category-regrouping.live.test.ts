import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from './valuation.service';
import { AccountPerformanceService } from './account-performance.service';
import { DashboardService } from './dashboard.service';

/**
 * What a category page shows for a category the stored history was not written under.
 *
 * The case is the maintainer's own, on 7 September 2026: the Pierre-papier screen drew a
 * Performance card reading 234 000 to 247 000 EUR and "+20 995,17 EUR de variation" for
 * one SCPI worth a fiftieth of it. `GET /dashboard?category=papier` answered exactly what
 * `category=all` answered, to the cent. Two groupings answer "which category" -- one from
 * the account's type alone, one from its type and its kind -- the route validated the
 * requested category against the first, `papier` is not among its values, and an unknown
 * category fell back to the whole wealth. The page existed, its address existed, its
 * category did not exist for the route, so the route served everything and said nothing.
 *
 * Two questions this proves, and they are different questions:
 *
 *  - **which accounts the category holds today.** `accountCategoryOf`, the finer answer,
 *    which is what the wealth screen's own list already uses: the shares are not walls.
 *  - **what it was worth on a past day.** The stored points file an account by its type
 *    alone, so `byCat` carries no `papier` key at all and its `immobilier` key is the
 *    walls *plus* the shares. Read for either of those two words it does not round, it
 *    answers a different question -- a flat zero under a real holding, or the walls with
 *    the shares still in them. Such a day is valued from the dated facts instead, by
 *    `historyValuer`, the rule the stored history is itself written with.
 *
 * And what it proves is not rewritten: the stored points are left exactly as this test
 * wrote them, under the coarse grouping, and the whole-wealth stack still carries an
 * `immobilier` band holding the shares. That is what `accountCategoryOf`'s own docblock
 * asks for, and for the reason it gives -- a band re-split inside the history would appear
 * on the day of a deployment instead of the day of a purchase. A curve valued from dated
 * balances has no such seam, and the reader's paper appears the day they bought it.
 *
 * Against a real PostgreSQL because the figures this is judged on are the ones a reader
 * sees, and because the two sources have to be the two real ones. Skipped unless
 * `LIVE_DB_URL` is set: it needs a database of its own that it is allowed to fill. From
 * the repository root, with a spare port and a container name of your own so the running
 * instance is never touched:
 *
 *   docker run -d --name badlen-db-papier -e POSTGRES_USER=pp -e POSTGRES_PASSWORD=pp \
 *     -e POSTGRES_DB=pp -p 55491:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://pp:pp@127.0.0.1:55491/pp?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/accounts/category-regrouping.live.test.ts
 *
 *   docker rm -fv badlen-db-papier
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

/** The three days the reader has figures on, and the figures. */
const DAYS = ['2024-01-01', '2025-01-01', '2026-01-01'] as const;
const LIVRET = ['10000', '11000', '12000'] as const;
const WALLS = ['200000', '210000', '220000'] as const;
const PAPER = ['5000', '6000', '7000'] as const;

const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const sum = (...values: string[]) => values.reduce((t, v) => t + Number(v), 0).toFixed(2);

let prisma: PrismaClient;
let dashboard: DashboardService;
let userId = '';

/** What one filter answers, in the four figures a reader of that page looks at. */
async function shown(categories: string[] | null) {
  const built = await dashboard.build(userId, 'all', categories);
  return {
    net: built.netWorth.net,
    accounts: built.accounts.map((a) => a.name).sort(),
    curve: built.series.map((s) => s.net),
    changeAbs: built.change?.abs ?? null,
  };
}

describe.skipIf(!LIVE_DB_URL)('a category the stored history was not written under', () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
    await prisma.user.deleteMany({ where: { username: 'papier' } });
    const user = await prisma.user.create({
      data: { email: 'papier@example.test', username: 'papier', passwordHash: 'x' },
    });
    userId = user.id;

    // A reader who owns something other than paper, which is the whole point: a reader
    // whose only account is an SCPI cannot tell "this category" from "everything".
    const livret = await prisma.account.create({
      data: { userId, name: 'Livret A', type: 'savings' },
    });
    const walls = await prisma.account.create({
      data: { userId, name: 'Studio locatif', type: 'real_estate', realEstateKind: 'locatif' },
    });
    const paper = await prisma.account.create({
      data: { userId, name: 'SCPI Corum', type: 'real_estate', realEstateKind: 'scpi' },
    });

    for (const [i, d] of DAYS.entries()) {
      await prisma.manualBalance.createMany({
        data: [
          { accountId: livret.id, date: day(d), balance: LIVRET[i]! },
          { accountId: walls.id, date: day(d), balance: WALLS[i]! },
          { accountId: paper.id, date: day(d), balance: PAPER[i]! },
        ],
      });
      // The stored points, written the way this product writes them: one signed figure
      // per category of `ACCOUNT_CATEGORY`, which files the shares with the walls. They
      // are the reader's real history and this test never rewrites them -- the assertions
      // below read them back at the end to prove it.
      const gross = sum(LIVRET[i]!, WALLS[i]!, PAPER[i]!);
      await prisma.netWorthSnapshot.create({
        data: {
          userId,
          date: day(d),
          gross,
          liabilities: '0',
          net: gross,
          breakdown: {
            byCat: { livret: Number(LIVRET[i]!).toFixed(2), immobilier: sum(WALLS[i]!, PAPER[i]!) },
            pricing: { unpricedHoldings: 0, asOf: null },
          },
        },
      });
    }

    const valuation = new ValuationService(prisma as unknown as PrismaService);
    dashboard = new DashboardService(
      valuation,
      prisma as unknown as PrismaService,
      new AccountPerformanceService(prisma as unknown as PrismaService),
    );
  }, 600_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('ne rend plus le patrimoine entier sous le titre de la pierre-papier', async () => {
    const everything = await shown(null);
    const papier = await shown(['papier']);

    process.stdout.write(
      `\nCe que la page d'une categorie montre, sur un lecteur qui possede autre chose:\n` +
        `  tout        net ${everything.net.padStart(12)}  courbe ${everything.curve.join(' ')}\n` +
        `  papier      net ${papier.net.padStart(12)}  courbe ${papier.curve.join(' ')}\n`,
    );

    // The condition, and the whole of the defect: the two answered the same thing.
    expect(papier.net).not.toBe(everything.net);
    expect(papier.curve).not.toEqual(everything.curve);

    // What it answers instead: the reader's SCPI, today and on each of the three days
    // they have a figure for. Not a flat zero either -- `byCat` has never carried this
    // key, so summing the stored breakdown for it would draw one.
    expect(papier.accounts).toEqual(['SCPI Corum']);
    expect(papier.net).toBe(Number(PAPER[2]).toFixed(2));
    expect(papier.curve).toEqual(PAPER.map((v) => Number(v).toFixed(2)));
    expect(papier.changeAbs).toBe('2000');
  });

  it('sort les parts de SCPI de la categorie des murs, aujourd hui et sur la courbe', async () => {
    const immobilier = await shown(['immobilier']);
    expect(immobilier.accounts).toEqual(['Studio locatif']);
    expect(immobilier.net).toBe(Number(WALLS[2]).toFixed(2));
    // Read off the stored breakdown this would be the walls plus the shares, which is
    // what its own headline used to disagree with by exactly the value of the SCPI.
    expect(immobilier.curve).toEqual(WALLS.map((v) => Number(v).toFixed(2)));
  });

  it('laisse chaque autre categorie exactement ou elle etait, lue sur les points stockes', async () => {
    const livret = await shown(['livret']);
    expect(livret.accounts).toEqual(['Livret A']);
    expect(livret.net).toBe(Number(LIVRET[2]).toFixed(2));
    expect(livret.curve).toEqual(LIVRET.map((v) => Number(v).toFixed(2)));
  });

  it('refuse une categorie que rien ne peut classer, plutot que de rendre tout', async () => {
    // The route is what refuses it (see dashboard.controller.test.ts); what this proves
    // is the other half of the same sentence -- that reaching the service with a name
    // nothing can be filed under answers nothing rather than everything.
    const invented = await shown(['nimportequoi']);
    expect(invented.accounts).toEqual([]);
    expect(invented.net).toBe('0.00');
  });

  /**
   * The stored history is not rewritten, and the whole-wealth stack keeps counting the
   * shares with the walls.
   *
   * That is `accountCategoryOf`'s own instruction and the reason it gives: a band
   * re-split inside the history would appear on the day of a deployment rather than on
   * the day of a purchase. Nothing above needed a stored point changed, and this reads
   * them back to say so.
   */
  it('ne reecrit aucun point stocke, et la pile du patrimoine garde les parts avec les murs', async () => {
    const built = await dashboard.build(userId, 'all', null);
    expect(built.stackCategories).toEqual(['livret', 'immobilier']);
    const last = built.series[built.series.length - 1]!;
    expect(last.byCat).toEqual({
      livret: Number(LIVRET[2]).toFixed(2),
      immobilier: sum(WALLS[2]!, PAPER[2]!),
    });

    const stored = await prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { breakdown: true },
    });
    expect(stored.map((s) => (s.breakdown as { byCat: Record<string, string> }).byCat)).toEqual(
      DAYS.map((_, i) => ({
        livret: Number(LIVRET[i]!).toFixed(2),
        immobilier: sum(WALLS[i]!, PAPER[i]!),
      })),
    );
  });
});
