import i18n, { type BackendModule, type ReadCallback } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { readLangPref } from '../lib/preferences';
import { loadLocale, peekLocale, type LocaleBundle } from './localeBundles';
import { renderBootFailureScreen } from './bootFailureScreen';

// Each language is a chunk (locales/<lng>/index.ts), fetched by this backend when read;
// `course` and `learn` register themselves from the Learn chunk.
const bundleBackend: BackendModule = {
  type: 'backend',
  init: () => {},
  read(lng: string, ns: string, callback: ReadCallback) {
    // `null`, not `{}`: an empty object would make `hasResourceBundle` claim the Learn text.
    const answer = (bundle: LocaleBundle) => callback(null, bundle[ns] ?? null);
    // Already fetched: answer synchronously, so init stays a single tick.
    const hit = peekLocale(lng);
    if (hit) {
      answer(hit);
      return;
    }
    loadLocale(lng).then(
      answer,
      // `false` is i18next's "do not retry"; `switchLanguage` reports the failure.
      (err: unknown) => callback(err as Error, false),
    );
  },
};

/**
 * The language the first paint is in, fetched before i18next starts, so no other language
 * or raw key flashes past. On failure French is tried once (separate chunks); failing
 * both, the reader is told in words rather than left a blank page.
 */
async function fetchInitialLanguage(): Promise<[string, LocaleBundle]> {
  const preferred = readLangPref();
  try {
    return [preferred, await loadLocale(preferred)];
  } catch {
    if (preferred === 'fr') throw new Error('i18n: no locale could be loaded');
    return ['fr', await loadLocale('fr')];
  }
}

/**
 * Switching language, which means fetching one; `languageChanged` fires only once the
 * resources are in, and only the last of two quick switches applies. False when the fetch
 * failed, for the caller to say so.
 *
 * `onLoaded` runs after the fetch and before the switch: `lib/format.ts` reads the stored
 * preference, so a later write would render figures one pass behind.
 */
let wantedLng: string;

export async function switchLanguage(lng: string, onLoaded?: () => void): Promise<boolean> {
  wantedLng = lng;
  try {
    await loadLocale(lng);
  } catch {
    return false;
  }
  // A later switch won the race and applies itself.
  if (wantedLng !== lng) return true;
  onLoaded?.();
  await i18n.changeLanguage(lng);
  return true;
}

// <html lang> follows the UI language, for screen readers and translation offers.
const syncDocumentLang = (lng: string) => {
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
};
i18n.on('languageChanged', syncDocumentLang);

/** Settles once the first language is in and i18next runs on it; main.tsx renders after. */
export const i18nReady = (async () => {
  let initialBundle: LocaleBundle;
  try {
    [wantedLng, initialBundle] = await fetchInitialLanguage();
  } catch (err) {
    const root = typeof document !== 'undefined' ? document.getElementById('root') : null;
    if (root) renderBootFailureScreen(root, () => location.reload());
    throw err;
  }
  await i18n
    .use(bundleBackend)
    .use(initReactI18next)
    .init({
      lng: wantedLng,
      // Derived from the bundle, so adding a namespace stays "drop a JSON file".
      ns: Object.keys(initialBundle),
      defaultNS: 'common',
      // No fallback: i18next preloads it, which would put the second language in the first
      // screen. The files are held key for key by i18n/parity.test.ts.
      fallbackLng: false,
      interpolation: { escapeValue: false },
      returnNull: false,
    });
  syncDocumentLang(i18n.language);
})();

export default i18n;
