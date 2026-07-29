/**
 * The languages the app ships, and the number formats that go with them.
 *
 * Both sides need this: the web renders every label and figure, and the API
 * composes sentences of its own (insight cards, advice, error messages). Keeping
 * the list here stops the two from drifting apart.
 */

export const LOCALES = ['fr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'fr';

/** A value per language. */
export type Localized<T> = Record<Locale, T>;

/**
 * BCP 47 tag used for numbers and dates. English maps to en-GB rather than en-US
 * so the day still leads in a date, as it does in French: changing language
 * changes the month name and the separators, not the reading order.
 */
export const BCP47: Localized<string> = { fr: 'fr-FR', en: 'en-GB' };

/** Narrow any raw value (query param, header, stored preference) to a locale. */
export function toLocale(value?: string | null): Locale {
  return value?.toLowerCase().startsWith('en') ? 'en' : DEFAULT_LOCALE;
}

/** Pick the entry for a locale, falling back to French. */
export function pick<T>(table: Localized<T>, locale: Locale = DEFAULT_LOCALE): T {
  return table[locale] ?? table[DEFAULT_LOCALE];
}
