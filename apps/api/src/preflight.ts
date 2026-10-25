/**
 * The configuration check the container runs before `prisma migrate deploy`, which would
 * otherwise answer an unparsable `DATABASE_URL` with a bare `P1013`. Must open no
 * connection; exits 1 so the CMD's `&&` chain stops.
 */
import { validateEnv } from './config/configuration';

try {
  validateEnv(process.env);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
