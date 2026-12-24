// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ValuationService } from '../accounts/valuation.service';
import type { RealEstateService } from '../real-estate/real-estate.service';
import { emptyDatabase } from '../common/test-db';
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

async function world(investorProfile: Record<string, unknown> | null = null) {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x', investorProfile },
    { id: 'user-2', email: 'b@example.test', username: 'b', passwordHash: 'x' },
  ]);
  return { db, profile: new ProfileService(db.db, valuation, realEstate) };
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
describe('the cushion target in months, on GET /profile', () => {
  it('comes from the cushion row', async () => {
    const { db, profile } = await world({ pro: 'cdi' });
    await db.seed('Goal', [cushion(6)]);
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBe(6);
  });

  it('stays absent with no cushion, the target being derived from the situation', async () => {
    const { profile } = await world({ pro: 'cdi' });
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBeUndefined();
  });

  /**
   * A figure left in the blob by the version that mirrored it there. Ignored rather than
   * read as a fallback: no screen has been able to edit it since the cushion moved to
   * /objectifs, and any save of the questionnaire would have wiped it anyway, so it is
   * not a value anyone could rely on. The cushion the reader states is one they can
   * still change.
   */
  it('ignores a value left in the questionnaire by a build that mirrored it', async () => {
    const { profile } = await world({ pro: 'cdi', targetMonthsOverride: 9 });
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBeUndefined();
  });

  it('lets the target be derived when the cushion says zero months', async () => {
    const { db, profile } = await world({ pro: 'cdi' });
    await db.seed('Goal', [cushion(0)]);
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBeUndefined();
  });

  it('answers a situation for a cushion alone, questionnaire empty', async () => {
    const { db, profile } = await world(null);
    await db.seed('Goal', [cushion(4)]);
    const built = await profile.build(USER);
    expect(built.situation).not.toBeNull();
    expect(built.situation?.targetMonthsOverride).toBe(4);
  });

  it("does not look at somebody else's cushion", async () => {
    const { db, profile } = await world({ pro: 'cdi' });
    await db.seed('Goal', [{ ...cushion(6), id: 'cushion-2', userId: 'user-2' }]);
    expect((await profile.build(USER)).situation?.targetMonthsOverride).toBeUndefined();
  });
});
