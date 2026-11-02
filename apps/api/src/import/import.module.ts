import { Module } from '@nestjs/common';
import { ImportService } from './import.service';
import { StatementController } from './statement.controller';
import { StatementService } from './statement.service';
import { TransactionsModule } from '../transactions/transactions.module';

/**
 * Batches reach ImportService two ways: the public API, already extracted, and the
 * statement screen, from a file read by `statement-reader.ts`. A single operation does
 * not come through here at all: `POST /transactions` writes its own row, and so does the
 * restore.
 */
@Module({
  // For the categorizer, which an import runs over the batch it has just written.
  imports: [TransactionsModule],
  controllers: [StatementController],
  providers: [ImportService, StatementService],
  exports: [ImportService],
})
export class ImportModule {}
