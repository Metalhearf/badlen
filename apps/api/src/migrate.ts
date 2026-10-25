/**
 * The migration step of the image's start, between the configuration check and the
 * server (see Dockerfile.api). Not a Nest application, like preflight.ts; the work is in
 * prisma/migrator.ts. Exits non-zero on failure so the CMD's `&&` chain stops.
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
