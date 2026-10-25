import { maskedEur } from '../lib/format';

/**
 * A French sentence spelled the way a text query reads it back: Testing Library turns the
 * DOM's U+202F into a plain space but leaves the matcher as written. Text queries only;
 * an accessible name keeps the narrow space.
 */
export const asRead = (text: string): string => text.replace(/[\u00a0\u202f]/g, ' ');

/**
 * Anything still shaped like a euro amount on screen, the mask excluded: privacy tests
 * assert this is empty, so a tile added without the rule turns them red.
 */
export function amountsOnScreen(): string[] {
  const text = (document.body.textContent ?? '').replaceAll(maskedEur(), '');
  return text.match(/\d[\d\u00a0\u202f\s.,]*\s?€/g) ?? [];
}
