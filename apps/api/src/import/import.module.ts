import { Module } from '@nestjs/common';
import { ImportService } from './import.service';

/**
 * No controller of its own. The four routes this module used to expose — CSV preview,
 * AI extraction, triage and commit — had no caller anywhere, so they went; the surface
 * that ingests a batch is the public API, which reaches ImportService directly. A single
 * operation does not come through here at all: `POST /transactions` writes its own row,
 * and so does the restore.
 */
@Module({
  providers: [ImportService],
  exports: [ImportService],
})
export class ImportModule {}
