/**
 * A refusal the API put words to. Writes show `e instanceof ApiError ? e.message :
 * t('common:actionError')`: the else arm is one situation (a dropped connection, an
 * unreadable answer), so one shared sentence. Only a failure that genuinely means
 * something else, like a half-applied backup import, gets its own.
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
