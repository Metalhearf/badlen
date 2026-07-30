import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import { localeContext } from './common/request-locale';
import { securityHeaders } from './common/security-headers';
import { AppModule } from './app.module';
import { resolveWebRoot, spaHandler } from './static/spa';
import type { AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  const config = app.get(ConfigService<AppConfig, true>);

  // Raise body limit for CSV/AI imports and data export/import.
  app.useBodyParser('json', { limit: '25mb' });
  app.useBodyParser('urlencoded', { limit: '25mb', extended: true });

  // First in the chain, so every response carries them: the app shell, its assets,
  // the API's JSON and the errors thrown before any route runs.
  app.use(securityHeaders());

  // Compress everything: the SPA chunks served below, and the API's own JSON, which
  // gets large on the course, analytics and export routes. Nothing else in the stack
  // would do it, since this process is what faces the client.
  app.use(compression());

  // Serve the compiled SPA when it is bundled next to the API (the container), so
  // one process answers both the app and its API on one origin. Nothing to do in
  // development: Vite owns :5173 and proxies /api here.
  const webRoot = resolveWebRoot(__dirname, config.get('WEB_DIST', { infer: true }));
  if (webRoot) app.use(spaHandler(webRoot));

  app.use(cookieParser());
  // Opens an async context holding the request's language, so an error thrown deep
  // in a service can be phrased in the reader's language (see common/errors.ts).
  app.use(localeContext());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.enableCors({
    origin: config.get('WEB_ORIGIN', { infer: true }),
    credentials: true,
  });

  const port = config.get('PORT', { infer: true });
  await app.listen(port);
  Logger.log(
    webRoot
      ? `Badlen listening on http://localhost:${port} (API under /api, app from ${webRoot})`
      : `Badlen API listening on http://localhost:${port}/api`,
    'Bootstrap',
  );
}

void bootstrap();
