import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { FakePrisma } from '../common/fake-prisma';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { CreateAccountDto, PatchAccountDto } from './dto';
import { RealEstateService } from '../real-estate/real-estate.service';
import { ValuationService } from './valuation.service';
import { utcToday, ymd } from '../common/date-utc';
import { fakePriceHistory } from '../common/fake-prices';

/**
 * THE RULE: a financed property must never compute its net worth as if its debt were
 * repaid.
 *
 * `RealEstateService.amortize` builds a schedule from a principal, a term AND a start
 * day. Take any one of the three away and there is no schedule: the loan leaves `loans`,
 * the property it funds loses its `loan`, and its equity is computed as if the debt were
 * repaid -- while net worth goes on subtracting the manual balance. Two screens, two
 * debts, no error between them to say which is right.
 *
 * Archiving the loan reaches the same figure by a fourth door: `computeForUser` drops an
 * archived account, so the property loses its loan whatever its terms say, while net
 * worth goes on subtracting the balance. So what is held here is the whole STATE and not
 * a list of fields, and the figures are what is asserted, not the absence of a write: a
 * test that only checked no balance was posted said nothing about what the property page
 * shows next. What is refused is the RESULT, never the field touched -- a loan with no
 * schedule to lose is free of all of it, and so is one that leaves the property in the
 * same request.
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

describe("le jour d'ouverture qui porte un echeancier", () => {
  it('refuse d etre retire, et le bien finance garde ses chiffres', async () => {
    const db = world();
    const before = await property(db);
    // Le point de depart: la dette est bien comptee dans ce que la page affiche.
    expect(before.flat.loan).not.toBeNull();
    expect(before.flat.equity).toBeLessThan(before.flat.value);
    expect(before.totals.debt).toBeGreaterThan(0);

    await expect(controller(db).patch(me, 'acc-loan', { openedAt: '' })).rejects.toThrow();

    // Ni la colonne ni aucun des chiffres qu'elle porte n'ont bouge.
    expect(openedAt(db, 'acc-loan')).toEqual(new Date('2015-01-15T00:00:00.000Z'));
    const after = await property(db);
    expect(after.flat.equity).toBe(before.flat.equity);
    expect(after.flat.ltv).toBe(before.flat.ltv);
    expect(after.totals.debt).toBe(before.totals.debt);
  });

  /* Un pret sans capital ni duree n'a pas d'echeancier a perdre: `amortize` lui repond
     deja null, il ne figure pas sur la page, et sa dette reste comptee dans la valeur
     nette par le solde manuel. Lui refuser le retrait serait interdire pour rien. */
  it('reste retirable sur un pret qui ne porte aucun echeancier', async () => {
    const db = world();
    await controller(db).patch(me, 'acc-bare', { openedAt: '' });
    expect(openedAt(db, 'acc-bare')).toBeNull();
  });

  /* Le capital est la porte voisine, et elle menait exactement au meme etat: la garde
     portait sur un champ, donc vider le capital depuis le dialogue immobilier passait et
     le bien s'affichait sans dette. C'est l'invariant qui est tenu maintenant, pas la
     date, donc les trois dimensions repondent pareil. */
  it('refuse aussi par le capital, et le bien garde ses chiffres', async () => {
    const db = world();
    const before = await property(db);
    const { refused, body } = await through({ loanOriginalPrincipal: '0' });
    expect(refused).toEqual([]);

    await expect(controller(db).patch(me, 'acc-loan', body)).rejects.toThrow();

    const after = await property(db);
    expect(after.flat.equity).toBe(before.flat.equity);
    expect(after.flat.ltv).toBe(before.flat.ltv);
    expect(after.totals.debt).toBe(before.totals.debt);
  });

  /* Et la duree n'a pas de porte de sortie du tout: la route refuse zero avant le service. */
  it('ne laisse pas la duree repartir a zero pour contourner le refus', async () => {
    const { refused } = await through({ loanTermMonths: 0 });
    expect(refused).toEqual(['loanTermMonths']);
  });

  /* La sortie vraie, et elle tombe de la regle sans avoir ete ecrite pour elle-meme:
     detacher le pret du bien dans le meme enregistrement ne laisse aucun bien en plan,
     donc l'etat d'arrivee est sain et rien n'est refuse. */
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
    expect(loan!.schedule[0]!.date).toBe('2015-01-01');
    expect(loan!.payoffDate).toBe('2035-01-01');
  });
});

/** A day the reader's own calendar is on, or past, whatever their offset from Greenwich. */
const utcDayPlus = (days: number) => ymd(new Date(utcToday().getTime() + days * 86_400_000));

/**
 * The rows `ValuationService` reads, from the world above: no line held, no price, and
 * each account's newest stated balance, which is the figure both sides of the rule weigh.
 */
function valuationRows(db: FakePrisma) {
  const balances = db.rows('manualBalance');
  return db.rows('account').map((a) => ({
    ...a,
    holdings: [],
    manualBalances: balances
      .filter((b) => b.accountId === a.id)
      .sort((x, y) => (y.date as Date).getTime() - (x.date as Date).getTime())
      .slice(0, 1),
    costBasis: null,
    contributionsEur: null,
    contributionsStatedAt: null,
  }));
}

/**
 * The flag `GET /accounts` publishes for one account, computed by the service that
 * publishes it.
 *
 * The point of asking the real service rather than the predicate: what the card draws is
 * this field of this payload, and the card is only right if the field and the route's
 * refusal answer the same question.
 */
async function publishedFlag(db: FakePrisma, id: string): Promise<boolean> {
  const prisma = {
    account: { findMany: vi.fn().mockResolvedValue(valuationRows(db)) },
    priceHistory: fakePriceHistory([]),
    trade: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const valued = await new ValuationService(prisma as never).computeForUser(USER);
  return valued.accounts.find((a) => a.id === id)!.openedAtRemovalStrandsProperty;
}

/** Whether the route lets this account's date be taken back. */
async function removalAccepted(db: FakePrisma, id: string): Promise<boolean> {
  try {
    await controller(db).patch(me, id, { openedAt: '' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Ce que la garde refuse, et ce qu'elle a cesse de refuser.
 *
 * Elle refuse de VIDER l'echeancier d'un pret sur lequel il reste quelque chose a
 * rembourser: sans jour de depart, `amortize` repond null, le pret quitte `loans`, et
 * /immobilier affiche 300 000 d'equity et 0 % de LTV sur un appartement qui doit encore
 * 142 350,50 pendant que /patrimoine soustrait toujours ces 142 350,50. Une date de depart
 * se corrige, elle ne se vide pas: le refus ne coute donc aucun geste au lecteur.
 *
 * Elle ne refuse plus l'ARCHIVAGE, et c'est un retrait delibere. L'invariant appartient a
 * la RELATION entre deux comptes -- on l'atteint aussi par le bien, en l'archivant puis en
 * le reactivant -- donc aucune verification posee sur la mutation d'une ligne ne peut le
 * tenir; celle qui a essaye interdisait de clore un pret rembourse tout en nommant comme
 * reprise « archivez le bien », c'est-a-dire un pas vers le defaut. La vraie correction est
 * du cote de la lecture et fait l'objet d'un autre chantier.
 *
 * Et elle ne refuse que ce qui fausse un chiffre: la question n'est pas « ce pret porte-t-il
 * un echeancier » mais « reste-t-il quelque chose a rembourser ». Un pret solde ne fausse
 * rien -- la valeur nette lui soustrait zero de toute façon -- donc le lecteur retrouve son
 * bouton sans qu'on ait eu a le lui dire.
 */
describe("vider l'echeancier d'un pret qui finance un bien", () => {
  it('est refuse, et le bien garde ses chiffres', async () => {
    const db = world();
    const before = await property(db);

    await expect(controller(db).patch(me, 'acc-loan', { openedAt: '' })).rejects.toThrow(
      /Corrigez cette valeur/,
    );

    expect(openedAt(db, 'acc-loan')).toEqual(new Date('2015-01-15T00:00:00.000Z'));
    const after = await property(db);
    expect(after.flat.loan).not.toBeNull();
    expect(after.flat.equity).toBe(before.flat.equity);
    expect(after.flat.ltv).toBe(before.flat.ltv);
    expect(after.totals.debt).toBe(before.totals.debt);
  });

  /* La phrase ne nomme qu'une reprise, et c'est la seule qui soit vraie ici. Elle a nomme
     « archivez le bien qu'il finance »: suivie, cette instruction menait au defaut. */
  it('ne nomme aucune reprise que l application n offre pas', async () => {
    const db = world();
    const refusal = await controller(db)
      .patch(me, 'acc-loan', { openedAt: '' })
      .then(() => '')
      .catch((e: Error) => e.message);

    expect(refusal).toMatch(/Corrigez cette valeur/);
    expect(refusal).not.toMatch(/archiv/i);
    expect(refusal).not.toMatch(/détach/i);
  });

  /* L'archivage a quitte la garde: clore un pret est un geste legitime, meme sur un pret
     qui finance un bien et qui doit encore. Le refus de vider la date, lui, tient toujours
     sur le meme pret -- les deux dimensions sont bien separees. */
  it('laisse archiver le pret, sans rien dire, et tient toujours sur la date', async () => {
    const db = world();

    await controller(db).patch(me, 'acc-loan', { archived: true });
    expect(db.rows('account').find((a) => a.id === 'acc-loan')!.archivedAt).not.toBeNull();

    await controller(db).patch(me, 'acc-loan', { archived: false });
    await expect(controller(db).patch(me, 'acc-loan', { openedAt: '' })).rejects.toThrow();
  });

  /* Un pret deja archive a deja quitte /immobilier: le bien qu'il finance y est deja
     compte comme si sa dette etait remboursee. Il n'y a donc plus de chiffre vrai a
     proteger, et refuser la` ne ferait qu'enfermer le lecteur dans l'etat meme que la
     regle existe pour quitter. Rien ici ne regarde `dto.archived` pour autant: c'est
     l'etat archive du pret qui est lu, jamais le changement de cet etat. */
  it('laisse vider la date d un pret deja archive, dont le chiffre est deja faux', async () => {
    const db = world();
    await controller(db).patch(me, 'acc-loan', { archived: true });

    expect(await publishedFlag(db, 'acc-loan')).toBe(false);
    await controller(db).patch(me, 'acc-loan', { openedAt: '' });
    expect(openedAt(db, 'acc-loan')).toBeNull();
  });

  /* Le signe n'allege aucune dette. La valeur nette soustrait la valeur ABSOLUE du solde
     (`bal.abs()`, ValuationService), et le formulaire de solde accepte le signe expres --
     `AddBalanceDto.balance` est signe pour cela. Lu comme « rien a rembourser », un prêt
     enonce a -142 350,50 rouvrait exactement le desaccord que la garde ferme: la carte
     dessinait le retrait, la route l'acceptait, et le bien s'affichait sans dette pendant
     que /patrimoine la soustrayait toujours. */
  it('refuse encore quand le lecteur enonce sa dette au signe negatif', async () => {
    const db = world();
    await controller(db).addBalance(me, 'acc-loan', { balance: '-142350.50' });
    const before = await property(db);
    expect(before.flat.loan).not.toBeNull();

    // La carte ne dessine pas le retrait, et la route ne l'accepterait pas non plus.
    expect(await publishedFlag(db, 'acc-loan')).toBe(true);
    await expect(controller(db).patch(me, 'acc-loan', { openedAt: '' })).rejects.toThrow();

    expect(openedAt(db, 'acc-loan')).toEqual(new Date('2015-01-15T00:00:00.000Z'));
    const after = await property(db);
    expect(after.flat.equity).toBe(before.flat.equity);
    expect(after.flat.ltv).toBe(before.flat.ltv);
    expect(after.totals.debt).toBe(before.totals.debt);
  });

  /* Le meme resserrement sur les autres dimensions: un pret solde n'a plus d'echeancier a
     proteger, donc son jour de depart se retire comme celui de n'importe quel autre. */
  it('laisse retirer le jour d un pret solde, et le dit avant le clic', async () => {
    const db = world();
    await controller(db).addBalance(me, 'acc-loan', { balance: '0' });

    expect(await publishedFlag(db, 'acc-loan')).toBe(false);
    await controller(db).patch(me, 'acc-loan', { openedAt: '' });
    expect(openedAt(db, 'acc-loan')).toBeNull();
  });
});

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
        name: 'Linxea Spirit 2',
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
 * Le drapeau publie et le refus de la route repondent a la meme question.
 *
 * La carte cache « Retirer la date » sur ce drapeau. S'il repond autre chose que ce que la
 * route tranche, elle se trompe dans un sens ou dans l'autre: un bouton qui echoue a
 * chaque clic, ou une date irretirable pour proteger un bien qui n'existe plus -- et une
 * phrase qui nomme ce bien disparu. Une seule fonction repond aux deux, et ce test le
 * verifie sur les quatre etats ou les deux reponses divergeaient.
 */
describe('ce que l API dit du retrait et ce qu elle en fait', () => {
  const cases: {
    name: string;
    setup: (db: FakePrisma) => Promise<unknown>;
    id: string;
    refused: boolean;
  }[] = [
    {
      name: 'un pret qui finance un bien vivant',
      setup: () => Promise.resolve(),
      id: 'acc-loan',
      refused: true,
    },
    {
      name: 'un pret autonome a echeancier',
      setup: () => Promise.resolve(),
      id: 'acc-solo',
      refused: false,
    },
    {
      // Le lien reste, il ne mene plus a rien: `linkedAccountId` est une colonne simple,
      // et supprimer le compte du bien ne la vide pas.
      name: 'un pret dont le bien a ete supprime',
      setup: (db) => controller(db).remove(me, 'acc-flat'),
      id: 'acc-loan',
      refused: false,
    },
    {
      name: 'un pret dont le bien est archive',
      setup: (db) => controller(db).patch(me, 'acc-flat', { archived: true }),
      id: 'acc-loan',
      refused: false,
    },
  ];

  for (const c of cases) {
    it(`dit et fait la meme chose sur ${c.name}`, async () => {
      const db = world();
      // Le meme echeancier que acc-loan, mais sans bien derriere: rien a fausser.
      db.seed('account', [
        {
          id: 'acc-solo',
          userId: USER,
          name: 'Prêt travaux',
          type: 'loan',
          currency: 'EUR',
          openedAt: new Date('2019-03-01T00:00:00.000Z'),
          loanOriginalPrincipal: dec('30000'),
          loanRatePct: dec('1.9'),
          loanTermMonths: 120,
          linkedAccountId: null,
          archivedAt: null,
        },
      ]);
      await c.setup(db);

      expect(await publishedFlag(db, c.id)).toBe(c.refused);
      expect(await removalAccepted(db, c.id)).toBe(!c.refused);
    });
  }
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
