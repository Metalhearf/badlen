// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ageDays, ageIn, daysUntil, delayIn, frToIso, isoToFr } from './date';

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

describe('daysUntil', () => {
  it("compte 487 jours jusqu'au cap fiscal, depuis un instant injecté", () => {
    // The card the owner was reading: an assurance-vie opened 01/08/2019 matures on
    // 01/08/2027, and 01/04/2026 is 487 days before it. The reference instant is a
    // parameter precisely so this figure never expires with the suite.
    expect(daysUntil('2027-08-01', new Date('2026-04-01T12:00:00.000Z'))).toBe(487);
  });

  it('dit 1 et non 0 à un lecteur qui lit à 23 h la veille', () => {
    // A millisecond gap divided by 86 400 000 is 0 here: one hour is less than a day.
    // Built with the local constructor, so the reader is at 23:00 in whichever zone
    // this suite runs in.
    expect(daysUntil('2027-08-01', new Date(2027, 6, 31, 23, 0))).toBe(1);
    expect(daysUntil('2027-08-01', new Date(2027, 7, 1, 0, 1))).toBe(0);
    expect(daysUntil('2027-08-01', new Date(2027, 7, 2, 0, 1))).toBe(-1);
  });

  it("compte les jours du lecteur, pas ceux d'UTC", () => {
    // One instant, two readers. 31/07/2027 19:00 UTC is already 01/08 in Kiritimati
    // (UTC+14) and still 31/07 in Los Angeles: the deadline is today for one and
    // tomorrow for the other, and both answers are the right one.
    const instant = new Date('2027-07-31T19:00:00.000Z');
    const tz = process.env.TZ;
    try {
      process.env.TZ = 'Pacific/Kiritimati';
      expect(daysUntil('2027-08-01', instant)).toBe(0);
      process.env.TZ = 'America/Los_Angeles';
      expect(daysUntil('2027-08-01', instant)).toBe(1);
    } finally {
      process.env.TZ = tz;
    }
  });

  it('reste un compte de jours entiers à travers un changement d heure', () => {
    // Europe/Paris springs forward on 28/03/2027, so one of the two local days between
    // these ends is 23 hours long. Calendar days do not care, and the count is 2.
    const tz = process.env.TZ;
    try {
      process.env.TZ = 'Europe/Paris';
      expect(daysUntil('2027-03-29', new Date(2027, 2, 27, 12, 0))).toBe(2);
    } finally {
      process.env.TZ = tz;
    }
  });

  it("se tait sur ce qui n'est pas un jour", () => {
    expect(daysUntil('', TODAY)).toBeNull();
    expect(daysUntil('bientôt', TODAY)).toBeNull();
  });
});

describe('delayIn', () => {
  it('nomme aujourd hui, demain et hier au lieu de les compter', () => {
    // "Dans 0 jour" is the reading this exists to prevent, and "dans -1 jour" with it.
    expect(delayIn(0)).toEqual({ unit: 'today', count: 0 });
    expect(delayIn(1)).toEqual({ unit: 'tomorrow', count: 1 });
    expect(delayIn(-1)).toEqual({ unit: 'yesterday', count: 1 });
  });

  it('compte en jours tant que le nombre tient sur trois chiffres', () => {
    expect(delayIn(2)).toEqual({ unit: 'days', count: 2 });
    expect(delayIn(487)).toEqual({ unit: 'days', count: 487 });
    expect(delayIn(999)).toEqual({ unit: 'days', count: 999 });
  });

  it('passe aux années au-delà, sans jamais arrondir vers le haut', () => {
    // 1 000 days is two years and nine months, and the reader is told "plus de 2 ans":
    // a countdown that rounded to the nearest would promise a third year it does not
    // have. An assurance-vie opened today matures in 2 922 days, which is eight.
    expect(delayIn(1000)).toEqual({ unit: 'years', count: 2 });
    expect(delayIn(2922)).toEqual({ unit: 'years', count: 8 });
  });

  it('dit la même chose en arrière pour une échéance passée', () => {
    // No advice card counts down to a day behind the reader today, since the tax rule
    // switches to its matured wording. The renderer answers anyway, so the next dated
    // advice inherits an honest sentence rather than a negative count.
    expect(delayIn(-4)).toEqual({ unit: 'daysAgo', count: 4 });
    expect(delayIn(-999)).toEqual({ unit: 'daysAgo', count: 999 });
    expect(delayIn(-1000)).toEqual({ unit: 'yearsAgo', count: 2 });
  });
});
