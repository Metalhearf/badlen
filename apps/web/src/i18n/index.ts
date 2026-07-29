import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { PREF_LANG_KEY } from '../lib/prefs';

// Locale files live in locales/<lng>/<namespace>.json and are auto-registered here
// via a glob, so adding a namespace is just dropping a JSON file (no central edit).
// The `course` and `learn` namespaces are the exception: they hold the course
// text and the glossary, hundreds of kilobytes that only the Learn area reads.
// They would otherwise sit in the login-path bundle, so they register themselves
// from the lazily loaded Learn chunk (see components/learn/bundles.ts).
const modules = import.meta.glob(
  ['./locales/*/*.json', '!./locales/*/course.json', '!./locales/*/learn.json'],
  { eager: true },
) as Record<string, { default: Record<string, unknown> }>;

const resources: Record<string, Record<string, Record<string, unknown>>> = {};
for (const path in modules) {
  const m = /\/locales\/([a-z]{2})\/(.+)\.json$/.exec(path);
  const lng = m?.[1];
  const ns = m?.[2];
  if (!lng || !ns) continue;
  (resources[lng] ??= {})[ns] = modules[path]!.default;
}

const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(PREF_LANG_KEY) : null;
const initialLng = stored === 'en' || stored === 'fr' ? stored : 'fr';

void i18n.use(initReactI18next).init({
  resources,
  lng: initialLng,
  fallbackLng: 'fr',
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
