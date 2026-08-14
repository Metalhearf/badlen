/**
 * The configuration check the container runs before it touches the database.
 *
 * `config/configuration.ts` phrases every refusal so the reader knows which line of
 * `.env` to open and which command fills it. Nest runs those checks when the
 * application boots, and the container boots the application last: the image's CMD
 * applies the pending migrations first, on purpose, so nothing serves against a
 * schema it does not match.
 *
 * That order hid one of those messages entirely. A `DATABASE_URL` the compose file
 * built out of a `POSTGRES_PASSWORD` holding a `/`, a `?` or a `#` is unparsable,
 * and `prisma migrate deploy` is the first thing to read it: it exits on its own
 * `P1013: The provided database string is invalid`, which names neither the variable
 * to fix nor the file it lives in, and the sentence written for exactly that reader
 * never ran. Validating here, ahead of the migration, is what puts it back in front
 * of them.
 *
 * Deliberately not a Nest application: this must not open a connection, wire a
 * module or need a database to say that `.env` is wrong. It reads `process.env`,
 * prints the same message Nest would have printed, and exits 1 so the `&&` chain in
 * the image's CMD stops there.
 */
import { validateEnv } from './config/configuration';

try {
  validateEnv(process.env);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
