import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '../generated/prisma/client';
import { msg } from './errors';

/**
 * The refusals the body parser raises before any route runs.
 *
 * They are plain express errors and not HttpExceptions, so Nest called them unknown
 * and answered 500 "Internal server error" for them. None is a server fault and each
 * is a thing the reader did: a restore file over the limit, a body that is not the JSON
 * it claims to be, or a compressed one. They are named here rather than left to the branch
 * below because "réessayez dans un instant" is useless advice for a file that will be
 * exactly as large the second time.
 */
const PARSER_REFUSALS: Record<
  string,
  { status: HttpStatus; key: 'body.tooLarge' | 'body.notJson' | 'body.compressed' }
> = {
  'entity.too.large': { status: HttpStatus.PAYLOAD_TOO_LARGE, key: 'body.tooLarge' },
  'entity.parse.failed': { status: HttpStatus.BAD_REQUEST, key: 'body.notJson' },
  'encoding.unsupported': { status: HttpStatus.UNSUPPORTED_MEDIA_TYPE, key: 'body.compressed' },
};

/**
 * What a reader is told when something failed that nobody wrote an answer for.
 *
 * Nest's own answer to an unhandled throw is `{"statusCode":500,"message":"Internal
 * server error"}`, and the web app renders `message` as is. So a self-hoster whose
 * database container was not up read the words "Internal server error" on the
 * sign-in screen of a French application: English, technical, and silent about the
 * one thing they could do. Every other sentence this API puts in front of a person
 * goes through errors.ts in both languages; this is the one that escaped, because it
 * is the framework's and not ours.
 *
 * A thrown HttpException already carries a written answer and is passed through
 * untouched, shape and status alike, so validation lists and every `msg()` sentence
 * reach the client exactly as before. Only the rest is rewritten, and the real error
 * is logged with its stack: the cause belongs in the journal the operator reads, not
 * in a sentence the reader can do nothing with.
 */
@Catch()
export class UnexpectedFailureFilter implements ExceptionFilter {
  private readonly logger = new Logger('Unexpected');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    const refusal =
      typeof exception === 'object' && exception !== null && 'type' in exception
        ? PARSER_REFUSALS[String((exception as { type: unknown }).type)]
        : undefined;
    if (refusal) {
      res.status(refusal.status).json({ statusCode: refusal.status, message: msg(refusal.key) });
      return;
    }

    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const status = exception.getStatus();
      res
        .status(status)
        .json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }

    if (carriesQueryArguments(exception)) {
      // Its message and stack recopy the query: the reader's ids, search and row data.
      const req = host.switchToHttp().getRequest<Request>();
      const code = 'code' in exception ? ` ${exception.code}` : '';
      this.logger.error(`${exception.name}${code} on ${req.method} ${req.path}`);
    } else {
      this.logger.error(
        exception instanceof Error ? exception.message : String(exception),
        exception instanceof Error ? exception.stack : undefined,
      );
    }
    res
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: msg('server.unexpected') });
  }
}

const carriesQueryArguments = (
  e: unknown,
): e is
  | Prisma.PrismaClientValidationError
  | Prisma.PrismaClientKnownRequestError
  | Prisma.PrismaClientUnknownRequestError =>
  e instanceof Prisma.PrismaClientValidationError ||
  e instanceof Prisma.PrismaClientKnownRequestError ||
  e instanceof Prisma.PrismaClientUnknownRequestError;
