// @vitest-environment node
// Nothing renders: the rows sit in the in-process database, so that "the rows are still
// there" is a fact this file can assert rather than describe.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { generateSync } from 'otplib';
import { AuthService, hashRecoveryCode } from './auth.service';
import { generateTotpSecret, verifyTotpCode } from './totp';
import { WipeService } from '../data-io/wipe.service';
import { emptyDatabase } from '../common/test-db';
import { textList } from '../prisma/columns';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';

/**
 * The second factor in front of the two acts that cannot be taken back: erasing the
 * financial data, and deleting the account.
 *
 * The four cases below are the whole contract, and the third is the one this file exists
 * for. A guard that refuses a wrong code and destroys the data anyway would pass a test
 * that only checked the exception, so each refusal is asserted twice: the message the
 * reader is given, and the rows that are still standing afterwards, counted in the
 * database itself.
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
  passwordHash = await cheapHash(PASSWORD);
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

/** The table behind each count, by the name the erasure's report gives it. */
const TABLES = {
  account: 'Account',
  asset: 'Asset',
  holding: 'Holding',
  manualBalance: 'ManualBalance',
  transaction: 'Transaction',
  deletedTransaction: 'DeletedTransaction',
  trade: 'Trade',
  category: 'Category',
  categoryRule: 'CategoryRule',
  netWorthSnapshot: 'NetWorthSnapshot',
  priceHistory: 'PriceHistory',
  credential: 'Credential',
  goal: 'Goal',
} as const;

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/**
 * A user with the financial rows hanging off it.
 *
 * The counts are deliberately fixed and non-zero: a wipe that ran against an empty
 * database is indistinguishable from one that never ran, which is exactly the confusion
 * the third case has to be immune to.
 */
async function makeWorld(user: Partial<Row> = {}) {
  const { db, seed, sql } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'u1@example.test',
      username: 'u1',
      passwordHash,
      isDemo: false,
      totpEnabled: false,
      totpSecret: null,
      recoveryCodes: [],
      investorProfile: { salary: 42000 },
      ...user,
    },
  ]);
  await seed(
    'Account',
    upTo(3).map((i) => ({ id: `acc-${i}`, userId: 'u1', name: `Account ${i}`, type: 'checking' })),
  );
  await seed(
    'Asset',
    upTo(2).map((i) => ({ id: `asset-${i}`, userId: 'u1', kind: 'etf', name: `Fund ${i}` })),
  );
  await seed('Holding', [
    { accountId: 'acc-1', assetId: 'asset-1', quantity: '1' },
    { accountId: 'acc-1', assetId: 'asset-2', quantity: '1' },
    { accountId: 'acc-2', assetId: 'asset-1', quantity: '1' },
    { accountId: 'acc-2', assetId: 'asset-2', quantity: '1' },
  ]);
  await seed(
    'ManualBalance',
    upTo(5).map((d) => ({
      accountId: 'acc-3',
      date: new Date(Date.UTC(2024, 0, d)),
      balance: '100',
    })),
  );
  await sql(
    `INSERT INTO "Transaction" (id, "accountId", date, amount, label, "searchText", "dedupHash")
     SELECT 'tx-' || g, 'acc-1', timestamp '2024-01-01' + g * interval '1 day', -10,
            'Line ' || g, 'line ' || g, 'line-' || g
     FROM generate_series(1, 120) g`,
  );
  await seed(
    'DeletedTransaction',
    upTo(7).map((i) => ({ accountId: 'acc-1', dedupHash: `gone-${i}` })),
  );
  await seed(
    'Trade',
    upTo(6).map((d) => ({
      userId: 'u1',
      accountId: 'acc-2',
      date: new Date(Date.UTC(2024, 0, d)),
      side: 'buy',
      quantity: '1',
      unitPrice: '10',
      amount: '10',
    })),
  );
  await seed(
    'Category',
    upTo(9).map((i) => ({ id: `cat-${i}`, userId: 'u1', name: `Category ${i}` })),
  );
  await seed(
    'CategoryRule',
    upTo(11).map((i) => ({ userId: 'u1', pattern: `rule ${i}`, categoryId: 'cat-1' })),
  );
  await sql(
    `INSERT INTO "NetWorthSnapshot" (id, "userId", date, gross, liabilities, net)
     SELECT 'nw-' || g, 'u1', timestamp '2024-01-01' + g * interval '1 day', 100, 0, 100
     FROM generate_series(1, 365) g`,
  );
  await sql(
    `INSERT INTO "PriceHistory" (id, "assetId", date, price)
     SELECT 'px-' || g, 'asset-' || (1 + g % 2), timestamp '2010-01-01' + g * interval '1 day', 10
     FROM generate_series(1, 4000) g`,
  );
  await seed('Credential', [
    { userId: 'u1', provider: 'moralis', ciphertext: 'c', iv: 'i', authTag: 't' },
  ]);
  await seed(
    'Goal',
    upTo(3).map((i) => ({ userId: 'u1', name: `Goal ${i}`, targetAmount: '1000' })),
  );

  // A crypto double that hands back the secret the codes were generated from, so the
  // TOTP verification under test is the real one and only the storage is faked.
  const secrets = {
    encrypt: () => ({ ciphertext: 'c', iv: 'i', authTag: 't' }),
    decrypt: () => secret,
  } as unknown as SecretCryptoService;

  const auth = new AuthService(db, {} as never, {} as never, secrets, {} as never);
  const reader = () => db.orm.public.User.where({ id: 'u1' }).first();
  return {
    auth,
    wipe: new WipeService(db, auth, secrets),
    /** The reader's row as it stands right now. */
    row: async () => {
      const row = await reader();
      if (!row) throw new Error('the reader is gone');
      return { ...row, recoveryCodes: textList(row.recoveryCodes) };
    },
    /** Every financial table, as it stands right now. */
    counts: async () =>
      Object.fromEntries(
        await Promise.all(
          Object.entries(TABLES).map(async ([key, table]) => {
            const [counted] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM "${table}"`);
            return [key, counted!.n] as const;
          }),
        ),
      ),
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
    userDeleted: async () => (await reader()) === null,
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
    const w = await makeWorld();
    const report = await w.wipe.wipeFinancialData('u1', PASSWORD);
    expect(report.deleted.transactions).toBe(120);
    // The tables the service names itself, and the rest that go by database cascade.
    const counts = await w.counts();
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
    expect((await w.row()).investorProfile).toBeNull();
  });

  it('accepts a live authenticator code when the reader has 2FA', async () => {
    const w = await makeWorld(await withTwoFactor());
    const report = await w.wipe.wipeFinancialData('u1', PASSWORD, { code: liveCode() });
    expect(report.deleted.accounts).toBe(3);
    expect((await w.counts()).account).toBe(0);
  });

  it('refuses a wrong code, says which one was wrong, and destroys nothing', async () => {
    const w = await makeWorld(await withTwoFactor());
    await expect(
      w.wipe.wipeFinancialData('u1', PASSWORD, { code: staleCode() }),
    ).rejects.toMatchObject({ message: 'Code invalide' });
    // The assertion this file is for: every table still holds what it held, and the
    // questionnaire with the salary in it is still there too.
    expect(await w.counts()).toEqual(w.intact);
    expect((await w.row()).investorProfile).toEqual({ salary: 42000 });
    // And the code was refused rather than a recovery code being quietly spent for it.
    expect((await w.row()).recoveryCodes).toHaveLength(1);
  });

  it('refuses with no code at all, and destroys nothing', async () => {
    const w = await makeWorld(await withTwoFactor());
    await expect(w.wipe.wipeFinancialData('u1', PASSWORD)).rejects.toMatchObject({
      message: 'Code requis',
    });
    expect(await w.counts()).toEqual(w.intact);
  });

  it('accepts a recovery code, and spends it', async () => {
    const w = await makeWorld(await withTwoFactor());
    expect((await w.row()).recoveryCodes).toHaveLength(1);
    await w.wipe.wipeFinancialData('u1', PASSWORD, { recoveryCode: RECOVERY });
    expect((await w.counts()).account).toBe(0);
    // One-time means one time: the hash is gone from the stored set.
    expect((await w.row()).recoveryCodes).toHaveLength(0);
  });

  it('refuses a recovery code that has already been spent, with its own message', async () => {
    const w = await makeWorld(await withTwoFactor());
    await w.wipe.wipeFinancialData('u1', PASSWORD, { recoveryCode: RECOVERY });
    await expect(
      w.wipe.wipeFinancialData('u1', PASSWORD, { recoveryCode: RECOVERY }),
    ).rejects.toMatchObject({ message: 'Code de récupération inconnu ou déjà utilisé' });
  });

  it('refuses a wrong password before looking at the code, so no recovery code is spent', async () => {
    const w = await makeWorld(await withTwoFactor());
    await expect(
      w.wipe.wipeFinancialData('u1', OTHER_PASSWORD, { recoveryCode: RECOVERY }),
    ).rejects.toMatchObject({ message: 'Mot de passe incorrect' });
    expect((await w.row()).recoveryCodes).toHaveLength(1);
    expect(await w.counts()).toEqual(w.intact);
  });
});

describe('DELETE /auth/me, second factor', () => {
  it('asks for nothing beyond the password when the reader has no 2FA', async () => {
    const w = await makeWorld();
    await w.auth.deleteAccount('u1', PASSWORD);
    expect(await w.userDeleted()).toBe(true);
  });

  it('accepts a live authenticator code when the reader has 2FA', async () => {
    const w = await makeWorld(await withTwoFactor());
    await w.auth.deleteAccount('u1', PASSWORD, { code: liveCode() });
    expect(await w.userDeleted()).toBe(true);
  });

  it('refuses a wrong code and leaves the account standing', async () => {
    const w = await makeWorld(await withTwoFactor());
    await expect(w.auth.deleteAccount('u1', PASSWORD, { code: staleCode() })).rejects.toThrow(
      UnauthorizedException,
    );
    expect(await w.userDeleted()).toBe(false);
  });

  it('refuses with no code at all and leaves the account standing', async () => {
    const w = await makeWorld(await withTwoFactor());
    await expect(w.auth.deleteAccount('u1', PASSWORD)).rejects.toMatchObject({
      message: 'Code requis',
    });
    expect(await w.userDeleted()).toBe(false);
  });

  it('accepts a recovery code, and spends it', async () => {
    const w = await makeWorld(await withTwoFactor());
    // The spend lands before the deletion, so the row it lands on is gone with the account.
    const spent = vi.spyOn(w.auth, 'consumeRecoveryCode');
    await w.auth.deleteAccount('u1', PASSWORD, { recoveryCode: RECOVERY });
    expect(await w.userDeleted()).toBe(true);
    await expect(spent.mock.results[0]!.value).resolves.toBe(true);
    spent.mockRestore();
  });
});
