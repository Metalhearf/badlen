import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { BankSyncModule } from '../bank-sync/bank-sync.module';
import { BudgetModule } from '../budget/budget.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [AccountsModule, BankSyncModule, BudgetModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
})
export class NotificationsModule {}
