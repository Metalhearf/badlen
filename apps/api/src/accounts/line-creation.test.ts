import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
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
 * The routes that repair a line have been taking decimal strings since the night they
 * were written (line-repair.test.ts proves it); the routes that create the same lines
 * were still taking JSON numbers, so a quantity of coins lost its last digits on the way
 * in and the repair form existed to fix a line the add form had already rounded. The
 * account's own three amounts sat on the wrong side of that too, on `PATCH /accounts/:id`,
 * which repairs rather than creates, and they are held to the same rule below.
 *
 * Two forms are accepted here and they are not equal: a string is what somebody typed
 * and lands untouched, a number is the older form and is spelled out as the decimal
 * that double really is. The tests below pin both, including what the number form
 * loses, so nobody has to guess which one to send.
 */

const USER = 'user-1';

function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
  db.seed('account', [
    { id: 'acc-livret', userId: USER, name: 'Livret A', type: 'savings', currency: 'EUR' },
    { id: 'acc-pea', userId: USER, name: 'PEA', type: 'pea', currency: 'EUR' },
    { id: 'acc-wallet', userId: USER, name: 'Ledger', type: 'crypto_wallet', currency: 'EUR' },
  ]);
  db.seed('asset', [
    {
      id: 'asset-cw8',
      userId: USER,
      name: 'MSCI World',
      kind: 'etf',
      isin: 'LU1681043599',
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

describe('Ce qu une route de creation accepte comme montant', () => {
  it('prend le solde ecrit en chaine decimale, tel quel', async () => {
    const { refused, body } = await through(AddBalanceDto, { balance: '12345.67' });
    expect(refused).toEqual([]);
    expect(body.balance).toBe('12345.67');
  });

  it('prend encore un nombre JSON, en l ecrivant comme le decimal qu il est', async () => {
    // The form every script written against this API before today sends. It is not
    // refused, because refusing it would break those callers; it is written out here
    // instead of being handed to Prisma as a float.
    expect((await through(AddBalanceDto, { balance: 12345.67 })).body.balance).toBe('12345.67');
    // Without this, `String(1e-7)` is "1e-7", which no decimal column accepts.
    expect((await through(AddBalanceDto, { balance: 0.0000001 })).body.balance).toBe('0');
    expect((await through(AddBalanceDto, { balance: -250 })).body.balance).toBe('-250');
  });

  it('arrondit le nombre a ce que la colonne garde, et refuse la chaine qui deborde', async () => {
    // The asymmetry is deliberate: a number has already lost its exactness on the wire
    // and PostgreSQL would round it anyway, so the rounding happens where it is visible.
    // A string is what somebody typed, and silently altering it is the whole failure.
    expect((await through(AddBalanceDto, { balance: 33.333 })).body.balance).toBe('33.33');
    expect((await through(AddBalanceDto, { balance: 0.005 })).body.balance).toBe('0.01');
    expect(await accepted(AddBalanceDto, { balance: '33.333' })).toEqual(['balance']);
  });

  it('refuse ce qui n est pas un montant, et ce qui est plus large que sa colonne', async () => {
    expect(await accepted(AddBalanceDto, { balance: 'beaucoup' })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: '12 345.67' })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: '1,50' })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: true })).toEqual(['balance']);
    // Decimal(38,2) holds 36 integer digits. Wider than that used to travel all the way
    // to PostgreSQL and come back as a numeric overflow, which is a 500 for a bad body.
    expect(await accepted(AddBalanceDto, { balance: '9'.repeat(36) })).toEqual([]);
    expect(await accepted(AddBalanceDto, { balance: '9'.repeat(37) })).toEqual(['balance']);
  });

  it('garde les dix-huit decimales d une quantite ecrite en chaine', async () => {
    const exact = '0.123456789012345678';
    const { refused, body } = await through(AddHoldingDto, {
      isin: 'LU1681043599',
      quantity: exact,
    });
    expect(refused).toEqual([]);
    expect(body.quantity).toBe(exact);
  });

  it('montre ce que la meme quantite perd quand elle arrive en nombre', async () => {
    // The measurement, kept as a test rather than as a sentence: this is exactly what
    // the add form used to store, and what the repair form existed to correct. Written
    // through JSON.parse because the literal itself is what eslint's no-loss-of-precision
    // refuses to let anybody type, which is the whole point being made here.
    const { body } = await through(AddHoldingDto, {
      isin: 'LU1681043599',
      quantity: JSON.parse('{"q":0.123456789012345678}').q as number,
    });
    expect(body.quantity).toBe('0.12345678901234568');
    expect(body.quantity).not.toBe('0.123456789012345678');
  });

  it('applique les memes formes aux trois autres champs d une ligne', async () => {
    expect(
      await accepted(AddHoldingDto, {
        isin: 'LU1681043599',
        quantity: '1',
        costBasis: '-1.00',
      }),
    ).toEqual(['costBasis']);
    expect(
      await accepted(AddHoldingDto, { isin: 'LU1681043599', quantity: '1', feesTotal: '1.005' }),
    ).toEqual(['feesTotal']);
    expect(
      await accepted(AddHoldingDto, { isin: 'LU1681043599', quantity: '1', ter: '101' }),
    ).toEqual(['ter']);
    expect(
      await accepted(AddHoldingDto, { isin: 'LU1681043599', quantity: '1', ter: '0.1234' }),
    ).toEqual([]);
  });

  it('refuse une quantite signee sur une ligne crypto', async () => {
    expect(await accepted(AddCryptoHoldingDto, { symbol: 'SOL', quantity: '-2' })).toEqual([
      'quantity',
    ]);
    expect(await accepted(AddCryptoHoldingDto, { symbol: 'SOL', quantity: '2.5' })).toEqual([]);
  });

  it('tient les trois montants du compte lui-meme a la meme regle', async () => {
    expect((await through(PatchAccountDto, { costBasis: 4000 })).body.costBasis).toBe('4000');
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

  it('laisse les routes de reparation refuser un nombre, elles', async () => {
    // The decision of the night this route was written, re-pinned here because the
    // fields that used to arrive as JSON numbers now accept what it refuses, and the
    // difference is the point. Not a creation-versus-repair rule, in either direction:
    // the account edit route just above takes a number, and the route that creates an
    // operation refuses one (decimal-input.test.ts pins the ten that tolerate one).
    expect(await accepted(PatchHoldingDto, { quantity: 12 })).toEqual(['quantity']);
  });
});

describe('Ce que la colonne recoit vraiment', () => {
  it('ecrit le solde exactement comme il a ete tape', async () => {
    const db = world();
    const { body } = await through(AddBalanceDto, { balance: '-1234.56', date: '2026-03-02' });
    await service(db).addBalance(me, 'acc-livret', body);
    expect(db.rows('manualBalance')[0]).toMatchObject({ balance: '-1234.56', currency: 'EUR' });
  });

  it('ecrit la ligne detenue avec ses dix-huit decimales et son prix de revient', async () => {
    const db = world();
    const { body } = await through(AddHoldingDto, {
      isin: 'LU1681043599',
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

  it('ecrit la ligne crypto sans repasser par String() sur un nombre', async () => {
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
