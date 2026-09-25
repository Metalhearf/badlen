import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, onSessionExpired } from '../lib/api';
import { adoptServerPreferences, clearPreferences, type Preferences } from '../lib/preferences';
import { queryClient } from '../lib/queryClient';

interface User {
  id: string;
  email: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  role: string; // 'user' | 'admin'
  isDemo: boolean;
  // Display preferences that follow the account. They ride on the user rather than having
  // their own fetch, because the palette has to be known on every page and this payload
  // is the one every page already waits for.
  preferences?: Preferences;
}

interface LoginResult {
  totpRequired: boolean;
}

interface AuthCtx {
  user: User | null;
  loading: boolean;
  /** The API is not answering and the boot query is still retrying. */
  unreachable: boolean;
  /** The session ended under the reader rather than at their request. */
  sessionExpired: boolean;
  login: (
    identifier: string,
    password: string,
    code?: string,
    recoveryCode?: string,
    rememberMe?: boolean,
  ) => Promise<LoginResult>;
  register: (email: string, username: string, password: string) => Promise<void>;
  demoLogin: () => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

/**
 * Backoff for the boot-time /auth/me while the API does not answer at all. It does not
 * run out on purpose: a fixed budget is a guess about how long a restart takes, and a
 * guess that expires puts the reader back on the sign-in screen for a session that is
 * perfectly alive. `unreachable` below says what is happening instead, so the wait is
 * a stated wait rather than a silent sign-out.
 */
const BOOT_RETRY_DELAYS = [500, 1_500, 4_000, 8_000];
const nextDelay = (attempt: number) => BOOT_RETRY_DELAYS[attempt] ?? 8_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // The API did not answer at all, and we are still asking. Distinct from `loading`,
  // which is the ordinary first-paint wait, and distinct from a null user, which is
  // an answered "nobody is signed in".
  const [unreachable, setUnreachable] = useState(false);
  // The session stopped being accepted mid-use and could not be renewed. Distinct from
  // signing out, which is the reader's own doing and needs no explanation on arrival.
  const [sessionExpired, setSessionExpired] = useState(false);

  // Any request that met a 401 it could not renew lands here. Dropping the user is what
  // sends the reader back to the sign-in screen: without it, a dead session leaves every
  // page spinning on data that will never come, in a shell that still says "demo".
  useEffect(
    () =>
      onSessionExpired(() => {
        setUser((current) => {
          if (current) setSessionExpired(true);
          return null;
        });
        // Nothing cached belongs to a session that is over. Whoever signs in next on
        // this machine is not necessarily the same person, and a self-hosted app is
        // the one a household shares.
        queryClient.clear();
      }),
    [],
  );

  // Every path that sets a user — the initial /auth/me, a sign-in, a registration, the
  // demo account — lands here, and so does signing out. One effect rather than a call
  // beside each setUser, which would be four places to forget.
  //
  // `null` means two different things here and only one of them is a sign-out: the state
  // also starts null while /auth/me is still in flight. Clearing then would empty the store
  // the local cache had just seeded synchronously, and the answer that follows cannot put it
  // back — the adopt wins only on keys the server actually holds, and an account whose
  // `preferences` column the migration left null holds none. So the clear waits for someone
  // to have genuinely been signed in during this page's life: leaving is what forgets the
  // preferences. `loading` alone would not do, since it settles false on a signed-out load
  // too, and clearing there erases the palette and language of a reader looking at the
  // sign-in page — the same erasure, one step later.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (user) {
      wasSignedIn.current = true;
      // Whoever is here now signed in, so the expiry notice has said its piece.
      setSessionExpired(false);
      adoptServerPreferences(user.preferences);
    } else if (wasSignedIn.current) {
      wasSignedIn.current = false;
      clearPreferences();
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // A 401 is an answer: the API looked at the cookies and says nobody is signed
      // in. Anything else — a 502 from the dev proxy while the API recompiles, a
      // refused connection, a machine coming back from sleep — is the absence of an
      // answer, and it must not be read as a sign-out. Read as one, it lands the
      // reader on /connexion with two perfectly valid cookies, and since that route
      // has no way back they retype their password *and* their 2FA code for nothing.
      // So those failures are retried, and `loading` stays true meanwhile, which is
      // what ProtectedRoute renders as a stated wait instead of navigating away.
      for (let attempt = 0; !cancelled; attempt++) {
        try {
          const me = await api.get<User>('/auth/me');
          if (!cancelled) {
            setUser(me);
            setUnreachable(false);
          }
          break;
        } catch (err) {
          // The access cookie may have expired (it is a session cookie) while a
          // persistent refresh cookie is still valid: attempt one silent refresh
          // before giving up, so "remember me" keeps the session across restarts.
          if (err instanceof ApiError && err.status === 401) {
            try {
              await api.post('/auth/refresh');
              const me = await api.get<User>('/auth/me');
              if (!cancelled) setUser(me);
            } catch {
              // Refused, and a refusal is an answer: the cookies were looked at and
              // nothing stands behind them, whether the token expired or the account
              // it names is gone from a rebuilt database. Not a silence, so the
              // unreachable claim an earlier attempt may have made is withdrawn here
              // rather than left standing over a sign-in screen, and nothing cached
              // under that session outlives it.
              if (!cancelled) setUnreachable(false);
              queryClient.clear();
            }
            // Nothing to clear here. The state starts at null, so the only thing this
            // branch could ever do is undo a sign-in that happened while the silent
            // refresh above was in flight: the sign-in page renders immediately, so a
            // click on "Découvrir la démo" or on Se connecter lands well before a slow
            // refresh answers, and clearing the user then sends the reader straight back
            // to the sign-in page with no error to explain it.
            break;
          }
          if (!cancelled && attempt === 0) setUnreachable(true);
          await new Promise((r) => setTimeout(r, nextDelay(attempt)));
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (
    identifier: string,
    password: string,
    code?: string,
    recoveryCode?: string,
    rememberMe = true,
  ) => {
    try {
      setUser(
        await api.post<User>('/auth/login', {
          identifier,
          password,
          code,
          recoveryCode,
          rememberMe,
        }),
      );
      return { totpRequired: false };
    } catch (err) {
      // 2FA accounts return 401 with { totpRequired: true } and no cookies; prompt for a code.
      if (err instanceof ApiError && err.status === 401 && err.body.totpRequired === true) {
        return { totpRequired: true };
      }
      throw err;
    }
  };
  const register = async (email: string, username: string, password: string) => {
    setUser(await api.post<User>('/auth/register', { email, username, password }));
  };
  const demoLogin = async () => {
    setUser(await api.post<User>('/auth/demo'));
  };
  const logout = async () => {
    // The local half happens whatever the server answers. Waiting on the server
    // instead, with the API down, does nothing at all: the promise rejects, the reader
    // stays on a dashboard bearing their figures, and the only trace is a console
    // error. The cookies are the server's to revoke, but leaving the screen is ours.
    try {
      await api.post('/auth/logout');
    } catch {
      /* the session is being abandoned either way */
    }
    setUser(null);
    setSessionExpired(false);
    queryClient.clear();
  };
  const refresh = async () => {
    setUser(await api.get<User>('/auth/me'));
  };

  return (
    <Ctx.Provider
      value={{
        user,
        loading,
        unreachable,
        sessionExpired,
        login,
        register,
        demoLogin,
        logout,
        refresh,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
