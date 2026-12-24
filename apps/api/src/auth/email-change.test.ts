// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { ConflictException, GoneException, UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { randomBytes } from 'node:crypto';
import { createGuardrails, generateSync } from 'otplib';
import { AuthService, hashToken } from './auth.service';
import { generateTotpSecret } from './totp';
import { emptyDatabase } from '../common/test-db';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import type { MailMessage, MailService } from '../mail/mail.service';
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
  passwordHash = await cheapHash(PASSWORD);
});

async function makeAuth(totpSecret?: string) {
  const { db, seed } = await emptyDatabase();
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
    compose: (to: string, _locale: string, subject: string, paragraphs: string[]) => ({
      to,
      subject,
      text: paragraphs.join('\n'),
    }),
    send: (m: MailMessage) => {
      sent.push(m);
      return Promise.resolve(true);
    },
  } as unknown as MailService;
  await seed('User', [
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
      totpSecret: totpSecret
        ? JSON.stringify(secrets.encrypt(totpSecret, secretContext.totp('u1')))
        : null,
      totpLastStep: null,
      recoveryCodes: [],
      pendingEmail: null,
      emailTokenHash: null,
      emailTokenExpiresAt: null,
      preferences: null,
    },
    { id: 'u2', email: 'taken@example.test', username: 'other', passwordHash, isDemo: false },
  ]);
  const auth = new AuthService(db, {} as never, config, secrets, mail);
  const owner = () => db.orm.public.User.where({ id: 'u1' }).firstOrThrow();
  const email = async () => (await owner()).email;
  // The link leaves the service only through the mail, as it would for a reader.
  const token = () => new URL(sent.at(-1)!.text).searchParams.get('token')!;
  return { auth, db, seed, sent, email, owner, token, secrets };
}

describe('changing the email address', () => {
  it('refuses a session that does not show the password, and changes nothing', async () => {
    const { auth, email, sent } = await makeAuth();
    await expect(
      auth.updateProfile('u1', { email: 'attacker@example.test' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      auth.updateProfile('u1', { email: 'attacker@example.test', currentPassword: 'guess' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(await email()).toBe('owner@example.test');
    expect(sent).toEqual([]);
  });

  it('asks a 2FA account for its code beside the password', async () => {
    const secret = generateTotpSecret();
    const { auth, email, sent } = await makeAuth(secret);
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
    expect(await email()).toBe('owner@example.test');
  });

  it('keeps the old address until the new one opens the link mailed to it', async () => {
    const { auth, email, sent, token } = await makeAuth();
    const pending = await auth.updateProfile('u1', {
      email: 'new@example.test',
      currentPassword: PASSWORD,
    });
    expect(pending).toMatchObject({
      email: 'owner@example.test',
      pendingEmail: 'new@example.test',
    });
    expect(sent.map((m) => m.to)).toEqual(['new@example.test']);
    expect(await email()).toBe('owner@example.test');

    const link = token();
    await auth.confirmEmail(link);
    expect(await email()).toBe('new@example.test');
    // Spent: the same link cannot be opened twice.
    await expect(auth.confirmEmail(link)).rejects.toBeInstanceOf(GoneException);
  });

  it('refuses a link that has expired', async () => {
    const { auth, db, token } = await makeAuth();
    await auth.updateProfile('u1', { email: 'new@example.test', currentPassword: PASSWORD });
    await db.orm.public.User.where({ id: 'u1' }).updateAll({
      emailTokenExpiresAt: new Date(Date.now() - 1000),
    });
    await expect(auth.confirmEmail(token())).rejects.toBeInstanceOf(GoneException);
  });

  it('refuses an address another account took in the meantime', async () => {
    const { auth, db, email, token } = await makeAuth();
    await auth.updateProfile('u1', { email: 'late@example.test', currentPassword: PASSWORD });
    await db.orm.public.User.where({ id: 'u2' }).updateAll({ email: 'late@example.test' });
    await expect(auth.confirmEmail(token())).rejects.toBeInstanceOf(ConflictException);
    expect(await email()).toBe('owner@example.test');
  });

  it('asks nothing for a rename, nor for sending the address it already has', async () => {
    const { auth, sent } = await makeAuth();
    const user = await auth.updateProfile('u1', {
      username: 'renamed',
      email: 'owner@example.test',
    });
    expect(user.username).toBe('renamed');
    expect(sent).toEqual([]);
  });

  it('reads an address in lower case, wherever it comes in', async () => {
    const { auth, db, sent } = await makeAuth();
    await expect(
      auth.updateProfile('u1', { email: 'Taken@Example.TEST', currentPassword: PASSWORD }),
    ).rejects.toBeInstanceOf(ConflictException);
    await auth.updateProfile('u1', { email: 'OWNER@example.test' });
    expect(sent).toEqual([]);
    await expect(
      auth.validateUser({ identifier: 'Owner@Example.test', password: PASSWORD }),
    ).resolves.toMatchObject({ id: 'u1' });

    await auth.register({ email: 'New@Example.test', username: 'newcomer', password: PASSWORD });
    const newcomer = await db.orm.public.User.where({ username: 'newcomer' }).firstOrThrow();
    expect(newcomer.email).toBe('new@example.test');
    await expect(
      auth.register({ email: 'NEW@example.test', username: 'twin', password: PASSWORD }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

/**
 * A change asked for under a password the owner then took back must not outlive it: the
 * link would otherwise hand the account to whoever asked, after the owner's remediation.
 */
describe('a pending address change', () => {
  async function pending() {
    const ctx = await makeAuth();
    await ctx.auth.updateProfile('u1', {
      email: 'intruder@example.test',
      currentPassword: PASSWORD,
    });
    return { ...ctx, link: ctx.token() };
  }

  const remediations: [string, (ctx: Awaited<ReturnType<typeof pending>>) => Promise<unknown>][] = [
    [
      'a password change',
      ({ auth }) => auth.changePassword('u1', PASSWORD, 'Another-long-1-pass!'),
    ],
    [
      'a password reset',
      async ({ auth, db }) => {
        await db.orm.public.User.where({ id: 'u1' }).updateAll({
          resetTokenHash: hashToken('reset'),
          resetTokenExpiresAt: new Date(Date.now() + 60_000),
        });
        await auth.resetPassword('reset', 'Another-long-1-pass!');
      },
    ],
    ['signing the other devices out', ({ auth }) => auth.revokeOtherSessions('u1')],
    [
      'signing one device out',
      async ({ auth, seed }) => {
        await seed('RefreshToken', [
          {
            id: 's1',
            userId: 'u1',
            tokenHash: 'h',
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
          },
        ]);
        return auth.revokeSession('u1', 's1');
      },
    ],
    [
      'a spent session cookie coming back',
      async ({ auth, seed }) => {
        await seed('RefreshToken', [
          {
            id: 's1',
            userId: 'u1',
            tokenHash: hashToken('stolen'),
            revokedAt: new Date(Date.now() - 60_000),
            expiresAt: new Date(Date.now() + 60_000),
          },
        ]);
        return auth.rotate('stolen').catch(() => undefined);
      },
    ],
    [
      'turning the second factor on',
      async ({ auth }) => {
        const { secret } = await auth.setupTotp('u1');
        await auth.enableTotp('u1', generateSync({ secret, guardrails }), PASSWORD);
      },
    ],
    [
      'new recovery codes',
      async ({ auth, db, secrets }) => {
        const secret = generateTotpSecret();
        await db.orm.public.User.where({ id: 'u1' }).updateAll({
          totpEnabled: true,
          totpSecret: JSON.stringify(secrets.encrypt(secret, secretContext.totp('u1'))),
        });
        return auth.regenerateRecoveryCodes('u1', { code: generateSync({ secret, guardrails }) });
      },
    ],
    ['the owner cancelling it', ({ auth }) => auth.cancelPendingEmail('u1')],
  ];

  for (const [what, act] of remediations) {
    it(`dies with ${what}`, async () => {
      const ctx = await pending();
      await act(ctx);
      await expect(ctx.auth.confirmEmail(ctx.link)).rejects.toBeInstanceOf(GoneException);
      expect(await ctx.email()).toBe('owner@example.test');
      expect((await ctx.owner()).pendingEmail).toBeNull();
    });
  }

  it('dies with a remediation landing while its link is being opened', async () => {
    const { auth, email, link } = await pending();
    const between = auth as unknown as { refuseTakenIdentity: () => Promise<void> };
    between.refuseTakenIdentity = async () => {
      await auth.revokeOtherSessions('u1');
    };
    await expect(auth.confirmEmail(link)).rejects.toBeInstanceOf(GoneException);
    expect(await email()).toBe('owner@example.test');
  });

  it('tells the address being left once the new one is confirmed', async () => {
    const { auth, sent, link } = await pending();
    await auth.confirmEmail(link);
    expect(sent.at(-1)).toMatchObject({ to: 'owner@example.test' });
    expect(sent.at(-1)!.text).toContain('intruder@example.test');
  });
});
