import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/decorators';
import { readAppVersion } from './version';

/**
 * Which build this installation serves, for a tab left open across an update. A null
 * version is a broken deployment, and the tab then announces nothing. Public: a tab whose
 * session lapsed is exactly the one that needs to hear. Read once: the container is
 * replaced whole on an update.
 */
@Controller('version')
export class VersionController {
  private readonly version = readAppVersion(__dirname);

  @Public()
  @Get()
  read(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return { version: this.version };
  }
}
