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
import { PatchGoalDto } from '../goals/dto';
import { PatchCategoryDto } from '../categories/categories.controller';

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

describe('What a form reads when its body is refused', () => {
  it('names the field, in French, on creating an account', async () => {
    const said = await fr(CreateAccountDto, { name: '', type: 'poulailler' });
    expect(said).toContain('Le nom du compte fait 1 caractère au minimum.');
    expect(said.find((s) => s.startsWith('Le type de compte'))).toMatch(/checking/);
  });

  it('names the same field in English when the reader reads in English', async () => {
    const said = await en(CreateAccountDto, { name: '', type: 'poulailler' });
    expect(said).toContain('The account name is 1 character at the shortest.');
    expect(said.find((s) => s.startsWith('The account type'))).toMatch(/checking/);
  });

  it('quotes the length the decorator carries, not one written beside it', async () => {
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

  it('states the shape of a date, and that of an amount, on an operation', async () => {
    const said = await fr(CreateTransactionDto, {
      accountId: 'a',
      date: '02/01/2026',
      amount: '12,34',
      label: 'Café',
    });
    expect(said).toContain("La date de l'opération s'écrit au format AAAA-MM-JJ.");
    expect(said.find((s) => s.startsWith('Un montant'))).toMatch(/2 décimales au maximum/);
  });

  it('says the same in English about the same operation', async () => {
    const said = await en(CreateTransactionDto, {
      accountId: 'a',
      date: '02/01/2026',
      amount: '12,34',
      label: 'Café',
    });
    expect(said).toContain('The date of the operation is written YYYY-MM-DD.');
    expect(said.find((s) => s.startsWith('An amount'))).toMatch(/2 decimals at most/);
  });

  it('names the accepted values rather than saying "invalid"', async () => {
    expect(await fr(CreateLotDto, { date: '2026-01-02', side: 'garder' })).toContain(
      'Le sens du lot se choisit parmi\u202f: buy, sell.',
    );
    expect(await fr(UpdatePreferencesDto, { themeMode: 'sepia' })).toContain(
      'Le thème se choisit parmi\u202f: light, dark, system.',
    );
    expect(await en(UpdatePreferencesDto, { themeMode: 'sepia' })).toContain(
      'The theme is one of: light, dark, system.',
    );
    expect(await en(UpdatePreferencesDto, { colorVision: 'sepia' })).toContain(
      'The colour vision is one of: theme, protan, deutan, tritan.',
    );
    expect(await en(UpdatePreferencesDto, { gradient: 'rainbow' })).toContain(
      'The gradient is one of: none, arc, ribbon, satin.',
    );
    expect(await fr(UpdatePreferencesDto, { gradient: 'rainbow' })).toContain(
      'Le dégradé se choisit parmi\u202f: none, arc, ribbon, satin.',
    );
    expect(await en(UpdatePreferencesDto, { gradient: 'satin' })).toEqual([]);
  });

  /**
   * The one preference that is a figure rather than a word. The column is JSON, so
   * without a bound a caller could leave a layout nobody can read, or a shape nothing
   * downstream expects.
   */
  it('quotes the bounds it enforces on the overview split', async () => {
    expect(await fr(UpdatePreferencesDto, { overviewSplit: 95 })).toContain(
      'La part de la courbe dans la synthèse fait 90\u202f% au maximum.',
    );
    expect(await en(UpdatePreferencesDto, { overviewSplit: 1 })).toContain(
      "The curve's share of the overview is 10% at the smallest.",
    );
    expect(await fr(UpdatePreferencesDto, { overviewSplit: 70.5 })).toContain(
      'La part de la courbe dans la synthèse se transmet en pourcentage entier.',
    );
    expect(await fr(UpdatePreferencesDto, { overviewSplit: 55 })).toEqual([]);
  });

  it("takes the last What's new version as a version number, in both languages", async () => {
    expect(await fr(UpdatePreferencesDto, { whatsNewSeen: 'latest' })).toContain(
      "La dernière version des nouveautés lue s'écrit comme un numéro de version, par exemple 0.2.0.",
    );
    expect(await en(UpdatePreferencesDto, { whatsNewSeen: 7 })).toContain(
      "The last What's new version read travels as text.",
    );
    expect(await en(UpdatePreferencesDto, { whatsNewSeen: `1.0.0-${'x'.repeat(32)}` })).toContain(
      "The What's new version read is 32 characters at the longest.",
    );
    expect(await fr(UpdatePreferencesDto, { whatsNewSeen: '0.2.0' })).toEqual([]);
    expect(await fr(UpdatePreferencesDto, { whatsNewSeen: '0.3.0-dev' })).toEqual([]);
  });

  it('takes the three-card row as two whole percentages, bounded the same way', async () => {
    expect(await fr(UpdatePreferencesDto, { overviewSplitWide: [47] })).toContain(
      'Les séparations de la synthèse sur trois cartes se transmettent en 2 pourcentages.',
    );
    expect(await en(UpdatePreferencesDto, { overviewSplitWide: [47, 95] })).toContain(
      'A rule of the three-card overview sits at 90% at the largest.',
    );
    expect(await fr(UpdatePreferencesDto, { overviewSplitWide: [47.5, 71] })).toContain(
      'Les séparations de la synthèse sur trois cartes se transmettent en pourcentages entiers.',
    );
    expect(await fr(UpdatePreferencesDto, { overviewSplitWide: [47, 71] })).toEqual([]);
  });

  it('answers in French outside the wealth forms too', async () => {
    expect(await fr(CreateApiKeyDto, { name: 'clé', scopes: [] })).toContain(
      'Au moins un droit est requis.',
    );
    expect(await fr(SetCredentialDto, { value: '' })).toContain(
      'La clé fait 1 caractère au minimum.',
    );
    expect(await fr(SituationDto, { taxRate: 120 })).toContain(
      "Le taux d'imposition plafonne à 100\u202f%.",
    );
    expect(await fr(BudgetSeriesQueryDto, { months: 999 })).toContain(
      'La série porte 120 mois au maximum.',
    );
    expect(await fr(ExportRequestDto, { passphrase: 'court' })).toContain(
      'La phrase de passe fait 10 caractères au minimum.',
    );
  });

  /**
   * The two halves of a date that the shape alone never caught, which cost the two worst
   * silent writes on the import surface: `2026-02-31` rolled forward to the 3rd of March,
   * and a balance dated in the year 2999 stayed the newest the account had for ever,
   * valuing it at whatever that row said.
   */
  it('refuses a day the calendar has not, and one outside the window', async () => {
    const lot = { side: 'buy', quantity: '1', unitPrice: '10' };
    const operation = { accountId: 'a', amount: '-1.00', label: 'x' };
    const line = { isin: 'FR0000120271', quantity: '1' };
    const doors: ReadonlyArray<readonly [new () => object, object, string, string]> = [
      [AddBalanceDto, { balance: '10.00' }, 'date', "La date du solde s'écrit"],
      [PatchBalanceDto, { balance: '10.00' }, 'date', "La date du solde s'écrit"],
      [CreateTransactionDto, operation, 'date', "La date de l'opération s'écrit"],
      [PatchTransactionDto, {}, 'date', "La date de l'opération s'écrit"],
      [CreateLotDto, lot, 'date', "La date du lot s'écrit"],
      [PatchLotDto, {}, 'date', "La date du lot s'écrit"],
      [AddHoldingDto, line, 'entryDate', "La date d'entrée en portefeuille s'écrit"],
      [AddCryptoHoldingDto, { symbol: 'BTC', quantity: '1' }, 'entryDate', "La date d'entrée"],
      [PatchHoldingDto, {}, 'entryDate', "La date d'entrée en portefeuille s'écrit"],
    ];
    for (const [cls, rest, field, shape] of doors) {
      const at = (day: string) => ({ ...rest, [field]: day });
      expect(await fr(cls, at('2026-02-31'))).toEqual(["Ce jour n'existe pas au calendrier."]);
      expect(await en(cls, at('2026-02-31'))).toEqual(['There is no such day in the calendar.']);
      // Both ends of the window, and both named in the sentence: a year typed 2999
      // instead of 2026, and a year read off something that was never a statement.
      for (const day of ['2999-01-01', '1066-10-14']) {
        const said = await fr(cls, at(day));
        expect(said).toHaveLength(1);
        expect(said[0]).toMatch(/^Cette date sort de la fenêtre acceptée, du 1900-01-01 au /);
      }
      // A month that does not exist reached Prisma as an Invalid Date, a 500.
      expect(await fr(cls, at('2026-13-01'))).toEqual(["Ce jour n'existe pas au calendrier."]);
      // And the shape refusal is still the shape refusal, so a caller sending an instant
      // is told what to send rather than that the day does not exist.
      const instant = await fr(cls, at('2026-01-02T10:00:00Z'));
      expect(instant).toHaveLength(1);
      expect(instant[0]).toMatch(new RegExp(`^${shape}`));
      expect(await fr(cls, at('2026-01-02'))).toEqual([]);
    }
  });

  it('leaves no class-validator English in a French answer', async () => {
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

describe('The JSON number, refused family by family', () => {
  it.each(AMOUNT_FAMILIES)('refuses a number on $family', async ({ cls, valid, field }) => {
    // The valid body first, so a case that refused everything could not pass.
    expect(await fr(cls, valid)).toEqual([]);

    const asNumber = { ...valid, [field]: 12.34 };
    const said = await fr(cls, asNumber);
    expect(said).toContain(
      'Cette valeur se transmet en texte et non en nombre JSON\u202f: "12.34" et non 12.34. ' +
        "Un nombre JSON est un flottant à l'arrivée, et il aurait déjà perdu ses derniers " +
        'chiffres avant même que le serveur ne le lise.',
    );
  });

  it.each(AMOUNT_FAMILIES)('says it in English too on $family', async ({ cls, valid, field }) => {
    const said = await en(cls, { ...valid, [field]: 12.34 });
    expect(said).toContain(
      'This value travels as text and not as a JSON number: "12.34" and not 12.34. A JSON ' +
        'number arrives as a float, and it would already have dropped its last digits before ' +
        'the server ever read it.',
    );
  });

  it('refuses zero and the integers, which nothing loses, like the rest', async () => {
    // The tempting exception: 0 and 42 survive a double intact, so a rule written on
    // "would this lose anything" would let them through and leave the shape of the field
    // depending on its value. The refusal is about the form, not about the figure.
    for (const value of [0, 42, -1]) {
      expect(await fr(AddBalanceDto, { balance: value })).toHaveLength(1);
    }
  });

  it('accepts the same value as soon as it is written as text', async () => {
    for (const value of ['0', '42', '-1', '0.01', '-1234.56']) {
      expect(await fr(AddBalanceDto, { balance: value })).toEqual([]);
    }
  });
});

/**
 * The two doors these cases hold, and what they let through.
 *
 * Each turns an accepted entry into a 400, and both were display defects rather than
 * breaches: a balance filed on the previous day, and a property card drawing a
 * translation key. What matters here is the explicit refusal, since a silence was the
 * problem, and just as much what has to keep going through.
 */
describe("A balance's date is a day, not an instant", () => {
  it('refuses a timestamp, which would file the balance on the previous day', async () => {
    // From a timezone ahead of UTC, an instant just after midnight becomes the previous
    // day, answered with a 201, and the upsert on (account, day) overwrites that day.
    expect(
      await fr(AddBalanceDto, { balance: '1234.56', date: '2026-09-04T00:30:00+02:00' }),
    ).toEqual(["La date du solde s'écrit au format AAAA-MM-JJ."]);
    expect(await en(AddBalanceDto, { balance: '1234.56', date: '2026-09-04T00:30:00Z' })).toEqual([
      'The date of the balance is written YYYY-MM-DD.',
    ]);
  });

  it('accepts the day, and the absence of a day, which means today', async () => {
    expect(await fr(AddBalanceDto, { balance: '1234.56', date: '2026-09-04' })).toEqual([]);
    expect(await fr(AddBalanceDto, { balance: '1234.56' })).toEqual([]);
  });

  it('holds the correction to the same format', async () => {
    expect(await fr(PatchBalanceDto, { date: '2026-09-04T00:30:00+02:00' })).toEqual([
      "La date du solde s'écrit au format AAAA-MM-JJ.",
    ]);
    expect(await fr(PatchBalanceDto, { date: '2026-09-04' })).toEqual([]);
  });
});

describe('A null in a correction is refused, never read as a value', () => {
  // `@IsOptional` passes a null as it passes an absent key: `{date: null}` dated a balance
  // 1970-01-01, `{archived: null}` reopened an account, and the rest reached a 500.
  const columns: ReadonlyArray<readonly [new () => object, string]> = [
    [PatchBalanceDto, 'date'],
    [PatchBalanceDto, 'balance'],
    [PatchAccountDto, 'archived'],
    [PatchAccountDto, 'name'],
    [PatchGoalDto, 'name'],
    [PatchCategoryDto, 'name'],
  ];

  it.each(columns.map(([cls, field]) => [cls.name, field, cls] as const))(
    '%s refuses a null %s',
    async (_, field, cls) => {
      expect(await fr(cls, { [field]: null })).not.toEqual([]);
    },
  );

  it('still leaves an absent key alone', async () => {
    for (const [cls] of columns) expect(await fr(cls, {})).toEqual([]);
  });
});

describe("A property's kind is chosen from the list", () => {
  it('refuses an unknown value, naming the ones that exist', async () => {
    // An unknown kind answered 200 and the card drew the translation key itself.
    const said = await fr(PatchAccountDto, { realEstateKind: 'chateau-fort' });
    expect(said).toEqual([
      'Le type de bien se choisit parmi\u202f: residence_principale, residence_secondaire, ' +
        'locatif, lmnp, scpi, autre.',
    ]);
    expect(await en(PatchAccountDto, { realEstateKind: 'chateau-fort' })).toEqual([
      'The kind of property is one of: residence_principale, residence_secondaire, ' +
        'locatif, lmnp, scpi, autre.',
    ]);
  });

  it('accepts the six the selector offers', async () => {
    for (const kind of REAL_ESTATE_KINDS) {
      expect(await fr(PatchAccountDto, { realEstateKind: kind })).toEqual([]);
    }
  });

  it('accepts the empty string, which clears the column', async () => {
    // The selector's first option, "not stated", which the service reads as a clearing. A
    // refusal here would take away the reader's right to retract.
    expect(await fr(PatchAccountDto, { realEstateKind: '' })).toEqual([]);
  });

  it('refuses null, which is not a second way to say "empty"', async () => {
    // `@ValidateIf` rather than `@IsOptional`: the latter passes on `null` too, and a
    // field accepting two spellings of one clearing soon accepts a third. Nothing sends
    // null: the selector writes the empty string.
    expect(await fr(PatchAccountDto, { realEstateKind: null })).toEqual([
      'Le type de bien se choisit parmi\u202f: residence_principale, residence_secondaire, ' +
        'locatif, lmnp, scpi, autre.',
    ]);
  });

  it('leaves details free, which is what its own comment claims', async () => {
    // The decision taken with the kind: a rich record is validated and typed on the
    // client, and the column is JSON. Only a non-object, or one past the size cap, is refused.
    expect(
      await fr(PatchAccountDto, { details: { propertyType: 'donjon', nImporteQuoi: 42 } }),
    ).toEqual([]);
    expect(await fr(PatchAccountDto, { details: 'rien' })).toEqual([
      'La fiche du bien se transmet en objet JSON.',
    ]);
    expect(await en(PatchAccountDto, { details: { description: 'x'.repeat(16_000) } })).toEqual([
      'The property sheet is 16000 characters at the longest.',
    ]);
  });
});
