import { describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FakePrisma } from '../common/fake-prisma';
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

function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
  db.seed('account', [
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

function controller(db: FakePrisma) {
  const service = new AccountsService(
    db.client(),
    unreachable,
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

const account = (db: FakePrisma) => db.rows('account').find((a) => a.id === 'acc-courant')!;

/** The names of the fields the DTO refused, which is what a 400 would be built from. */
async function refusals(body: Partial<Record<keyof PatchAccountDto, unknown>>): Promise<string[]> {
  const errors = await validate(plainToInstance(PatchAccountDto, body));
  return errors.map((e) => e.property);
}

describe('Les identifiants bancaires d un compte', () => {
  it('accepte un IBAN et un BIC bien formes, quelle que soit la frappe', async () => {
    expect(await refusals({ iban: IBAN, bic: BIC })).toEqual([]);
    expect(
      await refusals({ iban: 'fr76 0000 0000 0012 3456 7890 134', bic: 'touc fr 0p' }),
    ).toEqual([]);
  });

  it('refuse un IBAN dont la cle de controle ne tombe pas juste', async () => {
    // One digit off the IBAN above. Right country, right length, right shape.
    expect(await refusals({ iban: 'FR7600000000001234567890135' })).toEqual(['iban']);
  });

  it('refuse un BIC d une longueur qui n existe pas', async () => {
    // Nine characters: eight and eleven are the two forms ISO 9362 defines.
    expect(await refusals({ bic: 'TOUCFR0PX' })).toEqual(['bic']);
  });

  it('accepte la chaine vide, qui est la facon d effacer les autres champs texte', async () => {
    expect(await refusals({ iban: '', bic: '' })).toEqual([]);
  });

  it('stocke un IBAN sous une seule forme, quelle que soit celle qui est tapee', async () => {
    const db = world();
    await controller(db).patch(me, 'acc-courant', {
      iban: 'fr76 0000 0000 0012 3456 7890 134',
      bic: 'touc fr 0p xxx',
    });
    expect(account(db)).toMatchObject({ iban: IBAN, bic: BIC });
  });

  it('efface sur une chaine vide, et laisse la colonne tranquille sur une cle absente', async () => {
    const db = world();
    const api = controller(db);
    await api.patch(me, 'acc-courant', { iban: IBAN, bic: BIC });

    // The name alone: neither identifier is in the body, so neither moves.
    await api.patch(me, 'acc-courant', { name: 'Compte joint' });
    expect(account(db)).toMatchObject({ name: 'Compte joint', iban: IBAN, bic: BIC });

    await api.patch(me, 'acc-courant', { iban: '', bic: '' });
    expect(account(db)).toMatchObject({ iban: null, bic: null });
  });

  it('ne touche a rien d autre du compte en ecrivant un IBAN', async () => {
    const db = world();
    await controller(db).patch(me, 'acc-courant', { iban: IBAN });
    expect(account(db)).toMatchObject({
      name: 'Compte courant',
      type: 'checking',
      currency: 'EUR',
      institution: 'Banque du Toucan',
      bic: null,
    });
  });
});
