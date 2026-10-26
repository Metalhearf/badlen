import { Module } from '@nestjs/common';
import { FeesService } from './fees.service';
import { FeesController } from './fees.controller';
import { PositionsModule } from '../positions/positions.module';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [PositionsModule, AccountsModule],
  controllers: [FeesController],
  providers: [FeesService],
  exports: [FeesService],
})
export class FeesModule {}
