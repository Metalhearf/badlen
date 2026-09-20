import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';
import { RealEstateService } from '../real-estate/real-estate.service';

/**
 * What a loan funding no property can be told, and what telling it actually builds.
 *
 * The defect: the principal, the rate and the term were written by the property dialog and
 * by no other screen, so a loan added from Ajouter › Emprunt carried none of them for ever
 * and `schedule` was null on it whatever its reader did. The real-estate page drew that
 * loan a card reading "il manque le capital emprunté, la durée ou le jour de départ" -- three facts
 * with no door in the application. The day got one on 7 September 2026; the Réglages tab
 * now carries the other two beside it (`LoanTerms` in the web app).
 *
 * WHAT IS PROVEN HERE is the condition, not the presence of the fields: the very route the
 * card calls, against a real PostgreSQL, and then the page's own service reading the row
 * that route wrote. Three fields that write three columns are worth nothing if the
 * schedule still comes back null, and only the real column types can answer that -- the
 * two decimals travel as text and the term is an `Int`, so a mocked client would agree
 * with whatever this file claimed.
 *
 * The loan is linked to nothing, which is the whole case: `linkedAccountId` stays null, no
 * property exists in the fixture, and the response is read off `loans` rather than off a
 * property's own card.
 *
 * Skipped unless `LIVE_DB_URL` is set: it needs a database of its own that it is allowed
 * to fill. From the repository root, with a spare port and a container name of your own so
 * the running instance is never touched:
 *
 *   docker run -d --name badlen-db-loanterms -e POSTGRES_USER=lt -e POSTGRES_PASSWORD=lt \
 *     -e POSTGRES_DB=lt -p 55471:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://lt:lt@127.0.0.1:55471/lt?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/accounts/loan-terms-build-a-schedule.live.test.ts
 *
 *   docker rm -fv badlen-db-loanterms
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const unreachable = null as never;

let prisma: PrismaClient;
let accounts: AccountsService;
let realEstate: RealEstateService;
let userId = '';
let loanId = '';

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
  realEstate = new RealEstateService(prisma as unknown as PrismaService);
  const user = await prisma.user.create({
    data: { email: `loanterms-${Date.now()}@example.test`, passwordHash: 'x', username: 'lt' },
  });
  userId = user.id;
  // Created the way Ajouter › Emprunt creates it: a name, a type, and nothing else. No
  // property, no link, no terms -- which is the loan this whole change is about.
  const loan = await accounts.create(userId, { name: 'Prêt conso', type: 'loan' } as never);
  loanId = loan.id;
  await accounts.addBalance(userId, loanId, { balance: '-12000.00', date: '2026-06-30' });
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

/** The one loan of this reader, as the real-estate page answers it. */
async function loanRow() {
  const res = await realEstate.computeForUser(userId);
  expect(res.loans).toHaveLength(1);
  return res.loans[0]!;
}

describe.skipIf(!LIVE_DB_URL)('les conditions d un pret isole', () => {
  it('n a aucun echeancier tant que ses conditions ne sont pas saisies', async () => {
    const loan = await loanRow();
    expect(loan.schedule).toBeNull();
    expect(loan.originalPrincipal).toBe(0);
    expect(loan.termMonths).toBeNull();
    expect(loan.startDate).toBeNull();
    // Et il doit tout de meme ce que son lecteur a enonce: un pret sans conditions est un
    // pret sans repartition, pas un pret a zero.
    expect(loan.remainingBalance).toBe(12000);
  });

  /**
   * The three terms and the day, through the route the card calls, then the page's answer.
   *
   * The body is the shape the card sends: the two decimals as the digits typed and the
   * term as a number, which is what the columns behind them take.
   */
  it('construit son echeancier des que les trois conditions et le jour sont ecrits', async () => {
    await accounts.patch(userId, loanId, {
      loanOriginalPrincipal: '200000',
      loanRatePct: '2.4',
      loanTermMonths: 240,
      openedAt: '2015-01-15',
    });

    const loan = await loanRow();
    expect(loan.originalPrincipal).toBe(200000);
    expect(loan.ratePct).toBe(2.4);
    expect(loan.termMonths).toBe(240);
    expect(loan.startDate).toBe('2015-01-15');

    const schedule = loan.schedule!;
    expect(schedule).not.toBeNull();
    // 200 000 EUR a 2,4 % sur 240 mois: la mensualite, la fin du pret, et un capital
    // amorti jusqu a zero. Les memes figures que `real-estate.service.test.ts` obtient de
    // ces conditions-la, ici a travers les vraies colonnes.
    expect(schedule.monthlyPayment).toBeCloseTo(1050.09, 1);
    expect(schedule.payoffDate).toBe('2035-01-01');
    expect(schedule.points.at(-1)!.balance).toBeCloseTo(0, 1);
    expect(schedule.progressPct).toBeGreaterThan(0);
    // Le solde enonce reste la donnee: le modele ne le remplace pas.
    expect(loan.remainingBalance).toBe(12000);
  });

  /**
   * One term corrected on its own, which is what the card sends: only the box that moved.
   *
   * It is the gesture a partial body has to survive -- the two columns left out keep what
   * they hold, and the schedule is rebuilt from the three together.
   */
  it('refait l echeancier quand une seule condition est corrigee', async () => {
    await accounts.patch(userId, loanId, { loanTermMonths: 300 });

    const loan = await loanRow();
    expect(loan.originalPrincipal).toBe(200000);
    expect(loan.ratePct).toBe(2.4);
    expect(loan.termMonths).toBe(300);
    expect(loan.schedule!.payoffDate).toBe('2040-01-01');
  });
});
