import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TRANSACTION_NOTE_MAX_LENGTH } from '@badlen/shared';
import { FakePrisma } from '../common/fake-prisma';
import { TransactionsService } from './transactions.service';
import { CreateTransactionDto, PatchTransactionDto } from './dto';

/**
 * The one free-text column on an operation, and the only one nothing but a person can
 * fill: what the reader knows and their bank does not.
 *
 * Two things are worth holding here. The first is that "no note" has exactly one
 * representation. A column that could hold both `null` and `''` would read as annotated to
 * every `!== null` in the codebase and would print a blank line on screen, and clearing the
 * box is precisely how a reader deletes a note, so blank text has to land on the same value
 * as an explicit null. The second is that the note is reachable at all: a column the edit
 * DTO does not declare comes back a 400 with `forbidNonWhitelisted`, which is how three
 * other columns on this row are deliberately frozen.
 */

const USER = 'user-1';

function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'skipper@example.test' }]);
  db.seed('account', [{ id: 'acc', userId: USER, name: 'Compte courant', currency: 'EUR' }]);
  return db;
}

function service(db: FakePrisma) {
  return new TransactionsService(db.client());
}

const entry = (note?: string | null): CreateTransactionDto =>
  ({
    accountId: 'acc',
    date: '2026-07-14',
    amount: '-42.00',
    label: 'Restaurant Le Comptoir',
    ...(note === undefined ? {} : { note }),
  }) as CreateTransactionDto;

/** What the pipe would refuse, as the property names it names back. */
async function refused(dto: object): Promise<string[]> {
  const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  return errors.map((e) => e.property).sort();
}

describe('la note libre sur une operation', () => {
  it('est enregistree a la saisie et relue telle quelle', async () => {
    const db = world();

    const row = await service(db).create(USER, entry('Diner avec Camille, elle me rembourse'));

    expect(row.note).toBe('Diner avec Camille, elle me rembourse');
    const page = await service(db).page(USER);
    expect(page.rows[0]!.note).toBe('Diner avec Camille, elle me rembourse');
  });

  it("vaut null quand le lecteur n'a rien ecrit", async () => {
    const db = world();

    const row = await service(db).create(USER, entry());

    expect(row.note).toBeNull();
  });

  it("s'ecrit et se corrige par l'edition, comme les autres colonnes", async () => {
    const db = world();
    const svc = service(db);
    const row = await svc.create(USER, entry());

    const written = await svc.update(USER, row.id, { note: 'Quittance recue' });
    expect(written.note).toBe('Quittance recue');

    const corrected = await svc.update(USER, row.id, { note: 'Quittance recue le 3' });
    expect(corrected.note).toBe('Quittance recue le 3');
  });

  it('laisse la note tranquille quand une edition ne la nomme pas', async () => {
    const db = world();
    const svc = service(db);
    const row = await svc.create(USER, entry('A verifier'));

    const after = await svc.update(USER, row.id, { label: 'Restaurant, midi' });

    expect(after.note).toBe('A verifier');
  });

  /**
   * The three ways a reader can mean "no note", all landing on the one value the column
   * holds for it. An empty string stored as such would be a note as far as every reader of
   * this field is concerned, and a blank line on the screen.
   */
  it.each([
    ['un null explicite', null],
    ['une chaine vide', ''],
    ['des espaces seuls', '   '],
  ])('efface la note quand on envoie %s', async (_case, sent) => {
    const db = world();
    const svc = service(db);
    const row = await svc.create(USER, entry('A supprimer'));

    const after = await svc.update(USER, row.id, { note: sent });

    expect(after.note).toBeNull();
  });

  it('enleve les bords du texte plutot que de les garder', async () => {
    const db = world();
    const svc = service(db);

    const row = await svc.create(USER, entry('  Facture 2026-114  '));

    expect(row.note).toBe('Facture 2026-114');
  });

  it("refuse d'ecrire la note d'une operation qui n'est pas la sienne", async () => {
    const db = world();
    db.seed('user', [{ id: 'someone-else', email: 'autre@example.test' }]);
    const row = await service(db).create(USER, entry());

    await expect(
      service(db).update('someone-else', row.id, { note: 'Detourne' }),
    ).rejects.toThrow();
  });

  describe('ce que le formulaire accepte', () => {
    it('accepte la note a la saisie comme a l edition', async () => {
      expect(await refused(plainToInstance(CreateTransactionDto, entry('Une note')))).toEqual([]);
      expect(await refused(plainToInstance(PatchTransactionDto, { note: 'Une note' }))).toEqual([]);
      expect(await refused(plainToInstance(PatchTransactionDto, { note: null }))).toEqual([]);
    });

    it('refuse une note plus longue que ce que la colonne annonce', async () => {
      const tooLong = 'a'.repeat(TRANSACTION_NOTE_MAX_LENGTH + 1);
      const limit = 'a'.repeat(TRANSACTION_NOTE_MAX_LENGTH);

      expect(await refused(plainToInstance(PatchTransactionDto, { note: limit }))).toEqual([]);
      expect(await refused(plainToInstance(PatchTransactionDto, { note: tooLong }))).toEqual([
        'note',
      ]);
    });
  });
});
