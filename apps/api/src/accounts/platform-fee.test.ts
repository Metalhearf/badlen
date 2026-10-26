import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { AccountsService } from './accounts.service';

/** The yearly platform fee is in euros or a percentage of the value, never both. */
function world() {
  const update = vi.fn().mockResolvedValue({});
  const prisma = {
    account: {
      findFirst: vi.fn().mockResolvedValue({ id: 'acc', userId: 'u1', type: 'av' }),
      update,
    },
  };
  const svc = new AccountsService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const written = () => (update.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
  return { svc, update, written };
}

describe('the yearly platform fee, one unit at a time', () => {
  it('clears the euros when a percentage is written', async () => {
    const { svc, written } = world();
    await svc.patch('u1', 'acc', { platformFeeAnnualPct: '0.6' });
    expect(written()).toMatchObject({ platformFeeAnnualPct: '0.6', platformFeeAnnual: null });
  });

  it('clears the percentage when euros are written', async () => {
    const { svc, written } = world();
    await svc.patch('u1', 'acc', { platformFeeAnnual: '12' });
    expect(written()).toMatchObject({ platformFeeAnnual: '12', platformFeeAnnualPct: null });
  });

  it('clears one without touching the other', async () => {
    const { svc, written } = world();
    await svc.patch('u1', 'acc', { platformFeeAnnualPct: '' });
    expect(written()).toEqual({ platformFeeAnnualPct: null });
  });

  it('refuses both at once', async () => {
    const { svc, update } = world();
    await expect(
      svc.patch('u1', 'acc', { platformFeeAnnual: '12', platformFeeAnnualPct: '0.6' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });
});
