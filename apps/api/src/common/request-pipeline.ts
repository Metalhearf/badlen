import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { localeContext } from './request-locale';
import { UnexpectedFailureFilter } from './unexpected-failure.filter';

/** What every request meets on its way to a controller, here and in the in-browser demo (apps/demo). */
export function applyRequestPipeline(app: INestApplication): void {
  app.use(cookieParser());
  // Lets an error thrown deep in a service speak the reader's language (common/errors.ts).
  app.use(localeContext());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  // After the locale middleware, so its sentence is in the reader's language.
  app.useGlobalFilters(new UnexpectedFailureFilter());
}
