import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  getAuthStatus,
  login as apiLogin,
  logout as apiLogout,
  setupWorkspace,
  type AuthUser,
} from '../api/client';

interface AuthContextValue {
  loading: boolean;
  error: string | null;
  initialized: boolean;
  user: AuthUser | null;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  setup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function messageOf(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Owns the authenticated session state for the whole SPA. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const status = await getAuthStatus();
      setInitialized(status.initialized);
      setUser(status.authenticated ? status.user : null);
    } catch (e) {
      setError(messageOf(e, 'Unable to reach the Reelo API'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Any API call that receives 401 drops the SPA back to the sign-in screen.
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener('reelo:unauthorized', onUnauthorized);
    return () => window.removeEventListener('reelo:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const result = await apiLogin(email, password);
    setInitialized(true);
    setUser(result.user);
    setError(null);
  }, []);

  const setup = useCallback(async (name: string, email: string, password: string) => {
    const result = await setupWorkspace(name, email, password);
    setInitialized(true);
    setUser(result.user);
    setError(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // Even if the session already expired, clear local state.
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ loading, error, initialized, user, refresh, login, setup, logout }),
    [loading, error, initialized, user, refresh, login, setup, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
