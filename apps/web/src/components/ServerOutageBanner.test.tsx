import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
vi.mock('../lib/api', () => ({ api: {}, ApiError: FakeApiError }));

const { ServerOutageBanner } = await import('./ServerOutageBanner');

/**
 * The shell's one sentence about figures that are older than they look.
 *
 * The rule it encodes: a page that already has its data keeps it when the API stops
 * answering, and the reader is told once, in the frame, rather than twenty-six times
 * or not at all. What it must not do is cry outage over a request the server refused
 * on purpose.
 */

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});
afterEach(cleanup);

/** A client holding one answered query, and optionally one that failed after it. */
function clientWith({ failure, at }: { failure?: unknown; at?: number } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const filled = at ?? Date.now();
  client.setQueryData(['accounts'], [{ id: 'a1' }], { updatedAt: filled });
  if (failure !== undefined) fail(client, ['fees'], failure, filled + 1000);
  return client;
}

/** Put one query in the error state, at a stated moment. */
function fail(client: QueryClient, key: string[], error: unknown, at: number) {
  const query = client.getQueryCache().build(client, { queryKey: key });
  query.setState({
    status: 'error',
    error: error as Error,
    errorUpdatedAt: at,
    fetchStatus: 'idle',
  });
}

const mount = (client: QueryClient) =>
  render(
    <QueryClientProvider client={client}>
      <ServerOutageBanner />
    </QueryClientProvider>,
  );

describe('the outage banner', () => {
  it('says nothing while every request is being answered', () => {
    mount(clientWith());
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('names the hour the figures on screen date from', () => {
    const at = new Date();
    at.setHours(4, 12, 0, 0);
    mount(clientWith({ failure: new FakeApiError(502, 'Bad Gateway'), at: at.getTime() }));

    const text = screen.getByRole('status').textContent ?? '';
    expect(text).toContain('Le serveur ne répond plus');
    expect(text).toContain('04:12');
  });

  it('counts a fetch that never landed as the server being down', () => {
    mount(clientWith({ failure: new TypeError('Failed to fetch') }));
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('stays quiet when the server answered, and refused', () => {
    // A 403 on the demo account, a 404 on a deleted row: the server is up and said so,
    // and nothing on screen is stale.
    for (const status of [400, 403, 404, 409]) {
      cleanup();
      mount(clientWith({ failure: new FakeApiError(status, 'refused') }));
      expect(screen.queryByRole('status')).toBeNull();
    }
  });

  it('stays quiet when there are no figures to call stale', () => {
    // Nothing ever loaded, so the page itself is drawing LoadError; a banner here
    // would be the same sentence twice.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    fail(client, ['fees'], new FakeApiError(502, 'x'), Date.now());
    mount(client);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('is not held up by a failure the app has since recovered from', () => {
    // The reader met a failure on /immobilier, went to /patrimoine, and the answers came
    // back. That query is inactive and still errored: reading "is anything in error"
    // keeps this banner over an app that has been answering for minutes.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    fail(client, ['real-estate'], new FakeApiError(502, 'x'), Date.now() - 60_000);
    client.setQueryData(['accounts'], [{ id: 'a1' }], { updatedAt: Date.now() });

    mount(client);

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('asks the queries the reader has left behind too', () => {
    const client = clientWith({ failure: new FakeApiError(502, 'Bad Gateway') });
    const refetch = vi.spyOn(client, 'refetchQueries').mockResolvedValue(undefined);
    mount(client);

    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));

    // The default is `active` only, and the query that failed is usually the one the
    // reader navigated away from.
    expect(refetch).toHaveBeenCalledWith({ type: 'all' });
  });

  it('asks the queries again rather than reloading the page', () => {
    const client = clientWith({ failure: new FakeApiError(502, 'Bad Gateway') });
    const refetch = vi.spyOn(client, 'refetchQueries').mockResolvedValue(undefined);
    mount(client);

    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('goes away by itself once the answers come back', () => {
    const client = clientWith({ failure: new FakeApiError(502, 'Bad Gateway') });
    mount(client);
    expect(screen.getByRole('status')).toBeTruthy();

    act(() => {
      client.setQueryData(['fees'], { totalPaid: 12 });
    });

    expect(screen.queryByRole('status')).toBeNull();
  });
});
