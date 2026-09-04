import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { InsightsModule } from '../insights/insights.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { PositionsModule } from '../positions/positions.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { ImportModule } from '../import/import.module';
import { ApiKeysService } from './api-keys.service';
import { ApiKeyGuard } from './api-key.guard';
import { ReadOnlyGuard } from '../auth/read-only.guard';
import { ApiKeysController } from './api-keys.controller';
import { PublicApiController } from './public-api.controller';

@Module({
  imports: [
    AccountsModule,
    InsightsModule,
    TransactionsModule,
    PositionsModule,
    AnalyticsModule,
    ImportModule,
  ],
  controllers: [ApiKeysController, PublicApiController],
  // ReadOnlyGuard is a global guard too; PublicApiController names it a second time
  // after ApiKeyGuard, which is the only place it can see a key holder's user.
  providers: [ApiKeysService, ApiKeyGuard, ReadOnlyGuard],
})
export class ApiKeysModule {}
