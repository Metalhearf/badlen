import {
  BadRequestException,
  ValidationPipe,
  type ArgumentMetadata,
  type INestApplication,
} from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { msg } from './errors';
import { localeContext } from './request-locale';
import { UnexpectedFailureFilter } from './unexpected-failure.filter';

/**
 * An array where a DTO expects an object is refused whole: validated as is, it gets one
 * error per element, and 100 KB of `[{},{},…]` held the process 160 ms for 27 000 of them.
 */
export class ObjectBodyValidationPipe extends ValidationPipe {
  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    if (Array.isArray(value) && this.toValidate(metadata)) {
      throw new BadRequestException(msg('request.notAnObject'));
    }
    return super.transform(value, metadata);
  }
}

/** What every request meets on its way to a controller, here and in the in-browser demo (apps/demo). */
export function applyRequestPipeline(app: INestApplication): void {
  app.use(cookieParser());
  // Lets an error thrown deep in a service speak the reader's language (common/errors.ts).
  app.use(localeContext());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ObjectBodyValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  // After the locale middleware, so its sentence is in the reader's language.
  app.useGlobalFilters(new UnexpectedFailureFilter());
}
