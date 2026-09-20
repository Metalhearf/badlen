import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { FakePrisma } from '../common/fake-prisma';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { CreateAccountDto, PatchAccountDto } from './dto';
import { RealEstateService } from '../real-estate/real-estate.service';
import { utcToday, ymd } from '../common/date-utc';

/**
 * What this column can hold, and what a change to it costs -- nothing about a loan's debt.
 *
 * This file spent thirteen rounds trying to hold one invariant from the WRITING side: a
 * financed property must never be valued as if its debt were repaid. Every door closed
 * revealed another -- the day, the principal, the term, archiving the loan, archiving the
 * property and reactivating it, stating a balance -- because the invariant belongs to the
 * RELATION between two accounts and no check on a single row's mutation can hold it. It
 * is held on the READING side now, and the proof lives beside the rule:
 * `real-estate/who-answers-the-debt.test.ts`.
 *
 * So nothing here refuses a change for the sake of a figure any more. What is left is what
 * belongs to this column and only to it: a day that exists, a day that is not ahead of the
 * reader's own calendar where this kind of date has no tomorrow, and the day travelling
 * with the creation rather than in a PATCH behind it.
 */

const USER = 'user-1';
const dec = (v: string) => ({ toString: () => v });
const me = { id: USER } as never;
const unreachable = null as never;

/** A flat worth 300 000, and the mortgage that funds it: 200 000 at 2.4% over 240 months. */
function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
  db.seed('account', [
    {
      id: 'acc-flat',
      userId: USER,
      name: 'Appartement',
      type: 'real_estate',
      currency: 'EUR',
      realEstateKind: 'appartement',
      openedAt: new Date('2015-01-15T00:00:00.000Z'),
      linkedAccountId: null,
      archivedAt: null,
    },
    {
      id: 'acc-loan',
      userId: USER,
      name: 'Prêt immobilier',
      type: 'loan',
      currency: 'EUR',
      openedAt: new Date('2015-01-15T00:00:00.000Z'),
      loanOriginalPrincipal: dec('200000'),
      loanRatePct: dec('2.4'),
      loanTermMonths: 240,
      linkedAccountId: 'acc-flat',
      archivedAt: null,
    },
    {
      id: 'acc-bare',
      userId: USER,
      name: 'Prêt étudiant',
      type: 'loan',
      currency: 'EUR',
      openedAt: new Date('2020-09-01T00:00:00.000Z'),
      loanOriginalPrincipal: null,
      loanRatePct: null,
      loanTermMonths: null,
      linkedAccountId: null,
      archivedAt: null,
    },
  ]);
  db.seed('manualBalance', [
    { id: 'b1', accountId: 'acc-flat', balance: dec('300000'), date: new Date('2026-06-30') },
    { id: 'b2', accountId: 'acc-loan', balance: dec('142350.5'), date: new Date('2026-06-30') },
    { id: 'b3', accountId: 'acc-bare', balance: dec('8000'), date: new Date('2026-06-30') },
  ]);
  return db;
}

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
    unreachable,
  );
  const snapshots = { runForUser: vi.fn(), backfillForUser: vi.fn(), rewriteFrom: vi.fn() };
  return new AccountsController(service, unreachable, unreachable, snapshots as never);
}

/** What /immobilier would draw for the flat, computed by the service that draws it. */
async function property(db: FakePrisma) {
  const res = await new RealEstateService(db.client() as never).computeForUser(USER);
  return { flat: res.properties.find((p) => p.accountId === 'acc-flat')!, totals: res.totals };
}

const openedAt = (db: FakePrisma, id: string) =>
  db.rows('account').find((a) => a.id === id)!.openedAt;

/**
 * The body as the route leaves it, validation included.
 *
 * The pipe is the same one `main.ts` installs, and it is here rather than skipped because
 * a test calling the controller directly can prove an exit the route refuses: `@Min(1)`
 * on `loanTermMonths` answers 400 long before the service is reached. What the reader can
 * actually do is what this file is for.
 */
async function through(payload: object, metatype: object = PatchAccountDto) {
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
    .transform(payload, { type: 'body', metatype: metatype as never })
    .catch(() => payload)) as PatchAccountDto & CreateAccountDto;
  return { refused, body };
}

describe("le jour d'ouverture d'un pret", () => {
  /**
   * Il se retire, sur un pret immobilier comme sur tout le reste, et le bien garde ses
   * chiffres.
   *
   * Ce geste etait refuse: sans jour de depart il n'y a pas d'echeancier, et le bien
   * finance s'affichait alors comme si sa dette etait remboursee. La lecture etait
   * fautive, pas l'ecriture -- ce qu'un pret doit est le solde que son lecteur a enonce,
   * echeancier ou pas -- donc le refus n'a plus d'objet et il est parti avec sa phrase.
   * Ce qui est verifie ici est ce qui compte: le retrait passe, ET les chiffres du bien
   * ne bougent pas d'un centime.
   */
  it('se retire sans rien fausser sur le bien qu il finance', async () => {
    const db = world();
    const before = await property(db);
    // Le point de depart: la dette est bien comptee dans ce que la page affiche.
    expect(before.flat.loan).not.toBeNull();
    expect(before.flat.equity).toBeLessThan(before.flat.value);
    expect(before.totals.debt).toBeGreaterThan(0);

    await controller(db).patch(me, 'acc-loan', { openedAt: '' });
    expect(openedAt(db, 'acc-loan')).toBeNull();

    const after = await property(db);
    // L'echeancier a disparu, la dette non: c'est toute la difference.
    expect(after.flat.loan!.schedule).toBeNull();
    expect(after.flat.loan!.remainingBalance).toBe(142350.5);
    expect(after.flat.equity).toBe(before.flat.equity);
    expect(after.flat.ltv).toBe(before.flat.ltv);
    expect(after.totals.debt).toBe(before.totals.debt);
  });

  it('se retire aussi sur un pret qui ne porte aucun echeancier', async () => {
    const db = world();
    await controller(db).patch(me, 'acc-bare', { openedAt: '' });
    expect(openedAt(db, 'acc-bare')).toBeNull();
  });

  /* Le capital est la porte voisine, et elle menait au meme etat. Elle passe aussi, et
     pour la meme raison. Les trois dimensions de l'echeancier repondent pareil, et
     `who-answers-the-debt.test.ts` les tient une par une sur la figure de l'ecran. */
  it('laisse aussi vider le capital emprunte, sans deplacer la dette', async () => {
    const db = world();
    const before = await property(db);
    const { refused, body } = await through({ loanOriginalPrincipal: '0' });
    expect(refused).toEqual([]);

    await controller(db).patch(me, 'acc-loan', body);

    const after = await property(db);
    expect(after.flat.equity).toBe(before.flat.equity);
    expect(after.flat.ltv).toBe(before.flat.ltv);
    expect(after.totals.debt).toBe(before.totals.debt);
  });

  /* La duree, elle, garde une borne qui lui est propre et qui n'a rien a voir avec la
     dette: un pret de zero mois n'existe pas, et la route le refuse avant le service. */
  it('refuse une duree de zero mois, qui n est pas une duree', async () => {
    const { refused } = await through({ loanTermMonths: 0 });
    expect(refused).toEqual(['loanTermMonths']);
  });

  it('laisse vider un pret qui quitte le bien dans le meme enregistrement', async () => {
    const db = world();
    const { refused, body } = await through({ openedAt: '', linkedAccountId: '' });
    expect(refused).toEqual([]);
    await controller(db).patch(me, 'acc-loan', body);
    expect(openedAt(db, 'acc-loan')).toBeNull();
  });

  /**
   * Le futur, refuse la ou cette date n'en a pas, accepte la ou elle en a une.
   *
   * Un pret signe aujourd'hui dont la premiere echeance tombe le mois prochain est le cas
   * ordinaire, et l'API le calcule deja juste. Une enveloppe, un objet et une SCPI, eux,
   * n'ont pas de lendemain: rien n'est ouvert ni achete demain. La route applique la meme
   * table que la carte, sans quoi les deux portes se contredisent -- c'est ce qui se
   * passait: le dialogue immobilier acceptait ce que la carte refusait.
   */
  it('accepte une premiere echeance a venir et refuse un achat a venir', async () => {
    const db = world();
    const ahead = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    await controller(db).patch(me, 'acc-bare', { openedAt: ahead });
    expect(openedAt(db, 'acc-bare')).toEqual(new Date(`${ahead}T00:00:00.000Z`));

    db.seed('account', [
      {
        id: 'acc-watch',
        userId: USER,
        name: 'Montre',
        type: 'object',
        currency: 'EUR',
        openedAt: new Date('2021-04-12T00:00:00.000Z'),
        linkedAccountId: null,
        archivedAt: null,
      },
    ]);
    await expect(controller(db).patch(me, 'acc-watch', { openedAt: ahead })).rejects.toThrow();
    expect(openedAt(db, 'acc-watch')).toEqual(new Date('2021-04-12T00:00:00.000Z'));
  });

  /* Le jour rendu par la route est celui que le lecteur a tape. L'amortissement se cale
     sur le premier du mois pour marcher son echeancier, mais c'est un detail du calcul:
     le publier ferait revenir un 01/03 dans le champ d'un lecteur qui a tape le 15, et
     le prochain enregistrement du bien l'ecrirait en base sans un mot. */
  it('rend le jour tel qu il a ete saisi, sans le caler sur le premier du mois', async () => {
    const { loan } = (await property(world())).flat;
    expect(loan!.startDate).toBe('2015-01-15');
    // L'echeancier, lui, part bien du premier du mois.
    expect(loan!.schedule!.points[0]!.date).toBe('2015-01-01');
    expect(loan!.schedule!.payoffDate).toBe('2035-01-01');
  });
});

/** A day the reader's own calendar is on, or past, whatever their offset from Greenwich. */
const utcDayPlus = (days: number) => ymd(new Date(utcToday().getTime() + days * 86_400_000));

/**
 * Le futur est une affirmation sur le calendrier DU LECTEUR, pas sur celui du serveur.
 *
 * A Paris le 7 a 00h30, il est encore le 6 a Greenwich: la carte acceptait le 7 (calendrier
 * local, `daysUntil`) et la route le refusait (jour UTC) -- « Cette date ne peut pas etre
 * dans le futur », le jour meme. Les decalages vont de UTC-12 a UTC+14, donc le jour d'un
 * lecteur est au plus un jour devant le jour UTC: la route accepte jusqu'a utcToday + 1 et
 * ne peut plus refuser un jour que quelqu'un est en train de vivre.
 */
describe("le jour d'aujourd'hui, de l'autre cote de Greenwich", () => {
  const envelope = (db: FakePrisma) =>
    db.seed('account', [
      {
        id: 'acc-av',
        userId: USER,
        name: 'Sérénix Horizon 2',
        type: 'av',
        currency: 'EUR',
        openedAt: null,
        linkedAccountId: null,
        archivedAt: null,
      },
    ]);

  it('accepte le jour que le lecteur appelle aujourd hui, une nuit avant Greenwich', async () => {
    const db = world();
    envelope(db);
    const theirToday = utcDayPlus(1);

    await controller(db).patch(me, 'acc-av', { openedAt: theirToday });
    expect(openedAt(db, 'acc-av')).toEqual(new Date(`${theirToday}T00:00:00.000Z`));
  });

  /* Le refus reste un refus: deux jours devant, aucun calendrier de la planete n'y est. */
  it('refuse toujours un jour que personne ne vit encore', async () => {
    const db = world();
    envelope(db);
    await expect(controller(db).patch(me, 'acc-av', { openedAt: utcDayPlus(2) })).rejects.toThrow();
    expect(openedAt(db, 'acc-av')).toBeNull();
  });
});

/**
 * La date voyage AVEC la creation, et non dans une seconde requete.
 *
 * Ecran d'ajout d'un objet: le lecteur se trompe d'annee. Le compte etait cree, puis la
 * date refusee -- un lingot sans details, sans solde et sans date restait en base, le
 * formulaire etait vide, et un second essai en laissait un deuxieme. Ce qui est verifie
 * ici est la CONDITION et pas le message: apres le refus, la liste des comptes est
 * exactement celle d'avant.
 */
describe('la date qui voyage avec la creation', () => {
  it('ne laisse aucun compte derriere elle quand le jour est refuse', async () => {
    const db = world();
    const listBefore = db.rows('account').map((a) => a.id);
    const { refused, body } = await through(
      { name: "Louis d'or 20F", type: 'object', openedAt: utcDayPlus(220) },
      CreateAccountDto,
    );
    expect(refused).toEqual([]);

    await expect(controller(db).create(me, body)).rejects.toThrow();

    expect(db.rows('account').map((a) => a.id)).toEqual(listBefore);
  });

  it('ecrit le jour saisi sans seconde requete', async () => {
    const db = world();
    const { refused, body } = await through(
      { name: 'Montre', type: 'object', openedAt: '2021-04-12' },
      CreateAccountDto,
    );
    expect(refused).toEqual([]);

    const created = (await controller(db).create(me, body)) as { id: string };
    expect(openedAt(db, created.id)).toEqual(new Date('2021-04-12T00:00:00.000Z'));
  });
});

/**
 * Un jour qui n'existe pas au calendrier, refuse la ou le futur l'est deja.
 *
 * 2026 n'est pas bissextile. « 29/02/2026 » tape dans « Debut du pret » passait
 * `frToIso` (`new Date('2026-02-29')` n'est pas une date invalide: elle roule au 1er
 * mars), traversait la route -- `@IsString` seulement -- et s'ecrivait 2026-03-01: tout
 * l'echeancier partait un mois apres le jour saisi, sans un mot. La regle du jour existant
 * vivait sur une seule carte pendant que celle du futur vivait sur la route; les deux sont
 * au meme endroit maintenant, sur les deux portes.
 */
describe("un jour qui n'existe pas", () => {
  it('est refuse a la creation, et rien n est cree', async () => {
    const db = world();
    const listBefore = db.rows('account').map((a) => a.id);
    const { refused, body } = await through(
      { name: 'Prêt immobilier', type: 'loan', openedAt: '2026-02-29' },
      CreateAccountDto,
    );
    expect(refused).toEqual([]);

    await expect(controller(db).create(me, body)).rejects.toThrow(/calendrier/);

    expect(db.rows('account').map((a) => a.id)).toEqual(listBefore);
  });

  it('est refuse a la correction, et la colonne garde le jour saisi', async () => {
    const db = world();
    await expect(controller(db).patch(me, 'acc-bare', { openedAt: '2026-02-29' })).rejects.toThrow(
      /calendrier/,
    );
    expect(openedAt(db, 'acc-bare')).toEqual(new Date('2020-09-01T00:00:00.000Z'));

    // Le 29 fevrier d'une annee bissextile, lui, existe et s'ecrit tel quel.
    await controller(db).patch(me, 'acc-bare', { openedAt: '2024-02-29' });
    expect(openedAt(db, 'acc-bare')).toEqual(new Date('2024-02-29T00:00:00.000Z'));
  });
});
