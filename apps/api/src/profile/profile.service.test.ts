// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service';
import type { ValuationService } from '../accounts/valuation.service';
import type { RealEstateService } from '../real-estate/real-estate.service';
import { FakePrisma } from '../common/fake-prisma';
import { ProfileService } from './profile.service';

const USER = 'user-1';

/**
 * Twenty thousand euros of cash, no property and no loan: enough for a profile.
 *
 * The share travels on the slice, as the valuation states it: this response reads it
 * rather than dividing anything (see `shareOfWealth`), so a fixture leaving `pct` out
 * would be describing a payload the API does not send.
 */
const valuation = {
  computeForUser: async () => ({
    netWorth: { gross: '20000.00' },
    allocation: [{ assetClass: 'cash', valueEur: '20000.00', pct: 100 }],
  }),
} as unknown as ValuationService;

const realEstate = {
  computeForUser: async () => ({ loans: [], properties: [] }),
} as unknown as RealEstateService;

function world(investorProfile: Record<string, unknown> | null = null) {
  const db = new FakePrisma();
  db.seed('user', [
    { id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x', investorProfile },
  ]);
  return {
    db,
    profile: new ProfileService(db.client() as PrismaService, valuation, realEstate),
  };
}

const cushion = (monthsCovered: number) => ({
  id: 'cushion-1',
  userId: USER,
  kind: 'cushion',
  name: 'cushion',
  targetAmount: '9000.00',
  monthlyExpenses: '1500.00',
  monthsCovered,
  accountIds: [],
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
});

/**
 * Where the emergency-fund target in months comes from.
 *
 * One row holds it, the cushion's, and this response reads it off that row. Mirrored
 * onto the user's investorProfile blob, it would not survive: `saveSituation` replaces
 * that blob wholesale, the questionnaire form does not carry the key, so saving a birth
 * date erases the mirror and the Synthèse tile falls back to a derived target while
 * /objectifs still shows the reader's own figure.
 */
describe('la cible du matelas en mois, sur GET /profile', () => {
  it('vient de la ligne du matelas', async () => {
    const { db, profile } = world({ pro: 'cdi' });
    db.seed('goal', [cushion(6)]);
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBe(6);
  });

  it('reste absente sans matelas, la cible se déduisant de la situation', async () => {
    const { profile } = world({ pro: 'cdi' });
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBeUndefined();
  });

  /**
   * A figure left in the blob by the version that mirrored it there. Ignored rather than
   * read as a fallback: no screen has been able to edit it since the cushion moved to
   * /objectifs, and any save of the questionnaire would have wiped it anyway, so it is
   * not a value anyone could rely on. The cushion the reader states is one they can
   * still change.
   */
  it('ignore une valeur laissée dans le questionnaire par la version qui la recopiait', async () => {
    const { profile } = world({ pro: 'cdi', targetMonthsOverride: 9 });
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBeUndefined();
  });

  it('laisse la cible se déduire quand le matelas dit zéro mois', async () => {
    const { db, profile } = world({ pro: 'cdi' });
    db.seed('goal', [cushion(0)]);
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBeUndefined();
  });

  it('répond une situation pour un matelas seul, questionnaire vide', async () => {
    const { db, profile } = world(null);
    db.seed('goal', [cushion(4)]);
    const built = await profile.build(USER);
    expect(built.situation).not.toBeNull();
    expect(built.situation?.targetMonthsOverride).toBe(4);
  });

  it('ne regarde pas le matelas de quelqu un d autre', async () => {
    const { db, profile } = world({ pro: 'cdi' });
    db.seed('goal', [{ ...cushion(6), id: 'cushion-2', userId: 'user-2' }]);
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBeUndefined();
  });
});
