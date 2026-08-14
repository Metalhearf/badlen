import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';

/**
 * The one route a machine reads to decide whether this instance is working.
 *
 * The API deliberately comes up without a database (see prisma/unreachable.ts): a
 * Postgres a few seconds behind must not turn into a container that restarts for
 * ever. The cost of that choice is that "the process is listening" and "the instance
 * can serve" are two different facts, and only the second one is worth reporting
 * here. So the status code carries the answer and not just the body: `200` when the
 * database answers, `503` when it does not.
 *
 * It used to answer `200` either way, with `db: 'down'` in a body nothing read. The
 * container's health check calls this route and looks at the status, so the
 * application container reported `healthy` throughout an outage of the database it
 * cannot serve a single page without. A check that is believed and wrong is worse
 * than no check at all, which is why the status code moved rather than the comment
 * in docker-compose.yml.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    let db = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      db = 'down';
    }
    const ok = db === 'up';
    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? 'ok' : 'degraded', db };
  }
}
