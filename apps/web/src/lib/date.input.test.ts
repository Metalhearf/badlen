// @vitest-environment node
// Nothing here renders; what it needs of a browser is a place to keep a preference.
import { beforeEach, describe, expect, it } from 'vitest';
import { installLocalStorage } from '../test/localStorage';
import { PREF_DATE_KEY, PREF_LANG_KEY, type DateFormat } from './preferences';

const store = installLocalStorage();

const { dateInputPattern, dayFirst, parseDateInput, readDateInput, renderDateInput, spellDate } =
  await import('./date');

/**
 * The four notations a reader can be looking at.
 *
 * Three of them, and not one, is the whole reason this file exists: a box writing one fixed
 * notation at everybody contradicts the setting every reader but one has chosen. `locale`
 * is two of the four because it is the language that decides it.
 */
const PREFERENCES: { name: string; fmt: DateFormat; lang: string; shows: string }[] = [
  { name: 'locale, in French', fmt: 'locale', lang: 'fr', shows: '12 janv. 2026' },
  { name: 'locale, in English', fmt: 'locale', lang: 'en', shows: '12 Jan 2026' },
  { name: 'day first', fmt: 'dmy', lang: 'fr', shows: '12/01/2026' },
  { name: 'ISO', fmt: 'iso', lang: 'fr', shows: '2026-01-12' },
];

function choose(fmt: DateFormat, lang = 'fr'): void {
  store.setItem(PREF_DATE_KEY, fmt);
  store.setItem(PREF_LANG_KEY, lang);
}

beforeEach(() => store.clear());

describe('the notation a stored day comes back in', () => {
  for (const { name, fmt, lang, shows } of PREFERENCES) {
    it(`is the one the reader chose: ${name}`, () => {
      choose(fmt, lang);
      expect(renderDateInput('2026-01-12')).toBe(shows);
    });
  }

  it('reads the day as written and not as an instant', () => {
    // `new Date('2026-01-12')` is midnight UTC, which is still the 11th west of Greenwich.
    choose('dmy');
    expect(renderDateInput('2026-01-12')).toBe('12/01/2026');
    expect(renderDateInput(null)).toBe('');
    expect(renderDateInput('')).toBe('');
  });

  it('asks for the letters in the reader own order', () => {
    const letters = { day: 'JJ', month: 'MM', year: 'AAAA' };
    expect(dateInputPattern(letters, 'dmy')).toBe('JJ/MM/AAAA');
    expect(dateInputPattern(letters, 'iso')).toBe('AAAA-MM-JJ');
    choose('locale', 'en');
    expect(dateInputPattern(letters, 'locale')).toBe('JJ/MM/AAAA');
  });
});

/**
 * Every notation is accepted, whichever one the reader has set. Nobody gets thrown out for
 * typing a date the way they type dates.
 */
describe('what a date box takes', () => {
  for (const { name, fmt, lang } of PREFERENCES) {
    it(`takes them all under: ${name}`, () => {
      choose(fmt, lang);
      for (const typed of [
        '25/12/2026',
        '25-12-2026',
        '25.12.2026',
        '2026-12-25',
        '2026/12/25',
        '25122026',
        '20261225',
        '25 decembre 2026',
        '25 déc. 2026',
        '25 December 2026',
        'Dec 25 2026',
        '  25/12/2026  ',
      ]) {
        expect(parseDateInput(typed), typed).toBe('2026-12-25');
      }
    });
  }

  it('takes a day the reader own order would have refused', () => {
    // An ISO reader reads the month first, so `25/12` is month 25. The other reading is
    // the only real day there, and a reader who typed one is not made to type it again.
    choose('iso');
    expect(parseDateInput('25/12/2026')).toBe('2026-12-25');
    // And the same the other way: month 13 does not exist, so a day-first reader typing
    // an American order is understood rather than left with an empty day.
    choose('dmy');
    expect(parseDateInput('12/13/2026')).toBe('2026-12-13');
  });

  it('refuses what is not a day at all', () => {
    choose('dmy');
    for (const typed of ['', '  ', '32/01/2026', '29/02/2026', '13/13/2026', 'hier', '12/2026']) {
      expect(parseDateInput(typed), typed).toBeUndefined();
    }
    expect(parseDateInput('29/02/2024')).toBe('2024-02-29');
  });

  it('refuses a two-digit year, which no preference can settle', () => {
    choose('dmy');
    expect(parseDateInput('12/01/98')).toBeUndefined();
  });
});

/**
 * `03/04/2026` is the 3rd of April to one reader and the 4th of March to another, and both
 * are real days. The reader's own format decides it, never an order of attempts, and
 * `ambiguous` is how the box knows to say out loud what it understood.
 */
describe('a date that reads two ways', () => {
  it('is the day the reader own format says it is', () => {
    choose('dmy');
    expect(readDateInput('03/04/2026')).toEqual({ iso: '2026-04-03', ambiguous: true });
    choose('iso');
    expect(readDateInput('03/04/2026')).toEqual({ iso: '2026-03-04', ambiguous: true });
    choose('locale', 'en');
    expect(readDateInput('03/04/2026')).toEqual({ iso: '2026-04-03', ambiguous: true });
  });

  it('follows the same order typed without separators', () => {
    choose('dmy');
    expect(readDateInput('03042026')).toEqual({ iso: '2026-04-03', ambiguous: true });
    choose('iso');
    expect(readDateInput('03042026')).toEqual({ iso: '2026-03-04', ambiguous: true });
  });

  it('is not ambiguous when only one reading is a day', () => {
    choose('dmy');
    expect(readDateInput('25/12/2026')).toEqual({ iso: '2026-12-25', ambiguous: false });
    expect(readDateInput('2026-04-03')).toEqual({ iso: '2026-04-03', ambiguous: false });
    expect(readDateInput('3 avril 2026')).toEqual({ iso: '2026-04-03', ambiguous: false });
  });

  it('is not ambiguous when both readings are the same day', () => {
    choose('dmy');
    expect(readDateInput('05/05/2026')).toEqual({ iso: '2026-05-05', ambiguous: false });
  });

  it('never reads a day before 1900, which no box may store', () => {
    choose('iso');
    expect(readDateInput('20080415')).toEqual({ iso: '2008-04-15', ambiguous: false });
    choose('dmy');
    expect(readDateInput('20080415')).toEqual({ iso: '2008-04-15', ambiguous: false });
  });

  it('never reads a swapped day where the year sits in front', () => {
    choose('dmy');
    expect(readDateInput('2026-04-03')?.iso).toBe('2026-04-03');
  });
});

describe('which of the day and the month a format writes first', () => {
  it('is asked of the format, and of the language when the format defers to it', () => {
    expect(dayFirst('dmy')).toBe(true);
    expect(dayFirst('iso')).toBe(false);
    choose('locale', 'fr');
    expect(dayFirst('locale')).toBe(true);
    choose('locale', 'en');
    expect(dayFirst('locale')).toBe(true);
  });
});

describe('a day said in full', () => {
  it('names the month, so the reader can see which number was which', () => {
    choose('dmy', 'fr');
    expect(spellDate('2026-04-03')).toBe('3 avril 2026');
    choose('dmy', 'en');
    expect(spellDate('2026-04-03')).toBe('3 April 2026');
    expect(spellDate('not a day')).toBe('');
  });

  it('keeps a year under a hundred as written, not as 19xx', () => {
    choose('dmy', 'en');
    expect(spellDate('0008-04-15')).toBe('15 April 8');
    expect(renderDateInput('0008-04-15')).not.toContain('1908');
    expect(readDateInput('15/04/0008')).toBeUndefined();
  });
});
