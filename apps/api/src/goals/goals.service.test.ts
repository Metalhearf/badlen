// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { FakePrisma } from '../common/fake-prisma';
import { GoalsService } from './goals.service';

const USER = 'user-1';

/** One reader, a current account, a passbook, a PEA and a loan. */
function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  db.seed('account', [
    { id: 'acc-courant', userId: USER, name: 'Compte Courant', type: 'checking' },
    { id: 'acc-livret', userId: USER, name: 'Livret A', type: 'savings' },
    { id: 'acc-pea', userId: USER, name: 'PEA', type: 'pea' },
    { id: 'acc-pret', userId: USER, name: 'Prêt', type: 'loan' },
  ]);
  return { db, goals: new GoalsService(db.client() as PrismaService) };
}

describe('le matelas de sécurité', () => {
  it('naît de deux chiffres, et sa cible est leur produit', async () => {
    const { goals } = world();
    const after = await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    expect(after.cushion?.targetAmount).toBe('9000.00');
    expect(after.cushion?.monthsCovered).toBe(6);
    // A cushion is not a project, so it never shows up in the list of them.
    expect(after.goals).toEqual([]);
  });

  it('reste unique: le renseigner deux fois corrige la même ligne', async () => {
    const { db, goals } = world();
    await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    const after = await goals.saveCushion(USER, { monthlyExpenses: '2000.00', monthsCovered: 3 });
    expect(after.cushion?.targetAmount).toBe('6000.00');
    expect(db.rows('goal').filter((r) => r.kind === 'cushion')).toHaveLength(1);
  });

  it('accepte zéro mois, qui est une réponse et non une erreur', async () => {
    const { goals } = world();
    const after = await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 0 });
    expect(after.cushion?.monthsCovered).toBe(0);
    expect(after.cushion?.targetAmount).toBe('0.00');
  });

  it("n'accepte que le capital garanti et disponible tout de suite", async () => {
    const { goals } = world();
    await expect(
      goals.saveCushion(USER, {
        monthlyExpenses: '1500.00',
        monthsCovered: 6,
        accountIds: ['acc-pea'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const ok = await goals.saveCushion(USER, {
      monthlyExpenses: '1500.00',
      monthsCovered: 6,
      accountIds: ['acc-courant', 'acc-livret'],
    });
    expect(ok.cushion?.accountIds).toEqual(['acc-courant', 'acc-livret']);
  });

  it('se supprime, et refuse de se supprimer deux fois', async () => {
    const { goals } = world();
    await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    expect((await goals.deleteCushion(USER)).cushion).toBeNull();
    await expect(goals.deleteCushion(USER)).rejects.toBeInstanceOf(NotFoundException);
  });

  /**
   * The Synthèse tile derives its emergency-fund target from the questionnaire, and the
   * field that used to state it left /reglages with the cushion. So the cushion writes
   * the figure back, and the two screens cannot name two different targets.
   */
  it('reporte ses mois sur la cible du questionnaire, et la relâche en partant', async () => {
    const { db, goals } = world();
    await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    expect(db.rows('user')[0]!.investorProfile).toEqual({ targetMonthsOverride: 6 });

    await goals.deleteCushion(USER);
    expect(db.rows('user')[0]!.investorProfile).toEqual({});
  });

  it('à zéro mois, laisse la synthèse déduire sa cible plutôt que de lui en imposer une', async () => {
    const { db, goals } = world();
    await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 0 });
    const stored = (db.rows('user')[0]!.investorProfile ?? {}) as Record<string, unknown>;
    expect(stored.targetMonthsOverride).toBeUndefined();
  });
});

describe('un objectif', () => {
  it('se crée avec un nom, une icône, une cible et un horizon', async () => {
    const { goals } = world();
    const after = await goals.create(USER, {
      name: 'Préparer des vacances',
      icon: 'Umbrella',
      targetAmount: '3000.00',
      horizonMonths: 10,
    });
    expect(after.goals).toHaveLength(1);
    expect(after.goals[0]).toMatchObject({
      name: 'Préparer des vacances',
      icon: 'Umbrella',
      targetAmount: '3000.00',
      horizonMonths: 10,
      contributionAmount: null,
      contributionFrequency: null,
      accountIds: [],
    });
  });

  it('vit sans versement régulier, et en accepte un des deux moitiés ou aucune', async () => {
    const { goals } = world();
    await expect(
      goals.create(USER, { name: 'Voiture', targetAmount: '12000.00', contributionAmount: '200' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const both = await goals.create(USER, {
      name: 'Voiture',
      targetAmount: '12000.00',
      contributionAmount: '200.00',
      contributionFrequency: 'month',
    });
    expect(both.goals[0]?.contributionFrequency).toBe('month');
  });

  it('accepte tout sauf une dette', async () => {
    const { goals } = world();
    const ok = await goals.create(USER, {
      name: 'Apport',
      targetAmount: '40000.00',
      accountIds: ['acc-pea', 'acc-livret'],
    });
    expect(ok.goals[0]?.accountIds).toEqual(['acc-pea', 'acc-livret']);

    await expect(
      goals.create(USER, { name: 'Autre', targetAmount: '1.00', accountIds: ['acc-pret'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('se corrige, et un versement se reprend en passant null', async () => {
    const { goals } = world();
    const created = await goals.create(USER, {
      name: 'Voiture',
      targetAmount: '12000.00',
      contributionAmount: '200.00',
      contributionFrequency: 'month',
      horizonMonths: 24,
    });
    const id = created.goals[0]!.id;

    const renamed = await goals.patch(USER, id, { name: 'Voiture familiale' });
    expect(renamed.goals[0]?.name).toBe('Voiture familiale');
    // An absent key leaves the effort alone; only a null takes it back.
    expect(renamed.goals[0]?.contributionAmount).toBe('200.00');

    const cleared = await goals.patch(USER, id, {
      contributionAmount: null,
      contributionFrequency: null,
      horizonMonths: null,
    });
    expect(cleared.goals[0]).toMatchObject({
      contributionAmount: null,
      contributionFrequency: null,
      horizonMonths: null,
    });
  });

  it('refuse de laisser un versement à moitié repris', async () => {
    const { goals } = world();
    const created = await goals.create(USER, {
      name: 'Voiture',
      targetAmount: '12000.00',
      contributionAmount: '200.00',
      contributionFrequency: 'month',
    });
    await expect(
      goals.patch(USER, created.goals[0]!.id, { contributionFrequency: null }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('se supprime', async () => {
    const { goals } = world();
    const created = await goals.create(USER, { name: 'Voiture', targetAmount: '12000.00' });
    expect((await goals.remove(USER, created.goals[0]!.id)).goals).toEqual([]);
  });

  it('ne laisse pas le matelas se faire modifier ou supprimer comme un projet', async () => {
    const { goals } = world();
    const after = await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    const id = after.cushion!.id;
    await expect(goals.patch(USER, id, { name: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(goals.remove(USER, id)).rejects.toBeInstanceOf(BadRequestException);
  });
});

/**
 * The rule that decides whether any figure on this page can be believed.
 *
 * A livret holding 20 000 € cannot be 20 000 € of cushion and 20 000 € of holiday at
 * the same time: a reader shown both is reading a portfolio twice the size of the one
 * they own. So an account funds one goal, and claiming it somewhere else moves it
 * rather than copying it. Asserted on the stored rows and on the sum they produce,
 * because the sum is what the reader actually sees.
 */
describe("un compte ne finance qu'un objectif", () => {
  const value = (id: string) => (id === 'acc-livret' ? 20000 : 0);
  const funded = (ids: string[]) => ids.reduce((s, id) => s + value(id), 0);

  it('quitte le matelas quand un objectif le réclame', async () => {
    const { goals } = world();
    await goals.saveCushion(USER, {
      monthlyExpenses: '1000.00',
      monthsCovered: 6,
      accountIds: ['acc-livret'],
    });
    const after = await goals.create(USER, {
      name: 'Vacances',
      targetAmount: '3000.00',
      accountIds: ['acc-livret'],
    });

    expect(after.cushion?.accountIds).toEqual([]);
    expect(after.goals[0]?.accountIds).toEqual(['acc-livret']);
    // Twenty thousand euros exist once, so twenty thousand euros are counted once.
    const total = funded(after.cushion!.accountIds) + funded(after.goals[0]!.accountIds);
    expect(total).toBe(20000);
  });

  it('quitte un objectif quand un autre le réclame', async () => {
    const { goals } = world();
    const first = await goals.create(USER, {
      name: 'Vacances',
      targetAmount: '3000.00',
      accountIds: ['acc-livret', 'acc-courant'],
    });
    const after = await goals.create(USER, {
      name: 'Voiture',
      targetAmount: '12000.00',
      accountIds: ['acc-livret'],
    });

    const vacances = after.goals.find((g) => g.id === first.goals[0]!.id);
    expect(vacances?.accountIds).toEqual(['acc-courant']);
    expect(after.goals.find((g) => g.name === 'Voiture')?.accountIds).toEqual(['acc-livret']);
    expect(after.goals.reduce((s, g) => s + funded(g.accountIds), 0)).toBe(20000);
  });

  it('quitte un objectif quand le matelas le réclame', async () => {
    const { goals } = world();
    await goals.create(USER, {
      name: 'Vacances',
      targetAmount: '3000.00',
      accountIds: ['acc-livret'],
    });
    const after = await goals.saveCushion(USER, {
      monthlyExpenses: '1000.00',
      monthsCovered: 6,
      accountIds: ['acc-livret'],
    });
    expect(after.goals[0]?.accountIds).toEqual([]);
    expect(after.cushion?.accountIds).toEqual(['acc-livret']);
  });

  it('ne se compte pas deux fois à l’intérieur d’un même objectif non plus', async () => {
    const { goals } = world();
    const after = await goals.create(USER, {
      name: 'Vacances',
      targetAmount: '3000.00',
      accountIds: ['acc-livret', 'acc-livret'],
    });
    expect(after.goals[0]?.accountIds).toEqual(['acc-livret']);
    expect(funded(after.goals[0]!.accountIds)).toBe(20000);
  });

  it('laisse tranquilles les comptes que personne ne réclame', async () => {
    const { goals } = world();
    await goals.create(USER, {
      name: 'Vacances',
      targetAmount: '3000.00',
      accountIds: ['acc-courant'],
    });
    const after = await goals.create(USER, {
      name: 'Voiture',
      targetAmount: '12000.00',
      accountIds: ['acc-livret'],
    });
    expect(after.goals.map((g) => g.accountIds)).toEqual([['acc-courant'], ['acc-livret']]);
  });
});

describe('les comptes des autres', () => {
  it("ne se lient pas, même en connaissant l'identifiant", async () => {
    const { db, goals } = world();
    db.seed('user', [{ id: 'user-2', email: 'b@example.test', username: 'b', passwordHash: 'x' }]);
    db.seed('account', [
      { id: 'acc-bob', userId: 'user-2', name: 'Livret de Bob', type: 'savings' },
    ]);

    await expect(
      goals.create(USER, { name: 'Vacances', targetAmount: '1.00', accountIds: ['acc-bob'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
