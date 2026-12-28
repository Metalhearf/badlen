import { describe, it, expect } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { AchievementsService } from '../achievements/achievements.service';
import type { AuthUser } from '../auth/decorators';
import { DataIoController } from './data-io.controller';

/**
 * A restore satisfies several criteria in one gesture, and four cards for rows the reader
 * brought with them covered 44 % of a phone for 30 seconds. The criteria stay earned; the
 * celebration for them is marked shown by the import itself.
 */
async function restoring() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'u1@example.test',
      username: 'u1',
      passwordHash: 'x',
      createdAt: new Date(),
    },
  ]);
  const achievements = new AchievementsService(db);
  const dataIo = {
    // The file's rows landing: three accounts earn `first_account` and `three_accounts`.
    import: async () => {
      await seed(
        'Account',
        ['a', 'b', 'c'].map((n) => ({
          id: `acc-${n}`,
          userId: 'u1',
          name: `Compte ${n}`,
          type: 'checking',
        })),
      );
      return { restored: {}, skipped: [] as { what: string; count: number; reason: string }[] };
    },
  };
  const snapshots = { runForUser: async () => ({ recorded: true }) };
  const controller = new DataIoController(
    dataIo as never,
    {} as never,
    achievements,
    snapshots as never,
    {} as never,
  );
  return { achievements, controller };
}

const user = { id: 'u1' } as AuthUser;

describe('POST /data/import and the achievements it unlocks', () => {
  it('leaves the criteria an import satisfies earned and already seen', async () => {
    const { achievements, controller } = await restoring();
    await achievements.build('u1');

    await controller.import(user, {} as never);

    const after = await achievements.build('u1');
    const earned = after.tiers.flatMap((t) => t.achievements).filter((a) => a.done);
    expect(earned.map((a) => a.key)).toEqual(
      expect.arrayContaining(['first_account', 'three_accounts']),
    );
    // The welcome the account earned before the file went in is still owed, and nothing else.
    expect(after.unseen).toEqual(['account_created']);
  });
});
