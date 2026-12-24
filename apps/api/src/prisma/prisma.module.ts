import { Global, Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { DB, openDatabase, type Db } from './db';

@Global()
@Module({
  providers: [{ provide: DB, useFactory: (): Db => openDatabase(process.env.DATABASE_URL ?? '') }],
  exports: [DB],
})
export class PrismaModule implements OnModuleDestroy {
  constructor(@Inject(DB) private readonly db: Db) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.close();
  }
}
