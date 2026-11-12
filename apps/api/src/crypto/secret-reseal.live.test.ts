import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { createCipheriv, randomBytes } from 'node:crypto';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { SMTP_KEY } from '../mail/mail.service';
import { SecretCryptoService, secretContext, type EncryptedSecret } from './secret-crypto.service';
import { SecretResealService } from './secret-reseal.service';

/**
 * Rows sealed the way this build sealed them before key ids and contexts, resealed by the
 * start that follows. Ignored until `LIVE_DB_URL` is set, since it writes: `PG_PORT=<free> pnpm live`.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const key = randomBytes(32);
const A = `reseal-${process.pid}-a`;
const B = `reseal-${process.pid}-b`;

/** The format before this one: no key id, no context. */
function oldSeal(plaintext: string, under = key): EncryptedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', under, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

let prisma: PrismaClient;
let secrets: SecretCryptoService;
let smtpBefore: string | null = null;

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  const config = { getOrThrow: () => key.toString('base64') } as unknown as ConfigService<
    AppConfig,
    true
  >;
  secrets = new SecretCryptoService(config);
  smtpBefore = (await prisma.appSetting.findUnique({ where: { key: SMTP_KEY } }))?.value ?? null;

  await prisma.user.createMany({
    data: [A, B].map((id) => ({
      id,
      email: `${id}@example.test`,
      username: id,
      passwordHash: 'x',
      totpEnabled: true,
      totpSecret: id === A ? JSON.stringify(oldSeal('TOTPSECRETOFA')) : null,
    })),
  });
  await prisma.relay.create({
    data: {
      userId: A,
      relativeName: 'Kin',
      relativeEmail: 'kin@example.test',
      inviteTokenHash: 'h',
      code: JSON.stringify(oldSeal('OPEN-CODE')),
    },
  });
  await prisma.credential.createMany({
    data: [
      { userId: A, provider: 'moralis', ...oldSeal('moralis-key') },
      // Restored from an instance on another key: unreadable before, and left alone.
      { userId: A, provider: 'enablebanking', label: 'app', ...oldSeal('pem', randomBytes(32)) },
    ],
  });
  const smtp = {
    host: 'smtp.example.test',
    port: 587,
    secure: false,
    user: 'mailer',
    from: 'mailer@example.test',
    password: oldSeal('smtp-password'),
  };
  await prisma.appSetting.upsert({
    where: { key: SMTP_KEY },
    create: { key: SMTP_KEY, value: JSON.stringify(smtp) },
    update: { value: JSON.stringify(smtp) },
  });
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  await prisma.user.deleteMany({ where: { id: { in: [A, B] } } });
  if (smtpBefore === null) await prisma.appSetting.deleteMany({ where: { key: SMTP_KEY } });
  else await prisma.appSetting.update({ where: { key: SMTP_KEY }, data: { value: smtpBefore } });
  await prisma.$disconnect();
});

describe.skipIf(!LIVE_DB_URL)('resealing the secrets stored in the old format', () => {
  const read = async () => ({
    totp: (await prisma.user.findUniqueOrThrow({ where: { id: A } })).totpSecret!,
    code: (await prisma.relay.findUniqueOrThrow({ where: { userId: A } })).code!,
    creds: await prisma.credential.findMany({ where: { userId: A }, orderBy: { provider: 'asc' } }),
    smtp: (await prisma.appSetting.findUniqueOrThrow({ where: { key: SMTP_KEY } })).value,
  });

  it('reseals every readable one under a key id and its context, and then refuses the old format', async () => {
    // Readable until the start that reseals them, like every row a running instance holds.
    expect(secrets.decrypt(oldSeal('still read'), 'any')).toBe('still read');

    await new SecretResealService(
      prisma as unknown as PrismaService,
      secrets,
    ).onApplicationBootstrap();
    const after = await read();

    const totp = JSON.parse(after.totp) as EncryptedSecret;
    expect(totp.keyId).toBe(secrets.keyId);
    expect(secrets.decrypt(totp, secretContext.totp(A))).toBe('TOTPSECRETOFA');
    // Copied onto another account, it no longer opens.
    expect(() => secrets.decrypt(totp, secretContext.totp(B))).toThrow();

    const code = JSON.parse(after.code) as EncryptedSecret;
    expect(secrets.decrypt(code, secretContext.relayCode(A))).toBe('OPEN-CODE');
    expect(() => secrets.decrypt(code, secretContext.totp(A))).toThrow();

    const [bank, moralis] = after.creds;
    expect(moralis!.keyId).toBe(secrets.keyId);
    expect(secrets.decrypt(moralis!, secretContext.credential(A, 'moralis'))).toBe('moralis-key');
    expect(() => secrets.decrypt(moralis!, secretContext.credential(A, 'enablebanking'))).toThrow();
    expect(bank!.keyId).toBeNull();

    const smtp = JSON.parse(after.smtp) as { host: string; password: EncryptedSecret };
    expect(smtp.host).toBe('smtp.example.test');
    expect(secrets.decrypt(smtp.password, secretContext.smtpPassword)).toBe('smtp-password');

    expect(() => secrets.decrypt(oldSeal('copied back'), 'any')).toThrow();
  });

  it('changes nothing on the next start', async () => {
    const before = await read();
    await new SecretResealService(
      prisma as unknown as PrismaService,
      secrets,
    ).onApplicationBootstrap();
    expect(await read()).toEqual(before);
  });
});
