// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service';
import { FakePrisma } from '../common/fake-prisma';
import { TimelineService } from './timeline.service';

const USER = 'user-1';
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const account = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  userId: USER,
  name: id,
  type,
  institution: null,
  openedAt: null,
  archivedAt: null,
  realEstateKind: null,
  address: null,
  loanTermMonths: null,
  ...extra,
});

function world(investorProfile: Record<string, unknown> | null, preferences: unknown = null) {
  const db = new FakePrisma();
  db.seed('user', [
    {
      id: USER,
      email: 'a@example.test',
      username: 'a',
      passwordHash: 'x',
      firstName: 'Bill',
      investorProfile,
      preferences,
    },
  ]);
  return { db, timeline: new TimelineService(db.client() as PrismaService) };
}

describe('the timeline, derived from what the reader already stated', () => {
  it('dates a birth, a retirement at the chosen age and the full rate', async () => {
    const { timeline } = world({ birthDate: '1988-06-15', retirementAge: 63 });
    const { birthDate, items } = await timeline.build(USER);
    expect(birthDate).toBe('1988-06-15');
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(byKey['profile:birth']).toMatchObject({ date: '1988-06-15', note: 'Bill' });
    expect(byKey['profile:retirement']).toMatchObject({
      date: '2051-06-15',
      age: 63,
      approximate: true,
    });
    expect(byKey['profile:full_rate']).toMatchObject({ date: '2055-06-15', age: 67 });
  });

  it('proposes the legal age when none is chosen, and nothing for someone retired', async () => {
    const legal = (await world({ birthDate: '1990-01-10' }).timeline.build(USER)).items;
    expect(legal.find((i) => i.key === 'profile:retirement')?.age).toBe(64);
    const retired = (await world({ birthDate: '1950-01-10', pro: 'retraite' }).timeline.build(USER))
      .items;
    expect(retired.map((i) => i.key)).toEqual(['profile:birth']);
  });

  it('turns accounts into openings, purchases, loans and tax thresholds', async () => {
    const { db, timeline } = world(null, { hiddenTimeline: ['account:cto:opened'] });
    db.seed('account', [
      account('pea', 'pea', { openedAt: day('2016-10-01') }),
      account('av', 'av', { openedAt: day('2019-10-01'), archivedAt: day('2020-01-01') }),
      account('house', 'real_estate', { openedAt: day('2015-10-01'), address: '12 rue des Lilas' }),
      account('loan', 'loan', { openedAt: day('2015-10-01'), loanTermMonths: 300 }),
      account('cto', 'cto', { openedAt: day('2018-10-01') }),
      account('livret', 'savings'),
    ]);
    const { items } = await timeline.build(USER);
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(byKey['account:pea:tax']).toMatchObject({ type: 'tax.pea', date: '2021-10-01' });
    // Closed before its eight years: no threshold, but a closure.
    expect(byKey['account:av:tax']).toBeUndefined();
    expect(byKey['account:av:closed']?.category).toBe('account');
    expect(byKey['account:house:opened']).toMatchObject({
      type: 'housing.purchase',
      note: '12 rue des Lilas',
      source: 'property',
    });
    expect(byKey['account:loan:loan']).toMatchObject({
      type: 'credit.loan',
      end: '2040-10-01',
      ongoing: false,
    });
    expect(byKey['account:cto:opened']?.hidden).toBe(true);
    expect(items.some((i) => i.accountId === 'livret')).toBe(false);
    expect(items.map((i) => i.date)).toEqual([...items.map((i) => i.date)].sort());
  });

  it('dates a goal by its horizon, and leaves an undated one out', async () => {
    const { db, timeline } = world(null);
    db.seed('goal', [
      {
        id: 'bike',
        userId: USER,
        kind: 'project',
        name: 'Vélo',
        horizonMonths: 12,
        createdAt: day('2026-04-12'),
      },
      {
        id: 'sofa',
        userId: USER,
        kind: 'project',
        name: 'Lave-linge',
        horizonMonths: null,
        createdAt: day('2026-04-12'),
      },
      {
        id: 'c',
        userId: USER,
        kind: 'cushion',
        name: 'cushion',
        horizonMonths: null,
        createdAt: day('2026-04-12'),
      },
    ]);
    const { items } = await timeline.build(USER);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: 'goal:bike', date: '2027-04-01', name: 'Vélo' });
  });

  it("reads nobody else's accounts", async () => {
    const { db, timeline } = world(null);
    db.seed('account', [
      { ...account('x', 'pea', { openedAt: day('2016-10-01') }), userId: 'user-2' },
    ]);
    expect((await timeline.build(USER)).items).toEqual([]);
  });
});
