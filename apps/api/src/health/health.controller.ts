import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/decorators';
import { DB, type Db } from '../prisma/db';

/**
 * The one route a machine reads to decide whether this instance is working. The API comes
 * up without a database (prisma/unreachable.ts), so the status code carries the answer:
 * `200` when the database answers, `503` when not. The container health check reads only
 * the status.
 */
@Controller('health')
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Public()
  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    let db = 'up';
    try {
      await this.db.execute(this.db.raw.sql`SELECT 1`.affectedCount().build());
    } catch {
      db = 'down';
    }
    const ok = db === 'up';
    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? 'ok' : 'degraded', db };
  }
}
