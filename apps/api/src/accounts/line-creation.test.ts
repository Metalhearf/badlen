import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { FakePrisma } from '../common/fake-prisma';
import { AccountsService } from './accounts.service';
import {
  AddBalanceDto,
  AddCryptoHoldingDto,
  AddHoldingDto,
  PatchAccountDto,
  PatchHoldingDto,
} from './dto';

/**
 * What a route that CREATES a line accepts as an amount, and what reaches the column.
 *
 * One form: the decimal string, which lands in its column exactly as typed. A JSON number
 * is refused rather than accepted and quantized across these ten fields; the measurement
 * kept below says what accepting one costs.
 *
 * The account's own three amounts are on `PATCH /accounts/:id`, which repairs rather than
 * creates, and they are held to the same rule: this was never a creation-versus-repair
 * split, in either direction.
 */

const USER = 'user-1';

function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
  db.seed('account', [
    { id: 'acc-livret', userId: USER, name: 'Livret A', type: 'savings', currency: 'EUR' },
    { id: 'acc-pea', userId: USER, name: 'PEA', type: 'pea', currency: 'EUR' },
    { id: 'acc-wallet', userId: USER, name: 'Grimoire', type: 'crypto_wallet', currency: 'EUR' },
  ]);
  db.seed('asset', [
    {
      id: 'asset-cw8',
      userId: USER,
      name: 'MSCI World',
      kind: 'etf',
      isin: 'ZZTESTETF018',
      ticker: null,
      ter: null,
    },
  ]);
  return db;
}

const me = USER;
const unreachable = null as never;

/** The service, with the one source a creation route can still reach stubbed silent. */
function service(db: FakePrisma) {
  const etfPrice = { getQuote: vi.fn().mockResolvedValue({ price: 512.4, currency: 'EUR' }) };
  return new AccountsService(
    db.client(),
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    etfPrice as never,
    unreachable,
  );
}

/**
 * The body as the server really hands it to the controller.
 *
 * This is the pipe main.ts installs, with its own options, not a hand-rolled
 * equivalent: `transform: true` is precisely what makes the pipe return the converted
 * instance instead of the raw body, and a test that called `plainToInstance` itself
 * would pass just as well if the server had never enabled it. Only the way the refusal
 * is rendered is replaced, so the property names can be read without parsing a
 * sentence; what accepts, converts and refuses is the real pipeline.
 */
async function through<T extends object>(
  cls: new () => T,
  payload: object,
): Promise<{ refused: string[]; body: T }> {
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
    .transform(payload, { type: 'body', metatype: cls })
    .catch(() => payload)) as T;
  return { refused, body };
}

const accepted = async (cls: new () => object, payload: object) =>
  (await through(cls, payload)).refused;

describe('What a creation route accepts as an amount', () => {
  it('takes the balance written as a decimal string, as it is', async () => {
    const { refused, body } = await through(AddBalanceDto, { balance: '12345.67' });
    expect(refused).toEqual([]);
    expect(body.balance).toBe('12345.67');
  });

  it('refuses the same balance written as a JSON number', async () => {
    // The form a script written against this API before the string arrived would send.
    // Accepted, it lands in the column as the decimal a double really is. It is refused
    // instead, and the caller hears about it at the door.
    expect(await accepted(AddBalanceDto, { balance: 12345.67 })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: 0.0000001 })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: -250 })).toEqual(['balance']);
    // Zero too: a falsy number is still a number, and a guard written on truthiness
    // would let this one through.
    expect(await accepted(AddBalanceDto, { balance: 0 })).toEqual(['balance']);
  });

  it('refuses a string carrying more decimals than its column', async () => {
    // Silently altering what somebody typed is the whole failure this surface exists to
    // avoid, so a third decimal is a 400 rather than a rounding.
    expect(await accepted(AddBalanceDto, { balance: '33.333' })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: '33.33' })).toEqual([]);
  });

  it('refuses what is not an amount, and what is wider than its column', async () => {
    expect(await accepted(AddBalanceDto, { balance: 'beaucoup' })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: '12 345.67' })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: '1,50' })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: true })).toEqual(['balance']);
    // Decimal(38,2) holds 36 integer digits. Without this bound, wider than that travels
    // all the way to PostgreSQL and comes back as a numeric overflow: a 500 for a bad body.
    expect(await accepted(AddBalanceDto, { balance: '9'.repeat(36) })).toEqual([]);
    expect(await accepted(AddBalanceDto, { balance: '9'.repeat(37) })).toEqual(['balance']);
  });

  it('keeps the eighteen decimals of a quantity written as a string', async () => {
    const exact = '0.123456789012345678';
    const { refused, body } = await through(AddHoldingDto, {
      isin: 'ZZTESTETF018',
      quantity: exact,
    });
    expect(refused).toEqual([]);
    expect(body.quantity).toBe(exact);
  });

  it('refuses the same quantity as a number, and shows what it would have lost', async () => {
    // The measurement, kept as a test rather than as a sentence: this is exactly what a
    // form that accepted the number would store. Read
    // through JSON.parse because the literal itself is what eslint's no-loss-of-precision
    // refuses to let anybody type, which is the whole point being made here.
    const asNumber = JSON.parse('{"q":0.123456789012345678}').q as number;
    expect(await accepted(AddHoldingDto, { isin: 'ZZTESTETF018', quantity: asNumber })).toEqual([
      'quantity',
    ]);
    // What it had already lost by the time the pipe saw it: three digits gone in
    // JSON.parse, before any decorator could have rounded anything.
    expect(String(asNumber)).toBe('0.12345678901234568');
  });

  it("applies the same shapes to the line's three other fields", async () => {
    expect(
      await accepted(AddHoldingDto, {
        isin: 'ZZTESTETF018',
        quantity: '1',
        costBasis: '-1.00',
      }),
    ).toEqual(['costBasis']);
    expect(
      await accepted(AddHoldingDto, { isin: 'ZZTESTETF018', quantity: '1', feesTotal: '1.005' }),
    ).toEqual(['feesTotal']);
    expect(
      await accepted(AddHoldingDto, { isin: 'ZZTESTETF018', quantity: '1', ter: '101' }),
    ).toEqual(['ter']);
    expect(
      await accepted(AddHoldingDto, { isin: 'ZZTESTETF018', quantity: '1', ter: '0.1234' }),
    ).toEqual([]);
  });

  it('refuses a signed quantity on a crypto line', async () => {
    expect(await accepted(AddCryptoHoldingDto, { symbol: 'SOL', quantity: '-2' })).toEqual([
      'quantity',
    ]);
    expect(await accepted(AddCryptoHoldingDto, { symbol: 'SOL', quantity: '2.5' })).toEqual([]);
  });

  it("holds the account's own three amounts to the same rule", async () => {
    expect(await accepted(PatchAccountDto, { costBasis: 4000 })).toEqual(['costBasis']);
    expect(await accepted(PatchAccountDto, { costBasis: '4000.00' })).toEqual([]);
    expect(await accepted(PatchAccountDto, { costBasis: '4000.001' })).toEqual(['costBasis']);
    expect(await accepted(PatchAccountDto, { loanOriginalPrincipal: '-1' })).toEqual([
      'loanOriginalPrincipal',
    ]);
    // A nominal annual rate above 100 % is a typo far more often than it is a loan.
    expect(await accepted(PatchAccountDto, { loanRatePct: '3.1500' })).toEqual([]);
    expect(await accepted(PatchAccountDto, { loanRatePct: '101' })).toEqual(['loanRatePct']);
    // The counts beside them are not money and stay numbers.
    expect(await accepted(PatchAccountDto, { areaSqm: 78, builtYear: 1974 })).toEqual([]);
  });

  it('refuses a number on the repair route too', async () => {
    // This one always refused it. Kept because the ten fields that did not now behave
    // the same way, and a test that only pinned the fields that changed would not show
    // that the surface is uniform.
    expect(await accepted(PatchHoldingDto, { quantity: 12 })).toEqual(['quantity']);
  });
});

describe('What the column really receives', () => {
  it('writes the balance exactly as it was typed', async () => {
    const db = world();
    const { body } = await through(AddBalanceDto, { balance: '-1234.56', date: '2026-03-02' });
    await service(db).addBalance(me, 'acc-livret', body);
    expect(db.rows('manualBalance')[0]).toMatchObject({ balance: '-1234.56', currency: 'EUR' });
  });

  it('writes the held line with its eighteen decimals and its cost basis', async () => {
    const db = world();
    const { body } = await through(AddHoldingDto, {
      isin: 'ZZTESTETF018',
      quantity: '0.123456789012345678',
      costBasis: '15000.00',
      feesTotal: '12.50',
      ter: '0.2200',
    });
    await service(db).addHolding(me, 'acc-pea', body);
    expect(db.rows('holding')[0]).toMatchObject({
      quantity: '0.123456789012345678',
      costBasis: '15000.00',
      feesTotal: '12.50',
    });
    // The TER belongs to the fund and is written on the asset, as a string all the same.
    expect(db.rows('asset')[0]).toMatchObject({ ter: '0.2200' });
  });

  it('writes the crypto line without going back through String() on a number', async () => {
    const db = world();
    const { body } = await through(AddCryptoHoldingDto, {
      symbol: 'sol',
      quantity: '12.345678901234567891',
      costBasis: '900.00',
    });
    expect(body.quantity).toBe('12.345678901234567891');
    await service(db).addCryptoHolding(me, 'acc-wallet', body);
    // The eighteen decimals the column keeps, none of them representable together in a
    // double: the service passes the string on instead of calling String() on a number.
    expect(db.rows('holding')[0]).toMatchObject({
      quantity: '12.345678901234567891',
      costBasis: '900.00',
    });
  });
});

/**
 * A second line of a security the account already holds, which the two doors answer
 * differently on purpose.
 *
 * In the application somebody is looking at what they hold, and a second dated entry lot
 * of one fund is an ordinary portfolio, so it is written. Behind an API key nobody is
 * looking: a client that repeats itself after a dropped connection sends exactly what a
 * reader buying twice sends, and four such calls on one measured account turned 1 643 EUR
 * declared into 3 604 EUR displayed. So that door refuses, and says what is already there
 * rather than merging, which would hide the first line.
 */
describe('A security the account already holds', () => {
  const line = { isin: 'ZZTESTETF018', quantity: '12.5', entryDate: '2026-01-02' };

  it('is refused on the key surface, named by its quantity and its entry day', async () => {
    const db = world();
    const { body } = await through(AddHoldingDto, line);
    await service(db).addHolding(me, 'acc-pea', body, true);

    const refused = service(db).addHolding(me, 'acc-pea', body, true);
    await expect(refused).rejects.toBeInstanceOf(ConflictException);
    // What the caller has to be able to relay to somebody who never saw the account.
    // Asserted on the figures rather than on the sentence, which is written in the
    // reader's language.
    await expect(refused).rejects.toThrow(/ZZTESTETF018/);
    await expect(refused).rejects.toThrow(/12\.5 \(2026-01-02\)/);
    // And nothing was written: the refusal lands before the TER and before the create.
    expect(db.rows('holding')).toHaveLength(1);
  });

  it('is written through the application route, where the second lot is legitimate', async () => {
    const db = world();
    const { body } = await through(AddHoldingDto, line);
    await service(db).addHolding(me, 'acc-pea', body);
    await service(db).addHolding(me, 'acc-pea', body);
    expect(db.rows('holding')).toHaveLength(2);
  });
});
