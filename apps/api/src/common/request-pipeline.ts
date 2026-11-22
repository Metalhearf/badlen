import {
  BadRequestException,
  ValidationPipe,
  type ArgumentMetadata,
  type INestApplication,
} from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { getMetadataStorage, type ValidationArguments } from 'class-validator';
import { msg } from './errors';
import { localeContext } from './request-locale';
import { UnexpectedFailureFilter } from './unexpected-failure.filter';

/**
 * An array where a DTO expects an object is refused whole: validated as is, it gets one
 * error per element, and 100 KB of `[{},{},…]` held the process 160 ms for 27 000 of them.
 * So is a list past its `@ArrayMaxSize`, before each of its elements is built and validated:
 * 200 000 empty choices held it 5.3 s, and twice that stopped it. So is a body of too many
 * keys or nested too deep: class-transformer walks an object's keys in quadratic time, and
 * 80 000 of them held it 9.6 s.
 */
export class ObjectBodyValidationPipe extends ValidationPipe {
  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    if (this.toValidate(metadata)) {
      if (Array.isArray(value)) throw new BadRequestException(msg('request.notAnObject'));
      if (value && typeof value === 'object' && oversized(value))
        throw new BadRequestException(msg('request.tooLarge'));
      const overlong = overlongList(value, metadata.metatype!);
      if (overlong) throw new BadRequestException([overlong]);
    }
    return super.transform(value, metadata);
  }
}

/** A batch of 20 000 operations, keys and items counted, stays well under. */
const ENTRIES_MAX = 500_000;
/** Keys squared, summed over objects: what one object of 5 000 keys costs class-transformer. */
const KEY_WORK_MAX = 5_000 ** 2;
const DEPTH_MAX = 32;

function oversized(body: unknown): boolean {
  let entries = 0;
  let work = 0;
  const stack: [object, number][] = [[body as object, 0]];
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (depth > DEPTH_MAX) return true;
    const children = Array.isArray(node) ? node : Object.values(node);
    entries += children.length;
    if (!Array.isArray(node)) work += children.length ** 2;
    if (entries > ENTRIES_MAX || work > KEY_WORK_MAX) return true;
    for (const child of children)
      if (child && typeof child === 'object') stack.push([child, depth + 1]);
  }
  return false;
}

function overlongList(body: unknown, dto: ArgumentMetadata['metatype'] & object) {
  if (!body || typeof body !== 'object') return undefined;
  const rules = getMetadataStorage().getTargetValidationMetadatas(dto, '', true, false);
  for (const { name, propertyName, constraints, message } of rules) {
    const list = (body as Record<string, unknown>)[propertyName];
    if (name !== 'arrayMaxSize' || !Array.isArray(list) || list.length <= constraints[0]) continue;
    const args: ValidationArguments = {
      value: list,
      constraints,
      targetName: dto.name,
      object: body,
      property: propertyName,
    };
    return typeof message === 'function' ? message(args) : (message ?? propertyName);
  }
  return undefined;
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
