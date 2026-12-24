import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  HttpStatus,
  NotFoundException,
  type ArgumentsHost,
} from '@nestjs/common';
import { UnexpectedFailureFilter } from './unexpected-failure.filter';
import { msg } from './errors';
import { runWithLocale } from './request-locale';
import { emptyDatabase } from './test-db';

/**
 * A failure nobody wrote an answer for still gets one, in the reader's language.
 *
 * The regression this holds is a sentence, not a status: with the database down, the
 * sign-in screen of a French app printed "Internal server error", which is English,
 * technical, and says nothing a reader can act on.
 */

/** The two calls a filter makes on an express response, recorded. */
function fakeHost() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'GET', path: '/api/transactions' }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('unexpected failures', () => {
  const filter = new UnexpectedFailureFilter();

  it('answers a raw throw with a sentence a reader can act on', () => {
    const { host, status, json } = fakeHost();
    // Nest's logger writes the real cause; the test is about what leaves the process.
    vi.spyOn(filter['logger'], 'error').mockImplementation(() => undefined);

    filter.catch(new Error('connect ECONNREFUSED 127.0.0.1:5432'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0]![0] as { statusCode: number; message: string };
    expect(body.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body.message).toBe(msg('server.unexpected'));
    // Neither the framework's English nor the cause reaches the reader.
    expect(body.message).not.toContain('Internal server error');
    expect(body.message).not.toContain('ECONNREFUSED');
  });

  it('speaks the language of the request being served', () => {
    vi.spyOn(filter['logger'], 'error').mockImplementation(() => undefined);
    runWithLocale('en', () => {
      const { host, json } = fakeHost();
      filter.catch(new Error('boom'), host);
      expect((json.mock.calls[0]![0] as { message: string }).message).toBe(
        msg('server.unexpected', 'en'),
      );
    });
  });

  it('names a compressed body, which the parser refuses without inflating it', () => {
    const { host, status, json } = fakeHost();
    filter.catch(Object.assign(new Error('unsupported'), { type: 'encoding.unsupported' }), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    expect(json.mock.calls[0]![0]).toEqual({ statusCode: 415, message: msg('body.compressed') });
  });

  it('passes a written answer through untouched, status and shape alike', () => {
    const { host, status, json } = fakeHost();
    filter.catch(new NotFoundException(msg('account.notFound')), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(json.mock.calls[0]![0]).toMatchObject({ message: 'Compte introuvable' });
  });

  it('leaves a validation list as the list it is', () => {
    const { host, json } = fakeHost();
    filter.catch(new BadRequestException(['first', 'second']), host);

    expect((json.mock.calls[0]![0] as { message: string[] }).message).toEqual(['first', 'second']);
  });

  // The server's message quotes what the query sent, and the client's refusals name it.
  it('logs a database failure by name, code and route, never by its message', async () => {
    const { db, seed } = await emptyDatabase();
    await seed('User', [{ id: 'u', email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
    // A thunk: the client refuses some calls before it returns a promise.
    const failureOf = async (query: () => Promise<unknown>) => {
      try {
        await query();
      } catch (err) {
        return err;
      }
      return expect.unreachable('the query was expected to fail');
    };
    const refused = await failureOf(() =>
      db.execute(db.raw.sql`SELECT ${'pension alimentaire'}::int`.affectedCount().build()),
    );
    const invalid = await failureOf(() =>
      db.orm.public.User.where({ username: undefined as unknown as string }).first(),
    );
    const error = vi.spyOn(filter['logger'], 'error').mockImplementation(() => undefined);

    filter.catch(refused, fakeHost().host);
    filter.catch(invalid, fakeHost().host);

    expect(error.mock.calls).toEqual([
      ['SqlQueryError 22P02 on GET /api/transactions'],
      ['StructuredError ORM.ARGUMENT_INVALID on GET /api/transactions'],
    ]);
  });
});
