// Prisma 7 moved the datasource URL out of schema.prisma: the CLI (generate,
// migrate, studio) reads it from here. The runtime connection is separate and
// goes through the driver adapter in src/prisma/prisma.service.ts.
// Prisma 7 no longer auto-loads .env, hence the explicit dotenv import.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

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
