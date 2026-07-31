import { describe, it, expect } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SituationDto } from './dto';

/**
 * The bounds on the emergency-fund override, which are the only thing standing between
 * a form and a stored figure the whole tile is computed from. Zero is refused on
 * purpose: it would assert that holding no emergency fund is fine, which is not
 * something this app should let a number say.
 */
const errorsFor = (payload: Record<string, unknown>) =>
  validateSync(plainToInstance(SituationDto, payload), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

const champs = (payload: Record<string, unknown>) => errorsFor(payload).map((e) => e.property);

describe('SituationDto : la cible de matelas fixee par le lecteur', () => {
  it('accepte une valeur absente, la cible restant derivee', () => {
    expect(errorsFor({ pro: 'cdi' })).toHaveLength(0);
  });

  it('accepte les bornes et ce qui est entre', () => {
    for (const v of [1, 6, 12, 24]) {
      expect(errorsFor({ targetMonthsOverride: v })).toHaveLength(0);
    }
  });

  it('refuse zero, le negatif et au-dela de deux ans', () => {
    for (const v of [0, -1, 25, 1000]) {
      expect(champs({ targetMonthsOverride: v })).toEqual(['targetMonthsOverride']);
    }
  });

  it('refuse ce qui n est pas un nombre', () => {
    for (const v of ['six', true, {}]) {
      expect(champs({ targetMonthsOverride: v })).toEqual(['targetMonthsOverride']);
    }
  });

  it('accepte null, qui est la facon d effacer la cible', () => {
    // @IsOptional passe sur null comme sur undefined, et c'est utile ici : c'est ainsi
    // qu'un client remet la cible en mode derive. deriveProfile ne retient qu'un
    // nombre strictement positif, donc null y retombe sur le calcul.
    expect(errorsFor({ targetMonthsOverride: null })).toHaveLength(0);
  });

  it('refuse toujours un champ inconnu', () => {
    // The controller runs with forbidNonWhitelisted, so a typo is an error rather than
    // a silently stored key on the user's JSON column.
    expect(champs({ targetMonths: 6 })).toEqual(['targetMonths']);
  });
});
