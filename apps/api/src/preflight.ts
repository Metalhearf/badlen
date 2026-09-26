/**
 * The configuration check the container runs before it touches the database.
 *
 * `config/configuration.ts` phrases every refusal so the reader knows which line of
 * `.env` to open and which command fills it, but Nest runs those checks when the
 * application boots and the image's CMD applies the pending migrations first, so nothing
 * serves against a schema it does not match.
 *
 * That order hides one of those messages entirely: an unparsable `DATABASE_URL`, which a
 * password holding a `/`, a `?` or a `#` produces, is read first by `prisma migrate
 * deploy`, which exits on a `P1013` naming neither the variable to fix nor the file it
 * lives in. Validating ahead of the migration puts the sentence back in front of them.
 *
 * Deliberately not a Nest application: this must not open a connection, wire a module or
 * need a database to say that `.env` is wrong. It reads `process.env`, prints the message
 * Nest would have printed, and exits 1 so the `&&` chain in the CMD stops there.
 */
import { validateEnv } from './config/configuration';

try {
  validateEnv(process.env);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
