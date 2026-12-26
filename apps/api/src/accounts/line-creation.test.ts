import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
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

async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [
    { id: 'acc-livret', userId: USER, name: 'Livret A', type: 'savings', currency: 'EUR' },
    { id: 'acc-pea', userId: USER, name: 'PEA', type: 'pea', currency: 'EUR' },
    { id: 'acc-wallet', userId: USER, name: 'Grimoire', type: 'crypto_wallet', currency: 'EUR' },
  ]);
  await db.seed('Asset', [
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

/** The rows of a table as PostgreSQL prints them: a numeric column at its own scale. */
const column = (db: TestDatabase, table: 'ManualBalance' | 'Holding' | 'Asset') =>
  db.sql(`SELECT * FROM "${table}" ORDER BY "createdAt", id`);
const lines = (db: TestDatabase) => db.db.orm.public.Holding.all();
const unreachable = null as never;

/** The service, with the one source a creation route can still reach stubbed silent. */
function service(db: TestDatabase) {
  const etfPrice = { getQuote: vi.fn().mockResolvedValue({ price: 512.4, currency: 'EUR' }) };
  return new AccountsService(
    db.db,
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
    const db = await world();
    const { body } = await through(AddBalanceDto, { balance: '-1234.56', date: '2026-03-02' });
    await service(db).addBalance(me, 'acc-livret', body);
    expect((await column(db, 'ManualBalance'))[0]).toMatchObject({
      balance: '-1234.56',
      currency: 'EUR',
    });
  });

  it('writes the held line with its eighteen decimals and its cost basis', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, {
      isin: 'ZZTESTETF018',
      quantity: '0.123456789012345678',
      costBasis: '15000.00',
      feesTotal: '12.50',
      ter: '0.2200',
    });
    await service(db).addHolding(me, 'acc-pea', body);
    expect((await column(db, 'Holding'))[0]).toMatchObject({
      quantity: '0.123456789012345678',
      costBasis: '15000.00',
      feesTotal: '12.50',
    });
    // The TER belongs to the fund and is written on the asset, as a string all the same.
    expect((await column(db, 'Asset'))[0]).toMatchObject({ ter: '0.2200' });
  });

  it('writes the crypto line without going back through String() on a number', async () => {
    const db = await world();
    const { body } = await through(AddCryptoHoldingDto, {
      symbol: 'sol',
      quantity: '12.345678901234567891',
      costBasis: '900.00',
    });
    expect(body.quantity).toBe('12.345678901234567891');
    await service(db).addCryptoHolding(me, 'acc-wallet', body);
    // The eighteen decimals the column keeps, none of them representable together in a
    // double: the service passes the string on instead of calling String() on a number.
    expect((await column(db, 'Holding'))[0]).toMatchObject({
      quantity: '12.345678901234567891',
      costBasis: '900.00',
    });
  });
});

/**
 * Buying again a security the account already holds, which the two doors answer
 * differently on purpose.
 *
 * In the application somebody is looking at what they hold, so a second dated entry lot
 * of one fund is written without a question. Behind an API key nobody is looking: a
 * client that repeats itself after a dropped connection sends exactly what a reader
 * buying twice sends, and four such calls on one measured account turned a declared
 * amount into more than twice itself on screen. So that door counts instead of trusting,
 * the way the restore counts lots and the import counts operations: a purchase is named
 * by its entry day, quantity, cost and fees, and the account is brought to as many lines
 * of that fingerprint as the call claims.
 */
describe('A security the account already holds', () => {
  const line = { isin: 'ZZTESTETF018', quantity: '12.5', entryDate: '2026-01-02' };
  const later = { isin: 'ZZTESTETF018', quantity: '4', entryDate: '2026-03-09' };

  it('writes a further purchase on the key surface', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, line);
    await service(db).addHolding(me, 'acc-pea', body, true);

    const { body: second } = await through(AddHoldingDto, later);
    await service(db).addHolding(me, 'acc-pea', second, true);
    expect(await lines(db)).toHaveLength(2);
  });

  it('writes the same call once, however many times it arrives', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, line);
    const first = await service(db).addHolding(me, 'acc-pea', body, true);
    const again = await service(db).addHolding(me, 'acc-pea', body, true);
    const thrice = await service(db).addHolding(me, 'acc-pea', body, true);

    expect(await lines(db)).toHaveLength(1);
    // The repeat answers with the line that is there rather than with a new id, so a
    // caller that keeps the answer keeps pointing at the purchase it made.
    expect(again.id).toBe(first.id);
    expect(thrice.id).toBe(first.id);
  });

  it('counts the quantity as it was typed and as the column reads it back', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, { ...line, quantity: '12.5' });
    await service(db).addHolding(me, 'acc-pea', body, true);
    // What a column of eighteen decimals hands back for the same purchase. Through
    // Decimal the two are one fingerprint; compared as text they would be two.
    expect((await column(db, 'Holding'))[0]).toMatchObject({ quantity: '12.500000000000000000' });

    await service(db).addHolding(me, 'acc-pea', body, true);
    expect(await lines(db)).toHaveLength(1);
  });

  it('writes a second identical purchase only when the call declares its rank', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, line);
    await service(db).addHolding(me, 'acc-pea', body, true);

    const { body: declared } = await through(AddHoldingDto, { ...line, occurrence: 2 });
    await service(db).addHolding(me, 'acc-pea', declared, true);
    expect(await lines(db)).toHaveLength(2);

    // And that call is itself replayable: the account already carries 2 of them.
    await service(db).addHolding(me, 'acc-pea', declared, true);
    expect(await lines(db)).toHaveLength(2);
  });

  it('refuses a rank beyond the next one rather than writing one line per attempt', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, { ...line, occurrence: 3 });
    const refused = service(db).addHolding(me, 'acc-pea', body, true);
    await expect(refused).rejects.toBeInstanceOf(ConflictException);
    await expect(refused).rejects.toThrow(/3/);
    expect(await lines(db)).toHaveLength(0);
  });

  it('refuses a rank below 1, or not whole, at the door', async () => {
    expect(await accepted(AddHoldingDto, { ...line, occurrence: 0 })).toEqual(['occurrence']);
    expect(await accepted(AddHoldingDto, { ...line, occurrence: 1.5 })).toEqual(['occurrence']);
    expect(await accepted(AddHoldingDto, { ...line, occurrence: '2' })).toEqual(['occurrence']);
  });

  it('still refuses a purchase with no entry day, named by what is there', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, line);
    await service(db).addHolding(me, 'acc-pea', body, true);

    const { body: dateless } = await through(AddHoldingDto, {
      isin: 'ZZTESTETF018',
      quantity: '12.5',
    });
    const refused = service(db).addHolding(me, 'acc-pea', dateless, true);
    await expect(refused).rejects.toBeInstanceOf(ConflictException);
    // What the caller has to be able to relay to somebody who never saw the account.
    // Asserted on the figures rather than on the sentence, which is written in the
    // reader's language.
    await expect(refused).rejects.toThrow(/ZZTESTETF018/);
    await expect(refused).rejects.toThrow(/12\.5 \(2026-01-02\)/);
    // And nothing was written: the refusal lands before the TER and before the create.
    expect(await lines(db)).toHaveLength(1);
  });

  /**
   * Regression: the 409 asked for an entry day only when the security was
   * already held, so a key without `positions:read` could tell which ISINs an account holds.
   * Such a key is now asked for the day on every call, held or not.
   */
  it('asks a key that may not read the lines for an entry day whether or not the security is held', async () => {
    const { body: dateless } = await through(AddHoldingDto, { isin: line.isin, quantity: '1' });
    const answers: string[] = [];
    for (const held of [false, true]) {
      const db = await world();
      if (held) {
        const { body } = await through(AddHoldingDto, { ...line, costBasis: '500' });
        await service(db).addHolding(me, 'acc-pea', body, true);
      }
      const before = (await lines(db)).length;
      const refused = service(db).addHolding(me, 'acc-pea', dateless, true, false);
      await expect(refused).rejects.toBeInstanceOf(BadRequestException);
      await expect(refused).rejects.toThrow(/entryDate/);
      await expect(refused).rejects.not.toThrow(/12\.5|2026-01-02/);
      answers.push(
        await refused.then(
          () => '',
          (e: Error) => e.message,
        ),
      );
      expect(await lines(db)).toHaveLength(before);
    }
    expect(answers[0]).toBe(answers[1]);
  });

  it('echoes to a key that may not read the lines only what it sent', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, { ...line, costBasis: '500' });
    await service(db).addHolding(me, 'acc-pea', body, true);
    const again = await service(db).addHolding(me, 'acc-pea', body, true, false);
    expect(Object.keys(again).sort()).toEqual(
      ['accountId', 'assetId', 'costBasis', 'entryDate', 'feesTotal', 'id', 'quantity'].sort(),
    );
    expect(await lines(db)).toHaveLength(1);
  });

  /** Regression: the upsert's stored row said whether a balance existed that day, and when it was entered. */
  it('answers a key that may not read the accounts with what it sent, not the stored row', async () => {
    const db = await world();
    const { body } = await through(AddBalanceDto, { balance: '100.00', date: '2026-03-02' });
    await service(db).addBalance(me, 'acc-livret', body);
    const { body: again } = await through(AddBalanceDto, { balance: '250.00', date: '2026-03-02' });
    const answer = await service(db).setBalance(me, 'acc-livret', again, false);
    expect(Object.keys(answer).sort()).toEqual(['accountId', 'balance', 'currency', 'date']);
    expect(String(answer.balance)).toBe('250');
    expect((await column(db, 'ManualBalance'))[0]).toMatchObject({ balance: '250.00' });
  });

  it('answers a key that may not read the lines the same, however many match', async () => {
    const answers: string[] = [];
    for (const held of [0, 1, 2, 5]) {
      const db = await world();
      const { body } = await through(AddHoldingDto, line);
      for (let i = 1; i <= held; i++) {
        const { body: nth } = await through(AddHoldingDto, { ...line, occurrence: i });
        await service(db).addHolding(me, 'acc-pea', nth, true);
      }
      const first = await service(db).addHolding(me, 'acc-pea', body, true, false);
      const answer = [Object.keys(first).sort().join()];
      for (const occurrence of [2, 3, 7]) {
        const { body: nth } = await through(AddHoldingDto, { ...line, occurrence });
        const refused = service(db).addHolding(me, 'acc-pea', nth, true, false);
        await expect(refused).rejects.toBeInstanceOf(ForbiddenException);
        answer.push(
          await refused.then(
            () => '',
            (e: Error) => e.message,
          ),
        );
      }
      answers.push(JSON.stringify(answer));
    }
    expect(new Set(answers).size).toBe(1);
  });

  it('is written through the application route, where the second lot is legitimate', async () => {
    const db = await world();
    const { body } = await through(AddHoldingDto, line);
    await service(db).addHolding(me, 'acc-pea', body);
    await service(db).addHolding(me, 'acc-pea', body);
    expect(await lines(db)).toHaveLength(2);
  });
});
