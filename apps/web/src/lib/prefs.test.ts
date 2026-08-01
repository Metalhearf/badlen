// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { afterEach, describe, expect, it } from 'vitest';
import { installLocalStorage } from '../test/localStorage';
import { PREF_DATE_KEY, PREF_WINDOW_KEY, readDateFormat, readDefaultWindow } from './prefs';

installLocalStorage();

/**
 * Two preferences the settings form offered and that never took effect.
 *
 * Both readers compare the raw stored string — one against TIME_WINDOWS, the other against
 * its three literals — while the form wrote through `usePersistentState`, which JSON
 * encodes. Storage therefore held `"3m"` with the quotes, matching nothing, and the
 * dashboard opened on 1y and the charts formatted dates as `locale` whatever the reader
 * had chosen. `readLangPref` had been given a tolerance for exactly this; these two had
 * not.
 */
afterEach(() => {
  localStorage.removeItem(PREF_WINDOW_KEY);
  localStorage.removeItem(PREF_DATE_KEY);
});

describe('readDefaultWindow', () => {
  it('lit la valeur ecrite en chaine nue', () => {
    localStorage.setItem(PREF_WINDOW_KEY, '3m');
    expect(readDefaultWindow()).toBe('3m');
  });

  it('lit aussi la valeur encodee en JSON par une version anterieure', () => {
    // The form that shipped before the preferences store wrote this shape, and this is the
    // case that silently fell back to 1y.
    localStorage.setItem(PREF_WINDOW_KEY, '"3m"');
    expect(readDefaultWindow()).toBe('3m');
  });

  it('retombe sur 1y sans valeur, ou sur une valeur inconnue', () => {
    expect(readDefaultWindow()).toBe('1y');
    localStorage.setItem(PREF_WINDOW_KEY, '"un siecle"');
    expect(readDefaultWindow()).toBe('1y');
  });
});

describe('readDateFormat', () => {
  it('lit la valeur ecrite en chaine nue', () => {
    localStorage.setItem(PREF_DATE_KEY, 'iso');
    expect(readDateFormat()).toBe('iso');
  });

  it('lit aussi la valeur encodee en JSON par une version anterieure', () => {
    localStorage.setItem(PREF_DATE_KEY, '"dmy"');
    expect(readDateFormat()).toBe('dmy');
  });

  it('retombe sur locale sans valeur, ou sur une valeur inconnue', () => {
    expect(readDateFormat()).toBe('locale');
    localStorage.setItem(PREF_DATE_KEY, '"babylonien"');
    expect(readDateFormat()).toBe('locale');
  });
});
