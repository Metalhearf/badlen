import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { InsightsModule } from '../insights/insights.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { PositionsModule } from '../positions/positions.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { ImportModule } from '../import/import.module';
import { AuthModule } from '../auth/auth.module';
import { ApiKeysService } from './api-keys.service';
import { ApiKeyGuard } from './api-key.guard';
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
    AuthModule,
  ],
  controllers: [ApiKeysController, PublicApiController],
  providers: [ApiKeysService, ApiKeyGuard],
})
export class ApiKeysModule {}
