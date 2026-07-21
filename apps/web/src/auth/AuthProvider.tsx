import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '../lib/api';

export interface User {
  id: string;
  email: string;
  username: string;
  role: string;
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
  ) => Promise<LoginResult>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<User>('/auth/me')
      .then(setUser)
      .catch((err) => {
        if (!(err instanceof ApiError && err.status === 401)) console.error(err);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (
    identifier: string,
    password: string,
    code?: string,
    recoveryCode?: string,
  ) => {
    try {
      setUser(await api.post<User>('/auth/login', { identifier, password, code, recoveryCode }));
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
  const logout = async () => {
    await api.post('/auth/logout');
    setUser(null);
  };
  const refresh = async () => {
    setUser(await api.get<User>('/auth/me'));
  };

  return (
    <Ctx.Provider value={{ user, loading, login, register, logout, refresh }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
