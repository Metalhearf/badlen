import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, onSessionExpired } from '../lib/api';
import { setDemoSession, setReader } from '../lib/demoSession';
import {
  adoptServerPreferences,
  claimStoreFor,
  clearPreferences,
  LOGOUT_PENDING_KEY,
  watchOwner,
  type Preferences,
} from '../lib/preferences';
import { queryClient } from '../lib/queryClient';
import { readStored, removeStored, writeStored } from '../lib/storage';

interface User {
  id: string;
  email: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  avatarIcon?: string | null;
  avatarColor?: string | null;
  role: string; // 'user' | 'admin'
  isDemo: boolean;
  // A new address waiting for its link to be opened; `email` stays the old one until then.
  pendingEmail?: string | null;
  // Display preferences that follow the account. They ride on the user rather than having
  // their own fetch, because the palette has to be known on every page and this payload
  // is the one every page already waits for.
  preferences?: Preferences;
}

interface LoginResult {
  totpRequired: boolean;
  /** The code was right and has just been used: the next one is needed. */
  codeSpent?: boolean;
}

interface AuthCtx {
  user: User | null;
  loading: boolean;
  /** The API is not answering and the boot query is still retrying. */
  unreachable: boolean;
  /** The session ended under the reader rather than at their request. */
  sessionExpired: boolean;
  /** The reader chose to sign out, so the next sign-in has no page to go back to. */
  leftOnPurpose: boolean;
  login: (
    identifier: string,
    password: string,
    code?: string,
    recoveryCode?: string,
    rememberMe?: boolean,
  ) => Promise<LoginResult>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

/**
 * Backoff for the boot-time /auth/me while the API does not answer at all. It does not run
 * out on purpose: a fixed budget is a guess about how long a restart takes, and a guess
 * that expires puts the reader back on the sign-in screen for a session that is alive.
 * `unreachable` below is what makes the wait a stated one rather than a silent sign-out.
 */
const BOOT_RETRY_DELAYS = [500, 1_500, 4_000, 8_000];
const nextDelay = (attempt: number) => BOOT_RETRY_DELAYS[attempt] ?? 8_000;

/**
 * Set when a sign-out reached no server answer: the screen was cleared but the session lives
 * on, so the next load ends it before asking who is signed in, rather than restoring it.
 */
const logoutPending = () => readStored(LOGOUT_PENDING_KEY) !== null;
const setLogoutPending = (pending: boolean) => {
  if (pending) writeStored(LOGOUT_PENDING_KEY, '1');
  else removeStored(LOGOUT_PENDING_KEY);
};

/** Retries a sign-out that failed; a 401 means no session stands, which is the same end. */
async function finishPendingLogout(): Promise<void> {
  if (!logoutPending()) return;
  try {
    await api.post('/auth/logout');
  } catch (err) {
    if (!(err instanceof ApiError && err.status < 500)) throw err;
  }
  setLogoutPending(false);
}

/** The first /auth/me, asked by main.tsx before the locale is in, for the first mount to read. */
let earlyCheck: Promise<User> | null = null;
export function startSessionCheck() {
  if (logoutPending()) return;
  earlyCheck = api.get<User>('/auth/me');
  // Read by the mount below; this only keeps a failure that lands first from going unhandled.
  earlyCheck.catch(() => {});
}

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
  const [leftOnPurpose, setLeftOnPurpose] = useState(false);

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

  // Published from the render rather than from the effect below, because a child's
  // effect runs before its parent's: a page that reports a signal as it mounts would ask
  // before the effect had said who is reading, and the demonstration would send one
  // refused write per visit anyway.
  setDemoSession(user?.isDemo ?? false);
  setReader(user?.id ?? null);
  if (user) claimStoreFor(user.id);

  // Every path that sets a user lands here, and so does signing out: one effect rather
  // than a call beside each setUser, which would be several places to forget.
  //
  // `null` means two different things and only one of them is a sign-out, the state also
  // starting null while /auth/me is in flight. Clearing then would empty the store the
  // local cache had just seeded, and the answer that follows cannot put it back, the adopt
  // winning only on keys the server actually holds. So the clear waits for someone to have
  // genuinely been signed in during this page's life. `loading` alone would not do: it
  // settles false on a signed-out load too, which erases the palette and language of a
  // reader looking at the sign-in page.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (user) {
      wasSignedIn.current = true;
      // Whoever is here now signed in, so the expiry notice has said its piece.
      setSessionExpired(false);
      setLeftOnPurpose(false);
      adoptServerPreferences(user.preferences);
    } else if (wasSignedIn.current) {
      wasSignedIn.current = false;
      clearPreferences();
    }
  }, [user]);

  // A reload starts this tab over as whoever the cookies now name.
  const readerId = user?.id;
  useEffect(
    () => (readerId ? watchOwner(readerId, () => window.location.reload()) : undefined),
    [readerId],
  );

  useEffect(() => {
    let cancelled = false;
    const early = earlyCheck;
    earlyCheck = null;
    void (async () => {
      // A 401 is an answer: the API looked at the cookies and says nobody is signed in.
      // Anything else is the absence of an answer and must not be read as a sign-out, or
      // the reader lands on /connexion with two perfectly valid cookies and retypes their
      // password and their 2FA code for nothing. So those failures are retried, and
      // `loading` stays true meanwhile, which ProtectedRoute renders as a stated wait.
      for (let attempt = 0; !cancelled; attempt++) {
        try {
          await finishPendingLogout();
          const me = await (attempt === 0 && early ? early : api.get<User>('/auth/me'));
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
            // Nothing to clear here: the state starts at null, so the only thing this
            // branch could do is undo a sign-in that happened while the silent refresh
            // above was in flight.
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
        return { totpRequired: true, codeSpent: err.body.codeSpent === true };
      }
      throw err;
    }
  };
  const register = async (email: string, username: string, password: string) => {
    setUser(await api.post<User>('/auth/register', { email, username, password }));
  };
  const logout = async () => {
    // The local half happens whatever the server answers: waiting on the server with the
    // API down leaves the reader on a dashboard bearing their figures, with a console
    // error for a trace. The cookies are the server's to revoke, the screen is ours.
    try {
      await api.post('/auth/logout');
      setLogoutPending(false);
    } catch (err) {
      // An answer below 500 says the server looked and no session stands; anything else
      // leaves one alive, which the next load must end.
      if (!(err instanceof ApiError && err.status < 500)) setLogoutPending(true);
    }
    setLeftOnPurpose(true);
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
        leftOnPurpose,
        login,
        register,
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
