// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ageDays, ageIn, frToIso, isoToFr } from './date';

// A fixed "today" so an age is asserted rather than observed.
const TODAY = new Date('2026-08-01T10:00:00.000Z');

describe('ageDays', () => {
  it('compte des jours entiers, sans se laisser decaler par l heure', () => {
    expect(ageDays('2026-08-01', TODAY)).toBe(0);
    expect(ageDays('2026-07-31', TODAY)).toBe(1);
    expect(ageDays('2026-07-27', TODAY)).toBe(5);
  });

  it('ne rend jamais un age negatif pour une date de demain', () => {
    expect(ageDays('2026-08-02', TODAY)).toBe(0);
  });

  it('lit le jour en UTC des deux cotes', () => {
    // 23:30 UTC is already tomorrow in Paris and still today here: the stored days
    // are UTC midnights, so reading one end locally would age a same-day figure by
    // a day for every reader east of Greenwich.
    expect(ageDays('2026-08-01', new Date('2026-08-01T23:30:00.000Z'))).toBe(0);
  });
});

describe('ageIn', () => {
  it('dit le jour tant que le jour veut dire quelque chose', () => {
    expect(ageIn(0)).toEqual({ unit: 'today', count: 0 });
    expect(ageIn(1)).toEqual({ unit: 'day', count: 1 });
    expect(ageIn(30)).toEqual({ unit: 'day', count: 30 });
  });

  it('passe au mois, puis a l annee', () => {
    expect(ageIn(31)).toEqual({ unit: 'month', count: 1 });
    expect(ageIn(200)).toEqual({ unit: 'month', count: 6 });
    expect(ageIn(365)).toEqual({ unit: 'year', count: 1 });
    expect(ageIn(2000)).toEqual({ unit: 'year', count: 5 });
  });

  it('arrondit toujours vers le bas, donc ne vieillit jamais une valeur', () => {
    // 59 days is one month and never two, 729 is one year and never two. An age
    // shown as a fact must not be able to overstate itself.
    expect(ageIn(59)).toEqual({ unit: 'month', count: 1 });
    expect(ageIn(729)).toEqual({ unit: 'year', count: 1 });
  });

  it('ne dit jamais douze mois, qui est une annee', () => {
    // The last day before the anniversary, on the average month: 364 / 30.44 is
    // eleven and change, so the count coarsens straight from eleven to one year.
    expect(ageIn(364)).toEqual({ unit: 'month', count: 11 });
  });
});

describe('isoToFr / frToIso', () => {
  it('fait l aller-retour', () => {
    expect(isoToFr('2021-03-12')).toBe('12/03/2021');
    expect(frToIso('12/03/2021')).toBe('2021-03-12');
  });

  it('refuse ce qui n est pas une date', () => {
    expect(frToIso('32/13/2021')).toBeUndefined();
    expect(isoToFr(null)).toBe('');
  });
});
