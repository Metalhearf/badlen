import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

/**
 * The session that looked dead and was not.
 *
 * Reported as "every time you restart the server I have to enter my 2FA again". The
 * session was never lost: both cookies stayed valid for the whole scene. What happened
 * is that the page reloaded during the twenty-odd seconds the API needs to recompile —
 * Vite is back and reloads the tab long before Nest listens again — and the boot-time
 * /auth/me came back 502. That was read as "nobody is signed in", ProtectedRoute
 * rewrote the URL to /connexion, and /connexion rendered the form whatever the API
 * answered afterwards. So the sign-in screen outlived the outage that produced it, and
 * the only exit the interface offered was a full sign-in: password *and* code.
 *
 * Two rules are pinned here, because either one alone leaves the reader stuck:
 *
 *   1. an API that does not answer is not an API that says "signed out". Only a 401 is
 *      an answer; a 502, a refused connection, a machine waking up are retried.
 *   2. /connexion sends an already-signed-in reader home, so even a boot that gives up
 *      costs a reload rather than a password and a 2FA code.
 *
 * The whole chain is rendered rather than the pieces, because the defect lived in the
 * seam between them: each part was defensible on its own.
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
  // The provider subscribes to this on mount: a 401 the client could not renew is
  // what drops the user and carries the reader to the sign-in screen. Nothing here
  // fires it, so the double returns an unsubscribe and nothing else.
  onSessionExpired: () => () => undefined,
}));

// Imported after the mock so both halves of the chain pick it up.
const { AuthProvider } = await import('./AuthProvider');
const { ProtectedRoute } = await import('../components/ProtectedRoute');
const { Login } = await import('../pages/Login');

const ADA = {
  id: 'ada-id',
  email: 'ada@badlen.test',
  username: 'ada',
  firstName: null,
  lastName: null,
  role: 'user',
  isDemo: false,
};

/** The app reduced to the two routes this defect travels between. */
function App({ at = '/' }: { at?: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <AuthProvider>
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

/** The API is down: /auth/me cannot answer, and neither can anything else. */
const outage = () => Promise.reject(new FakeApiError(502, 'Bad Gateway'));

beforeEach(async () => {
  get.mockReset();
  post.mockReset();
  await act(() => i18n.changeLanguage('fr'));
});

afterEach(cleanup);

describe('a session that outlives a server restart', () => {
  it('waits for an API that is still booting instead of reporting a sign-out', async () => {
    // Two 502s — the dev proxy while Nest recompiles — then the API answers.
    let calls = 0;
    get.mockImplementation((path: string) => {
      if (path !== '/auth/me') return Promise.resolve({ registrationEnabled: true });
      calls += 1;
      return calls <= 2 ? outage() : Promise.resolve(ADA);
    });

    render(<App />);

    await waitFor(() => expect(screen.getByText('tableau de bord')).toBeTruthy(), {
      timeout: 5_000,
    });
    // It took more than one ask, and never once offered the sign-in form.
    expect(calls).toBeGreaterThan(1);
    expect(signInForm()).toBeNull();
    // No refresh was attempted: nothing said the access token was the problem.
    expect(post).not.toHaveBeenCalled();
  });

  it('says the server is unreachable rather than showing the sign-in screen', async () => {
    get.mockImplementation((path: string) =>
      path === '/auth/me' ? outage() : Promise.resolve({ registrationEnabled: true }),
    );

    render(<App />);

    await waitFor(() => expect(screen.getByText(i18n.t('unreachable'))).toBeTruthy());
    expect(signInForm()).toBeNull();
  });

  it('still treats a 401 as the answer it is, and signs the reader out', async () => {
    // A genuine sign-out: the API looked at the cookies and there is nothing to restore.
    get.mockImplementation((path: string) =>
      path === '/auth/me'
        ? Promise.reject(new FakeApiError(401, 'unauthorized'))
        : Promise.resolve({ registrationEnabled: true, demoAvailable: false }),
    );
    post.mockRejectedValue(new FakeApiError(401, 'unauthorized'));

    render(<App />);

    await waitFor(() => expect(signInForm()).not.toBeNull());
    // One silent refresh was tried first, so "remember me" still works.
    expect(post).toHaveBeenCalledWith('/auth/refresh', undefined);
  });

  it('does not leave a signed-in reader stranded on /connexion', async () => {
    // This is where the reader lands after the failure above, and where he used to
    // stay: the API answers 200, and the form was rendered on top of it anyway.
    get.mockImplementation((path: string) =>
      path === '/auth/me'
        ? Promise.resolve(ADA)
        : Promise.resolve({ registrationEnabled: true, demoAvailable: false }),
    );

    render(<App at="/connexion" />);

    await waitFor(() => expect(screen.getByText('tableau de bord')).toBeTruthy());
    expect(signInForm()).toBeNull();
  });
});
