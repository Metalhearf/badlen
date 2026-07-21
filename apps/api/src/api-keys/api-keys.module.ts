import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { InsightsModule } from '../insights/insights.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { ApiKeysService } from './api-keys.service';
import { ApiKeyGuard } from './api-key.guard';
import { ApiKeysController } from './api-keys.controller';
import { PublicApiController } from './public-api.controller';

@Module({
  imports: [AccountsModule, InsightsModule, TransactionsModule],
  controllers: [ApiKeysController, PublicApiController],
  providers: [ApiKeysService, ApiKeyGuard],
})
export class ApiKeysModule {}
