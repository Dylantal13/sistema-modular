'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import platformApi from '@/lib/platformApi';

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  isSuperAdmin: boolean;
}

interface PlatformAuthState {
  user: PlatformUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
}

interface PlatformAuthContextType extends PlatformAuthState {
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const PlatformAuthContext = createContext<PlatformAuthContextType | null>(null);

export function PlatformAuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PlatformAuthState>({
    user: null,
    isLoading: true,
    isAuthenticated: false,
  });

  const restoreSession = useCallback(async () => {
    try {
      const { data } = await platformApi.get<{ user: PlatformUser }>('/platform/me');
      setState({ user: data.user, isLoading: false, isAuthenticated: true });
    } catch {
      try { localStorage.removeItem('platform_token'); } catch { /* ignore */ }
      setState({ user: null, isLoading: false, isAuthenticated: false });
    }
  }, []);

  useEffect(() => {
    void restoreSession();
  }, [restoreSession]);

  const login = async (email: string, password: string) => {
    const { data } = await platformApi.post<{
      user: PlatformUser;
    }>('/platform/login', { email, password });

    // Limpiar restos legacy de token en localStorage/cookie legible por JS;
    // la sesión real de Super Admin opera exclusivamente por cookie HttpOnly `sm_platform_session`.
    try { localStorage.removeItem('platform_token'); } catch { /* ignore */ }
    document.cookie = 'platform_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';

    setState({
      user: data.user,
      isLoading: false,
      isAuthenticated: true,
    });
  };

  const logout = () => {
    try { localStorage.removeItem('platform_token'); } catch { /* ignore */ }
    document.cookie = 'platform_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    setState({ user: null, isLoading: false, isAuthenticated: false });
    platformApi.post('/platform/logout').catch(() => {}).finally(() => {
      window.location.href = '/platform/login';
    });
  };

  return (
    <PlatformAuthContext.Provider value={{ ...state, login, logout }}>
      {children}
    </PlatformAuthContext.Provider>
  );
}

export function usePlatformAuth(): PlatformAuthContextType {
  const ctx = useContext(PlatformAuthContext);
  if (!ctx) throw new Error('usePlatformAuth debe usarse dentro de <PlatformAuthProvider>');
  return ctx;
}
