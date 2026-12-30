import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { emptyDatabase } from '../common/test-db';
import { AuthService, type UserPreferences } from './auth.service';
import { UpdatePreferencesDto } from './dto';

/**
 * One preference saved erases no other.
 *
 * The defect does not live in the merge itself, it lives in what the merge receives: the
 * global `ValidationPipe` runs with `transform: true`, so the body goes through
 * `plainToInstance`, which materialises every absent optional field as a property holding
 * `undefined`. Those properties are present, so they take part in a spread and overwrite
 * what was stored. A test calling the method with an object literal would see nothing:
 * the pipe is what makes the `undefined`s, so the pipe is what these cases go through.
 */
async function throughThePipe(payload: object): Promise<UserPreferences> {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  return (await pipe.transform(payload, {
    type: 'body',
    metatype: UpdatePreferencesDto,
  })) as UserPreferences;
}

/**
 * The column is JSON, and a key holding `undefined` does not survive it: `JSON.stringify`
 * drops it, so PostgreSQL serves the object without it. That is why these cases read what
 * the database gives back: an object kept in memory would show a key set to `undefined`
 * where the real database shows it gone.
 */
async function serviceOver(stored: UserPreferences) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u-1',
      email: 'a@example.test',
      username: 'a',
      passwordHash: 'x',
      preferences: stored,
    },
  ]);
  return new AuthService(db, null as never, null as never, null as never, null as never);
}

describe('the preferences saved one at a time', () => {
  it("keeps the first save's key when the second writes another", async () => {
    const auth = await serviceOver({});

    await auth.updatePreferences('u-1', await throughThePipe({ lang: 'en' }));
    const after = await auth.updatePreferences('u-1', await throughThePipe({ themeMode: 'dark' }));

    expect(after.preferences).toEqual({ lang: 'en', themeMode: 'dark' });
  });

  it('does not erase what another tab has just written either', async () => {
    // What the merge exists to protect: two tabs, two different keys, and whoever writes
    // second knows nothing of what the first chose.
    const auth = await serviceOver({
      skin: 'ardoise',
      hiddenTiles: ['pnl'],
      sidebarCollapsed: true,
    });

    const after = await auth.updatePreferences(
      'u-1',
      await throughThePipe({ amountsHidden: true }),
    );

    expect(after.preferences).toEqual({
      skin: 'ardoise',
      hiddenTiles: ['pnl'],
      sidebarCollapsed: true,
      amountsHidden: true,
    });
  });

  it('does replace the value when the key is the one that changes', async () => {
    // The other way round: ignoring the absent keys must not ignore a key that is there,
    // including when the new value is empty, false or null.
    const auth = await serviceOver({
      skin: 'ardoise',
      sidebarCollapsed: true,
      hiddenTiles: ['pnl'],
    });

    const after = await auth.updatePreferences(
      'u-1',
      await throughThePipe({ sidebarCollapsed: false, hiddenTiles: [] }),
    );

    expect(after.preferences).toEqual({
      skin: 'ardoise',
      sidebarCollapsed: false,
      hiddenTiles: [],
    });
  });
});

describe('the notification settings among the preferences', () => {
  const settings = { active: true, target: 'http://192.168.1.10:8090/badlen-bill' };

  it('survive a display preference being saved, and are not sent to every page', async () => {
    const auth = await serviceOver({ lang: 'fr', notifications: settings } as UserPreferences);

    const after = await auth.updatePreferences('u-1', await throughThePipe({ themeMode: 'dark' }));

    expect(after.preferences).toEqual({ lang: 'fr', themeMode: 'dark' });
    expect(await auth.me('u-1')).toMatchObject({ preferences: { lang: 'fr', themeMode: 'dark' } });
    const raw = await (
      auth as unknown as { requireUser(id: string): Promise<{ preferences: unknown }> }
    ).requireUser('u-1');
    expect(raw.preferences).toMatchObject({ notifications: settings });
  });

  it('cannot be written through the display preferences route', async () => {
    await expect(throughThePipe({ notifications: settings })).rejects.toThrow();
  });
});

describe("a new account's What's new", () => {
  it('starts on the version it was created on, so it has nothing to catch up on', async () => {
    const auth = await serviceOver({});

    const created = await auth.register({
      email: 'new@example.test',
      username: 'newcomer',
      password: 'correct-horse-battery-staple-4821',
    });

    const installed = readFileSync(new URL('../../../../VERSION', import.meta.url), 'utf8').trim();
    expect(created.preferences).toEqual({ whatsNewSeen: installed });
  });
});
