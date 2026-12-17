'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { reapplySavedThemeAccent, clearThemeAccentFromDom } from '@/lib/theme-accent';

type Theme = 'dark' | 'light';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: (e?: React.MouseEvent<HTMLElement>) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  toggleTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('dark');

  useEffect(() => {
    const saved = (localStorage.getItem('theme') as Theme) ?? 'dark';
    setTheme(saved);
    // Solo aplicar el tema claro y acento personalizado si estamos dentro del panel del comercio (DashboardShell).
    // La landing, login, carta pública y panel platform siempre conservan su paleta original.
    const inDashboard = document.documentElement.hasAttribute('data-dashboard-shell');
    document.documentElement.classList.toggle('light', inDashboard && saved === 'light');
    if (inDashboard) {
      reapplySavedThemeAccent();
    } else {
      clearThemeAccentFromDom();
    }
  }, []);

  const toggleTheme = (e?: React.MouseEvent<HTMLElement>) => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';

    const applyTheme = () => {
      flushSync(() => {
        setTheme(next);
      });
      localStorage.setItem('theme', next);
      const inDashboard = document.documentElement.hasAttribute('data-dashboard-shell');
      document.documentElement.classList.toggle('light', inDashboard && next === 'light');
      if (inDashboard) {
        reapplySavedThemeAccent();
      } else {
        clearThemeAccentFromDom();
      }
    };

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
    };

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!doc.startViewTransition || prefersReduced) {
      applyTheme();
      return;
    }

    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    if (e) {
      if (e.clientX || e.clientY) {
        x = e.clientX;
        y = e.clientY;
      } else if (e.currentTarget) {
        const rect = e.currentTarget.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }
    }

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    // Desactivar transiciones CSS durante el snapshot para evitar cortes de color
    document.documentElement.classList.add('theme-transitioning');

    const transition = doc.startViewTransition(() => {
      applyTheme();
    });

    transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 850,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    }).catch(() => { /* ignore */ });

    transition.finished.finally(() => {
      document.documentElement.classList.remove('theme-transitioning');
    });
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
