import i18n, { type BackendModule, type ReadCallback } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { readLangPref } from '../lib/preferences';
import { loadLocale, peekLocale, type LocaleBundle } from './localeBundles';
import { renderBootFailureScreen } from './bootFailureScreen';

// Locale files live in locales/<lng>/<namespace>.json and are auto-registered by the glob
// in locales/<lng>/index.ts, so adding a namespace is dropping a JSON file. The `course`
// and `learn` namespaces are the exception: hundreds of kilobytes only the Learn area
// reads, registering themselves from the lazily loaded Learn chunk.
//
// One eager glob over every language would put both in the first-screen bundle, so each
// language is a chunk, fetched through this backend when it is the one being read.
const bundleBackend: BackendModule = {
  type: 'backend',
  init: () => {},
  read(lng: string, ns: string, callback: ReadCallback) {
    // `null` rather than `{}`: i18next stores what a backend hands back, so an empty
    // object would register `course` as present-and-empty and `hasResourceBundle` would
    // say the Learn text is in when it is not.
    const answer = (bundle: LocaleBundle) => callback(null, bundle[ns] ?? null);
    // Already fetched: answer without a promise, so i18next's own init stays a
    // single tick and the first paint is not pushed behind a microtask chain.
    const hit = peekLocale(lng);
    if (hit) {
      answer(hit);
      return;
    }
    loadLocale(lng).then(
      answer,
      // `false` is i18next's "do not retry": a missing chunk will not appear on a
      // second ask, and `switchLanguage` below is what reports the failure.
      (err: unknown) => callback(err as Error, false),
    );
  },
};

/**
 * The language the first paint is in.
 *
 * Fetched *before* i18next is initialised, so the reader never sees the other language's
 * defaults flash past, an empty screen, or raw keys. The cost is one round trip added to
 * the boot, and it buys back what the other language would add to the entry bundle.
 *
 * If that fetch fails, French is tried once: the two languages are separate chunks, so one
 * can be missing while the other is fine. If neither can be had, the reader is told in
 * plain words rather than left with a blank page.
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

let initialLng: string;
let initialBundle: LocaleBundle;
try {
  [initialLng, initialBundle] = await fetchInitialLanguage();
} catch (err) {
  const root = typeof document !== 'undefined' ? document.getElementById('root') : null;
  if (root) renderBootFailureScreen(root, () => location.reload());
  throw err;
}

await i18n
  .use(bundleBackend)
  .use(initReactI18next)
  .init({
    lng: initialLng,
    // The namespaces the language that just came down actually carries. i18next wants
    // the list up front, and deriving it from the bundle keeps "add a namespace" at
    // "drop a JSON file" -- the parity test is what holds the two languages level.
    ns: Object.keys(initialBundle),
    defaultNS: 'common',
    // No fallback language, which is what keeps the second one out of the first screen:
    // i18next preloads its fallback. It covers nothing anyway, the two files being held
    // key-for-key by i18n/parity.test.ts.
    fallbackLng: false,
    interpolation: { escapeValue: false },
    returnNull: false,
  });

/**
 * Switching language, which means fetching one.
 *
 * i18next only emits `languageChanged` once the resources are in, so the interface stays
 * in the language it was in rather than flashing raw keys. Two switches in a row share one
 * fetch, and only the last one asked for is applied.
 *
 * Returns false when the language could not be fetched, and the caller is expected to say
 * so: a switch that silently does nothing is the failure mode this file has to avoid.
 *
 * `onLoaded` runs once the language is in and before it is applied, and that order is
 * load-bearing: `lib/format.ts` reads the stored preference and not i18next, so a write
 * after the switch would render figures and dates one pass behind. It does not run when
 * the fetch fails, so a language that never arrived is never recorded either.
 */
let wantedLng = initialLng;

export async function switchLanguage(lng: string, onLoaded?: () => void): Promise<boolean> {
  wantedLng = lng;
  try {
    await loadLocale(lng);
  } catch {
    return false;
  }
  // A later switch won the race while this one was fetching: its own call applies
  // it, and this one is done. The fetch still counts as having succeeded.
  if (wantedLng !== lng) return true;
  onLoaded?.();
  await i18n.changeLanguage(lng);
  return true;
}

// Keep <html lang> in step with the UI language: screen readers announce with it
// and browsers decide from it whether to offer a translation. index.html can only
// carry the default.
const syncDocumentLang = (lng: string) => {
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
};
syncDocumentLang(i18n.language);
i18n.on('languageChanged', syncDocumentLang);

export default i18n;
