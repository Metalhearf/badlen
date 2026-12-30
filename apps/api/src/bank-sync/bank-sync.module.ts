import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { ImportModule } from '../import/import.module';
import { BankSyncController } from './bank-sync.controller';
import { BankSyncService } from './bank-sync.service';

@Module({
  imports: [ImportModule, AccountsModule],
  controllers: [BankSyncController],
  providers: [BankSyncService],
  exports: [BankSyncService],
})
export class BankSyncModule {}
