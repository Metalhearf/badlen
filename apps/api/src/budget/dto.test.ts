// `@Type` on the DTO is a class-transformer decorator, which reads design-time metadata.
import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BUDGET_SERIES_MAX_MONTHS, BudgetQueryDto, BudgetSeriesQueryDto } from './dto';

/**
 * The span parameter GET /budget/series takes so the trend block on the budget page can
 * follow its own period selector. It arrives as a string on the URL, and the global
 * pipe does not enable implicit conversion, so the coercion being declared on the DTO
 * is the whole reason a plain `?months=12` is not rejected as a non-integer.
 */
const parse = (payload: Record<string, unknown>) => plainToInstance(BudgetSeriesQueryDto, payload);

const errorsFor = (payload: Record<string, unknown>) =>
  validateSync(parse(payload), { whitelist: true, forbidNonWhitelisted: true });

describe('BudgetSeriesQueryDto: the span asked of the monthly series', () => {
  it('accepts an absent value, the route keeping its default span', () => {
    expect(errorsFor({})).toHaveLength(0);
    expect(parse({}).months).toBeUndefined();
  });

  it('turns the URL string into an integer', () => {
    expect(errorsFor({ months: '12' })).toHaveLength(0);
    expect(parse({ months: '12' }).months).toBe(12);
  });

  it('accepts the bounds and what lies between them', () => {
    for (const v of ['1', '6', '12', '24', String(BUDGET_SERIES_MAX_MONTHS)]) {
      expect(errorsFor({ months: v })).toHaveLength(0);
    }
  });

  it('refuses zero, a negative, a fraction and anything past the bound', () => {
    for (const v of ['0', '-6', '1.5', String(BUDGET_SERIES_MAX_MONTHS + 1)]) {
      expect(errorsFor({ months: v }).map((e) => e.property)).toEqual(['months']);
    }
  });

  it('refuses what is not a number', () => {
    expect(errorsFor({ months: 'douze' }).map((e) => e.property)).toEqual(['months']);
  });

  it('refuses an unknown parameter rather than ignoring it', () => {
    expect(errorsFor({ window: '1y' }).map((e) => e.property)).toEqual(['window']);
  });
});

describe('BudgetQueryDto: the two days of a custom period', () => {
  const refused = (payload: Record<string, unknown>) =>
    validateSync(plainToInstance(BudgetQueryDto, payload), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }).map((e) => e.property);

  it('takes a calendar day, and refuses a week, an ordinal day and 30 February', () => {
    expect(refused({ start: '2026-02-01', end: '2026-02-28' })).toEqual([]);
    for (const day of ['2026-W05', '2026-123', '2026-02-30'])
      expect(refused({ start: day })).toEqual(['start']);
    expect(refused({ end: '2026-02-30' })).toEqual(['end']);
  });
});
