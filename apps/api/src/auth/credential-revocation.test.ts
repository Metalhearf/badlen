// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { emptyDatabase } from '../common/test-db';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { AuthService } from './auth.service';
import type { MailService } from '../mail/mail.service';

/**
 * A password change or reset ends every session and key that exist when it runs. One
 * proved with the old password and issued after it, a login, an API key or an address
 * change already past its password check, used to survive: the sweep cannot see a row
 * that is not there yet (security audit of 26 December 2026, group "revocation").
 * Each case reads the proof, lets the owner change the password, then asks for what the
 * proof was for.
 */
const PASSWORD = 'correct-horse-battery-staple';
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await cheapHash(PASSWORD);
});

async function world() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'owner@example.test',
      username: 'owner',
      passwordHash,
      isDemo: false,
    },
  ]);
  const config = {
    get: (key: string) => (key === 'REFRESH_TOKEN_TTL_DAYS' ? 7 : 'https://wealth.example'),
  };
  const jwt = { signAsync: () => Promise.resolve('access') };
  const mail = {
    emailChangeMessage: (to: string, url: string) => ({ to, subject: 'confirm', text: url }),
    send: () => Promise.resolve(true),
  } as unknown as MailService;
  const auth = new AuthService(db, jwt as never, config as never, {} as never, mail);
  /** What the owner's password change leaves behind, as far as the proofs can tell. */
  const ownerChangesPassword = async () =>
    db.orm.public.User.where({ id: 'u1' }).updateAndCount({
      passwordHash: await cheapHash('another-long-passphrase'),
    });
  return { db, auth, ownerChangesPassword };
}

describe('a password proof that the owner outdates before it is used', () => {
  it('signs in when the password is still the one proved', async () => {
    const { auth, db } = await world();
    const proved = await auth.proveLogin({ identifier: 'owner', password: PASSWORD });
    const tokens = await auth.signIn(proved, undefined, undefined, true);
    expect(tokens.refreshToken).toBeTruthy();
    expect(
      await db.orm.public.RefreshToken.where({ userId: 'u1', revokedAt: null }).all(),
    ).toHaveLength(1);
  });

  it('opens no session when the password changed after a login proved the old one', async () => {
    const { auth, db, ownerChangesPassword } = await world();
    const proved = await auth.proveLogin({ identifier: 'owner', password: PASSWORD });
    await ownerChangesPassword();
    await expect(auth.signIn(proved, undefined, undefined, true)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(await db.orm.public.RefreshToken.all()).toEqual([]);
  });

  it('creates no API key when the password changed after the key was asked for', async () => {
    const { db, ownerChangesPassword } = await world();
    const keys = new ApiKeysService(db);
    const proved = (await db.orm.public.User.where({ id: 'u1' }).firstOrThrow()).passwordHash;
    await ownerChangesPassword();
    await expect(
      keys.create('u1', { name: 'late', scopes: ['accounts:read'] }, proved),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(await db.orm.public.ApiKey.all()).toEqual([]);
  });

  it('creates the key when the password is still the one proved', async () => {
    const { db } = await world();
    const keys = new ApiKeysService(db);
    const proved = (await db.orm.public.User.where({ id: 'u1' }).firstOrThrow()).passwordHash;
    await keys.create('u1', { name: 'ok', scopes: ['accounts:read'] }, proved);
    expect(await db.orm.public.ApiKey.all()).toHaveLength(1);
  });

  it('stamps no pending address when the password changed during the address change', async () => {
    const { auth, db, ownerChangesPassword } = await world();
    // The second factor is checked between the password and the write.
    const check = auth.requireSecondFactor.bind(auth);
    auth.requireSecondFactor = async (...args) => {
      await ownerChangesPassword();
      return check(...args);
    };
    await expect(
      auth.updateProfile('u1', { email: 'thief@example.test', currentPassword: PASSWORD }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    const owner = await db.orm.public.User.where({ id: 'u1' }).firstOrThrow();
    expect(owner.pendingEmail).toBeNull();
    expect(owner.emailTokenHash).toBeNull();
  });
});
