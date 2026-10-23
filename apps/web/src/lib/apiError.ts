/**
 * A refusal the API put words to.
 *
 * Every write in the app shows `e instanceof ApiError ? e.message : t('common:actionError')`:
 * the server's own sentence when it sent one, already translated, and otherwise the one
 * shared sentence in `common.json`. The `else` arm is never a screen's own wording, because
 * there is only one situation behind it -- a dropped connection, an unreadable response, an
 * exception in the browser -- and twenty-one spellings of "Échec" told the reader nothing
 * about it. A screen writes its own sentence there only when the failure genuinely means
 * something else; the import of a backup, which can stop half-applied, is the one that does.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    // Parsed response body, kept so callers can read extra fields (e.g. totpRequired).
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
