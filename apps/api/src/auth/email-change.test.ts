// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { ConflictException, GoneException, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { createGuardrails, generateSync } from 'otplib';
import { AuthService } from './auth.service';
import { generateTotpSecret } from './totp';
import { FakePrisma } from '../common/fake-prisma';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import type { MailMessage, MailService } from '../mail/mail.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * The address a reset link goes to is the account's way back in, so changing it is
 * guarded like the password: the current password, the second factor when there is one,
 * and then the new address has to open a link before it replaces the old one. A session
 * alone used to be enough, and a stolen one turned itself into the account through a reset.
 */
const PASSWORD = 'correct-horse-battery-staple';
const guardrails = createGuardrails({ MIN_SECRET_BYTES: 10 });
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
});

function makeAuth(totpSecret?: string) {
  const db = new FakePrisma();
  const values: Record<string, unknown> = {
    SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    WEB_ORIGIN: 'https://wealth.example',
  };
  const config = {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => values[key],
  } as unknown as ConfigService<AppConfig, true>;
  const secrets = new SecretCryptoService(config);
  const sent: MailMessage[] = [];
  const mail = {
    emailChangeMessage: (to: string, url: string) => ({ to, subject: 'confirm', text: url }),
    send: (m: MailMessage) => {
      sent.push(m);
      return Promise.resolve(true);
    },
  } as unknown as MailService;
  db.seed('user', [
    {
      id: 'u1',
      email: 'owner@example.test',
      username: 'owner',
      passwordHash,
      role: 'user',
      isDemo: false,
      firstName: null,
      lastName: null,
      totpEnabled: Boolean(totpSecret),
      totpSecret: totpSecret ? JSON.stringify(secrets.encrypt(totpSecret)) : null,
      totpLastStep: null,
      recoveryCodes: [],
      pendingEmail: null,
      emailTokenHash: null,
      emailTokenExpiresAt: null,
    },
    { id: 'u2', email: 'taken@example.test', username: 'other', isDemo: false },
  ]);
  const auth = new AuthService(db.client() as PrismaService, {} as never, config, secrets, mail);
  const email = () => db.rows('user').find((u) => u.id === 'u1')!.email as string;
  // The link leaves the service only through the mail, as it would for a reader.
  const token = () => new URL(sent.at(-1)!.text).searchParams.get('token')!;
  return { auth, db, sent, email, token };
}

describe('changing the email address', () => {
  it('refuses a session that does not show the password, and changes nothing', async () => {
    const { auth, email, sent } = makeAuth();
    await expect(
      auth.updateProfile('u1', { email: 'attacker@example.test' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      auth.updateProfile('u1', { email: 'attacker@example.test', currentPassword: 'guess' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(email()).toBe('owner@example.test');
    expect(sent).toEqual([]);
  });

  it('asks a 2FA account for its code beside the password', async () => {
    const secret = generateTotpSecret();
    const { auth, email, sent } = makeAuth(secret);
    await expect(
      auth.updateProfile('u1', { email: 'new@example.test', currentPassword: PASSWORD }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(sent).toEqual([]);
    await auth.updateProfile('u1', {
      email: 'new@example.test',
      currentPassword: PASSWORD,
      code: generateSync({ secret, guardrails }),
    });
    expect(sent.map((m) => m.to)).toEqual(['new@example.test']);
    expect(email()).toBe('owner@example.test');
  });

  it('keeps the old address until the new one opens the link mailed to it', async () => {
    const { auth, email, sent, token } = makeAuth();
    const pending = await auth.updateProfile('u1', {
      email: 'new@example.test',
      currentPassword: PASSWORD,
    });
    expect(pending).toMatchObject({
      email: 'owner@example.test',
      pendingEmail: 'new@example.test',
    });
    expect(sent.map((m) => m.to)).toEqual(['new@example.test']);
    expect(email()).toBe('owner@example.test');

    await auth.confirmEmail(token());
    expect(email()).toBe('new@example.test');
    // Spent: the same link cannot be opened twice.
    await expect(auth.confirmEmail(token())).rejects.toBeInstanceOf(GoneException);
  });

  it('refuses a link that has expired', async () => {
    const { auth, db, token } = makeAuth();
    await auth.updateProfile('u1', { email: 'new@example.test', currentPassword: PASSWORD });
    await (db.client() as PrismaService).user.update({
      where: { id: 'u1' },
      data: { emailTokenExpiresAt: new Date(Date.now() - 1000) },
    });
    await expect(auth.confirmEmail(token())).rejects.toBeInstanceOf(GoneException);
  });

  it('refuses an address another account took in the meantime', async () => {
    const { auth, db, email, token } = makeAuth();
    await auth.updateProfile('u1', { email: 'late@example.test', currentPassword: PASSWORD });
    await (db.client() as PrismaService).user.update({
      where: { id: 'u2' },
      data: { email: 'late@example.test' },
    });
    await expect(auth.confirmEmail(token())).rejects.toBeInstanceOf(ConflictException);
    expect(email()).toBe('owner@example.test');
  });

  it('asks nothing for a rename, nor for sending the address it already has', async () => {
    const { auth, sent } = makeAuth();
    const user = await auth.updateProfile('u1', {
      username: 'renamed',
      email: 'owner@example.test',
    });
    expect(user.username).toBe('renamed');
    expect(sent).toEqual([]);
  });
});
