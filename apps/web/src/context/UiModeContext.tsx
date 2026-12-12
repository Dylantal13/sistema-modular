'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useAuth } from './AuthContext';
import api from '@/lib/api';

export type UiMode = 'STANDARD' | 'TABLET' | 'SIMPLIFIED';

interface UiModeContextValue {
  uiMode: UiMode;
  setUiMode: (mode: UiMode) => Promise<void>;
  isTabletMode: boolean;
  isSimplifiedMode: boolean;
}

const UiModeContext = createContext<UiModeContextValue>({
  uiMode: 'STANDARD',
  setUiMode: async () => {},
  isTabletMode: false,
  isSimplifiedMode: false,
});

export function UiModeProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const [uiMode, setUiModeState] = useState<UiMode>('STANDARD');

  useEffect(() => {
    if (user?.uiMode && ['STANDARD', 'TABLET', 'SIMPLIFIED'].includes(user.uiMode)) {
      setUiModeState(user.uiMode);
      try { localStorage.setItem('ui_mode', user.uiMode); } catch {}
    } else {
      try {
        const cached = localStorage.getItem('ui_mode') as UiMode | null;
        if (cached && ['STANDARD', 'TABLET', 'SIMPLIFIED'].includes(cached)) {
          setUiModeState(cached);
        }
      } catch {}
    }
  }, [user?.uiMode]);

  // Aplica atributo en <html> solo cuando el usuario está autenticado; limpia al cerrar sesión
  useEffect(() => {
    const el = document.documentElement;
    const effectiveMode: UiMode = isAuthenticated ? uiMode : 'STANDARD';
    el.setAttribute('data-ui-mode', effectiveMode);
    if (effectiveMode === 'SIMPLIFIED') {
      el.style.fontSize = '19px';
    } else if (effectiveMode === 'TABLET') {
      el.style.fontSize = '16.5px';
    } else {
      el.style.fontSize = '';
    }
    return () => {
      el.style.fontSize = '';
      el.removeAttribute('data-ui-mode');
    };
  }, [uiMode, isAuthenticated]);

  const setUiMode = useCallback(async (mode: UiMode) => {
    setUiModeState(mode);
    try { localStorage.setItem('ui_mode', mode); } catch {}
    if (isAuthenticated) {
      await api.patch('/auth/profile', { uiMode: mode }).catch(() => {});
    }
  }, [isAuthenticated]);

  return (
    <UiModeContext.Provider
      value={{
        uiMode,
        setUiMode,
        isTabletMode: uiMode === 'TABLET',
        isSimplifiedMode: uiMode === 'SIMPLIFIED',
      }}
    >
      {children}
    </UiModeContext.Provider>
  );
}

export function useUiMode() {
  return useContext(UiModeContext);
}
