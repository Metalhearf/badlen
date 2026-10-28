import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, ConsoleLogger, type LogLevel } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import { localeContext } from './common/request-locale';
import { securityHeaders } from './common/security-headers';
import { UnexpectedFailureFilter } from './common/unexpected-failure.filter';
import { AppModule } from './app.module';
import { resolveWebRoot, spaHandler } from './static/spa';
import type { AppConfig } from './config/configuration';

/**
 * Production logs warnings and errors only, so Nest's route map does not bury the line
 * that says why a container restarted. Read from `process.env` because the logger is
 * chosen before the config exists.
 */
const PRODUCTION = process.env.NODE_ENV === 'production';
const LOG_LEVELS: LogLevel[] = ['warn', 'error'];

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: false,
    ...(PRODUCTION ? { logger: LOG_LEVELS } : {}),
  });
  const config = app.get(ConfigService<AppConfig, true>);

  // First, above the body parsers: they refuse an oversized or malformed body by handing
  // the error straight to Nest, skipping every middleware mounted after them, and the 413
  // and 400 would go out bare.
  app.use(securityHeaders());

  // The JSON restore and the batches POST /v1/import takes; no CSV is parsed here. No
  // client of ours compresses a body, and 25 KB of gzip inflated to 25 MB before any guard.
  app.useBodyParser('json', { limit: '25mb', inflate: false });
  app.useBodyParser('urlencoded', { limit: '25mb', extended: true, inflate: false });

  // This process faces the client, so nothing else in the stack would compress.
  app.use(compression());

  // The container serves the compiled SPA from this process; in development Vite owns
  // :5173 and proxies /api here.
  const webRoot = resolveWebRoot(__dirname, config.get('WEB_DIST', { infer: true }));
  if (webRoot) app.use(spaHandler(webRoot));

  app.use(cookieParser());
  // Lets an error thrown deep in a service speak the reader's language (common/errors.ts).
  app.use(localeContext());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  // After the locale middleware, so its sentence is in the reader's language.
  app.useGlobalFilters(new UnexpectedFailureFilter());
  app.enableCors({
    origin: config.get('WEB_ORIGIN', { infer: true }),
    credentials: true,
  });

  const port = config.get('PORT', { infer: true });
  await app.listen(port);
  // The one line a quiet production start prints, so `docker compose logs` shows the
  // process came up.
  new ConsoleLogger('Bootstrap', { logLevels: ['log', ...LOG_LEVELS] }).log(
    webRoot
      ? `Badlen listening on http://localhost:${port} (API under /api, app from ${webRoot})`
      : `Badlen API listening on http://localhost:${port}/api`,
  );
}

void bootstrap();
