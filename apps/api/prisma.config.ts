// Prisma 8's configuration, read by `pnpm contract:emit` only. The schema is still Prisma
// 7's, and so are the SQL migrations under prisma/migrations (prisma7.config.ts): Prisma 8
// reads the schema as the source of its contract, and src/prisma/contract.json and
// contract.d.ts are what it writes from it. The running API checks nothing against a
// database signature (src/prisma/db.ts), so no database is named here.
import {
  defineConfig as ormConfig,
  postgres18,
  postgresDriver,
  prisma7Schema,
} from '@prisma/orm-postgres/config';
import { definePrismaConfig } from 'prisma/config';

export default definePrismaConfig({
  orm: ormConfig({
    contract: prisma7Schema('prisma/schema.prisma', {
      requiredCapabilities: [...postgres18, ...postgresDriver],
    }),
    output: 'src/prisma',
  }),
});
