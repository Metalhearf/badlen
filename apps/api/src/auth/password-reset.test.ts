import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Logger, GoneException, ServiceUnavailableException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { cheapHash } from '../common/cheap-hash';
import { AuthService } from './auth.service';
import type { MailMessage, MailService } from '../mail/mail.service';
import { emptyDatabase } from '../common/test-db';

interface User {
  id: string;
  email: string;
  username: string;
  isDemo: boolean;
  passwordHash: string;
  resetTokenHash: string | null;
  resetTokenExpiresAt: Date | null;
}
interface Refresh {
  id: string;
  userId: string;
  revokedAt: Date | null;
}

/**
 * A mail server that is either absent, working, or refusing, which are the three
 * answers `MailService.send` has and the three the reset path has to survive.
 */
function makeMail(mode: 'none' | 'sends' | 'refuses') {
  const sent: MailMessage[] = [];
  const mail = {
    resetMessage: (to: string, url: string) => ({ to, subject: 'reset', text: `link: ${url}` }),
    compose: (to: string, _locale: string, subject: string, paragraphs: string[]) => ({
      to,
      subject,
      text: paragraphs.join(' '),
    }),
    send: (message: MailMessage) => {
      if (mode === 'none') return Promise.resolve(false);
      if (mode === 'refuses') {
        return Promise.reject(new ServiceUnavailableException('535 Authentication failed'));
      }
      sent.push(message);
      return Promise.resolve(true);
    },
  };
  return { mail: mail as unknown as MailService, sent };
}

const DAY = 86_400_000;

/**
 * The password-reset paths over the database, so request -> reset runs end to end (the
 * real token only ever leaves the service through the logged link). Sessions and keys are
 * seeded under the reader; `relay` is the reader's, when there is one.
 */
async function makeService(
  users: User[],
  refresh: Refresh[] = [],
  mail?: MailService,
  origin = 'https://wealth.example',
  keys: Refresh[] = [],
  relay: { id: string; relativeName: string; relativeEmail: string } | null = null,
) {
  const { db, seed } = await emptyDatabase();
  await seed(
    'User',
    users.map((u) => ({ ...u })),
  );
  await seed(
    'RefreshToken',
    refresh.map((r) => ({
      ...r,
      tokenHash: `hash-${r.id}`,
      expiresAt: new Date(Date.now() + DAY),
    })),
  );
  const addKeys = (rows: Refresh[]) =>
    seed(
      'ApiKey',
      rows.map((k) => ({ ...k, name: k.id, keyHash: `hash-${k.id}`, prefix: 'sk_x', scopes: [] })),
    );
  await addKeys(keys);
  if (relay) await seed('Relay', [{ ...relay, userId: 'u1', inviteTokenHash: 'invite' }]);
  const config = { get: () => origin };
  // jwt and secrets are unused by the reset paths.
  const service = new AuthService(
    db,
    {} as never,
    config as never,
    {} as never,
    mail ?? makeMail('none').mail,
  );
  const orm = db.orm.public;
  return {
    service,
    addKeys,
    user: (id = 'u1') => orm.User.where({ id }).firstOrThrow(),
    sessions: () => orm.RefreshToken.orderBy((r) => r.id.asc()).all(),
    keyRow: (id: string) => orm.ApiKey.where({ id }).firstOrThrow(),
    relayRow: () => orm.Relay.where({ userId: 'u1' }).firstOrThrow(),
  };
}

function makeUser(over: Partial<User> = {}): User {
  return {
    id: 'u1',
    email: 'bill@example.com',
    username: 'bill',
    isDemo: false,
    passwordHash: 'old-hash',
    resetTokenHash: null,
    resetTokenExpiresAt: null,
    ...over,
  };
}

/**
 * The handler answers before the message is handed to the server, on purpose, so
 * anything that reads what the send did has to let those microtasks run first.
 */
const settleDelivery = () => new Promise((resolve) => setImmediate(resolve));

/** Run a reset request and pull the one-time token back out of the logged link. */
async function requestAndCaptureToken(service: AuthService, identifier: string) {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  await service.requestPasswordReset(identifier);
  await settleDelivery();
  const line = warn.mock.calls.map((c) => String(c[0])).find((m) => m.includes('/reinitialiser?'));
  warn.mockRestore();
  error.mockRestore();
  if (!line) return null;
  return new URL(line.slice(line.indexOf('https://'))).searchParams.get('token');
}

/** The token out of whichever string carries the link, logged or emailed. */
const tokenIn = (text: string) =>
  new URL(text.slice(text.indexOf('https://')).split(/\s/)[0]!).searchParams.get('token');

describe('password reset', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('logs a reset link with a token for a known user', async () => {
    const { service } = await makeService([makeUser()]);
    const token = await requestAndCaptureToken(service, 'bill');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it('stores only the hash of the token, never the token itself', async () => {
    const { service, user } = await makeService([makeUser()]);
    const token = await requestAndCaptureToken(service, 'bill@example.com');
    const stored = await user();
    expect(stored.resetTokenHash).toBeTruthy();
    expect(stored.resetTokenHash).not.toBe(token);
    expect(stored.resetTokenExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it('does nothing for an unknown identifier (no enumeration)', async () => {
    const { service, user } = await makeService([makeUser()]);
    const token = await requestAndCaptureToken(service, 'ghost');
    expect(token).toBeNull();
    expect((await user()).resetTokenHash).toBeNull();
  });

  it('never issues a link for the demo account', async () => {
    const { service, user } = await makeService([
      makeUser({ isDemo: true, username: 'demo', email: 'demo@example.com' }),
    ]);
    expect(await requestAndCaptureToken(service, 'demo')).toBeNull();
    expect((await user()).resetTokenHash).toBeNull();
  });

  it('resets the password and revokes sessions with a valid token', async () => {
    const refresh: Refresh[] = [
      { id: 'r1', userId: 'u1', revokedAt: null },
      { id: 'r2', userId: 'u1', revokedAt: null },
    ];
    const keys: Refresh[] = [{ id: 'k1', userId: 'u1', revokedAt: null }];
    const { service, user, sessions, keyRow } = await makeService(
      [makeUser()],
      refresh,
      undefined,
      undefined,
      keys,
    );
    const token = await requestAndCaptureToken(service, 'bill');
    await service.resetPassword(token!, 'a-brand-new-password');
    const stored = await user();
    expect(await argon2.verify(stored.passwordHash, 'a-brand-new-password')).toBe(true);
    expect(stored.resetTokenHash).toBeNull();
    const after = await sessions();
    expect(after).toHaveLength(2);
    expect(after.every((r) => r.revokedAt !== null)).toBe(true);
    // A key minted from a stolen session is a credential like a session.
    expect((await keyRow('k1')).revokedAt).not.toBeNull();
  });

  /**
   * The other standing credential on the row.
   *
   * The authenticated change revokes every session so a compromised password cannot
   * linger; a reset link is the second way in, needs no session at all to be spent, and
   * used to survive the change untouched. An actor holding one could therefore take the
   * account over moments after the owner, noticing something, had changed their
   * password — and the reset would revoke the owner's own sessions on the way through.
   */
  it('ends an outstanding reset link when the password is changed', async () => {
    const users = [
      makeUser({
        passwordHash: await cheapHash('le-mot-de-passe-actuel'),
      }),
    ];
    const refresh: Refresh[] = [{ id: 'r1', userId: 'u1', revokedAt: null }];
    const { service, user } = await makeService(users, refresh);
    const token = await requestAndCaptureToken(service, 'bill');

    await service.changePassword('u1', 'le-mot-de-passe-actuel', 'a-brand-new-password');

    const changed = await user();
    expect(changed.resetTokenHash).toBeNull();
    expect(changed.resetTokenExpiresAt).toBeNull();
    await expect(service.resetPassword(token!, 'yet-another-password')).rejects.toBeInstanceOf(
      GoneException,
    );
    // And the password the owner chose is the one still standing.
    expect(await argon2.verify((await user()).passwordHash, 'a-brand-new-password')).toBe(true);
  });

  it('revokes every API key with the sessions, on a password change and on signing out the others', async () => {
    const users = [makeUser({ passwordHash: await cheapHash('le-mot-de-passe-actuel') })];
    const keys: Refresh[] = [{ id: 'k1', userId: 'u1', revokedAt: null }];
    const { service, addKeys, keyRow } = await makeService(users, [], undefined, undefined, keys);
    await service.changePassword('u1', 'le-mot-de-passe-actuel', 'a-brand-new-password');
    expect((await keyRow('k1')).revokedAt).not.toBeNull();

    await addKeys([{ id: 'k2', userId: 'u1', revokedAt: null }]);
    await service.revokeOtherSessions('u1');
    expect((await keyRow('k2')).revokedAt).not.toBeNull();
  });

  it('holds the relay a stolen session could have redirected, and names its address to the holder', async () => {
    const { mail, sent } = makeMail('sends');
    const relay = { id: 'r1', relativeName: 'Claire', relativeEmail: 'someone@example.net' };
    const { service, relayRow } = await makeService([makeUser()], [], mail, undefined, [], relay);
    await service.revokeOtherSessions('u1');
    expect((await relayRow()).heldAt).toBeInstanceOf(Date);
    expect(sent.map((m) => m.to)).toEqual(['bill@example.com']);
    expect(sent[0]!.text).toContain('someone@example.net');
  });

  /**
   * 410 and not 400. With both refusals this route can produce at 400, the screen cannot
   * tell them apart and shows "this link has expired, ask for a new one" over a password
   * refused for its length or its weakness. The status is the only signal that survives
   * translation, so it is what separates them.
   */
  it('rejects an invalid or expired token as gone', async () => {
    const { service } = await makeService([makeUser()]);
    await expect(service.resetPassword('deadbeef', 'a-brand-new-password')).rejects.toBeInstanceOf(
      GoneException,
    );
  });

  /**
   * The four facts about handing the link to a mail server, and the one that matters
   * most is the last: an instance that configures nothing keeps the behaviour it had.
   */
  describe('with a mail server', () => {
    const quietly = async (run: () => Promise<void>) => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      await run();
      await settleDelivery();
      const lines = [...warn.mock.calls, ...error.mock.calls].map((c) => String(c[0]));
      warn.mockRestore();
      error.mockRestore();
      return lines;
    };

    it('emails the link, and keeps it out of the log', async () => {
      const { mail, sent } = makeMail('sends');
      const { service } = await makeService([makeUser()], [], mail);
      const logged = await quietly(() => service.requestPasswordReset('bill'));

      expect(sent).toHaveLength(1);
      expect(sent[0]!.to).toBe('bill@example.com');
      expect(tokenIn(sent[0]!.text)).toMatch(/^[0-9a-f]{64}$/);
      expect(logged.filter((l) => l.includes('/reinitialiser?'))).toEqual([]);
    });

    it('sends nothing for an unknown address, and answers the same way', async () => {
      const { mail, sent } = makeMail('sends');
      const { service } = await makeService([makeUser()], [], mail);
      await expect(service.requestPasswordReset('ghost@example.com')).resolves.toBeUndefined();
      await settleDelivery();
      expect(sent).toEqual([]);
    });

    it('falls back to the log when the server refuses', async () => {
      const { mail } = makeMail('refuses');
      const { service } = await makeService([makeUser()], [], mail);
      const logged = await quietly(() => service.requestPasswordReset('bill'));

      const link = logged.find((l) => l.includes('/reinitialiser?'));
      expect(link).toBeDefined();
      expect(tokenIn(link!)).toMatch(/^[0-9a-f]{64}$/);
      expect(logged.some((l) => l.includes('535 Authentication failed'))).toBe(true);
    });

    /**
     * PUBLIC_URL carries a default, so an instance that never set it mails links to the
     * reader's own machine. The reader then spends the one hour the link is valid on an
     * address that answers nothing, which is worse than the log fallback this product
     * already has for an instance with no mail server.
     */
    it('keeps the link in the log when the address only this machine can open', async () => {
      const { mail, sent } = makeMail('sends');
      const { service } = await makeService([makeUser()], [], mail, 'http://localhost:5173');
      const logged = await quietly(() => service.requestPasswordReset('bill'));

      expect(sent).toEqual([]);
      expect(logged.some((l) => l.includes('/reinitialiser?'))).toBe(true);
      expect(logged.some((l) => l.includes('PUBLIC_URL'))).toBe(true);
    });

    it('emails the link for any other address, a LAN one included', async () => {
      const { mail, sent } = makeMail('sends');
      const { service } = await makeService([makeUser()], [], mail, 'http://192.168.1.20:8080');
      await quietly(() => service.requestPasswordReset('bill'));

      expect(sent).toHaveLength(1);
      expect(sent[0]!.text).toContain('http://192.168.1.20:8080/reinitialiser?token=');
    });

    /**
     * Not awaited inside the handler, so a server that never answers cannot make a
     * known address take longer than an unknown one, which is the gap an enumerator
     * reads. Proved by resolving after the call has already returned.
     */
    it('answers before the server does', async () => {
      let release = () => {};
      const mail = {
        resetMessage: (to: string, url: string) => ({ to, subject: 's', text: url }),
        send: () => new Promise<boolean>((resolve) => (release = () => resolve(true))),
      } as unknown as MailService;
      const { service } = await makeService([makeUser()], [], mail);

      await expect(service.requestPasswordReset('bill')).resolves.toBeUndefined();
      release();
    });
  });

  it('consumes the token so it cannot be reused', async () => {
    const { service } = await makeService([makeUser()]);
    const token = await requestAndCaptureToken(service, 'bill');
    await service.resetPassword(token!, 'a-brand-new-password');
    await expect(service.resetPassword(token!, 'another-password-12')).rejects.toBeInstanceOf(
      GoneException,
    );
  });
});
