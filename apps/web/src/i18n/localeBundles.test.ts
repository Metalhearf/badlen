// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it } from 'vitest';
import i18n, { switchLanguage } from './index';
import { LANGUAGES } from './localeBundles';

/**
 * One language on the first screen, and the other one on demand.
 *
 * The eager glob this replaced put both languages in the entry bundle, 102,9 kB raw
 * a reader never read. Splitting it is only worth having if two things hold: the
 * language in use is in before anything renders, and the one that is not in use
 * stays out until someone asks for it. The first assertion below is the one that
 * fails if the split is quietly undone — a re-added `eager: true`, a `fallbackLng`
 * that preloads French for an English reader — so it is the guard on the saving.
 *
 * The rest is the price the split has to pay for: switching is a fetch now, so it
 * can be raced and it can fail, and neither may leave the interface mute.
 */
describe('a language is fetched, not bundled', () => {
  // First, and deliberately: every later test loads the second language.
  it('starts with the language in use and nothing else', () => {
    expect(i18n.hasResourceBundle(i18n.language, 'common')).toBe(true);
    for (const other of LANGUAGES.filter((l) => l !== i18n.language)) {
      expect(i18n.hasResourceBundle(other, 'common')).toBe(false);
    }
  });

  it('renders the language in use rather than a raw key', () => {
    // A real key, so a store that is registered but empty fails here.
    expect(i18n.t('loading')).not.toBe('loading');
  });

  it('brings the other language in, and only then switches to it', async () => {
    const start = i18n.language;
    const other = start === 'en' ? 'fr' : 'en';

    expect(await switchLanguage(other)).toBe(true);
    expect(i18n.language).toBe(other);
    // The switch resolved, so the strings are in: i18next holds `languageChanged`
    // until its resources have landed, which is what keeps the screen from
    // flashing keys between the click and the fetch.
    expect(i18n.hasResourceBundle(other, 'common')).toBe(true);
    expect(i18n.t('loading')).not.toBe('loading');

    await switchLanguage(start);
  });

  it('lands on the last language asked for when two switches overlap', async () => {
    const start = i18n.language;
    const other = start === 'en' ? 'fr' : 'en';

    // Not awaited in turn: this is the reader clicking twice, and the second click
    // has to win even though the first one started the slower fetch.
    const first = switchLanguage(other);
    const second = switchLanguage(start);
    await Promise.all([first, second]);

    expect(i18n.language).toBe(start);
  });

  it('says a language it cannot fetch failed, and stays where it was', async () => {
    const before = i18n.language;

    expect(await switchLanguage('xx')).toBe(false);

    expect(i18n.language).toBe(before);
    expect(i18n.t('loading')).not.toBe('loading');
  });
});
