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
      localStorage.removeItem('platform_token');
      setState({ user: null, isLoading: false, isAuthenticated: false });
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('platform_token');
    if (token) {
      restoreSession();
    } else {
      setState((s) => ({ ...s, isLoading: false }));
    }
  }, [restoreSession]);

  const login = async (email: string, password: string) => {
    const { data } = await platformApi.post<{
      token: string;
      user: PlatformUser;
    }>('/platform/login', { email, password });

    localStorage.setItem('platform_token', data.token);
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `platform_token=${data.token}; path=/; max-age=${8 * 60 * 60}; SameSite=Lax${secure}`;

    setState({
      user: data.user,
      isLoading: false,
      isAuthenticated: true,
    });
  };

  const logout = () => {
    localStorage.removeItem('platform_token');
    document.cookie = 'platform_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    setState({ user: null, isLoading: false, isAuthenticated: false });
    window.location.href = '/platform/login';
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
