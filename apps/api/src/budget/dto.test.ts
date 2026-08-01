// `@Type` on the DTO is a class-transformer decorator, which reads design-time metadata.
import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BUDGET_SERIES_MAX_MONTHS, BudgetSeriesQueryDto } from './dto';

/**
 * The span parameter GET /budget/series takes so the trend block on the budget page can
 * follow its own period selector. It arrives as a string on the URL, and the global
 * pipe does not enable implicit conversion, so the coercion being declared on the DTO
 * is the whole reason a plain `?months=12` is not rejected as a non-integer.
 */
const parse = (payload: Record<string, unknown>) => plainToInstance(BudgetSeriesQueryDto, payload);

const errorsFor = (payload: Record<string, unknown>) =>
  validateSync(parse(payload), { whitelist: true, forbidNonWhitelisted: true });

describe('BudgetSeriesQueryDto : la portee demandee a la serie mensuelle', () => {
  it('accepte une valeur absente, la route gardant sa portee par defaut', () => {
    expect(errorsFor({})).toHaveLength(0);
    expect(parse({}).months).toBeUndefined();
  });

  it('convertit la chaine de l’URL en entier', () => {
    expect(errorsFor({ months: '12' })).toHaveLength(0);
    expect(parse({ months: '12' }).months).toBe(12);
  });

  it('accepte les bornes et ce qui est entre', () => {
    for (const v of ['1', '6', '12', '24', String(BUDGET_SERIES_MAX_MONTHS)]) {
      expect(errorsFor({ months: v })).toHaveLength(0);
    }
  });

  it('refuse zero, le negatif, le fractionnaire et au dela de la borne', () => {
    for (const v of ['0', '-6', '1.5', String(BUDGET_SERIES_MAX_MONTHS + 1)]) {
      expect(errorsFor({ months: v }).map((e) => e.property)).toEqual(['months']);
    }
  });

  it('refuse ce qui n’est pas un nombre', () => {
    expect(errorsFor({ months: 'douze' }).map((e) => e.property)).toEqual(['months']);
  });

  it('refuse un parametre inconnu plutot que de l’ignorer', () => {
    expect(errorsFor({ window: '1y' }).map((e) => e.property)).toEqual(['window']);
  });
});
