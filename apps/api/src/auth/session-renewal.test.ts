// @vitest-environment node
import { describe, it, expect, afterEach, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { emptyDatabase } from '../common/test-db';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * What a renewal does to the session it renews.
 *
 * The sessions screen under Settings then Security is where a reader goes to spot a
 * sign-in that is not theirs, and it reads two dates off the row. A renewal used to write
 * a row of its own, so both dates were the renewal's: with a quarter-hour access token
 * every session older than that read as opened minutes ago, and nothing on the screen
 * told a three-week-old intrusion from a browser opened over lunch.
 */
const TTL_DAYS = 7;
const OPENED = new Date('2026-10-01T09:00:00.000Z');
const RENEWED = new Date('2026-10-06T09:00:00.000Z');

async function makeAuth() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    { id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x', isDemo: false },
  ]);
  const jwt = { signAsync: () => Promise.resolve('access') };
  const config = {
    get: (key: keyof AppConfig) => (key === 'REFRESH_TOKEN_TTL_DAYS' ? TTL_DAYS : undefined),
  } as unknown as ConfigService<AppConfig, true>;
  const auth = new AuthService(db, jwt as never, config, {} as never, {} as never);
  return { auth, db };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('renewing a session', () => {
  it('keeps the day it was opened and records when it was last seen', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(OPENED);
    const { auth } = await makeAuth();
    const opened = await auth.issueTokens('u1', 'Firefox', '203.0.113.7');

    vi.setSystemTime(RENEWED);
    const renewed = await auth.rotate(opened.refreshToken);
    const [session] = await auth.listSessions('u1', renewed.refreshToken);

    expect(session.createdAt).toEqual(OPENED);
    expect(session.lastUsedAt).toEqual(RENEWED);
    // The browser that renewed is the one carrying the current token.
    expect(session.current).toBe(true);
    // The expiry still slides forward with every renewal, which is the behaviour this
    // instance has always had: seven days from the last one, not from the sign-in.
    expect(session.expiresAt).toEqual(new Date('2026-10-13T09:00:00.000Z'));
  });

  it('is one session on the screen, however often it has been renewed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(OPENED);
    const { auth, db } = await makeAuth();
    const opened = await auth.issueTokens('u1', 'Firefox', '203.0.113.7');

    vi.setSystemTime(RENEWED);
    await auth.rotate(opened.refreshToken);
    // The row it replaced is revoked, which is what ends the access token minted beside
    // it, and the screen lists what is live: one line, not two.
    const rows = await db.orm.public.RefreshToken.all();
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.revokedAt)).toHaveLength(1);
    expect(await auth.listSessions('u1')).toHaveLength(1);
  });

  it('refuses the token it replaced, so a spent one cannot be presented again', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(OPENED);
    const { auth } = await makeAuth();
    const opened = await auth.issueTokens('u1', 'Firefox', '203.0.113.7');

    vi.setSystemTime(RENEWED);
    await auth.rotate(opened.refreshToken);
    await expect(auth.rotate(opened.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('ends the session a spent token was renewed into when that token comes back', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(OPENED);
    const { auth } = await makeAuth();
    const opened = await auth.issueTokens('u1', 'Firefox', '203.0.113.7');
    vi.setSystemTime(RENEWED);
    const renewed = await auth.rotate(opened.refreshToken);

    // A copy of the old cookie, replayed long after the browser moved on.
    vi.setSystemTime(new Date(RENEWED.getTime() + 3_600_000));
    await expect(auth.rotate(opened.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.rotate(renewed.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(await auth.listSessions('u1')).toHaveLength(0);
  });

  it('keeps the session when two tabs renewed the same token at once', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(OPENED);
    const { auth } = await makeAuth();
    const opened = await auth.issueTokens('u1', 'Firefox', '203.0.113.7');
    vi.setSystemTime(RENEWED);
    const renewed = await auth.rotate(opened.refreshToken);

    vi.setSystemTime(new Date(RENEWED.getTime() + 2_000));
    await expect(auth.rotate(opened.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.rotate(renewed.refreshToken)).resolves.toBeDefined();
  });

  it('leaves the other sessions of the reader open', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(OPENED);
    const { auth } = await makeAuth();
    const stolen = await auth.issueTokens('u1', 'Firefox', '203.0.113.7');
    const other = await auth.issueTokens('u1', 'Safari', '198.51.100.4');
    vi.setSystemTime(RENEWED);
    await auth.rotate(stolen.refreshToken);
    vi.setSystemTime(new Date(RENEWED.getTime() + 3_600_000));
    await expect(auth.rotate(stolen.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.rotate(other.refreshToken)).resolves.toBeDefined();
  });

  it('answers a session that has never been renewed with the day it was opened', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(OPENED);
    const { auth } = await makeAuth();
    await auth.issueTokens('u1', 'Firefox', '203.0.113.7');
    const [session] = await auth.listSessions('u1');
    expect(session.lastUsedAt).toEqual(OPENED);
  });
});
