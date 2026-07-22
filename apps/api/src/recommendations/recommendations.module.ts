import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { PositionsModule } from '../positions/positions.module';
import { RecommendationsService } from './recommendations.service';
import { RecommendationsController } from './recommendations.controller';

@Module({
  imports: [AccountsModule, PositionsModule],
  controllers: [RecommendationsController],
  providers: [RecommendationsService],
  exports: [RecommendationsService],
})
export class RecommendationsModule {}
