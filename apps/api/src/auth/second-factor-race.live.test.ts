import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createGuardrails, generateSync } from 'otplib';
import { randomBytes } from 'node:crypto';
import { openDatabase, type Db } from '../prisma/db';
import { textList } from '../prisma/columns';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { AuthService, generateRecoveryCodes, hashRecoveryCode } from './auth.service';
import { generateTotpSecret } from './totp';
import { cheapHash } from '../common/cheap-hash';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * A one-time code spent by two requests at once. Each read the row, each found the code
 * unspent, each wrote: both were accepted, and two different codes spent together put one
 * of them back. Only a real PostgreSQL can say whether the check and the spend are one step.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes: `PG_PORT=<free> pnpm live`.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const guardrails = createGuardrails({ MIN_SECRET_BYTES: 10 });

let db: Db;
let auth: AuthService;
let secrets: SecretCryptoService;
const users: string[] = [];

beforeAll(() => {
  if (!LIVE_DB_URL) return;
  db = openDatabase(LIVE_DB_URL);
  const key = randomBytes(32).toString('base64');
  const config = { getOrThrow: () => key } as unknown as ConfigService<AppConfig, true>;
  secrets = new SecretCryptoService(config);
  auth = new AuthService(db, {} as never, config, secrets, {} as never);
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  await db.orm.public.User.where((u) => u.id.in(users)).deleteAll();
  await db.close();
});

async function armed(codes: string[] = [], secret: string | null = null) {
  const n = users.length;
  const id = `race2fa-${process.pid}-${n}`;
  const user = await db.orm.public.User.create({
    id,
    email: `race2fa-${process.pid}-${n}@example.test`,
    username: `race2fa${process.pid}n${n}`,
    passwordHash: 'x',
    totpEnabled: true,
    totpSecret: secret ? JSON.stringify(secrets.encrypt(secret, secretContext.totp(id))) : null,
    recoveryCodes: await Promise.all(codes.map((c) => hashRecoveryCode(c))),
  });
  users.push(user.id);
  return user;
}

const left = async (id: string) =>
  textList((await db.orm.public.User.where({ id }).firstOrThrow()).recoveryCodes).length;

describe.skipIf(!LIVE_DB_URL)('one-time second-factor proofs under concurrent requests', () => {
  it('accepts one recovery code once, however many requests carry it', async () => {
    const codes = generateRecoveryCodes(3);
    const user = await armed(codes);
    const outcomes = await Promise.all([
      auth.consumeRecoveryCode(user.id, codes[0]!),
      auth.consumeRecoveryCode(user.id, codes[0]!),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(await left(user.id)).toBe(2);
  });

  it('spends both of two codes used together, and puts neither back', async () => {
    const codes = generateRecoveryCodes(3);
    const user = await armed(codes);
    const outcomes = await Promise.all([
      auth.consumeRecoveryCode(user.id, codes[0]!),
      auth.consumeRecoveryCode(user.id, codes[1]!),
    ]);
    expect(outcomes).toEqual([true, true]);
    expect(await left(user.id)).toBe(1);
    expect(await auth.consumeRecoveryCode(user.id, codes[0]!)).toBe(false);
    expect(await auth.consumeRecoveryCode(user.id, codes[1]!)).toBe(false);
  });

  it('accepts one authenticator code once, even when both requests read the row first', async () => {
    const secret = generateTotpSecret();
    const user = await armed([], secret);
    const code = generateSync({ secret, guardrails });
    // Read twice, as two sign-ins each do before checking the code.
    const [a, b] = await Promise.all([
      db.orm.public.User.where({ id: user.id }).firstOrThrow(),
      db.orm.public.User.where({ id: user.id }).firstOrThrow(),
    ]);
    const outcomes = await Promise.allSettled([
      auth.requireSecondFactor(a, { code }),
      auth.requireSecondFactor(b, { code }),
    ]);
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
  });
});

describe.skipIf(!LIVE_DB_URL)('2FA activation under a second setup', () => {
  it('turns 2FA on over the secret the reader scanned, or not at all', async () => {
    const user = await db.orm.public.User.create({
      email: `enable2fa-${process.pid}@example.test`,
      username: `enable2fa${process.pid}`,
      passwordHash: await cheapHash('correct horse battery'),
    });
    users.push(user.id);
    const s1 = (await auth.setupTotp(user.id)).secret;
    const code = generateSync({ secret: s1, guardrails });
    // The reader confirms S1 while another tab asks for a new secret.
    const [enabled, second] = await Promise.allSettled([
      auth.enableTotp(user.id, code, 'correct horse battery'),
      auth.setupTotp(user.id),
    ]);
    const row = await db.orm.public.User.where({ id: user.id }).firstOrThrow();
    const stored = secrets.decrypt(JSON.parse(row.totpSecret!), secretContext.totp(user.id));
    expect(second.status).toBe('fulfilled');
    expect(enabled).toMatchObject({ status: 'rejected', reason: { status: 409 } });
    expect(row.totpEnabled).toBe(false);
    expect(row.recoveryCodes).toEqual([]);
    expect(stored).not.toBe(s1);
  });
});
