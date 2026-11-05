import { describe, it, expect } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  AuthService,
  generateRecoveryCodes,
  hashRecoveryCode,
  recoveryCodeMatches,
} from './auth.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';
import type { MailService } from '../mail/mail.service';
import type { AppConfig } from '../config/configuration';

interface Row {
  id: string;
  recoveryCodes: string[];
  totpEnabled: boolean;
  totpSecret: string | null;
  totpLastStep: number | null;
}

const row = (over: Partial<Row> = {}): Row => ({
  id: 'u1',
  recoveryCodes: [],
  totpEnabled: true,
  totpSecret: null,
  totpLastStep: null,
  ...over,
});

// Minimal in-memory Prisma double: only the User row methods the recovery-code
// paths touch. update() mutates the shared row so successive calls observe it.
// The authenticator never verifies here (no readable secret), so a recovery code is
// the proof these tests show.
function makeService(user: Row): AuthService {
  const prisma = {
    user: {
      findUnique: async () => user,
      findMany: async () => [user],
      update: async ({ data }: { data: { recoveryCodes?: string[] } }) => {
        if (data.recoveryCodes) user.recoveryCodes = data.recoveryCodes;
        return user;
      },
    },
    // The spend's array_remove, guarded by the code still being there.
    $executeRaw: async (_sql: TemplateStringsArray, stored: string) => {
      if (!user.recoveryCodes.includes(stored)) return 0;
      user.recoveryCodes = user.recoveryCodes.filter((c) => c !== stored);
      return 1;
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

/**
 * A set in place, and one of its codes to prove the holder has it. Two codes rather
 * than ten: argon2id is deliberately expensive, and nothing below counts the set it
 * starts from.
 */
// The service hashes a fresh set at production cost (no seam for a cheaper one), so the
// three tests that regenerate or spend a code carry 15 s: a loaded box spent 5 on one.
async function accountWithCodes(): Promise<{ service: AuthService; user: Row; codes: string[] }> {
  const user = row();
  const service = makeService(user);
  const codes = generateRecoveryCodes(2);
  user.recoveryCodes = await Promise.all(codes.map((c) => hashRecoveryCode(c)));
  return { service, user, codes };
}

describe('recovery codes', () => {
  it('generates 10 unique readable codes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
  });

  it('matches a code whatever its dashes and case, and nothing else', async () => {
    const stored = await hashRecoveryCode('abcd-2345');
    expect(await recoveryCodeMatches(stored, 'ABCD2345')).toBe(true);
    expect(await recoveryCodeMatches(stored, 'abcd-2346')).toBe(false);
    // Stored value is a hash, never the raw code.
    expect(stored).not.toContain('abcd');
  });

  /**
   * The code space is 31^8, about 2^39.6, which one ordinary GPU sweeps in a minute or
   * so. Under the bare SHA-256 these used to be stored as, that single sweep inverted
   * every stored code of every account of every instance at once, nothing binding the
   * digest to the row it sat in. Two stored forms of one code have to differ for the
   * work to have to be paid again each time, and argon2id is what also makes paying it
   * once hopeless.
   */
  it('stores the same code differently every time, under argon2id', async () => {
    const [a, b] = await Promise.all([
      hashRecoveryCode('abcd-2345'),
      hashRecoveryCode('abcd-2345'),
    ]);
    expect(a).not.toBe(b);
    expect(a.startsWith('$argon2id$')).toBe(true);
    expect(await recoveryCodeMatches(a, 'abcd-2345')).toBe(true);
    expect(await recoveryCodeMatches(b, 'abcd-2345')).toBe(true);
  });

  /** A set minted before the move keeps working: a deploy locks nobody out. */
  it('still honours a set stored as a bare SHA-256', async () => {
    const legacy = createHash('sha256').update('abcd2345').digest('hex');
    expect(await recoveryCodeMatches(legacy, 'ABCD-2345')).toBe(true);
    expect(await recoveryCodeMatches(legacy, 'abcd-2346')).toBe(false);

    const user = row({ recoveryCodes: [legacy] });
    const svc = makeService(user);
    expect(await svc.consumeRecoveryCode('u1', 'abcd-2345')).toBe(true);
    expect(user.recoveryCodes).toEqual([]);
  });

  /**
   * A bare digest in a database copy gives the code back in one unsalted sweep. Wrapped in
   * argon2id where it lies, it needs no cleartext and keeps working.
   */
  it('wraps a bare SHA-256 set in argon2id at boot, and the codes still work', async () => {
    const digest = (c: string) => createHash('sha256').update(c).digest('hex');
    const user = row({ recoveryCodes: [digest('abcd2345'), digest('wxyz6789')] });
    const svc = makeService(user);

    await svc.onApplicationBootstrap();
    expect(user.recoveryCodes).toHaveLength(2);
    for (const stored of user.recoveryCodes) {
      expect(stored).not.toMatch(/^[0-9a-f]{64}$/);
      expect(stored).toContain('$argon2id$');
    }
    const wrapped = [...user.recoveryCodes];
    // Idempotent: a second boot leaves the wrapped forms alone.
    await svc.onApplicationBootstrap();
    expect(user.recoveryCodes).toEqual(wrapped);

    expect(await svc.consumeRecoveryCode('u1', 'ABCD-2345')).toBe(true);
    expect(await svc.consumeRecoveryCode('u1', 'abcd-2345')).toBe(false);
    expect(await svc.consumeRecoveryCode('u1', 'abcd-2346')).toBe(false);
    expect(user.recoveryCodes).toHaveLength(1);
  });

  /**
   * A recovery code is a complete second-factor proof: it signs in, and it stands in
   * front of the account deletion and the erasure. So a session alone minting a fresh
   * set would produce the very proof that session is held to, and void the holder's
   * standing codes on the way. `disableTotp` next door has always asked; this asks too.
   */
  it('refuses to regenerate without a proof of the current second factor', async () => {
    const { service, user, codes } = await accountWithCodes();
    const stored = [...user.recoveryCodes];

    await expect(service.regenerateRecoveryCodes('u1', {})).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      service.regenerateRecoveryCodes('u1', { recoveryCode: 'zzzz-9999' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(user.recoveryCodes).toEqual(stored);

    const { recoveryCodes } = await service.regenerateRecoveryCodes('u1', {
      recoveryCode: codes[0],
    });
    expect(recoveryCodes).toHaveLength(10);
    // The proven code is spent, and the whole set it belonged to is gone with it.
    expect(recoveryCodes).not.toContain(codes[0]);
    expect(user.recoveryCodes).toHaveLength(10);
    for (const old of stored) expect(user.recoveryCodes).not.toContain(old);
  }, 15_000);

  it('regenerate stores hashes (not raw) and returns raw once', async () => {
    const { service, user, codes } = await accountWithCodes();
    const { recoveryCodes } = await service.regenerateRecoveryCodes('u1', {
      recoveryCode: codes[0],
    });
    expect(recoveryCodes).toHaveLength(10);
    expect(user.recoveryCodes).toHaveLength(10);
    for (const raw of recoveryCodes) expect(user.recoveryCodes).not.toContain(raw);
    // One of the stored forms is the code handed to the reader, and only one is.
    const matches = await Promise.all(
      user.recoveryCodes.map((h) => recoveryCodeMatches(h, recoveryCodes[0]!)),
    );
    expect(matches.filter(Boolean)).toHaveLength(1);
  }, 15_000);

  it('consumes a valid code once and rejects reuse or garbage', async () => {
    const { service, user, codes } = await accountWithCodes();
    const code = codes[0]!;

    expect(await service.consumeRecoveryCode('u1', code)).toBe(true);
    expect(user.recoveryCodes).toHaveLength(1);
    // The one left is the other code, untouched.
    expect(await recoveryCodeMatches(user.recoveryCodes[0]!, codes[1]!)).toBe(true);

    // Reuse of the same code now fails.
    expect(await service.consumeRecoveryCode('u1', code)).toBe(false);
    expect(user.recoveryCodes).toHaveLength(1);

    // Unknown code fails without touching the set.
    expect(await service.consumeRecoveryCode('u1', 'zzzz-9999')).toBe(false);
    expect(user.recoveryCodes).toHaveLength(1);
  }, 15_000);
});
