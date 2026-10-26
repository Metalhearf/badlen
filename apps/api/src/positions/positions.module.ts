import { Module } from '@nestjs/common';
import { PositionsService } from './positions.service';
import { QuoteRefreshService } from './quote-refresh.service';
import { LotsService } from './lots.service';
import { PositionsController } from './positions.controller';
import { IntegrationsModule } from '../integrations/integrations.module';
// For SnapshotsService: the three lot routes rewrite the stored history from the day
// they changed, exactly as the repair routes of the account do.
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [IntegrationsModule, AccountsModule],
  controllers: [PositionsController],
  providers: [PositionsService, QuoteRefreshService, LotsService],
  exports: [PositionsService, QuoteRefreshService],
})
export class PositionsModule {}
