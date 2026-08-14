import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { msg } from './errors';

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

    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const status = exception.getStatus();
      res
        .status(status)
        .json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }

    this.logger.error(
      exception instanceof Error ? exception.message : String(exception),
      exception instanceof Error ? exception.stack : undefined,
    );
    res
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: msg('server.unexpected') });
  }
}
