/**
 * Fetching the interface strings for one language, one dynamic import each: eager, both
 * languages were in the first bundle (108,8 kB). Each language gathers its namespaces in
 * `locales/<lng>/index.ts`. Fetches only; the store is `index.ts`'s, so no import cycle.
 */
export type LocaleBundle = Record<string, Record<string, unknown>>;

/**
 * The two languages, named: a glob would cost a generated re-export module per match,
 * two round trips per language.
 */
const loaders: Record<string, () => Promise<{ default: LocaleBundle }>> = {
  fr: () => import('./locales/fr'),
  en: () => import('./locales/en'),
};

/** Every language that can be fetched. */
export const LANGUAGES = Object.keys(loaders);

const loaded = new Map<string, LocaleBundle>();
const inFlight = new Map<string, Promise<LocaleBundle>>();

/** The bundle if it is already in memory. Never fetches, so a caller can stay synchronous. */
export function peekLocale(lng: string): LocaleBundle | undefined {
  return loaded.get(lng);
}

/**
 * Fetches a language once, sharing an in-flight promise; a failure drops it, so a later
 * attempt really retries.
 */
export function loadLocale(lng: string): Promise<LocaleBundle> {
  const hit = loaded.get(lng);
  if (hit) return Promise.resolve(hit);
  const running = inFlight.get(lng);
  if (running) return running;

  const load = loaders[lng];
  if (!load) return Promise.reject(new Error(`i18n: no locale files for "${lng}"`));

  const run = load()
    .then((m) => {
      loaded.set(lng, m.default);
      inFlight.delete(lng);
      return m.default;
    })
    .catch((err: unknown) => {
      inFlight.delete(lng);
      throw err;
    });

  inFlight.set(lng, run);
  return run;
}
