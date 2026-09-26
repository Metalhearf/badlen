import { useTranslation } from 'react-i18next';
import { toLocale, type Locale } from '@badlen/shared';

/**
 * The language on screen, as a value a query key can hold.
 *
 * Some of what this app renders is written by the API rather than by the locale files, and
 * those requests answer in whatever language the reader is in, so their cached answer
 * belongs to that language and no other. A query keyed without it keeps serving the copy it
 * fetched first, and the rest of the interface changes around a card that does not follow.
 *
 * `useTranslation` is what makes this a hook rather than a read of the stored preference:
 * it re-renders its caller on `languageChanged`, which is the moment the key has to change.
 */
export function useUiLocale(): Locale {
  const { i18n } = useTranslation();
  return toLocale(i18n.language);
}
