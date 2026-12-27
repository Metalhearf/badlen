// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { generateSync } from 'otplib';
import { cheapHash } from '../common/cheap-hash';
import { AuthService } from './auth.service';
import { generateTotpSecret, verifyTotpCode } from './totp';
import { emptyDatabase } from '../common/test-db';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';

// Wrong second-factor codes are counted per account, not per address: the service never
// sees an address, so eleven guesses from eleven networks land on the same count here.

const PASSWORD = 'correct horse battery';
let passwordHash: string;
let secret: string;
beforeAll(async () => {
  passwordHash = await cheapHash(PASSWORD);
  secret = generateTotpSecret();
});

afterEach(() => {
  vi.useRealTimers();
});

const liveCode = () => generateSync({ secret });
const wrongCode = () => {
  for (let n = 0; ; n++) {
    const candidate = String(n).padStart(6, '0');
    if (!verifyTotpCode(secret, candidate)) return candidate;
  }
};

async function makeAuth() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'reader@example.test',
      username: 'reader',
      passwordHash,
      isDemo: false,
      totpEnabled: true,
      totpSecret: '{}',
      totpLastStep: null,
      recoveryCodes: [],
      preferences: {},
    },
  ]);
  const secrets = { decrypt: () => secret } as unknown as SecretCryptoService;
  const mail = {
    send: vi.fn().mockResolvedValue(undefined),
    compose: (to: string, _locale: string, subject: string) => ({ to, subject }),
  };
  const auth = new AuthService(db, {} as never, {} as never, secrets, mail as never);
  const login = (code?: string) =>
    auth.validateUser({ identifier: 'reader', password: PASSWORD, code }).then(
      () => 200,
      (e: HttpException) => e.getStatus(),
    );
  const reader = () => db.orm.public.User.where({ id: 'u1' }).firstOrThrow();
  return { auth, reader, mail, login };
}

describe('wrong second-factor codes, counted per account', () => {
  it('holds every check back after ten, the right code included, and tells the holder once', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { login, mail } = await makeAuth();
    for (let i = 0; i < 10; i++) expect(await login(wrongCode())).toBe(401);
    expect(await login(liveCode())).toBe(429);
    expect(await login(wrongCode())).toBe(429);
    expect(mail.send).toHaveBeenCalledOnce();
    expect(mail.send.mock.calls[0]![0]).toMatchObject({ to: 'reader@example.test' });

    vi.advanceTimersByTime(61_000);
    expect(await login(wrongCode())).toBe(401);
    // The wait doubles: a minute was enough before, it is not now.
    vi.advanceTimersByTime(61_000);
    expect(await login(liveCode())).toBe(429);
    vi.advanceTimersByTime(60_000);
    expect(await login(liveCode())).toBe(200);
    // A success clears the count.
    expect(await login(wrongCode())).toBe(401);
    expect(mail.send).toHaveBeenCalledOnce();
  });

  it('does not count the password step that asks for a code', async () => {
    const { login } = await makeAuth();
    for (let i = 0; i < 20; i++) expect(await login()).toBe(401);
    expect(await login(liveCode())).toBe(200);
  });

  it('lets no more than ten guesses sent together reach the check', async () => {
    const { login } = await makeAuth();
    const answers = await Promise.all([...Array(30)].map(() => login(wrongCode())));
    expect(answers.filter((s) => s === 401)).toHaveLength(10);
    expect(answers.filter((s) => s === 429)).toHaveLength(20);
  });

  it('shares one count between the sign-in and the routes that ask for the code again', async () => {
    const { auth, reader, login } = await makeAuth();
    const row = await reader();
    for (let i = 0; i < 5; i++) expect(await login(wrongCode())).toBe(401);
    for (let i = 0; i < 4; i++) {
      await expect(auth.requireSecondFactor(row, { code: wrongCode() })).rejects.toThrow();
    }
    await expect(auth.requireSecondFactor(row, { recoveryCode: 'abcd-2345' })).rejects.toThrow();
    const held = await auth.requireSecondFactor(row, { code: liveCode() }).catch((e) => e);
    expect((held as HttpException).getStatus()).toBe(429);
    expect(await login(liveCode())).toBe(429);
  });

  it('forgets the failures after a quiet quarter of an hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { login } = await makeAuth();
    for (let i = 0; i < 9; i++) expect(await login(wrongCode())).toBe(401);
    vi.advanceTimersByTime(15 * 60_000 + 1);
    for (let i = 0; i < 9; i++) expect(await login(wrongCode())).toBe(401);
    expect(await login(liveCode())).toBe(200);
  });

  // Security audit of 26 December 2026, low finding "backoff forgotten after 15 quiet
  // minutes": ten guesses every 16 minutes, for ever, was about 900 a day.
  it('keeps the escalation through a quiet quarter of an hour once an account has been made to wait', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { login } = await makeAuth();
    for (let i = 0; i < 10; i++) expect(await login(wrongCode())).toBe(401);
    expect(await login(wrongCode())).toBe(429);

    vi.advanceTimersByTime(17 * 60_000);
    // One guess is let through, not ten, and it earns the next wait, not the first again.
    expect(await login(wrongCode())).toBe(401);
    expect(await login(wrongCode())).toBe(429);
    vi.advanceTimersByTime(61_000);
    expect(await login(wrongCode())).toBe(401);
    vi.advanceTimersByTime(61_000);
    expect(await login(liveCode())).toBe(429);
    vi.advanceTimersByTime(61_000);
    expect(await login(wrongCode())).toBe(401);
  });

  it('gives the free guesses back after enough quiet windows to clear what was counted', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { login } = await makeAuth();
    for (let i = 0; i < 10; i++) expect(await login(wrongCode())).toBe(401);
    vi.advanceTimersByTime(11 * 15 * 60_000);
    for (let i = 0; i < 10; i++) expect(await login(wrongCode())).toBe(401);
  });
});
