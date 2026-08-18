import { Module } from '@nestjs/common';
import { ImportService } from './import.service';

/**
 * No controller of its own, and no CSV preview, AI extraction or triage route: the
 * surface that ingests a batch is the public API, which reaches ImportService
 * directly. A single
 * operation does not come through here at all: `POST /transactions` writes its own row,
 * and so does the restore.
 */
@Module({
  providers: [ImportService],
  exports: [ImportService],
})
export class ImportModule {}
