import { Module } from '@nestjs/common';
import { ImportService } from './import.service';

/**
 * No controller of its own. The four routes this module used to expose — CSV preview,
 * AI extraction, triage and commit — had no caller anywhere, so they went; the surface
 * that ingests is the public API, which reaches ImportService directly.
 */
@Module({
  providers: [ImportService],
  exports: [ImportService],
})
export class ImportModule {}
