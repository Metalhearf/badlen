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
 * One form, since 2026-08-03: the decimal string, which lands in its column exactly as
 * typed. A JSON number is refused rather than accepted and quantized, which is what these
 * ten fields did until then; the measurement kept below says what that cost, and it is
 * the reason the repair form existed to correct a line the add form had already rounded.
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

  it('refuse le meme solde ecrit en nombre JSON', async () => {
    // The form a script written against this API before the string arrived would send.
    // It used to be accepted and spelled out as the decimal that double really is; it is
    // refused now, while the application is private and every caller is the maintainer's own.
    expect(await accepted(AddBalanceDto, { balance: 12345.67 })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: 0.0000001 })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: -250 })).toEqual(['balance']);
    // Zero too: a falsy number is still a number, and a guard written on truthiness
    // would let this one through.
    expect(await accepted(AddBalanceDto, { balance: 0 })).toEqual(['balance']);
  });

  it('refuse la chaine qui porte plus de decimales que sa colonne', async () => {
    // Silently altering what somebody typed is the whole failure this surface exists to
    // avoid, so a third decimal is a 400 rather than a rounding.
    expect(await accepted(AddBalanceDto, { balance: '33.333' })).toEqual(['balance']);
    expect(await accepted(AddBalanceDto, { balance: '33.33' })).toEqual([]);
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

  it('refuse la meme quantite en nombre, et montre ce qu elle aurait perdu', async () => {
    // The measurement, kept as a test rather than as a sentence: this is exactly what
    // the add form used to store, and what the repair form existed to correct. Read
    // through JSON.parse because the literal itself is what eslint's no-loss-of-precision
    // refuses to let anybody type, which is the whole point being made here.
    const asNumber = JSON.parse('{"q":0.123456789012345678}').q as number;
    expect(await accepted(AddHoldingDto, { isin: 'LU1681043599', quantity: asNumber })).toEqual([
      'quantity',
    ]);
    // What it had already lost by the time the pipe saw it: three digits gone in
    // JSON.parse, before any decorator could have rounded anything.
    expect(String(asNumber)).toBe('0.12345678901234568');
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

  it('refuse un nombre sur la route de reparation aussi', async () => {
    // This one always refused it. Kept because the ten fields that did not now behave
    // the same way, and a test that only pinned the fields that changed would not show
    // that the surface is uniform.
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
