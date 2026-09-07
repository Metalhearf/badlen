// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { FakePrisma } from '../common/fake-prisma';
import { fakePriceHistory } from '../common/fake-prices';
import { AccountsController } from '../accounts/accounts.controller';
import { AccountsService } from '../accounts/accounts.service';
import { PatchAccountDto } from '../accounts/dto';
import { ValuationService } from '../accounts/valuation.service';
import { RealEstateService } from './real-estate.service';

/**
 * WHO ANSWERS THE DEBT: the balance the reader stated, on every screen, in every state.
 *
 * There were three answers to "how much does this reader still owe" and the one on screen
 * was the lowest. `ValuationService` subtracted the stated balances; `GET /real-estate`
 * summed the balances a reconstructed amortization implied; and /immobilier recomputed a
 * third total in the browser over the loans of the walls it listed. Measured on the reader
 * below, on 2026-09-07:
 *
 *     /patrimoine, Prets / passifs, the stated balances    246 000,00
 *     GET /real-estate, totals.debt, the schedules         244 516,40
 *     /immobilier, the "Capital restant du" tile           200 168,57
 *
 * The tile the reader actually looks at was 45 831,43 short of their debt and their net
 * worth was 20 169 too high. THE RULE, held here: the stated balance is a DATUM, the
 * schedule is a MODEL, and a model does not replace a datum -- least of all in silence.
 *
 * SIX GESTURES reached the same wrong figure, and every one of them is a gesture a reader
 * is entitled to make: the defect was never in the writing. Each has a block below, and
 * each asserts the FIGURE THE SCREEN SHOWS -- `totals`, which /immobilier now renders
 * verbatim -- and not the absence of a write, which says nothing about what the reader
 * then reads.
 */

const USER = 'user-1';
const me = { id: USER } as never;
const unreachable = null as never;
const dec = (v: string) => ({ toString: () => v });

/** The day the figures above were measured, so the model's own numbers are reproducible. */
const TODAY = new Date('2026-09-07T12:00:00.000Z');

afterEach(() => vi.useRealTimers());

/**
 * The reader of the audit: a home part-repaid early, a SCPI on credit, a car loan and a
 * loan whose term they never filled in. 246 000 of stated debt, four different ways.
 */
function world() {
  vi.useFakeTimers({ now: TODAY, toFake: ['Date'] });
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
  const account = (over: Record<string, unknown>) => ({
    userId: USER,
    currency: 'EUR',
    institution: null,
    openedAt: null,
    realEstateKind: null,
    loanOriginalPrincipal: null,
    loanRatePct: null,
    loanTermMonths: null,
    linkedAccountId: null,
    archivedAt: null,
    ...over,
  });
  db.seed('account', [
    account({
      id: 'home',
      name: 'Residence principale',
      type: 'real_estate',
      realEstateKind: 'residence_principale',
    }),
    // 240 000 over 300 months at 3 %, opened five years ago, and 30 000 repaid ahead of
    // time: the schedule says 200 168,57 today, the reader says 180 000.
    account({
      id: 'mortgage',
      name: 'Pret residence',
      type: 'loan',
      openedAt: new Date('2021-01-01T00:00:00.000Z'),
      loanOriginalPrincipal: dec('240000'),
      loanRatePct: dec('3'),
      loanTermMonths: 300,
      linkedAccountId: 'home',
    }),
    account({ id: 'scpi', name: 'SCPI', type: 'real_estate', realEstateKind: 'scpi' }),
    account({
      id: 'scpi-loan',
      name: 'Pret SCPI',
      type: 'loan',
      openedAt: new Date('2024-01-01T00:00:00.000Z'),
      loanOriginalPrincipal: dec('40000'),
      loanRatePct: dec('2.5'),
      loanTermMonths: 180,
      linkedAccountId: 'scpi',
    }),
    account({
      id: 'car',
      name: 'Pret auto',
      type: 'loan',
      openedAt: new Date('2025-01-01T00:00:00.000Z'),
      loanOriginalPrincipal: dec('15000'),
      loanRatePct: dec('5'),
      loanTermMonths: 60,
    }),
    // The term is the one thing they never filled in.
    account({
      id: 'works',
      name: 'Pret travaux',
      type: 'loan',
      openedAt: new Date('2025-06-01T00:00:00.000Z'),
      loanOriginalPrincipal: dec('20000'),
      loanRatePct: dec('4'),
    }),
  ]);
  db.seed(
    'manualBalance',
    [
      ['home', '300000'],
      ['mortgage', '180000'],
      ['scpi', '50000'],
      ['scpi-loan', '36000'],
      ['car', '12000'],
      ['works', '18000'],
    ].map(([accountId, balance], i) => ({
      id: `b${i}`,
      accountId,
      balance: dec(balance!),
      date: new Date('2026-01-01T00:00:00.000Z'),
    })),
  );
  return db;
}

function controller(db: FakePrisma) {
  const service = new AccountsService(
    db.client(),
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
  );
  const snapshots = { runForUser: vi.fn(), backfillForUser: vi.fn(), rewriteFrom: vi.fn() };
  return new AccountsController(service, unreachable, unreachable, snapshots as never);
}

/** The body as the route leaves it, validation included: what a reader can actually send. */
async function through(payload: object) {
  let refused: string[] = [];
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) => {
      refused = errors.map((e) => e.property).sort();
      return new BadRequestException(refused);
    },
  });
  const body = (await pipe
    .transform(payload, { type: 'body', metatype: PatchAccountDto as never })
    .catch(() => payload)) as PatchAccountDto;
  return { refused, body };
}

/**
 * The one figure this whole file is about, read on BOTH screens that publish it.
 *
 * `immobilier` is `totals.debt`, which the /immobilier tile renders verbatim (see
 * `RealEstate.tsx`); `patrimoine` is what net worth subtracts, the sum of the loan
 * accounts `ValuationService` values. Equal is the invariant; every assertion below is
 * some form of it.
 */
async function debtOnBothScreens(db: FakePrisma) {
  const re = await new RealEstateService(db.client() as never).computeForUser(USER);
  const balances = db.rows('manualBalance');
  const rows = db.rows('account').map((a) => ({
    ...a,
    holdings: [],
    manualBalances: balances
      .filter((b) => b.accountId === a.id)
      .sort((x, y) => (y.date as Date).getTime() - (x.date as Date).getTime())
      .slice(0, 1),
    costBasis: null,
    contributionsEur: null,
    contributionsStatedAt: null,
  }));
  const prisma = {
    account: { findMany: vi.fn().mockResolvedValue(rows) },
    priceHistory: fakePriceHistory([]),
    trade: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const v = await new ValuationService(prisma as never).computeForUser(USER);
  const patrimoine = v.accounts
    .filter((a) => a.type === 'loan')
    .reduce((s, a) => s - Number(a.valueEur), 0);
  return {
    immobilier: re.totals.debt,
    patrimoine: Math.round(patrimoine * 100) / 100,
    totals: re.totals,
    home: re.properties.find((p) => p.accountId === 'home')!,
    loans: re.loans,
  };
}

describe('ce que /immobilier repond sur la dette', () => {
  it('somme les soldes enonces, et le meme total que /patrimoine', async () => {
    const seen = await debtOnBothScreens(world());

    // 180 000 + 36 000 + 12 000 + 18 000, tels que le lecteur les a enonces.
    expect(seen.immobilier).toBe(246_000);
    expect(seen.patrimoine).toBe(246_000);
    // Les murs, et eux seuls: la SCPI est une categorie a elle depuis le 5 septembre, et
    // c'est `accountCategoryOf` qui le dit, pas cette page.
    expect(seen.totals.propertyValue).toBe(300_000);
    expect(seen.totals.equity).toBe(54_000);
    // Les quatre prets sont la, celui de la SCPI et celui sans duree compris. Le second
    // n'a pas d'echeancier -- il n'a pas de repartition, il a bien un capital restant du.
    expect(seen.loans.map((l) => [l.name, l.remainingBalance, l.schedule !== null])).toEqual([
      ['Pret residence', 180_000, true],
      ['Pret SCPI', 36_000, true],
      ['Pret auto', 12_000, true],
      ['Pret travaux', 18_000, false],
    ]);
  });

  /**
   * Le remboursement anticipe: le solde saisi gagne, et l'echeancier le dit a cote.
   *
   * Le lecteur a rembourse 30 000 par anticipation et a saisi 180 000. L'echeancier, qui
   * ne peut rien savoir de ce versement, en prevoyait 200 168,57 a ce jour: c'est ce
   * chiffre-la que la page affichait, et la valeur nette du bien s'en trouvait inferieure
   * de 20 168,57 a la verite. Le modele est toujours publie, nomme pour ce qu'il est.
   */
  it('laisse gagner le solde saisi sur ce que l echeancier prevoyait', async () => {
    const seen = await debtOnBothScreens(world());

    expect(seen.home.loan!.remainingBalance).toBe(180_000);
    expect(seen.home.loan!.schedule!.modelledBalance).toBeCloseTo(200_168.57, 2);
    // Et les chiffres du bien suivent la donnee, pas le modele.
    expect(seen.home.equity).toBe(120_000);
    expect(seen.home.ltv).toBe(60);
  });

  /**
   * LES SIX PORTES. Chacune retire son echeancier a un pret qui doit encore, et aucune
   * n'est un geste fautif. Ce qui est verifie est la meme chose a chaque fois: la figure
   * de l'ecran ne bouge pas, et les deux ecrans continuent de s'accorder.
   */
  describe('les six gestes qui vidaient la dette de la page', () => {
    /** Ce que l'ecran doit montrer, quoi qu'il soit arrive a l'echeancier. */
    const unchanged = async (db: FakePrisma) => {
      const seen = await debtOnBothScreens(db);
      expect(seen.immobilier).toBe(246_000);
      expect(seen.patrimoine).toBe(246_000);
      expect(seen.home.equity).toBe(120_000);
      expect(seen.home.ltv).toBe(60);
      return seen;
    };

    it('1. vider le jour de depart du pret', async () => {
      const db = world();
      const { refused, body } = await through({ openedAt: '' });
      expect(refused).toEqual([]);
      await controller(db).patch(me, 'mortgage', body);

      const seen = await unchanged(db);
      // L'echeancier a bien disparu: c'est la seule chose que ce geste retire.
      expect(seen.home.loan!.schedule).toBeNull();
      expect(seen.home.loan!.startDate).toBeNull();
    });

    it('2. mettre son capital emprunte a zero', async () => {
      const db = world();
      const { refused, body } = await through({ loanOriginalPrincipal: '0' });
      expect(refused).toEqual([]);
      await controller(db).patch(me, 'mortgage', body);

      expect((await unchanged(db)).home.loan!.schedule).toBeNull();
    });

    it('3. retirer sa duree', async () => {
      const db = world();
      // Zero, la route le refuse avant le service (`@Min(1)`): la porte qui existe est
      // la colonne videe, que `@IsOptional` laisse passer.
      expect((await through({ loanTermMonths: 0 })).refused).toEqual(['loanTermMonths']);
      await controller(db).patch(me, 'mortgage', { loanTermMonths: null } as never);

      const seen = await unchanged(db);
      expect(seen.home.loan!.schedule).toBeNull();
      expect(seen.home.loan!.termMonths).toBeNull();
    });

    it('4. archiver le pret', async () => {
      const db = world();
      await controller(db).patch(me, 'mortgage', { archived: true });

      const seen = await unchanged(db);
      // Il est toujours la, marque: archiver est une etagere, pas un remboursement, et
      // la valeur nette continue de le soustraire.
      expect(seen.home.loan!.archived).toBe(true);
      expect(seen.home.loan!.schedule).not.toBeNull();
    });

    it('5. archiver le bien puis le reactiver', async () => {
      const db = world();
      const ctrl = controller(db);
      await ctrl.patch(me, 'home', { archived: true });
      // Tant que le bien etait archive, la carte offrait le retrait du jour du pret: le
      // lecteur le prend, et reactive son bien. C'est le chemin par lequel aucune garde
      // posee sur une seule ligne ne pouvait tenir l'invariant.
      await ctrl.patch(me, 'mortgage', { openedAt: '' });
      await ctrl.patch(me, 'home', { archived: false });

      const seen = await unchanged(db);
      expect(seen.home.archived).toBe(false);
      expect(seen.home.loan!.schedule).toBeNull();
    });

    it('6. creer le pret sans jour de depart, puis enoncer son solde a la main', async () => {
      const db = world();
      const ctrl = controller(db);
      const flat = await ctrl.create(me, {
        name: 'Studio',
        type: 'real_estate',
      } as never);
      await ctrl.addBalance(me, flat.id, { balance: '150000' });
      const loan = await ctrl.create(me, { name: 'Pret studio', type: 'loan' } as never);
      await ctrl.patch(me, loan.id, {
        loanOriginalPrincipal: '120000',
        loanTermMonths: 240,
        linkedAccountId: flat.id,
      });
      await ctrl.addBalance(me, loan.id, { balance: '100000' });

      const seen = await debtOnBothScreens(db);
      expect(seen.immobilier).toBe(346_000);
      expect(seen.patrimoine).toBe(346_000);
      const studio = seen.loans.find((l) => l.accountId === loan.id)!;
      expect(studio.schedule).toBeNull();
      expect(studio.remainingBalance).toBe(100_000);
      // Et le bien qu'il finance porte bien sa dette.
      const walls = (
        await new RealEstateService(db.client() as never).computeForUser(USER)
      ).properties.find((p) => p.accountId === flat.id)!;
      expect(walls.equity).toBe(50_000);
    });
  });

  /**
   * Le signe n'allege aucune dette: la valeur nette soustrait la valeur ABSOLUE du solde
   * (`bal.abs()`), et le formulaire de solde est signe expres. Les deux ecrans doivent
   * donc lire le meme 180 000 sur un solde ecrit -180 000.
   */
  it('lit un solde enonce au signe negatif comme la valeur nette le lit', async () => {
    const db = world();
    await controller(db).addBalance(me, 'mortgage', { balance: '-180000' });

    const seen = await debtOnBothScreens(db);
    expect(seen.immobilier).toBe(246_000);
    expect(seen.patrimoine).toBe(246_000);
    expect(seen.home.equity).toBe(120_000);
  });

  /**
   * L'accord sur l'archivage, dans les deux sens et sur le meme perimetre.
   *
   * `RealEstateService` filtrait `archivedAt: null` pendant que `ValuationService` lisait
   * `where: { userId }`. Un pret archive quittait donc /immobilier tout en restant
   * soustrait de la valeur nette: le desaccord ne venait pas d'un calcul mais de deux
   * perimetres. Un pret que le lecteur declare rembourse ne compte plus nulle part, qu'il
   * soit archive ou non -- c'est le solde a zero qui le dit, jamais l'etagere.
   */
  it('compte un pret archive des deux cotes, et un pret solde d aucun', async () => {
    const db = world();
    const ctrl = controller(db);

    await ctrl.patch(me, 'car', { archived: true });
    const archived = await debtOnBothScreens(db);
    expect(archived.immobilier).toBe(246_000);
    expect(archived.patrimoine).toBe(246_000);
    expect(archived.loans.find((l) => l.accountId === 'car')!.archived).toBe(true);

    await ctrl.addBalance(me, 'car', { balance: '0' });
    const settled = await debtOnBothScreens(db);
    expect(settled.immobilier).toBe(234_000);
    expect(settled.patrimoine).toBe(234_000);
  });
});
