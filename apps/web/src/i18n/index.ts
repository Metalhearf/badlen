import i18n, { type BackendModule, type ReadCallback } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { readLangPref } from '../lib/prefs';
import { loadLocale, peekLocale, type LocaleBundle } from './localeBundles';

// Locale files live in locales/<lng>/<namespace>.json and are auto-registered by the
// glob in locales/<lng>/index.ts, so adding a namespace is still just dropping a JSON
// file (no central edit). The `course` and `learn` namespaces are the exception: they
// hold the course text and the glossary, hundreds of kilobytes that only the Learn
// area reads, and they register themselves from the lazily loaded Learn chunk (see
// components/learn/bundles.ts).
//
// What used to be here was one eager glob over every language, which put both of them
// in the first-screen bundle: a French reader paid 102,9 kB raw for the whole English
// translation on every cold load, and the other way round. A language is a chunk now,
// fetched through this backend when it is the one being read.
const bundleBackend: BackendModule = {
  type: 'backend',
  init: () => {},
  read(lng: string, ns: string, callback: ReadCallback) {
    // Namespaces this backend does not carry are answered with nothing at all, and
    // `null` rather than `{}` is the whole of it: i18next stores what a backend
    // hands back, so an empty object would register `course` as present-and-empty
    // and `hasResourceBundle` would say the Learn text is in when it is not.
    // `courseBundles.ts` owns those two and puts them in itself.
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
 * It is fetched *before* i18next is initialised, so the reader never sees French
 * defaults flash past on the way to English, an empty screen, or raw `common.save`
 * keys. The cost is one round trip added to the boot, and it buys back the 102,9 kB
 * of the other language that used to be inside the entry bundle.
 *
 * If that fetch fails, French is tried once: the two languages are separate chunks
 * now, so one can be missing (a deploy mid-session, a broken cache entry) while the
 * other is fine. If neither can be had there is nothing to render an interface
 * with, so the reader is told in plain words rather than left with a blank page.
 */
async function fetchInitialLanguage(): Promise<[string, LocaleBundle]> {
  const preferred = typeof localStorage !== 'undefined' ? readLangPref() : 'fr';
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
  // The one place in the app that cannot use a translation: there is none loaded.
  // Both languages, one sentence each, and a way out.
  const root = typeof document !== 'undefined' ? document.getElementById('root') : null;
  if (root) {
    root.innerHTML =
      '<div style="display:grid;min-height:100vh;place-items:center;padding:1rem;' +
      'text-align:center;font-family:system-ui,sans-serif;line-height:1.6">' +
      '<div><p>Les textes de l’interface n’ont pas pu être chargés. ' +
      'Vérifiez votre connexion, puis rechargez la page.</p>' +
      '<p>The interface text could not be loaded. Check your connection, then reload.</p>' +
      '<button type="button" onclick="location.reload()" ' +
      'style="margin-top:1rem;padding:.5rem 1rem;cursor:pointer">Recharger / Reload</button>' +
      '</div></div>';
  }
  throw err;
}

await i18n
  .use(bundleBackend)
  .use(initReactI18next)
  .init({
    lng: initialLng,
    // The namespaces the language that just came down actually carries. i18next wants
    // the list up front, and deriving it from the bundle keeps "add a namespace" at
    // "drop a JSON file" — the parity test is what holds the two languages level.
    ns: Object.keys(initialBundle),
    defaultNS: 'common',
    // No fallback language, and that is what keeps the second language out of the
    // first screen: i18next preloads its fallback, so `fallbackLng: 'fr'` would have
    // an English reader fetch French too. It was covering nothing anyway — the two
    // files are held key-for-key level by i18n/parity.test.ts, which fails on a key
    // that exists on one side only.
    fallbackLng: false,
    interpolation: { escapeValue: false },
    returnNull: false,
  });

/**
 * Switching language, which now means fetching one.
 *
 * i18next only emits `languageChanged` once the resources are in, so the interface
 * stays in the language it was in for the duration rather than flashing raw keys.
 * Two switches in a row share one fetch (`loadLocale`), and only the last one asked
 * for is applied: a reader who clicks EN then FR back lands on FR even if EN was
 * the slower fetch.
 *
 * Returns false when the language could not be fetched. Nothing changes then, and
 * the caller is expected to say so — a switch that silently does nothing is the
 * failure mode this file has to avoid.
 *
 * `onLoaded` runs once the language is in and before it is applied, and that order
 * is load-bearing: the stored preference is what `lib/format.ts` reads for figures,
 * dates and window labels, not i18next. Written after the switch instead, those
 * would render one pass behind — "Default period: 1 an" on an otherwise English
 * screen — because nothing re-renders their owner a second time. It does not run
 * when the fetch fails, so a language that never arrived is never recorded either.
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
