import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

/**
 * The restore-the-session effect against a sign-in happening at the same time.
 *
 * The sign-in page renders while that effect is still running, so the two really do
 * overlap: the reader clicks before the silent refresh has answered. The end-to-end
 * suite caught it as an intermittent failure inside its login helper, landing back on
 * the sign-in page with no error shown, which reads like a broken login and is not.
 */
class FakeApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const get = vi.fn();
const post = vi.fn();

vi.mock('../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
  },
  ApiError: FakeApiError,
  // The provider subscribes on mount; nothing here fires it, so the double is an
  // unsubscribe and nothing else.
  onSessionExpired: () => () => undefined,
}));

// Imported after the mock so the provider picks it up.
const { AuthProvider, useAuth } = await import('./AuthProvider');

const DEMO = {
  id: 'demo-id',
  email: 'demo@badlen.test',
  username: 'demo',
  firstName: null,
  lastName: null,
  role: 'user',
  isDemo: true,
};

/**
 * Shows who the provider thinks is signed in, and offers a way in. `settled` is
 * reported on its own: it is what tells the test the restore attempt is over, so the
 * assertion below runs after the failing refresh has had its say rather than before.
 */
function Probe() {
  const { user, loading, demoLogin } = useAuth();
  return (
    <div>
      <span data-testid="who">{user ? user.username : 'anonymous'}</span>
      <span data-testid="settled">{loading ? 'no' : 'yes'}</span>
      <button onClick={() => void demoLogin()}>demo</button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  get.mockReset();
  post.mockReset();
});

describe('AuthProvider', () => {
  it('keeps a demo sign-in that beat the silent refresh to the answer', async () => {
    // No session to restore, and a refresh that takes its time before failing.
    let failRefresh = () => {};
    get.mockRejectedValue(new FakeApiError(401, 'unauthorized'));
    post.mockImplementation((path: string) => {
      if (path === '/auth/demo') return Promise.resolve(DEMO);
      return new Promise((_resolve, reject) => {
        failRefresh = () => reject(new FakeApiError(401, 'unauthorized'));
      });
    });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(post).toHaveBeenCalledWith('/auth/refresh', undefined));

    // The reader signs in while that refresh is still in flight.
    screen.getByRole('button', { name: 'demo' }).click();
    await waitFor(() => expect(screen.getByTestId('who').textContent).toBe('demo'));

    // The refresh then fails, and must not undo the sign-in.
    failRefresh();
    await waitFor(() => expect(screen.getByTestId('settled').textContent).toBe('yes'));
    expect(screen.getByTestId('who').textContent).toBe('demo');
  });

  it('reports nobody signed in when there is no session to restore', async () => {
    get.mockRejectedValue(new FakeApiError(401, 'unauthorized'));
    post.mockRejectedValue(new FakeApiError(401, 'unauthorized'));

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('who').textContent).toBe('anonymous'));
  });
});
