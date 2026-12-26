// Read by `prisma migration plan`, `prisma db migrate`, `prisma db verify` and `pnpm contract:emit`.
// The running API checks nothing against a database signature (src/prisma/db.ts).
import { existsSync } from 'node:fs';
import { defineConfig as ormConfig } from '@prisma/orm-postgres/config';
import { definePrismaConfig } from 'prisma/config';

// Prisma does not load .env. Only a checkout has one, and `prisma:deploy` reads DATABASE_URL from it.
if (existsSync('.env')) {
  process.loadEnvFile();
}

export default definePrismaConfig({
  orm: ormConfig({
    contract: 'prisma/schema.prisma',
    output: 'src/prisma',
    db: { connection: process.env.DATABASE_URL },
  }),
});
