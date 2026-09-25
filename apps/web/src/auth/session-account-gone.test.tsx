import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

/**
 * The session the server refuses, and the sentence that must not be said about it.
 *
 * A reader restores a backup, points the API at another database or rebuilds their
 * demonstration, and the browser still holds two cookies naming an account that is no
 * longer there. The API answers 401 to that, and there is exactly one honest end to it:
 * the sign-in screen. What was shown instead was "Serveur injoignable, nouvelle
 * tentative", for ever, about a server in perfect health -- a diagnosis of infrastructure
 * that was simply false, and no way out of it.
 *
 * So the assertion here is an absence. A test that reads that sentence where it is true,
 * as session-survives-restart.test.tsx does for a 502, proves nothing about the state
 * where it is a lie: the two live in the same boot loop, and only the shape of the
 * failure tells them apart.
 */

installLocalStorage();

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
  onSessionExpired: () => () => undefined,
}));

const { AuthProvider, useAuth } = await import('./AuthProvider');
const { ProtectedRoute } = await import('../components/ProtectedRoute');
const { Login } = await import('../pages/Login');

/**
 * The flag the wait message is drawn from, watched where the message itself cannot be:
 * the notice only lives inside ProtectedRoute, which unmounts the moment the sign-in
 * screen takes over, so a claim left standing on the context would disappear from the
 * screen while still being made.
 */
function UnreachableFlag() {
  const { unreachable } = useAuth();
  return <span data-testid="unreachable-flag">{String(unreachable)}</span>;
}

function App() {
  return (
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider>
        <UnreachableFlag />
        <Routes>
          <Route path="/connexion" element={<Login />} />
          <Route element={<ProtectedRoute />}>
            <Route index element={<div>tableau de bord</div>} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
}

const signInForm = () => screen.queryByLabelText(i18n.t('auth:field.identifier'));
const unreachableNotice = () => screen.queryByText(i18n.t('unreachable'));
const unreachableFlag = () => screen.getByTestId('unreachable-flag').textContent;

/** The account behind a well-signed token is gone: every auth call is refused. */
const refused = () => Promise.reject(new FakeApiError(401, 'unauthorized'));

beforeEach(async () => {
  get.mockReset();
  post.mockReset();
  await act(() => i18n.changeLanguage('fr'));
});

afterEach(cleanup);

describe('a session whose account no longer exists', () => {
  it('ends on the sign-in screen, and never calls the server unreachable', async () => {
    get.mockImplementation((path: string) =>
      path === '/auth/me' ? refused() : Promise.resolve({ registrationEnabled: true }),
    );
    post.mockImplementation(refused);

    render(<App />);

    await waitFor(() => expect(signInForm()).not.toBeNull());
    expect(unreachableNotice()).toBeNull();
    expect(screen.queryByText('tableau de bord')).toBeNull();
    expect(unreachableFlag()).toBe('false');
  });

  it('withdraws the unreachable notice once the server answers the refusal', async () => {
    // The order a rebuilt instance actually produces: the API is still coming back up,
    // and the first answer it gives is the refusal.
    let calls = 0;
    get.mockImplementation((path: string) => {
      if (path !== '/auth/me') return Promise.resolve({ registrationEnabled: true });
      calls += 1;
      return calls === 1 ? Promise.reject(new FakeApiError(502, 'Bad Gateway')) : refused();
    });
    post.mockImplementation(refused);

    render(<App />);

    await waitFor(() => expect(unreachableNotice()).not.toBeNull());
    await waitFor(() => expect(signInForm()).not.toBeNull(), { timeout: 5_000 });
    expect(unreachableNotice()).toBeNull();
    expect(unreachableFlag()).toBe('false');
  });
});
