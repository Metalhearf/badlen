import { Module } from '@nestjs/common';
import { PositionsService } from './positions.service';
import { QuoteRefreshService } from './quote-refresh.service';
import { PositionsController } from './positions.controller';
import { IntegrationsModule } from '../integrations/integrations.module';

@Module({
  imports: [IntegrationsModule],
  controllers: [PositionsController],
  providers: [PositionsService, QuoteRefreshService],
  exports: [PositionsService],
})
export class PositionsModule {}
