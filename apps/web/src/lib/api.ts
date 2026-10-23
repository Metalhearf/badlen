import { readLangPref } from './preferences';
import { notifyApiWrite } from './apiWrites';

/** Thin fetch wrapper around the API. Cookies carry auth, so always send credentials. */

/**
 * A refusal the API put words to.
 *
 * Every write in the app shows `e instanceof ApiError ? e.message : t('common:actionError')`:
 * the server's own sentence when it sent one, already translated, and otherwise the one
 * shared sentence in `common.json`. The `else` arm is never a screen's own wording, because
 * there is only one situation behind it -- a dropped connection, an unreadable response, an
 * exception in the browser -- and twenty-one spellings of "Échec" told the reader nothing
 * about it. A screen writes its own sentence there only when the failure genuinely means
 * something else; the import of a backup, which can stop half-applied, is the one that does.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    // Parsed response body, kept so callers can read extra fields (e.g. totpRequired).
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/**
 * The routes a signed-out visitor is expected to call, where a 401 is an answer and
 * not the end of a session: the sign-in screen's own calls, and the boot-time
 * /auth/me, which AuthProvider already reads for itself. Every other 401 means the
 * cookies this page was working with have stopped being accepted.
 */
const SIGNED_OUT_ROUTES = [
  '/auth/login',
  '/auth/register',
  '/auth/demo',
  '/auth/refresh',
  '/auth/me',
  '/auth/config',
  '/auth/forgot-password',
  '/auth/reset-password',
];
/**
 * What the API's auth guard puts in a 401 that is about the session rather than about
 * what the reader typed. Spelled here rather than imported: the web app does not
 * depend on the API package, and the guard's docblock points back at this line.
 */
const SESSION_401 = 'session';

const isSignedOutRoute = (path: string) =>
  SIGNED_OUT_ROUTES.some((r) => path === r || path.startsWith(`${r}?`));

type Listener = () => void;
const expiryListeners = new Set<Listener>();

/**
 * Told when the session this page was using has stopped being accepted and could not
 * be renewed. AuthProvider is the one subscriber; it drops the user, which is what
 * carries the reader back to the sign-in screen.
 */
export function onSessionExpired(fn: Listener): () => void {
  expiryListeners.add(fn);
  return () => expiryListeners.delete(fn);
}

/**
 * One silent renewal at a time, shared by every request that met a 401 at once.
 * A dashboard fires six queries together, and six refreshes would rotate the token
 * six times over, with five of them racing to lose.
 */
let renewal: Promise<boolean> | null = null;
function renewSession(): Promise<boolean> {
  renewal ??= request<unknown>('/auth/refresh', { method: 'POST' })
    .then(() => true)
    .catch(() => false)
    .finally(() => {
      renewal = null;
    });
  return renewal;
}

async function request<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      // The API phrases its error messages in this language. Accept-Language is a
      // CORS-safelisted header, so sending it costs no preflight, and it beats the
      // browser's own setting because it reflects the language actually on screen.
      'Accept-Language': readLangPref(),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      message?: string | string[];
      [k: string]: unknown;
    };

    // The access token is short-lived by design, so it dies under a reader who did
    // nothing wrong. Renew once and send the request again: a reader whose refresh
    // cookie is still good never learns any of this happened. When the renewal fails
    // too, the session is genuinely over, and saying so is the whole point: the
    // alternative is a page left sitting on "Chargement…" for ever.
    //
    // Only the guard's own 401 is renewed, which is what `code` marks (see
    // apps/api/src/auth/jwt-auth.guard.ts). A wrong password and a spent 2FA code are
    // 401s too, and replaying those would spend a second attempt against the rate
    // limiter to arrive at the same refusal.
    //
    // `init.body` is a string here (every caller goes through the verbs below, which
    // stringify), so replaying it is safe: there is no consumed stream to rewind.
    if (res.status === 401 && !retried && body.code === SESSION_401 && !isSignedOutRoute(path)) {
      if (await renewSession()) return request<T>(path, init, true);
      for (const fn of expiryListeners) fn();
    }

    // Each refusal is a sentence of its own, so one that ends bare is given its full stop.
    const msg = Array.isArray(body.message)
      ? body.message.map((m) => (/[.!?…]$/.test(m) ? m : `${m}.`)).join(' ')
      : body.message;
    throw new ApiError(res.status, msg ?? res.statusText, body);
  }
  // Past the refusals: the API accepted this one. Only accepted writes are announced,
  // and only writes: a refused one changed nothing, and a GET is the read itself.
  if (init?.method && init.method !== 'GET') notifyApiWrite(path);

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
  del: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'DELETE', body: body ? JSON.stringify(body) : undefined }),
};
