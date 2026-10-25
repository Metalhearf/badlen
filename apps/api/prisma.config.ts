// Prisma 7 reads the CLI's datasource URL from here; the runtime connection goes through
// the driver adapter in src/prisma/prisma.service.ts.
import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer auto-loads .env. Only a checkout has one: the runtime image
// migrates through src/prisma/migrator.ts.
if (existsSync('.env')) {
  process.loadEnvFile();
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Not Prisma's env(), which throws when the variable is missing and breaks
    // `prisma generate` in CI and the image build, neither of which has a database.
    url: process.env.DATABASE_URL ?? '',
  },
});
