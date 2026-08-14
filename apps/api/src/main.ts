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
import { watchBuildFreshness } from './common/build-freshness';
import { AppModule } from './app.module';
import { resolveWebRoot, spaHandler } from './static/spa';
import type { AppConfig } from './config/configuration';

/**
 * How loud the framework is allowed to be.
 *
 * A first production start used to write 153 lines here and 232 on a fuller instance,
 * almost all of it Nest mapping its own routes and announcing each module it wired.
 * That is a debugging aid for whoever is adding a route, and noise for whoever
 * self-hosts and is looking, at three in the morning, for the one line that says why
 * the container restarted. So production keeps only what it would want to read then:
 * warnings and errors.
 *
 * Two costs, both accepted. The route map is gone on the day it is wanted, and the two
 * environments no longer behave the same. Development stays verbose, which is where
 * the map is actually read. Rejected: keeping a one-line route summary, which means
 * replacing Nest's logger instead of configuring it.
 *
 * Read from `process.env` and not from the validated config, because the logger has to
 * be chosen before the application that holds the config exists.
 */
const PRODUCTION = process.env.NODE_ENV === 'production';
const LOG_LEVELS: LogLevel[] = ['warn', 'error'];

async function bootstrap(): Promise<void> {
  // Armed before anything else, because what it watches for is this process still
  // being here long after it should have been replaced. `__dirname` is the directory
  // the watcher compiles into. Nothing to do in production, where the code is built
  // once and no one is waiting for a restart. See common/build-freshness.ts.
  if (!PRODUCTION) watchBuildFreshness(__dirname);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: false,
    ...(PRODUCTION ? { logger: LOG_LEVELS } : {}),
  });
  const config = app.get(ConfigService<AppConfig, true>);

  // First in the chain, so every response carries them: the app shell, its assets,
  // the API's JSON and the errors thrown before any route runs. That last one is why
  // this sits above the body parsers rather than under them: `useBodyParser` mounts
  // its middleware there and then, and a body over the limit or one that is not the
  // JSON it claims to be is refused inside that middleware, which hands the error
  // straight to Nest's error handler and so skips every ordinary middleware mounted
  // after the parser. Registered second, this one was skipped with them, and the 413
  // and the 400 went out bare.
  app.use(securityHeaders());

  // Raise body limit for the JSON restore and the batches POST /v1/import takes. No file is
  // parsed here: the CSV and statement paths that once justified this limit are gone, and what
  // is left large is a whole export coming back in and a long batch of canonical transactions.
  app.useBodyParser('json', { limit: '25mb' });
  app.useBodyParser('urlencoded', { limit: '25mb', extended: true });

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
  // Registered after the locale middleware above, so the sentence it answers with is
  // phrased in the language the reader is looking at.
  app.useGlobalFilters(new UnexpectedFailureFilter());
  app.enableCors({
    origin: config.get('WEB_ORIGIN', { infer: true }),
    credentials: true,
  });

  const port = config.get('PORT', { infer: true });
  await app.listen(port);
  // The one line that survives a quiet production start, and the reason it gets its
  // own logger: a boot that prints nothing at all is not quiet, it is mute, and the
  // reader watching `docker compose logs` needs to see that the process came up.
  // Everything Nest itself had to say on the way here is what the levels above drop.
  new ConsoleLogger('Bootstrap', { logLevels: ['log', ...LOG_LEVELS] }).log(
    webRoot
      ? `Badlen listening on http://localhost:${port} (API under /api, app from ${webRoot})`
      : `Badlen API listening on http://localhost:${port}/api`,
  );
}

void bootstrap();
