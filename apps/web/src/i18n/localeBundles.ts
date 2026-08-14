/**
 * Fetching the interface strings for one language.
 *
 * `index.ts` used to glob every locale file with `eager: true`, which put both
 * languages in the first-screen bundle: a French reader downloaded the whole English
 * translation on every cold load, and the other way round, for 102,9 kB raw. Here a
 * language is one dynamic import, so only the one being read comes down.
 *
 * Each language gathers its own namespaces in `locales/<lng>/index.ts`, and this
 * module reaches for those rather than for the JSON directly — see that file for why.
 * Adding a namespace is still just dropping a JSON file.
 *
 * This is the same shape as `courseBundles.ts` next door, and deliberately so: one
 * way to fetch a language's text, used by the backend in `index.ts` for the interface
 * and by `registerCourse` for the course. Two mechanisms for one job would drift.
 *
 * Nothing here touches the i18next store: it only fetches and remembers. The store is
 * `index.ts`'s business, so this module has no import cycle with it.
 */
export type LocaleBundle = Record<string, Record<string, unknown>>;

/**
 * The two languages, named. A glob would have found them by itself, but it goes
 * through a generated re-export module per match: the browser fetched a 100-byte
 * file and only then learned which chunk to fetch, so every language cost two
 * round trips in a row instead of one. Two lines are worth a round trip, and a
 * third language already has to declare itself in `Locale` in the shared package
 * and to add a `locales/<lng>/index.ts` — this is the third place, next to them.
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
 * Fetches a language once. Two switches in a row, or a switch racing i18next's own
 * namespace loading, share the one in-flight promise rather than fetching twice. A
 * failure drops that promise, so a later attempt is a real retry and not a replay of
 * the same rejection.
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
