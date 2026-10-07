/**
 * The migration step of the image's start, between the configuration check and the
 * server (see Dockerfile.api).
 *
 * Deliberately not a Nest application, for the reason preflight.ts is not one: this runs
 * before the schema it is about to change could be wired into anything. The work is in
 * prisma/migrator.ts, which a live suite exercises against a real database; what is here
 * is the shell the CMD calls -- read the variable, say what happened, and exit non-zero
 * on a failure so the `&&` chain stops and the port never serves.
 */
import { applyMigrations } from './prisma/migrator';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is empty: there is no database to migrate.');
  process.exit(1);
}

applyMigrations(url)
  .then((count) => {
    console.log(count === 0 ? 'The database is up to date.' : `Applied ${count} migration(s).`);
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
