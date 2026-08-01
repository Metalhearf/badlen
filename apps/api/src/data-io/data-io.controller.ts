import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AchievementsService } from '../achievements/achievements.service';
import { DataIoService, type ImportableExport, type ExportScope } from './data-io.service';

@Controller('data')
export class DataIoController {
  constructor(
    private readonly dataIo: DataIoService,
    private readonly achievements: AchievementsService,
  ) {}

  /**
   * The default is `full`, and the restricted scope has to be asked for by name.
   *
   * It used to be the other way round: anything the caller did not spell as `full`
   * silently produced a `personal` file, so a reader taking what they called their
   * backup left without their daily snapshots, their price history and their
   * achievement dates. A backup has to be a backup, and a scope nobody typed is a
   * scope nobody chose. A misspelt one lands on `full` for the same reason: of the two
   * ways to be wrong, carrying too much is the one that loses nothing.
   */
  @Get('export')
  async export(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    const s: ExportScope = scope === 'personal' ? 'personal' : 'full';
    const data = await this.dataIo.export(user.id, s);
    // Taking a backup is an achievement of its own, and only the API sees it happen.
    await this.achievements.record(user.id, 'data_exported');
    return data;
  }

  /**
   * Restore a file. The body is whatever was on the reader's disk, which is why it is
   * typed as a file to read rather than as an export this process wrote: the version is
   * checked first, and an unknown one is a 400 rather than a partial restore.
   *
   * The answer is the report, not an acknowledgement: it names every table it wrote and
   * everything it declined to write, with the reason.
   */
  @Post('import')
  import(@CurrentUser() user: AuthUser, @Body() body: ImportableExport) {
    return this.dataIo.import(user.id, body);
  }
}
