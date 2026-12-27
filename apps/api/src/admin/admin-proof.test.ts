// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { generateSync } from 'otplib';
import { cheapHash } from '../common/cheap-hash';
import { emptyDatabase } from '../common/test-db';
import { AuthService } from '../auth/auth.service';
import { generateTotpSecret } from '../auth/totp';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';

/**
 * Security audit of 26 December 2026, low finding: deleting or promoting another reader
 * asked an administrator's session for nothing, where deleting oneself asks for the
 * password and the second factor.
 */
const PASSWORD = 'correct horse battery';
let passwordHash: string;
let secret: string;
beforeAll(async () => {
  passwordHash = await cheapHash(PASSWORD);
  secret = generateTotpSecret();
});

async function world(totpEnabled: boolean) {
  const { db, seed } = await emptyDatabase();
  const row = { passwordHash, isDemo: false, preferences: {} };
  await seed('User', [
    {
      ...row,
      id: 'root',
      email: 'root@example.test',
      username: 'root',
      role: 'admin',
      totpEnabled,
      totpSecret: totpEnabled ? '{}' : null,
      totpLastStep: null,
      recoveryCodes: [],
    },
    { ...row, id: 'ada', email: 'ada@example.test', username: 'ada', role: 'user' },
  ]);
  const secrets = { decrypt: () => secret } as unknown as SecretCryptoService;
  const auth = new AuthService(db, {} as never, {} as never, secrets, {} as never);
  const admin = new AdminService(db, {} as never, {} as never, {} as never, secrets);
  const ctrl = new AdminController(admin, auth);
  const actor = { id: 'root' } as never;
  const ada = () => db.orm.public.User.where({ id: 'ada' }).first();
  return { ctrl, actor, ada };
}

describe('an administrator deleting or promoting another reader', () => {
  it('is refused a session alone, and nothing changes', async () => {
    const { ctrl, actor, ada } = await world(false);
    await expect(ctrl.deleteUser(actor, 'ada', { password: 'wrong' })).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      ctrl.setRole(actor, 'ada', { password: 'wrong', role: 'admin' }),
    ).rejects.toMatchObject({ status: 401 });
    expect(await ada()).toMatchObject({ role: 'user' });
  });

  it('goes through with the password on an account without a second factor', async () => {
    const { ctrl, actor, ada } = await world(false);
    await ctrl.setRole(actor, 'ada', { password: PASSWORD, role: 'admin' });
    expect(await ada()).toMatchObject({ role: 'admin' });
    await ctrl.deleteUser(actor, 'ada', { password: PASSWORD });
    expect(await ada()).toBeNull();
  });

  it('also asks for the code when the administrator has a second factor', async () => {
    const { ctrl, actor, ada } = await world(true);
    await expect(ctrl.deleteUser(actor, 'ada', { password: PASSWORD })).rejects.toMatchObject({
      status: 401,
    });
    expect(await ada()).not.toBeNull();
    await ctrl.deleteUser(actor, 'ada', { password: PASSWORD, code: generateSync({ secret }) });
    expect(await ada()).toBeNull();
  });
});
