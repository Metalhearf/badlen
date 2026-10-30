import { useEffect, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { signalAchievement, type SignalKey } from '../lib/achievements';

/**
 * The restore-the-session effect against a sign-in happening at the same time.
 *
 * The sign-in page renders while that effect is still running, so the two really do
 * overlap: the reader clicks before the silent refresh has answered. The end-to-end
 * suite caught it as an intermittent failure inside its login helper, landing back on
 * the sign-in page with no error shown, which reads like a broken login and is not.
 */

const { get, post, ApiError } = await import('../test/doubles/api');

// Imported after the mock so the provider picks it up.
const { AuthProvider, startSessionCheck, useAuth } = await import('./AuthProvider');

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
  const { user, loading, login } = useAuth();
  return (
    <div>
      <span data-testid="who">{user ? user.username : 'anonymous'}</span>
      <span data-testid="settled">{loading ? 'no' : 'yes'}</span>
      <button onClick={() => void login('demo', 'demo')}>demo</button>
    </div>
  );
}

const READER = { ...DEMO, id: 'reader-id', username: 'lecteur', isDemo: false };

/**
 * A page that reports a signal as it mounts, behind the wait `ProtectedRoute` makes
 * every page sit through.
 *
 * It is the shape that decides where the provider publishes who is reading: a child's
 * effect runs before its parent's, so a page mounting in the very commit that sets the
 * user asks first. Published from an effect, the demonstration would send one refused
 * write per visit whatever the guard in `lib/achievements` says.
 */
function Reporting({ signal }: { signal: SignalKey }) {
  useEffect(() => signalAchievement(signal), [signal]);
  return <span data-testid="page">page</span>;
}

function Gate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  return user && !loading ? children : null;
}

afterEach(() => {
  cleanup();
  get.mockReset();
  post.mockReset();
});

describe('AuthProvider', () => {
  it('keeps a sign-in that beat the silent refresh to the answer', async () => {
    // No session to restore, and a refresh that takes its time before failing.
    let failRefresh = () => {};
    get.mockRejectedValue(new ApiError(401, 'unauthorized'));
    post.mockImplementation((path: string) => {
      if (path === '/auth/login') return Promise.resolve(DEMO);
      return new Promise((_resolve, reject) => {
        failRefresh = () => reject(new ApiError(401, 'unauthorized'));
      });
    });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(post).toHaveBeenCalledWith('/auth/refresh'));

    // The reader signs in while that refresh is still in flight.
    screen.getByRole('button', { name: 'demo' }).click();
    await waitFor(() => expect(screen.getByTestId('who').textContent).toBe('demo'));

    // The refresh then fails, and must not undo the sign-in.
    failRefresh();
    await waitFor(() => expect(screen.getByTestId('settled').textContent).toBe('yes'));
    expect(screen.getByTestId('who').textContent).toBe('demo');
  });

  it('tells the page it is the demonstration before the page can report anything', async () => {
    get.mockResolvedValue(DEMO);

    render(
      <AuthProvider>
        <Gate>
          <Reporting signal="pyramid_visited" />
        </Gate>
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('page')).toBeTruthy());

    expect(post).not.toHaveBeenCalledWith('/achievements/signal', { key: 'pyramid_visited' });
  });

  it('lets an ordinary reader report from that same first mount', async () => {
    get.mockResolvedValue(READER);
    post.mockResolvedValue({ ok: true });

    render(
      <AuthProvider>
        <Gate>
          <Reporting signal="concept_read" />
        </Gate>
      </AuthProvider>,
    );

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/achievements/signal', { key: 'concept_read' }),
    );
  });

  it('answers its first mount with the session check asked at boot', async () => {
    get.mockResolvedValue(READER);
    startSessionCheck();

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await act(async () => {});

    expect(screen.getByTestId('who').textContent).toBe('lecteur');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('reports nobody signed in when there is no session to restore', async () => {
    get.mockRejectedValue(new ApiError(401, 'unauthorized'));
    post.mockRejectedValue(new ApiError(401, 'unauthorized'));

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('who').textContent).toBe('anonymous'));
  });
});
