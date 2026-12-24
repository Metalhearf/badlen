// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { emptyDatabase } from '../common/test-db';
import { GoalsService } from './goals.service';

const USER = 'user-1';

/** One reader, a current account, a passbook, a PEA and a loan. */
async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [
    { id: 'acc-courant', userId: USER, name: 'Compte Courant', type: 'checking' },
    { id: 'acc-livret', userId: USER, name: 'Livret A', type: 'savings' },
    { id: 'acc-pea', userId: USER, name: 'PEA', type: 'pea' },
    { id: 'acc-pret', userId: USER, name: 'Prêt', type: 'loan' },
  ]);
  return { db, goals: new GoalsService(db.db) };
}

describe('the safety cushion', () => {
  it('is born of two figures, and its target is their product', async () => {
    const { goals } = await world();
    const after = await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    expect(after.cushion?.targetAmount).toBe('9000');
    expect(after.cushion?.monthsCovered).toBe(6);
    // A cushion is not a project, so it never shows up in the list of them.
    expect(after.goals).toEqual([]);
  });

  it('stays unique: stating it twice corrects the same row', async () => {
    const { db, goals } = await world();
    await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    const after = await goals.saveCushion(USER, { monthlyExpenses: '2000.00', monthsCovered: 3 });
    expect(after.cushion?.targetAmount).toBe('6000');
    expect(await db.db.orm.public.Goal.where({ kind: 'cushion' }).all()).toHaveLength(1);
  });

  it('accepts zero months, which is an answer and not an error', async () => {
    const { goals } = await world();
    const after = await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 0 });
    expect(after.cushion?.monthsCovered).toBe(0);
    expect(after.cushion?.targetAmount).toBe('0');
  });

  it('accepts only capital that is guaranteed and available at once', async () => {
    const { goals } = await world();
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

  it('deletes itself, and refuses to delete itself twice', async () => {
    const { goals } = await world();
    await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    expect((await goals.deleteCushion(USER)).cushion).toBeNull();
    await expect(goals.deleteCushion(USER)).rejects.toBeInstanceOf(NotFoundException);
  });

  /**
   * The Synthèse tile targets the same number of months, and reads it off this row
   * through GET /profile. Handed a copy to keep on the user's investorProfile blob, it
   * would lose it to the questionnaire's next save. So the cushion writes its own row and
   * nothing else: with no copy there is nothing to fall out of step, and
   * `profile.service.test.ts` covers the reading end.
   */
  it('keeps its months on its own row, writing nothing onto the reader', async () => {
    const { db, goals } = await world();
    const { Goal, User } = db.db.orm.public;
    await User.where({ id: USER }).updateAll({ investorProfile: { pro: 'cdi' } });

    await goals.saveCushion(USER, { monthlyExpenses: '1500.00', monthsCovered: 6 });
    expect((await Goal.first())?.monthsCovered).toBe(6);
    expect((await User.first())?.investorProfile).toEqual({ pro: 'cdi' });

    await goals.deleteCushion(USER);
    expect((await User.first())?.investorProfile).toEqual({ pro: 'cdi' });
  });
});

describe('a goal', () => {
  it('is created with a name, an icon, a target and a horizon', async () => {
    const { goals } = await world();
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
      targetAmount: '3000',
      horizonMonths: 10,
      contributionAmount: null,
      contributionFrequency: null,
      accountIds: [],
    });
  });

  it('lives without a regular contribution, and accepts one from either half or neither', async () => {
    const { goals } = await world();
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

  it('accepts anything but a debt', async () => {
    const { goals } = await world();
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

  it('is corrected, and a contribution is taken back by passing null', async () => {
    const { goals } = await world();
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
    expect(renamed.goals[0]?.contributionAmount).toBe('200');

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

  it('refuses to leave a contribution half taken back', async () => {
    const { goals } = await world();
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

  it('deletes itself', async () => {
    const { goals } = await world();
    const created = await goals.create(USER, { name: 'Voiture', targetAmount: '12000.00' });
    expect((await goals.remove(USER, created.goals[0]!.id)).goals).toEqual([]);
  });

  it('does not let the cushion be edited or deleted like an ordinary goal', async () => {
    const { goals } = await world();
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
describe('an account funds one goal at most', () => {
  const value = (id: string) => (id === 'acc-livret' ? 20000 : 0);
  const funded = (ids: string[]) => ids.reduce((s, id) => s + value(id), 0);

  it('leaves the cushion when a goal claims it', async () => {
    const { goals } = await world();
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

  it('leaves a goal when another claims it', async () => {
    const { goals } = await world();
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

    const holiday = after.goals.find((g) => g.id === first.goals[0]!.id);
    expect(holiday?.accountIds).toEqual(['acc-courant']);
    expect(after.goals.find((g) => g.name === 'Voiture')?.accountIds).toEqual(['acc-livret']);
    expect(after.goals.reduce((s, g) => s + funded(g.accountIds), 0)).toBe(20000);
  });

  it('leaves a goal when the cushion claims it', async () => {
    const { goals } = await world();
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

  it('is not counted twice inside one goal either', async () => {
    const { goals } = await world();
    const after = await goals.create(USER, {
      name: 'Vacances',
      targetAmount: '3000.00',
      accountIds: ['acc-livret', 'acc-livret'],
    });
    expect(after.goals[0]?.accountIds).toEqual(['acc-livret']);
    expect(funded(after.goals[0]!.accountIds)).toBe(20000);
  });

  it('leaves the accounts nobody claims alone', async () => {
    const { goals } = await world();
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

describe("other readers' accounts", () => {
  it('cannot be linked, even knowing the identifier', async () => {
    const { db, goals } = await world();
    await db.seed('User', [
      { id: 'user-2', email: 'b@example.test', username: 'b', passwordHash: 'x' },
    ]);
    await db.seed('Account', [
      { id: 'acc-bob', userId: 'user-2', name: 'Livret de Bob', type: 'savings' },
    ]);

    await expect(
      goals.create(USER, { name: 'Vacances', targetAmount: '1.00', accountIds: ['acc-bob'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
