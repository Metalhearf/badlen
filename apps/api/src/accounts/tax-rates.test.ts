import { describe, it, expect } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { defaultTaxRates, taxRatesFor } from '@badlen/shared';
import { emptyDatabase } from '../common/test-db';
import type { Db } from '../prisma/db';
import { toDecimal } from '../prisma/columns';
import { AccountsService } from './accounts.service';
import { PatchAccountDto } from './dto';

/**
 * The three rates a reader may correct on an account, from the request body to the
 * columns, and what those columns are worth once read back.
 *
 * The estimate card and the advice engine both read `taxRatesFor`, so what matters here
 * is that the correction REACHES the row and that a column left alone stays `null`. Three
 * properties, each breaking a distinct failure:
 *
 *  - write what moved and nothing else. A reader correcting their social levies has said
 *    nothing about their income tax, and writing today's rate into their row would take
 *    the account out of the shared table for good, leaving it quoting an old figure under
 *    the words "the rates you entered" the next time a finance law moves `tax.ts`.
 *  - clearing is not setting to zero. `null` means the ordinary case and zero means zero,
 *    which is the answer of a household whose allowance covers the whole gain.
 *  - a rate is a percentage. Past a hundred it is not one, and the column is a
 *    `Decimal(9,4)` rather than the `Decimal(38,2)` an amount travels in.
 *
 * The sibling of this file is `contribution-cap.test.ts`: same shape, for the other figure a
 * reader declares on their account.
 */

/** One of the reader's life-insurance contracts, with no rate of its own unless given. */
async function world(account: Record<string, unknown> = {}) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  await seed('Account', [{ id: 'acc', userId: 'u1', name: 'AV', type: 'av', ...account }]);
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
  return { db, svc };
}

/** The three rate columns as the row holds them, after a PATCH. */
async function stored(db: Db): Promise<Record<string, string | null>> {
  const row = await db.orm.public.Account.where({ id: 'acc' })
    .select('taxSocialPct', 'taxIncomePct', 'taxMaturedIncomePct')
    .first();
  return {
    taxSocialPct: toDecimal(row!.taxSocialPct)?.toString() ?? null,
    taxIncomePct: toDecimal(row!.taxIncomePct)?.toString() ?? null,
    taxMaturedIncomePct: toDecimal(row!.taxMaturedIncomePct)?.toString() ?? null,
  };
}

/**
 * The body put through the validation pipe the application installs globally, and what it
 * refuses of it.
 *
 * The write cases go through it too, rather than calling the service with a hand-written
 * object: `whitelist` strips whatever no DTO field declares, so a route that did not
 * accept these three rates would lose them BEFORE the service, and a test short-circuiting
 * the validation would never see it.
 */
async function through(payload: object) {
  let refused: string[] = [];
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) => {
      refused = errors.map((e) => e.property).sort();
      return new BadRequestException(refused);
    },
  });
  const body = (await pipe
    .transform(payload, { type: 'body', metatype: PatchAccountDto })
    .catch(() => payload)) as PatchAccountDto;
  return { refused, body };
}

/** What the row holds once a body that arrived through the route is written. */
async function patched(payload: object, account: Record<string, unknown> = {}) {
  const { db, svc } = await world(account);
  const { refused, body } = await through(payload);
  expect(refused).toEqual([]);
  await svc.patch('u1', 'acc', body);
  return stored(db);
}

describe('the rates the reader corrects on their account', () => {
  it('writes the three rates as they were entered', async () => {
    const data = await patched({
      taxSocialPct: '15.5',
      taxIncomePct: '11',
      taxMaturedIncomePct: '0',
    });
    expect(data.taxSocialPct).toBe('15.5');
    expect(data.taxIncomePct).toBe('11');
    // Zero is a real answer, a household whose allowance covers the whole gain: it has to
    // reach the column as a rate and not as an emptiness.
    expect(data.taxMaturedIncomePct).toBe('0');
  });

  it('does not touch the column of a rate the reader said nothing about', async () => {
    const data = await patched({ taxSocialPct: '15.5' });
    expect(data.taxSocialPct).toBe('15.5');
    // Absent, and not written at today's value: the column stays null, so the account
    // keeps following the shared table when a finance law moves it.
    expect(data.taxIncomePct).toBeNull();
    expect(data.taxMaturedIncomePct).toBeNull();
  });

  it('puts back to nothing, and not to zero, a rate the reader takes back', async () => {
    const data = await patched(
      { taxSocialPct: '', taxIncomePct: '', taxMaturedIncomePct: '' },
      { taxSocialPct: '15.5', taxIncomePct: '11', taxMaturedIncomePct: '0' },
    );
    expect(data.taxSocialPct).toBeNull();
    expect(data.taxIncomePct).toBeNull();
    expect(data.taxMaturedIncomePct).toBeNull();
    // And what the rates then read back as: the shipped table's, unchanged.
    expect(taxRatesFor('av', { taxSocialPct: null, taxIncomePct: null })).toEqual(
      defaultTaxRates('av'),
    );
  });

  it('refuses what is not a percentage', async () => {
    // Past a hundred it is not a rate; a JSON number is not the shape a decimal travels
    // in here, and a word is nothing at all.
    expect((await through({ taxSocialPct: '100.0001' })).refused).toEqual(['taxSocialPct']);
    expect((await through({ taxIncomePct: 12.8 })).refused).toEqual(['taxIncomePct']);
    expect((await through({ taxMaturedIncomePct: 'sept virgule cinq' })).refused).toEqual([
      'taxMaturedIncomePct',
    ]);
    // And what it accepts: exactly a hundred, an empty string taking the correction back,
    // and zero.
    const ok = await through({
      taxSocialPct: '100',
      taxIncomePct: '',
      taxMaturedIncomePct: '0',
    });
    expect(ok.refused).toEqual([]);
    expect(ok.body.taxSocialPct).toBe('100');
    expect(ok.body.taxIncomePct).toBe('');
    expect(ok.body.taxMaturedIncomePct).toBe('0');
  });
});
