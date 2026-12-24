import { describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { PatchAccountDto } from './dto';

/**
 * The IBAN and the BIC an account may carry: what the route refuses, what it stores, and
 * what it does not touch.
 *
 * Two halves, and both matter. The DTO decides what is a bank identifier at all, and its
 * answer runs a checksum rather than a shape: a single mistyped digit is the failure this
 * field exists to prevent, and it looks exactly like a correct IBAN to a regex. The
 * service decides what reaches the column, and its answer is one normal form, because
 * an IBAN typed in the groups a bank prints it in and the same IBAN typed without spaces
 * are one account and must not be two strings.
 *
 * Neither is required, anywhere: an account with no IBAN is an ordinary account, so an
 * absent key leaves the column alone and an empty string clears it. That is the same
 * contract every other optional text field on this route has, held here by name.
 */

const USER = 'user-1';
/** A well-formed French IBAN and the BIC of a bank, as a reader would type them. */
const IBAN = 'FR7600000000001234567890134';
const BIC = 'TOUCFR0PXXX';

async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [
    {
      id: 'acc-courant',
      userId: USER,
      name: 'Compte courant',
      type: 'checking',
      currency: 'EUR',
      institution: 'Banque du Toucan',
      iban: null,
      bic: null,
    },
  ]);
  return db;
}

const me = { id: USER } as never;
const unreachable = null as never;

function controller(db: TestDatabase) {
  const service = new AccountsService(
    db.db,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
  );
  const snapshots = { runForUser: vi.fn(), backfillForUser: vi.fn(), rewriteFrom: vi.fn() };
  return new AccountsController(service, unreachable, unreachable, snapshots as never);
}

const account = async (db: TestDatabase) =>
  (await db.db.orm.public.Account.where({ id: 'acc-courant' }).first())!;

/** The names of the fields the DTO refused, which is what a 400 would be built from. */
async function refusals(body: Partial<Record<keyof PatchAccountDto, unknown>>): Promise<string[]> {
  const errors = await validate(plainToInstance(PatchAccountDto, body));
  return errors.map((e) => e.property);
}

describe("An account's bank identifiers", () => {
  it('accepts a well-formed IBAN and BIC, however they are typed', async () => {
    expect(await refusals({ iban: IBAN, bic: BIC })).toEqual([]);
    expect(
      await refusals({ iban: 'fr76 0000 0000 0012 3456 7890 134', bic: 'touc fr 0p' }),
    ).toEqual([]);
  });

  it('refuses an IBAN whose checksum does not come out right', async () => {
    // One digit off the IBAN above. Right country, right length, right shape.
    expect(await refusals({ iban: 'FR7600000000001234567890135' })).toEqual(['iban']);
  });

  it('refuses a BIC of a length that does not exist', async () => {
    // Nine characters: eight and eleven are the two forms ISO 9362 defines.
    expect(await refusals({ bic: 'TOUCFR0PX' })).toEqual(['bic']);
  });

  it('accepts the empty string, which is how the other text fields are cleared', async () => {
    expect(await refusals({ iban: '', bic: '' })).toEqual([]);
  });

  it('stores an IBAN in one form, whichever one is typed', async () => {
    const db = await world();
    await controller(db).patch(me, 'acc-courant', {
      iban: 'fr76 0000 0000 0012 3456 7890 134',
      bic: 'touc fr 0p xxx',
    });
    expect(await account(db)).toMatchObject({ iban: IBAN, bic: BIC });
  });

  it('clears on an empty string, and leaves the column alone on an absent key', async () => {
    const db = await world();
    const api = controller(db);
    await api.patch(me, 'acc-courant', { iban: IBAN, bic: BIC });

    // The name alone: neither identifier is in the body, so neither moves.
    await api.patch(me, 'acc-courant', { name: 'Compte joint' });
    expect(await account(db)).toMatchObject({ name: 'Compte joint', iban: IBAN, bic: BIC });

    await api.patch(me, 'acc-courant', { iban: '', bic: '' });
    expect(await account(db)).toMatchObject({ iban: null, bic: null });
  });

  it('touches nothing else on the account while writing an IBAN', async () => {
    const db = await world();
    await controller(db).patch(me, 'acc-courant', { iban: IBAN });
    expect(await account(db)).toMatchObject({
      name: 'Compte courant',
      type: 'checking',
      currency: 'EUR',
      institution: 'Banque du Toucan',
      bic: null,
    });
  });
});
