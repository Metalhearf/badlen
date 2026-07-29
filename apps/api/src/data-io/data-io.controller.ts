import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AchievementsService } from '../achievements/achievements.service';
import { DataIoService, type DataExport, type ExportScope } from './data-io.service';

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

  @Post('import')
  import(@CurrentUser() user: AuthUser, @Body() body: DataExport) {
    return this.dataIo.import(user.id, body);
  }
}
