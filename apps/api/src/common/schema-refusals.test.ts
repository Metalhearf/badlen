// @vitest-environment node
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { REAL_ESTATE_KINDS } from '@badlen/shared';
import { runWithLocale } from './request-locale';
import {
  AddBalanceDto,
  AddCryptoHoldingDto,
  AddHoldingDto,
  CreateAccountDto,
  PatchAccountDto,
  PatchBalanceDto,
  PatchHoldingDto,
} from '../accounts/dto';
import { CreateLotDto, PatchLotDto } from '../positions/dto';
import {
  CreateTransactionDto,
  ListTransactionsQueryDto,
  PatchTransactionDto,
} from '../transactions/dto';
import { CreateApiKeyDto } from '../api-keys/dto';
import { BudgetSeriesQueryDto } from '../budget/dto';
import { SituationDto } from '../profile/dto';
import { SetCredentialDto } from '../credentials/dto';
import { ExportRequestDto } from '../data-io/dto';
import { UpdatePreferencesDto } from '../auth/dto';

/**
 * What a route really answers a bad body with, in both languages.
 *
 * Not the message table read directly: this goes through the pipe main.ts installs, with
 * its own options, so what is asserted is the sentence that reaches the red banner. The
 * two things that could still go wrong once every decorator carries a key are invisible
 * to a table lookup. A `message` option given as a plain string would be frozen at import
 * time in one language, and these run per request; and a key can be spelled onto the
 * wrong field, which only reading the sentence beside the field name catches.
 *
 * The second half of the file is the JSON-number refusal, asserted per route family
 * rather than once. One global case would pass on the day a family was left behind: what
 * makes the rule true is that every door is shut, and the doors are what the families
 * are.
 */

/** The pipe as `main.ts` builds it, refusals kept as sentences rather than field names. */
async function refusals<T extends object>(
  cls: new () => T,
  payload: object,
  locale: 'fr' | 'en',
): Promise<string[]> {
  let said: string[] = [];
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) => {
      said = errors.flatMap((e) => Object.values(e.constraints ?? {}));
      return new BadRequestException(said);
    },
  });
  await runWithLocale(locale, () =>
    pipe.transform(payload, { type: 'body', metatype: cls }).catch(() => undefined),
  );
  return said;
}

const fr = <T extends object>(cls: new () => T, payload: object) => refusals(cls, payload, 'fr');
const en = <T extends object>(cls: new () => T, payload: object) => refusals(cls, payload, 'en');

/** Every amount-bearing route family, and one field of it that takes a decimal string. */
const AMOUNT_FAMILIES: ReadonlyArray<{
  family: string;
  cls: new () => object;
  valid: object;
  field: string;
}> = [
  {
    family: 'POST /accounts/:id/balance',
    cls: AddBalanceDto,
    valid: { balance: '10.00' },
    field: 'balance',
  },
  {
    family: 'PATCH /accounts/:id/balance/:balanceId',
    cls: PatchBalanceDto,
    valid: { balance: '10.00' },
    field: 'balance',
  },
  {
    family: 'PATCH /accounts/:id',
    cls: PatchAccountDto,
    valid: { costBasis: '10.00' },
    field: 'costBasis',
  },
  {
    family: 'POST /accounts/:id/holdings',
    cls: AddHoldingDto,
    valid: { isin: 'ZZTESTETF018', quantity: '1' },
    field: 'quantity',
  },
  {
    family: 'POST /accounts/:id/crypto-holding',
    cls: AddCryptoHoldingDto,
    valid: { symbol: 'SOL', quantity: '1' },
    field: 'quantity',
  },
  {
    family: 'PATCH /accounts/:id/holdings/:holdingId',
    cls: PatchHoldingDto,
    valid: { quantity: '1' },
    field: 'quantity',
  },
  {
    family: 'POST /positions/:id/lots',
    cls: CreateLotDto,
    valid: { date: '2026-01-02', side: 'buy', quantity: '1', unitPrice: '10' },
    field: 'unitPrice',
  },
  {
    family: 'PATCH /positions/:id/lots/:lotId',
    cls: PatchLotDto,
    valid: { quantity: '1' },
    field: 'quantity',
  },
  {
    family: 'POST /transactions',
    cls: CreateTransactionDto,
    valid: { accountId: 'a', date: '2026-01-02', amount: '-12.34', label: 'Café' },
    field: 'amount',
  },
  {
    family: 'PATCH /transactions/:id',
    cls: PatchTransactionDto,
    valid: { amount: '-12.34' },
    field: 'amount',
  },
];

describe('Ce qu un formulaire lit quand son corps est refuse', () => {
  it('nomme le champ, en francais, sur la creation d un compte', async () => {
    const said = await fr(CreateAccountDto, { name: '', type: 'poulailler' });
    expect(said).toContain('Le nom du compte fait 1 caractère au minimum.');
    expect(said.find((s) => s.startsWith('Le type de compte'))).toMatch(/checking/);
  });

  it('nomme le meme champ en anglais quand le lecteur lit en anglais', async () => {
    const said = await en(CreateAccountDto, { name: '', type: 'poulailler' });
    expect(said).toContain('The account name is 1 character at the shortest.');
    expect(said.find((s) => s.startsWith('The account type'))).toMatch(/checking/);
  });

  it('cite la longueur que le decorateur porte, et non une longueur ecrite a cote', async () => {
    // `@MaxLength(80)` on the name and `@MaxLength(200)` on the address share one key.
    // They can only say different figures because the figure comes from the decorator,
    // which is the whole reason a single key can serve both.
    const long = 'x'.repeat(300);
    expect(await fr(CreateAccountDto, { name: long, type: 'checking' })).toContain(
      'Le nom du compte fait 80 caractères au maximum.',
    );
    expect(await fr(PatchAccountDto, { address: long })).toContain(
      "L'adresse fait 200 caractères au maximum.",
    );
  });

  it('dit la forme d une date, et celle d un montant, sur une operation', async () => {
    const said = await fr(CreateTransactionDto, {
      accountId: 'a',
      date: '02/01/2026',
      amount: '12,34',
      label: 'Café',
    });
    expect(said).toContain("La date de l'opération s'écrit au format AAAA-MM-JJ.");
    expect(said.find((s) => s.startsWith('Un montant'))).toMatch(/2 décimales au maximum/);
  });

  it('dit la meme chose en anglais sur la meme operation', async () => {
    const said = await en(CreateTransactionDto, {
      accountId: 'a',
      date: '02/01/2026',
      amount: '12,34',
      label: 'Café',
    });
    expect(said).toContain('The date of the operation is written YYYY-MM-DD.');
    expect(said.find((s) => s.startsWith('An amount'))).toMatch(/2 decimals at most/);
  });

  it('nomme les valeurs acceptees plutot que de dire « invalide »', async () => {
    expect(await fr(CreateLotDto, { date: '2026-01-02', side: 'garder' })).toContain(
      'Le sens du lot se choisit parmi: buy, sell.',
    );
    expect(await fr(UpdatePreferencesDto, { themeMode: 'sepia' })).toContain(
      'Le thème se choisit parmi: light, dark, system.',
    );
    expect(await en(UpdatePreferencesDto, { themeMode: 'sepia' })).toContain(
      'The theme is one of: light, dark, system.',
    );
  });

  it('repond aussi en francais hors des formulaires du patrimoine', async () => {
    expect(await fr(CreateApiKeyDto, { name: 'clé', scopes: [] })).toContain(
      'Au moins un droit est requis.',
    );
    expect(await fr(SetCredentialDto, { value: '' })).toContain(
      'La clé fait 1 caractère au minimum.',
    );
    expect(await fr(SituationDto, { taxRate: 120 })).toContain(
      "Le taux d'imposition plafonne à 100 %.",
    );
    expect(await fr(BudgetSeriesQueryDto, { months: 999 })).toContain(
      'La série porte 120 mois au maximum.',
    );
    expect(await fr(ExportRequestDto, { passphrase: 'court' })).toContain(
      'La phrase de passe fait 10 caractères au minimum.',
    );
  });

  it('ne laisse aucun anglais de class-validator dans une reponse francaise', async () => {
    // The default renderer's own vocabulary. One of these words in a French answer is a
    // decorator that never got a message, which is what the whole translation is for.
    const english = /\b(must|should|shorter|longer|equal to|matching)\b/;
    const bodies: ReadonlyArray<readonly [new () => object, object]> = [
      [CreateAccountDto, { name: '', type: 'x', currency: 'euros', chain: 'DOGE' }],
      [PatchAccountDto, { archived: 'oui', areaSqm: 'grande', details: 'rien', loanTermMonths: 0 }],
      [AddHoldingDto, { isin: 'court', quantity: 'x', ter: '900', feesTotal: '-1' }],
      [PatchHoldingDto, { quantity: null, worthless: 'oui', entryDate: 'hier' }],
      [CreateLotDto, { date: 'hier', side: 'x', quantity: '-1', unitPrice: 'x', fee: '-1' }],
      [CreateTransactionDto, { accountId: 1, date: 'x', amount: 'x', label: '', note: 'n' }],
      [ListTransactionsQueryDto, { limit: 0, direction: 'x', from: 'x', uncategorized: 'peut' }],
      [CreateApiKeyDto, { name: '', scopes: ['tout'], expiresAt: 'demain' }],
      [UpdatePreferencesDto, { skin: 'MAJUSCULES', lang: 'de', hiddenTiles: 'une' }],
      [SituationDto, { dependents: 99, salary: -1, birthDate: 'un jour de 1980' }],
      [ExportRequestDto, { scope: 'tout', passphrase: 'x' }],
    ];
    for (const [cls, payload] of bodies) {
      const said = await fr(cls, payload);
      expect(said.length).toBeGreaterThan(0);
      for (const sentence of said) {
        expect(`${cls.name}: ${sentence}`).not.toMatch(english);
      }
    }
  });
});

describe('Le nombre JSON, refuse famille par famille', () => {
  it.each(AMOUNT_FAMILIES)('refuse un nombre sur $family', async ({ cls, valid, field }) => {
    // The valid body first, so a case that refused everything could not pass.
    expect(await fr(cls, valid)).toEqual([]);

    const asNumber = { ...valid, [field]: 12.34 };
    const said = await fr(cls, asNumber);
    expect(said).toContain(
      'Cette valeur se transmet en texte et non en nombre JSON: « 12.34 » et non 12.34. ' +
        "Un nombre JSON est un flottant à l'arrivée, et il aurait déjà perdu ses derniers " +
        'chiffres avant même que le serveur ne le lise.',
    );
  });

  it.each(AMOUNT_FAMILIES)('le dit en anglais aussi sur $family', async ({ cls, valid, field }) => {
    const said = await en(cls, { ...valid, [field]: 12.34 });
    expect(said).toContain(
      'This value travels as text and not as a JSON number: "12.34" and not 12.34. A JSON ' +
        'number arrives as a float, and it would already have dropped its last digits before ' +
        'the server ever read it.',
    );
  });

  it('refuse zero et les entiers, que rien ne perd, comme le reste', async () => {
    // The tempting exception: 0 and 42 survive a double intact, so a rule written on
    // "would this lose anything" would let them through and leave the shape of the field
    // depending on its value. The refusal is about the form, not about the figure.
    for (const value of [0, 42, -1]) {
      expect(await fr(AddBalanceDto, { balance: value })).toHaveLength(1);
    }
  });

  it('accepte la meme valeur des lors qu elle est ecrite en texte', async () => {
    for (const value of ['0', '42', '-1', '0.01', '-1234.56']) {
      expect(await fr(AddBalanceDto, { balance: value })).toEqual([]);
    }
  });
});

/**
 * Les deux resserrements du 5 septembre 2026, et ce qu'ils laissent passer.
 *
 * Chacun transforme une entree acceptee en 400, et les deux etaient des defauts
 * d'affichage plutot que des breches : un solde range la veille, et une carte de bien
 * qui dessine la cle de traduction. Ce que ces cas tiennent, c'est le refus explicite --
 * un silence etait le probleme -- et, tout autant, ce qui doit continuer de passer.
 */
describe('La date d un solde est un jour, pas un instant', () => {
  it('refuse un horodatage, qui etait accepte et rangeait le solde la veille', async () => {
    // La preuve de l'audit : depuis Paris, 00 h 30 le 4 devenait le 3 en UTC, avec un
    // 201 pour toute reponse, et l'upsert sur (compte, jour) ecrasait le solde du 3.
    expect(
      await fr(AddBalanceDto, { balance: '1234.56', date: '2026-09-04T00:30:00+02:00' }),
    ).toEqual(["La date du solde s'écrit au format AAAA-MM-JJ."]);
    expect(await en(AddBalanceDto, { balance: '1234.56', date: '2026-09-04T00:30:00Z' })).toEqual([
      'The date of the balance is written YYYY-MM-DD.',
    ]);
  });

  it('accepte le jour, et l absence de jour, qui vaut aujourd hui', async () => {
    expect(await fr(AddBalanceDto, { balance: '1234.56', date: '2026-09-04' })).toEqual([]);
    expect(await fr(AddBalanceDto, { balance: '1234.56' })).toEqual([]);
  });

  it('tient la correction au meme format, comme elle l a toujours ete', async () => {
    expect(await fr(PatchBalanceDto, { date: '2026-09-04T00:30:00+02:00' })).toEqual([
      "La date du solde s'écrit au format AAAA-MM-JJ.",
    ]);
    expect(await fr(PatchBalanceDto, { date: '2026-09-04' })).toEqual([]);
  });
});

describe('Le type d un bien se choisit dans la liste', () => {
  it('refuse une valeur inconnue, en nommant celles qui existent', async () => {
    // `chateau-fort` repondait 200 et la carte affichait « kind.chateau-fort ».
    const said = await fr(PatchAccountDto, { realEstateKind: 'chateau-fort' });
    expect(said).toEqual([
      'Le type de bien se choisit parmi: residence_principale, residence_secondaire, ' +
        'locatif, lmnp, scpi, autre.',
    ]);
    expect(await en(PatchAccountDto, { realEstateKind: 'chateau-fort' })).toEqual([
      'The kind of property is one of: residence_principale, residence_secondaire, ' +
        'locatif, lmnp, scpi, autre.',
    ]);
  });

  it('accepte les six que le selecteur propose', async () => {
    for (const kind of REAL_ESTATE_KINDS) {
      expect(await fr(PatchAccountDto, { realEstateKind: kind })).toEqual([]);
    }
  });

  it('accepte la chaine vide, qui vide la colonne', async () => {
    // La premiere option du selecteur, « Non precise », et le service la lit comme un
    // effacement. Un refus ici enleverait au lecteur le droit de se retracter.
    expect(await fr(PatchAccountDto, { realEstateKind: '' })).toEqual([]);
  });

  it('refuse null, qui n est pas une deuxieme facon de dire « vide »', async () => {
    // `@ValidateIf` plutot que `@IsOptional` : ce dernier passe aussi sur `null`, et un
    // champ qui accepte deux ecritures du meme effacement en accepte bientot une
    // troisieme. Rien n'envoie null : le selecteur ecrit la chaine vide.
    expect(await fr(PatchAccountDto, { realEstateKind: null })).toEqual([
      'Le type de bien se choisit parmi: residence_principale, residence_secondaire, ' +
        'locatif, lmnp, scpi, autre.',
    ]);
  });

  it('laisse details libre, ce que son propre commentaire affirme', async () => {
    // La decision prise avec le resserrement du type : une fiche riche est validee et
    // typee cote client, et la colonne est un JSON. Seul un non-objet est refuse.
    expect(
      await fr(PatchAccountDto, { details: { propertyType: 'donjon', nImporteQuoi: 42 } }),
    ).toEqual([]);
    expect(await fr(PatchAccountDto, { details: 'rien' })).toEqual([
      'La fiche du bien se transmet en objet JSON.',
    ]);
  });
});
