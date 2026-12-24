import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { isStructuredError } from '@prisma/orm-postgres/runtime';
import { msg } from './errors';

/**
 * The body parser's refusals: plain express errors, not HttpExceptions, and the reader's doing,
 * so not answered "try again in a moment" like the unexpected 500 below.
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
 * Replaces Nest's English "Internal server error" with a sentence in the reader's language,
 * logging the real cause. An HttpException already carries its answer and passes untouched.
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
      this.logger.error(`${failureLine(exception)} on ${req.method} ${req.path}`);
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

/**
 * A failure from the database client. The server's message can quote a value the query sent
 * (`invalid input syntax for type integer: "pension alimentaire"`), its `detail` a row
 * (`Key (email)=(...) already exists`), and the client's own refusals name the arguments.
 */
interface ClientFailure {
  name: string;
  code?: string;
  sqlState?: string;
}

const carriesQueryArguments = (e: unknown): e is ClientFailure =>
  isStructuredError(e) ||
  (e instanceof Error && 'kind' in e && (e.kind === 'sql_query' || e.kind === 'sql_connection'));

/** A log line for a caught failure, without the query arguments a database error recopies. */
export function failureLine(err: unknown): string {
  if (carriesQueryArguments(err)) {
    const code = err.code ?? err.sqlState;
    return code ? `${err.name} ${code}` : err.name;
  }
  return err instanceof Error ? err.message : String(err);
}
