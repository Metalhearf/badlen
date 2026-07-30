// Prisma 7 moved the datasource URL out of schema.prisma: the CLI (generate,
// migrate, studio) reads it from here. The runtime connection is separate and
// goes through the driver adapter in src/prisma/prisma.service.ts.
import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer auto-loads .env. Node's own loader does the job, so this
// file needs no dependency beyond the CLI it configures: the runtime image
// ships it to apply migrations at start, and every import it makes has to be
// resolvable from the pruned production closure.
if (existsSync('.env')) {
  process.loadEnvFile();
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Read straight from the environment rather than through Prisma's env()
    // helper: env() throws while the config loads when the variable is missing,
    // which breaks `prisma generate` in CI and in the image build, neither of
    // which has a database. generate needs no connection; migrate does, and it
    // fails loudly on an empty URL.
    url: process.env.DATABASE_URL ?? '',
  },
});
