// @vitest-environment node
// Nothing renders and nothing connects: an in-memory table stands in for the database so
// that "the rows are still there" is a fact this file can assert rather than describe.
import { describe, it, expect, beforeAll } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { generateSync } from 'otplib';
import { AuthService, hashRecoveryCode } from './auth.service';
import { generateTotpSecret, verifyTotpCode } from './totp';
import { WipeService } from '../data-io/wipe.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';

/**
 * The second factor in front of the two acts that cannot be taken back: erasing the
 * financial data, and deleting the account.
 *
 * The four cases below are the whole contract, and the third is the one this file exists
 * for. A guard that refuses a wrong code and destroys the data anyway would pass a test
 * that only checked the exception, so each refusal is asserted twice: the message the
 * reader is given, and the rows that are still standing afterwards. The counting double
 * makes the second assertion possible at all.
 *
 * The fourth case earns its place for a symmetric reason: a recovery code that is
 * accepted but not spent is a code that works forever, which is the one thing a one-time
 * code must not be. So it is checked on the way in and on the way out, and then refused
 * on a second attempt.
 */

const PASSWORD = 'correct horse battery';
const OTHER_PASSWORD = 'wrong horse battery';
const RECOVERY = 'abcd-2345';

let passwordHash: string;
let secret: string;
beforeAll(async () => {
  passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  secret = generateTotpSecret();
});

/** The code the reader's authenticator is showing this instant. */
const liveCode = () => generateSync({ secret });

/**
 * A six-digit code the verifier refuses, found by asking it rather than by picking one
 * that looks wrong. The drift tolerance accepts three windows, so "not the live code" is
 * not the same as "refused", and a hard-coded stale code would be flaky about once in a
 * million runs. This is exact instead.
 */
function staleCode(): string {
  for (let n = 0; n < 1000; n++) {
    const candidate = String(n).padStart(6, '0');
    if (!verifyTotpCode(secret, candidate)) return candidate;
  }
  throw new Error('no refused code among the first thousand, which cannot happen');
}

interface Row {
  id: string;
  passwordHash: string;
  isDemo: boolean;
  totpEnabled: boolean;
  totpSecret: string | null;
  recoveryCodes: string[];
  investorProfile: unknown;
}

/**
 * A user table with the financial rows hanging off it, and a ledger of every destructive
 * call that reached it.
 *
 * The counts are deliberately fixed and non-zero: a wipe that ran against an empty
 * database is indistinguishable from one that never ran, which is exactly the confusion
 * the third case has to be immune to.
 */
function makeWorld(user: Partial<Row> = {}) {
  const row: Row = {
    id: 'u1',
    passwordHash,
    isDemo: false,
    totpEnabled: false,
    totpSecret: null,
    recoveryCodes: [],
    investorProfile: { salary: 42000 },
    ...user,
  };
  /** What the erasure would take. One entry per table it deletes from. */
  const tables: Record<string, number> = {
    account: 3,
    asset: 2,
    holding: 4,
    manualBalance: 5,
    transaction: 120,
    deletedTransaction: 7,
    trade: 6,
    category: 9,
    categoryRule: 11,
    netWorthSnapshot: 365,
    priceHistory: 4000,
    credential: 1,
    goal: 3,
  };
  let userDeleted = false;

  const table = (name: string) => ({
    count: () => Promise.resolve(tables[name]),
    // Read for the bank sessions an erasure closes; none of these accounts has one.
    findMany: () => Promise.resolve([]),
    deleteMany: () => {
      tables[name] = 0;
      return Promise.resolve({ count: 0 });
    },
  });

  const prisma = {
    user: {
      findUnique: () => Promise.resolve(row),
      update: ({ data }: { data: Partial<Row> }) => {
        if (data.recoveryCodes) row.recoveryCodes = data.recoveryCodes;
        if ('investorProfile' in data) row.investorProfile = null;
        return Promise.resolve(row);
      },
      updateMany: ({ data }: { data: Partial<Row> }) => {
        Object.assign(row, data);
        return Promise.resolve({ count: 1 });
      },
      count: () => Promise.resolve(0),
      delete: () => {
        userDeleted = true;
        return Promise.resolve(row);
      },
    },
    account: table('account'),
    asset: table('asset'),
    holding: table('holding'),
    manualBalance: table('manualBalance'),
    transaction: table('transaction'),
    deletedTransaction: table('deletedTransaction'),
    trade: table('trade'),
    category: table('category'),
    categoryRule: table('categoryRule'),
    netWorthSnapshot: table('netWorthSnapshot'),
    priceHistory: table('priceHistory'),
    credential: table('credential'),
    goal: table('goal'),
    // The erasure hands its deletions to one transaction; the promises are already
    // running by the time they arrive, which is the same thing Prisma's array form does.
    $transaction: (ops: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) =>
      Array.isArray(ops) ? Promise.all(ops) : ops(prisma),
    // The recovery code's spend: removed only while it is still there.
    $executeRaw: (_sql: TemplateStringsArray, stored: string) => {
      if (!row.recoveryCodes.includes(stored)) return Promise.resolve(0);
      row.recoveryCodes = row.recoveryCodes.filter((c) => c !== stored);
      return Promise.resolve(1);
    },
  } as unknown as PrismaService;

  // A crypto double that hands back the secret the codes were generated from, so the
  // TOTP verification under test is the real one and only the storage is faked.
  const secrets = {
    encrypt: () => ({ ciphertext: 'c', iv: 'i', authTag: 't' }),
    decrypt: () => secret,
  } as unknown as SecretCryptoService;

  const auth = new AuthService(prisma, {} as never, {} as never, secrets, {} as never);
  return {
    row,
    auth,
    wipe: new WipeService(prisma, auth, secrets),
    /** Every financial table, as it stands right now. */
    counts: () => ({ ...tables }),
    /** What the tables held before anything ran. */
    intact: {
      account: 3,
      asset: 2,
      holding: 4,
      manualBalance: 5,
      transaction: 120,
      deletedTransaction: 7,
      trade: 6,
      category: 9,
      categoryRule: 11,
      netWorthSnapshot: 365,
      priceHistory: 4000,
      credential: 1,
      goal: 3,
    },
    userDeleted: () => userDeleted,
  };
}

/** An account with 2FA on, one authenticator secret and one recovery code left. */
const withTwoFactor = async () => ({
  totpEnabled: true,
  totpSecret: JSON.stringify({ ciphertext: 'c', iv: 'i', authTag: 't' }),
  recoveryCodes: [await hashRecoveryCode(RECOVERY)],
});

describe('DELETE /data/financial, second factor', () => {
  it('asks for nothing beyond the password when the reader has no 2FA', async () => {
    const w = makeWorld();
    const report = await w.wipe.wipeFinancialData('u1', PASSWORD);
    expect(report.deleted.transactions).toBe(120);
    // The tables the service names itself. The rest go by database cascade, which this
    // double does not replay: what matters here is that the erasure ran at all.
    expect(w.counts().account).toBe(0);
    expect(w.counts().credential).toBe(0);
    expect(w.counts().netWorthSnapshot).toBe(0);
    expect(w.row.investorProfile).toBeNull();
  });

  it('accepts a live authenticator code when the reader has 2FA', async () => {
    const w = makeWorld(await withTwoFactor());
    const report = await w.wipe.wipeFinancialData('u1', PASSWORD, { code: liveCode() });
    expect(report.deleted.accounts).toBe(3);
    expect(w.counts().account).toBe(0);
  });

  it('refuses a wrong code, says which one was wrong, and destroys nothing', async () => {
    const w = makeWorld(await withTwoFactor());
    await expect(
      w.wipe.wipeFinancialData('u1', PASSWORD, { code: staleCode() }),
    ).rejects.toMatchObject({ message: 'Code invalide' });
    // The assertion this file is for: every table still holds what it held, and the
    // questionnaire with the salary in it is still there too.
    expect(w.counts()).toEqual(w.intact);
    expect(w.row.investorProfile).toEqual({ salary: 42000 });
    // And the code was refused rather than a recovery code being quietly spent for it.
    expect(w.row.recoveryCodes).toHaveLength(1);
  });

  it('refuses with no code at all, and destroys nothing', async () => {
    const w = makeWorld(await withTwoFactor());
    await expect(w.wipe.wipeFinancialData('u1', PASSWORD)).rejects.toMatchObject({
      message: 'Code requis',
    });
    expect(w.counts()).toEqual(w.intact);
  });

  it('accepts a recovery code, and spends it', async () => {
    const w = makeWorld(await withTwoFactor());
    expect(w.row.recoveryCodes).toHaveLength(1);
    await w.wipe.wipeFinancialData('u1', PASSWORD, { recoveryCode: RECOVERY });
    expect(w.counts().account).toBe(0);
    // One-time means one time: the hash is gone from the stored set.
    expect(w.row.recoveryCodes).toHaveLength(0);
  });

  it('refuses a recovery code that has already been spent, with its own message', async () => {
    const w = makeWorld(await withTwoFactor());
    await w.wipe.wipeFinancialData('u1', PASSWORD, { recoveryCode: RECOVERY });
    await expect(
      w.wipe.wipeFinancialData('u1', PASSWORD, { recoveryCode: RECOVERY }),
    ).rejects.toMatchObject({ message: 'Code de récupération inconnu ou déjà utilisé' });
  });

  it('refuses a wrong password before looking at the code, so no recovery code is spent', async () => {
    const w = makeWorld(await withTwoFactor());
    await expect(
      w.wipe.wipeFinancialData('u1', OTHER_PASSWORD, { recoveryCode: RECOVERY }),
    ).rejects.toMatchObject({ message: 'Mot de passe incorrect' });
    expect(w.row.recoveryCodes).toHaveLength(1);
    expect(w.counts()).toEqual(w.intact);
  });
});

describe('DELETE /auth/me, second factor', () => {
  it('asks for nothing beyond the password when the reader has no 2FA', async () => {
    const w = makeWorld();
    await w.auth.deleteAccount('u1', PASSWORD);
    expect(w.userDeleted()).toBe(true);
  });

  it('accepts a live authenticator code when the reader has 2FA', async () => {
    const w = makeWorld(await withTwoFactor());
    await w.auth.deleteAccount('u1', PASSWORD, { code: liveCode() });
    expect(w.userDeleted()).toBe(true);
  });

  it('refuses a wrong code and leaves the account standing', async () => {
    const w = makeWorld(await withTwoFactor());
    await expect(w.auth.deleteAccount('u1', PASSWORD, { code: staleCode() })).rejects.toThrow(
      UnauthorizedException,
    );
    expect(w.userDeleted()).toBe(false);
  });

  it('refuses with no code at all and leaves the account standing', async () => {
    const w = makeWorld(await withTwoFactor());
    await expect(w.auth.deleteAccount('u1', PASSWORD)).rejects.toMatchObject({
      message: 'Code requis',
    });
    expect(w.userDeleted()).toBe(false);
  });

  it('accepts a recovery code, and spends it', async () => {
    const w = makeWorld(await withTwoFactor());
    await w.auth.deleteAccount('u1', PASSWORD, { recoveryCode: RECOVERY });
    expect(w.userDeleted()).toBe(true);
    expect(w.row.recoveryCodes).toHaveLength(0);
  });
});
