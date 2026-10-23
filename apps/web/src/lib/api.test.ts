// @vitest-environment node
// Nothing here renders: the claim is about a request whose cookies stopped being
// accepted, and the storage it reads is the one this file installs itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

// Past the double the setup file installs for every other suite: what is under test
// here is the transport itself.
const { api, ApiError, onSessionExpired } = await vi.importActual<typeof import('./api')>('./api');

/**
 * What happens to a request whose cookies have stopped being accepted.
 *
 * The access token is short-lived by design, so a 401 lands under a reader who did
 * nothing wrong; a browser tab left open across the token's life meets it every time.
 * react-query does not retry a 4xx, and a page with nothing to say about one sits on
 * "Chargement des frais…" for as long as anyone watches it, in a shell still bearing the
 * reader's name.
 */

type Answer = { status: number; body?: unknown };

/** A 401 from the API's auth guard: the session, not the reader's typing. */
const SESSION_DEAD: Answer = { status: 401, body: { code: 'session', message: 'Jeton expiré' } };
let answers: Map<string, Answer[]>;
let calls: string[];

function answer(path: string, ...queue: Answer[]) {
  answers.set(path, queue);
}

beforeEach(() => {
  answers = new Map();
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.replace('/api', '');
      calls.push(`${init?.method ?? 'GET'} ${path}`);
      const queue = answers.get(path) ?? [];
      const a = queue.length > 1 ? queue.shift()! : (queue[0] ?? { status: 200, body: {} });
      return Promise.resolve({
        ok: a.status < 400,
        status: a.status,
        statusText: String(a.status),
        json: () => Promise.resolve(a.body ?? {}),
      });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe('a 401 in the middle of a session', () => {
  it('renews once and sends the request again, so the reader notices nothing', async () => {
    answer('/fees', SESSION_DEAD, { status: 200, body: { totalPaid: 12 } });
    answer('/auth/refresh', { status: 201 });
    const expired = vi.fn();
    const off = onSessionExpired(expired);

    await expect(api.get('/fees')).resolves.toEqual({ totalPaid: 12 });

    expect(calls).toEqual(['GET /fees', 'POST /auth/refresh', 'GET /fees']);
    expect(expired).not.toHaveBeenCalled();
    off();
  });

  it('renews once for a whole page of queries, not once each', async () => {
    for (const p of ['/fees', '/accounts', '/positions'])
      answer(p, SESSION_DEAD, { status: 200, body: {} });
    answer('/auth/refresh', { status: 201 });

    await Promise.all([api.get('/fees'), api.get('/accounts'), api.get('/positions')]);

    expect(calls.filter((c) => c.includes('/auth/refresh'))).toHaveLength(1);
  });

  it('says the session is over when the renewal fails too', async () => {
    answer('/fees', SESSION_DEAD);
    answer('/auth/refresh', { status: 401 });
    const expired = vi.fn();
    const off = onSessionExpired(expired);

    await expect(api.get('/fees')).rejects.toBeInstanceOf(ApiError);

    expect(expired).toHaveBeenCalledTimes(1);
    // One renewal attempt, and one replay is never tried on a dead session.
    expect(calls).toEqual(['GET /fees', 'POST /auth/refresh']);
    off();
  });

  it('leaves the sign-in screen alone: its own 401 is an answer, not an expiry', async () => {
    answer('/auth/login', { status: 401, body: { message: 'Identifiants invalides' } });
    const expired = vi.fn();
    const off = onSessionExpired(expired);

    await expect(api.post('/auth/login', { identifier: 'x' })).rejects.toThrow(
      'Identifiants invalides',
    );

    expect(expired).not.toHaveBeenCalled();
    expect(calls).toEqual(['POST /auth/login']);
    off();
  });

  it('leaves the boot-time /auth/me alone, which reads its own 401', async () => {
    answer('/auth/me', SESSION_DEAD);
    const expired = vi.fn();
    const off = onSessionExpired(expired);

    await expect(api.get('/auth/me')).rejects.toBeInstanceOf(ApiError);

    expect(expired).not.toHaveBeenCalled();
    off();
  });

  it('replays the body of a write, so nothing typed is lost to a dead token', async () => {
    answer('/goals', SESSION_DEAD, { status: 201, body: { id: 'g1' } });
    answer('/auth/refresh', { status: 201 });

    await expect(api.post('/goals', { name: 'Vacances' })).resolves.toEqual({ id: 'g1' });

    const sent = vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith('/goals'));
    expect(sent).toHaveLength(2);
    for (const [, init] of sent) expect(init?.body).toBe(JSON.stringify({ name: 'Vacances' }));
  });
  it('leaves a wrong password alone: a 401 about typing is not a dead session', async () => {
    // The API answers 401 here too, without the guard's marker. Renewing and sending
    // the same wrong password again would spend a second attempt for the same answer.
    answer('/auth/2fa/disable', { status: 401, body: { message: 'Mot de passe incorrect' } });
    const expired = vi.fn();
    const off = onSessionExpired(expired);

    await expect(api.post('/auth/2fa/disable', { password: 'nope' })).rejects.toThrow(
      'Mot de passe incorrect',
    );

    expect(calls).toEqual(['POST /auth/2fa/disable']);
    expect(expired).not.toHaveBeenCalled();
    off();
  });
});

describe('several refusals at once', () => {
  it('reads each one as a sentence of its own', async () => {
    answer('/accounts', {
      status: 400,
      body: {
        message: [
          'Le nom du compte fait 80 caractères au maximum.',
          'Aucun instrument trouvé pour FR0000000000',
        ],
      },
    });
    await expect(api.post('/accounts', {})).rejects.toThrow(
      'Le nom du compte fait 80 caractères au maximum. Aucun instrument trouvé pour FR0000000000.',
    );
  });
});
