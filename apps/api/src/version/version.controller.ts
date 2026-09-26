import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/decorators';
import { readAppVersion } from './version';

/**
 * What this installation answers when a page asks which build it is being served.
 *
 * A tab left open across an update compares this answer to the version compiled into
 * itself. A null version means the committed file could not be read, which is a broken
 * deployment rather than an old one, and tells the tab to say nothing rather than
 * announce an update it cannot vouch for.
 *
 * Public, because a browser left open long enough for the session to lapse is exactly the
 * one that needs to hear about the update, and a version number is not private.
 *
 * Read once, at construction: the file cannot change under a running process, since the
 * container is replaced whole, and that replacement is the event this route makes
 * visible. The response says `no-store` for the same reason.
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
