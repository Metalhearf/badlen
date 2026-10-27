// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it, vi } from 'vitest';
import i18n, { switchLanguage } from './index';
import { LANGUAGES } from './localeBundles';
import { reloadModuleGraph } from '../test/modules';

/**
 * One language on the first screen, and the other one on demand.
 *
 * An eager glob puts both languages in the entry bundle, 108.8 kB raw a reader never
 * reads. Splitting it is only worth having if two things hold: the language in use is
 * in before anything renders, and the one that is not in use stays out until someone
 * asks for it. The first assertion below is the one that fails if the split is quietly
 * undone by a re-added `eager: true` or a `fallbackLng` that preloads French for an
 * English reader, so it is the guard on the saving.
 *
 * The rest is the price the split has to pay for: switching is a fetch now, so it
 * can be raced and it can fail, and neither may leave the interface mute.
 */
describe('a language is fetched, not bundled', () => {
  // Put to a boot of its own rather than to the instance this file already holds.
  // i18next is one object for the whole process, its store keeps every language any
  // suite has ever switched to, and `vi.resetModules()` does not reach into a package.
  // `localeBundles` is where the saving actually is: a language it has not fetched is
  // a chunk the reader never downloaded.
  it('starts with the language in use and nothing else', async () => {
    await reloadModuleGraph();
    const { default: booted, i18nReady } =
      await vi.importActual<typeof import('./index')>('./index');
    await i18nReady;
    const fetched = await vi.importActual<typeof import('./localeBundles')>('./localeBundles');

    expect(fetched.peekLocale(booted.language)).toBeTruthy();
    for (const other of LANGUAGES.filter((l) => l !== booted.language)) {
      expect(fetched.peekLocale(other)).toBeUndefined();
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

  it('runs the caller back before it applies the language, never after', async () => {
    const start = i18n.language;
    const other = start === 'en' ? 'fr' : 'en';
    const order: string[] = [];
    const applied = () => order.push('applied');

    i18n.on('languageChanged', applied);
    await switchLanguage(other, () => order.push('recorded'));
    i18n.off('languageChanged', applied);

    // The stored language preference is written in that callback, and lib/format.ts
    // reads it for every figure, date and window label instead of asking i18next.
    // Applied first, those render one pass behind the heading above them.
    expect(order).toEqual(['recorded', 'applied']);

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
