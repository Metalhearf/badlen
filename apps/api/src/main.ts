import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import { securityHeaders } from './common/security-headers';
import { allowedHosts } from './common/allowed-hosts';
import { applyRequestPipeline } from './common/request-pipeline';
import { mountBodyParsers } from './common/request-body';
import { AppModule } from './app.module';
import { resolveWebRoot, spaHandler } from './static/spa';
import { cookieWarning, type AppConfig } from './config/configuration';

// Warnings and errors only in production, so the route map does not bury why a container
// restarted. Read from `process.env`: the logger is chosen before the config exists.
const PRODUCTION = process.env.NODE_ENV === 'production';
const LOG_LEVELS: LogLevel[] = ['warn', 'error'];

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: false,
    bodyParser: false,
    ...(PRODUCTION ? { logger: LOG_LEVELS } : {}),
  });
  const config = app.get(ConfigService<AppConfig, true>);

  // Above the body parsers: their 413 and 400 skip every middleware mounted after them.
  app.use(securityHeaders());
  app.use(
    allowedHosts(
      config.get('WEB_ORIGIN', { infer: true }),
      config.get('ALLOWED_HOSTS', { infer: true }),
    ),
  );

  mountBodyParsers(app);

  // This process faces the client, so nothing else in the stack would compress.
  app.use(compression());

  // In development Vite serves the SPA and proxies /api here.
  const webRoot = resolveWebRoot(__dirname, config.get('WEB_DIST', { infer: true }));
  if (webRoot) app.use(spaHandler(webRoot));

  applyRequestPipeline(app);
  app.enableCors({
    origin: config.get('WEB_ORIGIN', { infer: true }),
    credentials: true,
  });

  const port = config.get('PORT', { infer: true });
  await app.listen(port);
  // The one line a quiet production start prints, so the logs show the process came up.
  const logger = new ConsoleLogger('Bootstrap', { logLevels: ['log', ...LOG_LEVELS] });
  logger.log(
    webRoot
      ? `Badlen listening on http://localhost:${port} (API under /api, app from ${webRoot})`
      : `Badlen API listening on http://localhost:${port}/api`,
  );
  const warning = cookieWarning(
    config.get('COOKIE_SECURE', { infer: true }),
    config.get('WEB_ORIGIN', { infer: true }),
  );
  if (warning) logger.warn(warning);
}

void bootstrap();
