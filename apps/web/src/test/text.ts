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
