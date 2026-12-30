// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { transactionSearchText } from '@badlen/shared';
import type { AppConfig } from '../config/configuration';
import { emptyDatabase } from '../common/test-db';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { DashboardService } from '../accounts/dashboard.service';
import { BudgetService } from '../budget/budget.service';
import { UnauthorizedException } from '@nestjs/common';
import { CreateShareLinkDto } from './dto';
import { ShareLinksController } from './share-links.controller';
import { ShareLinksService } from './share-links.service';

const TODAY = new Date('2026-12-29T10:00:00Z');
const day = (n: number) => new Date(TODAY.getTime() + n * 86_400_000);

/** Bill's estate: a home and its loan, a current account and a securities account. */
const NET = '137176.13';
const valuation = {
  computeForUser: vi.fn().mockResolvedValue({
    netWorth: { gross: '260500.00', liabilities: '123323.87', net: NET },
    allocation: [
      { assetClass: 'real_estate', valueEur: '240000.00', pct: 92.13 },
      { assetClass: 'cash', valueEur: '20500.00', pct: 7.87 },
    ],
    accounts: [
      { id: 'a1', type: 'real_estate', assetClass: 'real_estate', valueEur: '240000.00' },
      { id: 'a2', type: 'checking', assetClass: 'cash', valueEur: '20500.00' },
      { id: 'a3', type: 'loan', assetClass: 'real_estate', valueEur: '-123323.87' },
    ].map((a) => ({ ...a, priceAsOf: null, pricedHoldings: 0, unpricedHoldings: 0 })),
    pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
  }),
};
const performance = { securedDebtOf: vi.fn().mockResolvedValue(null) };

/** Month-ends of 2026 from 128 000 of gross to 260 500, net 124 000 up to 137 176,13. */
const points = [
  ['2026-02-28', 252000, 128000],
  ['2026-06-30', 258800, 124400],
  ['2026-10-31', 259900, 123800],
  ['2026-12-28', 260500, 123323.87],
] as const;

/** Everything a reader says in euros, as the estate and the budget state it. */
const EUROS = ['137176.13', '124000', '260500', '240000', '20500', '1240.50', '412.30', '1652.80'];

const owner = { id: 'u1', email: 'bill@example.test', username: 'bill', passwordHash: 'x' };

async function world() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TODAY);
  const db = await emptyDatabase();
  await db.seed('User', [
    { ...owner, firstName: 'Bill', lastName: 'Lionnaire' },
    { id: 'u2', email: 'jade@example.test', username: 'jade', passwordHash: 'x' },
  ]);
  await db.seed('Account', [{ id: 'a2', userId: 'u1', name: 'Courant', type: 'checking' }]);
  await db.seed(
    'NetWorthSnapshot',
    points.map(([date, gross, liabilities]) => ({
      userId: 'u1',
      date: new Date(`${date}T00:00:00.000Z`),
      gross: String(gross),
      liabilities: String(liabilities),
      net: String(gross - liabilities),
      breakdown: { byCat: { immobilier: '240000.00', courant: '20500.00' } },
    })),
  );
  await db.seed('Category', [
    { id: 'c1', userId: 'u1', name: 'Courses' },
    { id: 'c2', userId: 'u1', name: 'Loisirs' },
  ]);
  const ops = [
    ['t1', '2026-09-03', '-1240.50', 'Supermarché', 'c1'],
    ['t2', '2026-10-03', '-412.30', 'Cinéma et sorties', 'c2'],
  ] as const;
  await db.seed(
    'Transaction',
    ops.map(([id, date, amount, label, categoryId]) => ({
      id,
      accountId: 'a2',
      date: new Date(`${date}T00:00:00.000Z`),
      amount,
      label,
      categoryId,
      searchText: transactionSearchText(label),
      dedupHash: id,
    })),
  );
  const serviceUnder = (key: string) => {
    const values = { SECRET_ENCRYPTION_KEY: key };
    const config = {
      get: (k: keyof typeof values) => values[k],
      getOrThrow: (k: keyof typeof values) => values[k],
    } as unknown as ConfigService<AppConfig, true>;
    return new ShareLinksService(
      db.db,
      new SecretCryptoService(config),
      new DashboardService(valuation as never, db.db, performance as never),
      new BudgetService(db.db),
    );
  };
  const service = serviceUnder(randomBytes(32).toString('base64'));
  return { service, db, serviceUnder };
}

const base = {
  password: 'correct horse',
  note: 'Jade',
  charts: ['net_worth', 'allocation', 'spending'],
  mode: 'proportions',
  days: 30,
  useCode: false,
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe('what a link answers', () => {
  it('carries no amount in proportions mode, on all three charts', async () => {
    const { service } = await world();
    const { token } = await service.create('u1', base);

    const view = await service.view(token);
    const text = JSON.stringify(view);

    for (const euros of EUROS) expect(text, euros).not.toContain(euros);
    expect(text).not.toMatch(/valueEur|"amount"|"net"|"total"|"change"\b/);
    expect(view).toMatchObject({ holder: 'Bill Lionnaire', mode: 'proportions' });
    // Index: 100 on the first day of the curve, shares in percent.
    expect((view as { netWorth: { curve: { index: number }[] } }).netWorth.curve[0]!.index).toBe(
      100,
    );
    expect(
      (view as { spending: { categories: { pct: number }[] } }).spending.categories.map(
        (c) => c.pct,
      ),
    ).toEqual([75.1, 24.9]);
  });

  it('does carry the amounts in amounts mode, so the scan above can fail', async () => {
    const { service } = await world();
    const { token } = await service.create('u1', { ...base, mode: 'amounts' });

    const text = JSON.stringify(await service.view(token));

    expect(text).toContain(NET);
    expect(text).toContain('1240.50');
    expect(text).toContain('240000.00');
  });

  it('leaves out a chart that was not chosen, and does not compute it', async () => {
    const { service } = await world();
    const { token } = await service.create('u1', { ...base, charts: ['net_worth'] });

    const view = await service.view(token);

    expect(view).toHaveProperty('netWorth');
    expect(view).not.toHaveProperty('allocation');
    expect(view).not.toHaveProperty('spending');
    const spendingOnly = await service.create('u1', { ...base, charts: ['spending'] });
    valuation.computeForUser.mockClear();
    expect(await service.view(spendingOnly.token)).not.toHaveProperty('netWorth');
    expect(valuation.computeForUser).not.toHaveBeenCalled();
  });
});

describe('who a link refuses', () => {
  it('answers an expired, a revoked and an unknown link alike', async () => {
    const { service } = await world();
    const expired = await service.create('u1', { ...base, days: 7 });
    const revoked = await service.create('u1', base);
    await service.revoke('u1', revoked.id);
    vi.setSystemTime(day(8));

    const refusals = await Promise.all(
      [expired.token, revoked.token, randomBytes(32).toString('base64url')].map((t) =>
        service.view(t).then(
          () => null,
          (e: { getStatus(): number; getResponse(): unknown }) => [e.getStatus(), e.getResponse()],
        ),
      ),
    );

    expect(refusals[0]).not.toBeNull();
    expect(refusals[1]).toEqual(refusals[0]);
    expect(refusals[2]).toEqual(refusals[0]);
  });

  it('stops a link on the next request after its owner revokes it', async () => {
    const { service } = await world();
    const { id, token } = await service.create('u1', base);
    await expect(service.view(token)).resolves.toHaveProperty('holder');

    await service.revoke('u1', id);

    await expect(service.view(token)).rejects.toMatchObject({ status: 410 });
    expect(await service.list('u1')).toEqual([]);
  });

  it('lets only the owner revoke', async () => {
    const { service } = await world();
    const { id, token } = await service.create('u1', base);

    await expect(service.revoke('u2', id)).rejects.toMatchObject({ status: 404 });

    await expect(service.view(token)).resolves.toHaveProperty('holder');
  });
});

describe('the opening code', () => {
  async function coded() {
    const w = await world();
    const made = await w.service.create('u1', { ...base, useCode: true });
    expect(made.code).toMatch(/^\d{6}$/);
    return { ...w, token: made.token, code: made.code! };
  }
  const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

  it('asks for the code first without counting a try, and opens on the right one', async () => {
    const { service, token, code } = await coded();

    expect(await service.view(token)).toMatchObject({ needsCode: true, holder: 'Bill Lionnaire' });
    expect(await service.view(token)).not.toHaveProperty('allocation');
    await expect(service.view(token, code)).resolves.toHaveProperty('allocation');
  });

  it('refuses the sixth try, even with the right code, and the link opens again a day later', async () => {
    const { service, token, code } = await coded();

    for (let i = 0; i < 4; i++) {
      // The reader is told how many tries remain: 4, 3, 2, 1.
      await expect(service.view(token, wrong(code))).rejects.toMatchObject({
        status: 401,
        response: { triesLeft: 4 - i },
      });
    }
    // The fifth wrong code closes the link.
    await expect(service.view(token, wrong(code))).rejects.toMatchObject({
      status: 401,
      response: { triesLeft: 0 },
    });
    await expect(service.view(token, code)).rejects.toMatchObject({ status: 429 });

    vi.setSystemTime(day(1.01));
    await expect(service.view(token, code)).resolves.toHaveProperty('allocation');
  });

  it('forgives the misses of a reader who then types the right code', async () => {
    const { service, token, code } = await coded();
    for (let i = 0; i < 4; i++) await expect(service.view(token, wrong(code))).rejects.toBeTruthy();

    await expect(service.view(token, code)).resolves.toHaveProperty('allocation');
    for (let i = 0; i < 4; i++)
      await expect(service.view(token, wrong(code))).rejects.toMatchObject({ status: 401 });
  });

  it('is kept sealed, with the token only as its hash, and listed to its owner with its openings', async () => {
    const { service, db, token, code } = await coded();
    await service.view(token, code);

    const [row] = await db.db.orm.public.ShareLink.where({ userId: 'u1' }).all();
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.tokenHash).not.toContain(token);
    expect(row!.code).not.toContain(code);
    expect(row!.token).not.toContain(token);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(await service.list('u1')).toEqual([
      expect.objectContaining({
        note: 'Jade',
        code,
        token,
        unreadable: false,
        openCount: 1,
        lastOpenedAt: TODAY.toISOString(),
      }),
    ]);
    expect(await service.list('u2')).toEqual([]);
  });
});

describe('a database restored under another key', () => {
  it('lists every link as unreadable, so its owner revokes and recreates them instead of handing over an address or a code that cannot be read', async () => {
    const { service, serviceUnder } = await world();
    const plain = await service.create('u1', { ...base, useCode: false });
    await service.create('u1', { ...base, note: 'Notaire', useCode: true });

    const restored = serviceUnder(randomBytes(32).toString('base64'));
    const listed = await restored.list('u1');

    expect(listed.find((l) => l.note === 'Notaire')).toMatchObject({
      code: null,
      token: null,
      unreadable: true,
    });
    expect(listed.find((l) => l.id === plain.id)).toMatchObject({ token: null, unreadable: true });
  });
});

describe('creating a link', () => {
  it('makes nothing until the password is proven, and never asks for a second factor', async () => {
    const { service } = await world();
    const create = vi.spyOn(service, 'create');
    const requirePassword = vi.fn().mockRejectedValue(new UnauthorizedException());
    const controller = new ShareLinksController(service, { requirePassword } as never);

    await expect(
      controller.create({ id: 'u1' } as never, { ...base, password: 'stolen?' } as never),
    ).rejects.toThrow();
    expect(requirePassword).toHaveBeenCalledWith('u1', 'stolen?');
    expect(create).not.toHaveBeenCalled();
    expect(await service.list('u1')).toEqual([]);
  });

  it('takes the password in the body, so a session alone cannot make a link', async () => {
    const errors = await validate(
      plainToInstance(CreateShareLinkDto, { ...base, password: undefined }),
    );
    expect(errors.map((e) => e.property)).toEqual(['password']);
  });

  const check = async (body: object) =>
    (await validate(plainToInstance(CreateShareLinkDto, { ...base, ...body }))).length;

  it('takes at least one known chart, a known mode and 7, 30 or 90 days', async () => {
    expect(await check({})).toBe(0);
    expect(await check({ charts: [] })).toBeGreaterThan(0);
    expect(await check({ charts: ['accounts'] })).toBeGreaterThan(0);
    expect(await check({ mode: 'everything' })).toBeGreaterThan(0);
    expect(await check({ days: 365 })).toBeGreaterThan(0);
    expect(await check({ note: '' })).toBeGreaterThan(0);
    expect(await check({ note: 'x'.repeat(121) })).toBeGreaterThan(0);
  });
});
