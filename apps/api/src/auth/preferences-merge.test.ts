import { describe, it, expect } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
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
 * drops it, so PostgreSQL serves the object without it. That is why the double makes the
 * same round trip rather than keeping the object in memory, which would show a key set to
 * `undefined` where the real database shows it gone.
 */
function serviceOver(stored: UserPreferences) {
  let preferences: unknown = stored;
  const prisma = {
    user: {
      findUnique: () => Promise.resolve({ id: 'u-1', preferences }),
      update: ({ data }: { data: { preferences: unknown } }) => {
        preferences = JSON.parse(JSON.stringify(data.preferences));
        return Promise.resolve({
          id: 'u-1',
          email: 'a@example.test',
          username: 'a',
          firstName: null,
          lastName: null,
          role: 'USER',
          isDemo: false,
          preferences,
        });
      },
    },
  } as unknown as PrismaService;
  return new AuthService(prisma, null as never, null as never, null as never, null as never);
}

describe('the preferences saved one at a time', () => {
  it("keeps the first save's key when the second writes another", async () => {
    const auth = serviceOver({});

    await auth.updatePreferences('u-1', await throughThePipe({ lang: 'en' }));
    const after = await auth.updatePreferences('u-1', await throughThePipe({ themeMode: 'dark' }));

    expect(after.preferences).toEqual({ lang: 'en', themeMode: 'dark' });
  });

  it('does not erase what another tab has just written either', async () => {
    // What the merge exists to protect: two tabs, two different keys, and whoever writes
    // second knows nothing of what the first chose.
    const auth = serviceOver({ skin: 'ardoise', hiddenTiles: ['pnl'], sidebarCollapsed: true });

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
    const auth = serviceOver({ skin: 'ardoise', sidebarCollapsed: true, hiddenTiles: ['pnl'] });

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
