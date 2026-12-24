// Prisma 7's CLI, kept to write and apply the SQL migrations under prisma/migrations, reads its
// datasource URL from here. The API itself runs on Prisma 8 (prisma.config.ts, src/prisma/db.ts).
import { existsSync } from 'node:fs';
import { defineConfig } from '@prisma/prisma7/config';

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
    // Not Prisma's env(), which throws when the variable is missing and breaks every
    // command that needs no database, `prisma7 validate` among them.
    url: process.env.DATABASE_URL ?? '',
  },
});
