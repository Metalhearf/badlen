// Read by `prisma migration plan`, `prisma db migrate`, `prisma db verify` and `pnpm contract:emit`.
// The schema is still Prisma 7's PSL (prisma7Schema): the contract is what the migrations are
// planned from. The running API checks nothing against a database signature (src/prisma/db.ts).
import { existsSync } from 'node:fs';
import {
  defineConfig as ormConfig,
  postgres18,
  postgresDriver,
  prisma7Schema,
} from '@prisma/orm-postgres/config';
import { definePrismaConfig } from 'prisma/config';

// Prisma does not load .env. Only a checkout has one, and `prisma:deploy` reads DATABASE_URL from it.
if (existsSync('.env')) {
  process.loadEnvFile();
}

export default definePrismaConfig({
  orm: ormConfig({
    contract: prisma7Schema('prisma/schema.prisma', {
      requiredCapabilities: [...postgres18, ...postgresDriver],
    }),
    output: 'src/prisma',
    db: { connection: process.env.DATABASE_URL },
  }),
});
