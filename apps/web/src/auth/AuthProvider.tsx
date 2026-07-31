import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '../lib/api';
import { adoptServerPreferences, clearPreferences, type Preferences } from '../lib/preferences';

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Every path that sets a user — the initial /auth/me, a sign-in, a registration, the
  // demo account — lands here, and so does signing out. One effect rather than a call
  // beside each setUser, which would be four places to forget.
  useEffect(() => {
    if (user) adoptServerPreferences(user.preferences);
    else clearPreferences();
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const me = await api.get<User>('/auth/me');
        if (!cancelled) setUser(me);
      } catch (err) {
        // The access cookie may have expired (it is a session cookie) while a
        // persistent refresh cookie is still valid: attempt one silent refresh
        // before giving up, so "remember me" keeps the session across restarts.
        if (err instanceof ApiError && err.status === 401) {
          try {
            await api.post('/auth/refresh');
            const me = await api.get<User>('/auth/me');
            if (!cancelled) setUser(me);
            return;
          } catch {
            /* refresh failed: genuinely logged out */
          }
        } else {
          console.error(err);
        }
        // Nothing to clear here. The state starts at null, so the only thing this
        // branch could ever do is undo a sign-in that happened while the silent
        // refresh above was in flight: the sign-in page renders immediately, so a
        // click on "Découvrir la démo" or on Se connecter lands well before a slow
        // refresh answers, and clearing the user then sends the reader straight back
        // to the sign-in page with no error to explain it.
      } finally {
        if (!cancelled) setLoading(false);
      }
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
    await api.post('/auth/logout');
    setUser(null);
  };
  const refresh = async () => {
    setUser(await api.get<User>('/auth/me'));
  };

  return (
    <Ctx.Provider value={{ user, loading, login, register, demoLogin, logout, refresh }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
