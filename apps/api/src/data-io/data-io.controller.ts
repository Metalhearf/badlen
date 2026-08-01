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

  @Get('export')
  async export(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    const s: ExportScope = scope === 'full' ? 'full' : 'personal';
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
