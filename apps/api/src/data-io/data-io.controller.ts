import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { DataIoService, type DataExport, type ExportScope } from './data-io.service';

@Controller('data')
export class DataIoController {
  constructor(private readonly dataIo: DataIoService) {}

  @Get('export')
  export(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    const s: ExportScope = scope === 'full' ? 'full' : 'personal';
    return this.dataIo.export(user.id, s);
  }

  @Post('import')
  import(@CurrentUser() user: AuthUser, @Body() body: DataExport) {
    return this.dataIo.import(user.id, body);
  }
}
