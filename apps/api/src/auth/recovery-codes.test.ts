import { describe, it, expect } from 'vitest';
import { AuthService, generateRecoveryCodes, hashRecoveryCode } from './auth.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';
import type { MailService } from '../mail/mail.service';
import type { AppConfig } from '../config/configuration';

// Minimal in-memory Prisma double: only the User row methods the recovery-code
// paths touch. update() mutates the shared row so successive calls observe it.
function makeService(user: { recoveryCodes: string[]; totpEnabled: boolean }): AuthService {
  const prisma = {
    user: {
      findUnique: async () => user,
      update: async ({ data }: { data: { recoveryCodes?: string[] } }) => {
        if (data.recoveryCodes) user.recoveryCodes = data.recoveryCodes;
        return user;
      },
    },
  } as unknown as PrismaService;
  return new AuthService(
    prisma,
    {} as unknown as JwtService,
    {} as unknown as ConfigService<AppConfig, true>,
    {} as unknown as SecretCryptoService,
    {} as unknown as MailService,
  );
}

describe('recovery codes', () => {
  it('generates 10 unique readable codes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
  });

  it('hashes deterministically and ignores dashes and case', () => {
    expect(hashRecoveryCode('abcd-2345')).toBe(hashRecoveryCode('ABCD2345'));
    expect(hashRecoveryCode('abcd-2345')).not.toBe(hashRecoveryCode('abcd-2346'));
    // Stored value is a hash, never the raw code.
    expect(hashRecoveryCode('abcd-2345')).not.toContain('abcd');
  });

  it('regenerate stores hashes (not raw) and returns raw once', async () => {
    const user = { recoveryCodes: [], totpEnabled: true };
    const svc = makeService(user);
    const { recoveryCodes } = await svc.regenerateRecoveryCodes('u1');
    expect(recoveryCodes).toHaveLength(10);
    expect(user.recoveryCodes).toHaveLength(10);
    for (const raw of recoveryCodes) {
      expect(user.recoveryCodes).toContain(hashRecoveryCode(raw));
      expect(user.recoveryCodes).not.toContain(raw);
    }
  });

  it('consumes a valid code once and rejects reuse or garbage', async () => {
    const user = { recoveryCodes: [], totpEnabled: true };
    const svc = makeService(user);
    const { recoveryCodes } = await svc.regenerateRecoveryCodes('u1');
    const code = recoveryCodes[0];

    expect(await svc.consumeRecoveryCode('u1', code)).toBe(true);
    expect(user.recoveryCodes).toHaveLength(9);
    expect(user.recoveryCodes).not.toContain(hashRecoveryCode(code));

    // Reuse of the same code now fails.
    expect(await svc.consumeRecoveryCode('u1', code)).toBe(false);
    expect(user.recoveryCodes).toHaveLength(9);

    // Unknown code fails without touching the set.
    expect(await svc.consumeRecoveryCode('u1', 'zzzz-9999')).toBe(false);
    expect(user.recoveryCodes).toHaveLength(9);
  });
});
