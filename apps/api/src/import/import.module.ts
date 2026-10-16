import { Module } from '@nestjs/common';
import { ImportService } from './import.service';
import { TransactionsModule } from '../transactions/transactions.module';

/**
 * No controller of its own, and no CSV preview, AI extraction or triage route: the
 * surface that ingests a batch is the public API, which reaches ImportService
 * directly. A single
 * operation does not come through here at all: `POST /transactions` writes its own row,
 * and so does the restore.
 */
@Module({
  // For the categorizer, which an import runs over the batch it has just written.
  imports: [TransactionsModule],
  providers: [ImportService],
  exports: [ImportService],
})
export class ImportModule {}
