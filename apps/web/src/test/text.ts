import { maskedEur } from '../lib/format';

/**
 * A French sentence spelled the way a text query will read it back.
 *
 * French puts a narrow no-break space (U+202F) before a colon, so most sentences in the
 * locale files carry one. Testing Library normalises the text it pulls out of the DOM
 * with `\s+ → ' '`, and `\s` covers U+202F, while the matcher handed to the query is left
 * exactly as written. `getByText(t('settings:danger.recapEmpty'))` therefore compares a
 * narrow space against the ordinary one it became, and finds nothing.
 *
 * Only the text queries need this. An accessible name is computed without that
 * substitution, so `getByRole(…, { name })` and a raw `getAttribute()` are compared
 * against the sentence as it is really written, narrow space included.
 */
export const asRead = (text: string): string => text.replace(/[\u00a0\u202f]/g, ' ');

/**
 * Anything still shaped like a euro amount on screen, the mask itself excluded.
 *
 * The switch is there so a reader can show their screen without showing their money, and
 * what proves it is the page read back whole: a test that asserts one figure is masked is
 * green on the day a tile beside it is added without the rule. So the cases that arm the
 * switch assert this list is empty rather than name the figures they expect to be gone.
 */
export function amountsOnScreen(): string[] {
  const text = (document.body.textContent ?? '').replaceAll(maskedEur(), '');
  return text.match(/\d[\d\u00a0\u202f\s.,]*\s?€/g) ?? [];
}
