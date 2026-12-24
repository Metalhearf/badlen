import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { emptyDatabase } from '../common/test-db';
import { toDecimal } from '../prisma/columns';
import { AccountsService } from './accounts.service';

/** The yearly platform fee is in euros or a percentage of the value, never both. */
async function world(fees: { platformFeeAnnual?: string; platformFeeAnnualPct?: string } = {}) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  await seed('Account', [{ id: 'acc', userId: 'u1', name: 'AV', type: 'av', ...fees }]);
  const svc = new AccountsService(
    db,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  /** The two columns as the row holds them after the PATCH. */
  const stored = async () => {
    const row = await db.orm.public.Account.where({ id: 'acc' })
      .select('platformFeeAnnual', 'platformFeeAnnualPct')
      .first();
    return {
      platformFeeAnnual: toDecimal(row!.platformFeeAnnual)?.toString() ?? null,
      platformFeeAnnualPct: toDecimal(row!.platformFeeAnnualPct)?.toString() ?? null,
    };
  };
  return { svc, stored };
}

describe('the yearly platform fee, one unit at a time', () => {
  it('clears the euros when a percentage is written', async () => {
    const { svc, stored } = await world({ platformFeeAnnual: '12' });
    await svc.patch('u1', 'acc', { platformFeeAnnualPct: '0.6' });
    expect(await stored()).toEqual({ platformFeeAnnualPct: '0.6', platformFeeAnnual: null });
  });

  it('clears the percentage when euros are written', async () => {
    const { svc, stored } = await world({ platformFeeAnnualPct: '0.6' });
    await svc.patch('u1', 'acc', { platformFeeAnnual: '12' });
    expect(await stored()).toEqual({ platformFeeAnnual: '12', platformFeeAnnualPct: null });
  });

  it('clears one without touching the other', async () => {
    const { svc, stored } = await world({ platformFeeAnnual: '12', platformFeeAnnualPct: '0.6' });
    await svc.patch('u1', 'acc', { platformFeeAnnualPct: '' });
    expect(await stored()).toEqual({ platformFeeAnnual: '12', platformFeeAnnualPct: null });
  });

  it('refuses both at once', async () => {
    const { svc, stored } = await world({ platformFeeAnnual: '20' });
    await expect(
      svc.patch('u1', 'acc', { platformFeeAnnual: '12', platformFeeAnnualPct: '0.6' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await stored()).toEqual({ platformFeeAnnual: '20', platformFeeAnnualPct: null });
  });
});
