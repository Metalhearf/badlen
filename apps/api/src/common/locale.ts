/** Locales the API can render server-composed text in (insight cards, notes). */
export type Locale = 'fr' | 'en';

/** Map a raw `lang` value (query param, header) to a supported locale. FR default. */
export function toLocale(lang?: string): Locale {
  return lang?.toLowerCase().startsWith('en') ? 'en' : 'fr';
}
