import { Module } from '@nestjs/common';
import { AdminService } from './admin.service';
import { AdminController } from './admin.controller';
import { AdminGuard } from './admin.guard';
import { QuotesService } from './quotes.service';
import { QuotesController } from './quotes.controller';
import { AccountsModule } from '../accounts/accounts.module';
import { PositionsModule } from '../positions/positions.module';

@Module({
  imports: [AccountsModule, PositionsModule],
  controllers: [AdminController, QuotesController],
  providers: [AdminService, AdminGuard, QuotesService],
})
export class AdminModule {}
