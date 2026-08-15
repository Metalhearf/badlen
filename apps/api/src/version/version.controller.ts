import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/decorators';
import { readAppVersion } from './version';

/**
 * What this installation answers when a page asks which build it is being served.
 *
 * `GET /version` returns `{ "version": "0.2.0" }`, or `{ "version": null }` when the
 * committed file could not be read, which is a broken deployment rather than an old one.
 * A tab that has been open across an update reads this route and compares the answer to
 * the version compiled into itself; null is what tells it to say nothing rather than to
 * announce an update it cannot vouch for.
 *
 * Public, because a browser that has been left open long enough for the session to lapse
 * is exactly the one that needs to hear about the update, and because there is nothing
 * private in a version number.
 *
 * Read once, at construction. The file cannot change under a running process: the
 * container is replaced whole, and replacing it is the event this route exists to make
 * visible.
 *
 * The response says `no-store` for the same reason: a cached answer is the answer from
 * before the update, and a check that cannot see past a cache is a check that never
 * fires.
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
