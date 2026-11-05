import { json } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';

/** The routes whose body is a whole file or a batch; every other one, the anonymous ones first, gets the small limit. */
const LARGE_BODY_ROUTES = [
  '/api/data/import',
  '/api/import/statement',
  '/api/v1/import',
  '/api/transactions/auto-categorize/apply',
  '/api/course/progress',
];

/**
 * JSON only: a form a page on another site can post never reaches a controller. Neither
 * parser inflates: no client of ours compresses a body, and 25 KB of gzip inflated to
 * 25 MB before any guard. Mounted after the security headers (security-headers.test.ts).
 */
export function mountBodyParsers(app: NestExpressApplication): void {
  app.use(LARGE_BODY_ROUTES, json({ limit: '25mb', inflate: false }));
  app.useBodyParser('json', { limit: '100kb', inflate: false });
}
