'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { flushSync } from 'react-dom';
import { reapplySavedThemeAccent } from '@/lib/theme-accent';
import { isTenantLightModeAllowed, isTenantAccentAllowed } from '@/lib/theme-scope';

type Theme = 'dark' | 'light';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: (e?: React.MouseEvent<HTMLElement>) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  toggleTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [theme, setTheme] = useState<Theme>('light');

  useEffect(() => {
    const raw = localStorage.getItem('theme');
    const saved: Theme = raw === 'dark' || raw === 'light' ? raw : 'light';
    setTheme(saved);
    const allowLight = isTenantLightModeAllowed(pathname);
    document.documentElement.classList.toggle('light', allowLight && saved === 'light');
    if (isTenantAccentAllowed(pathname)) {
      reapplySavedThemeAccent();
    }
  }, [pathname]);

  const toggleTheme = (e?: React.MouseEvent<HTMLElement>) => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const allowLight = isTenantLightModeAllowed(pathname);

    const applyTheme = () => {
      flushSync(() => {
        setTheme(next);
      });
      localStorage.setItem('theme', next);
      document.documentElement.classList.toggle('light', allowLight && next === 'light');
      if (isTenantAccentAllowed(pathname)) {
        reapplySavedThemeAccent();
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
