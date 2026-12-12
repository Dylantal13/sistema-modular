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

  // Aplica atributo en <html> para que CSS global pueda escalar tipografía y áreas táctiles
  useEffect(() => {
    const el = document.documentElement;
    el.setAttribute('data-ui-mode', uiMode);
    if (uiMode === 'SIMPLIFIED') {
      el.style.fontSize = '19px';
    } else if (uiMode === 'TABLET') {
      el.style.fontSize = '16.5px';
    } else {
      el.style.fontSize = '';
    }
    return () => {
      el.style.fontSize = '';
    };
  }, [uiMode]);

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
