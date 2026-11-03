import { Module } from '@nestjs/common';
import { ImportModule } from '../import/import.module';
import { BankSyncController } from './bank-sync.controller';
import { BankSyncService } from './bank-sync.service';

@Module({
  imports: [ImportModule],
  controllers: [BankSyncController],
  providers: [BankSyncService],
})
export class BankSyncModule {}
