// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { GoneException, Logger } from '@nestjs/common';
import { generateSync } from 'otplib';
import { cheapHash } from '../common/cheap-hash';
import { emptyDatabase } from '../common/test-db';
import { AuthService, hashToken } from './auth.service';
import { generateTotpSecret, verifyTotpCode } from './totp';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';

/**
 * Security audit of 26 December 2026, low findings on the credential paths: a password
 * change asks for the second factor like its sibling sinks, a reset link is spent once,
 * and a reset link is mailed only to the address that was read.
 */

const PASSWORD = 'correct horse battery';
let passwordHash: string;
let secret: string;
beforeAll(async () => {
  passwordHash = await cheapHash(PASSWORD);
  secret = generateTotpSecret();
});

const liveCode = () => generateSync({ secret });
const refusedCode = () => {
  for (let n = 0; ; n++) {
    const candidate = String(n).padStart(6, '0');
    if (!verifyTotpCode(secret, candidate)) return candidate;
  }
};

async function world(totpEnabled: boolean) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'owner@example.test',
      username: 'owner',
      passwordHash,
      isDemo: false,
      totpEnabled,
      totpSecret: totpEnabled ? '{}' : null,
      totpLastStep: null,
      recoveryCodes: [],
      preferences: {},
    },
  ]);
  const secrets = { decrypt: () => secret } as unknown as SecretCryptoService;
  const mail = { send: vi.fn().mockResolvedValue(true), resetMessage: () => ({}) };
  const config = { get: () => 'https://wealth.example' };
  const auth = new AuthService(db, {} as never, config as never, secrets, mail as never);
  const owner = () => db.orm.public.User.where({ id: 'u1' }).firstOrThrow();
  return { db, auth, owner, mail };
}

describe('changing the password with a second factor on the account', () => {
  it('refuses without a code, and leaves the password and the sessions alone', async () => {
    const { auth, owner, db } = await world(true);
    await db.orm.public.RefreshToken.create({
      userId: 'u1',
      tokenHash: 'live',
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await expect(
      auth.changePassword('u1', PASSWORD, 'a-brand-new-passphrase'),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      auth.changePassword('u1', PASSWORD, 'a-brand-new-passphrase', undefined, {
        code: refusedCode(),
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect((await owner()).passwordHash).toBe(passwordHash);
    expect(await db.orm.public.RefreshToken.where({ revokedAt: null }).all()).toHaveLength(1);
  });

  it('changes it with the live code, and asks an account without one for nothing', async () => {
    const withFactor = await world(true);
    await withFactor.auth.changePassword('u1', PASSWORD, 'a-brand-new-passphrase', undefined, {
      code: liveCode(),
    });
    expect((await withFactor.owner()).passwordHash).not.toBe(passwordHash);

    const without = await world(false);
    await without.auth.changePassword('u1', PASSWORD, 'a-brand-new-passphrase');
    expect((await without.owner()).passwordHash).not.toBe(passwordHash);
  });
});

describe('a reset link', () => {
  async function stamped() {
    const w = await world(false);
    const token = 'a'.repeat(64);
    await w.db.orm.public.User.where({ id: 'u1' }).updateAndCount({
      resetTokenHash: hashToken(token),
      resetTokenExpiresAt: new Date(Date.now() + 3_600_000),
    });
    return { ...w, token };
  }

  it('is spent once when two requests carry it together', async () => {
    const { auth, token, owner } = await stamped();
    const answers = await Promise.allSettled([
      auth.resetPassword(token, 'the-first-new-passphrase'),
      auth.resetPassword(token, 'the-second-new-passphrase'),
    ]);
    expect(answers.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    const refused = answers.find((a) => a.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason).toBeInstanceOf(GoneException);
    expect((await owner()).resetTokenHash).toBeNull();
  });

  it('is not minted for the old address when an email change is confirmed during the request', async () => {
    const { auth, db, owner } = await world(false);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    // The change lands between the lookup and the stamp that is bound to the address it read.
    type Filtered = { updateAndCount: (data: Record<string, unknown>) => Promise<number> };
    const users = db.orm.public.User as unknown as { where: (filter: object) => Filtered };
    const where = users.where.bind(users);
    let fired = false;
    users.where = (filter) => {
      const query = where(filter);
      if (!('email' in filter)) return query;
      const stamp = query.updateAndCount.bind(query);
      query.updateAndCount = async (data) => {
        fired = true;
        await where({ id: 'u1' }).updateAndCount({
          email: 'new@example.test',
          resetTokenHash: null,
          resetTokenExpiresAt: null,
        });
        return stamp(data);
      };
      return query;
    };
    await auth.requestPasswordReset('owner');
    expect(fired).toBe(true);
    const logged = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    expect(logged.filter((m) => m.includes('/reinitialiser?'))).toEqual([]);
    expect(await owner()).toMatchObject({ email: 'new@example.test', resetTokenHash: null });
  });
});
