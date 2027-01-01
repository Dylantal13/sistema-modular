'use client';

import { useState, useEffect, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import { clsx } from 'clsx';
import {
  LayoutDashboard,
  Building2,
  Package,
  ScrollText,
  KeyRound,
  Landmark,
  DollarSign,
  Activity,
  LogOut,
  ChevronRight,
  Menu,
  X,
  Sun,
  Moon,
} from 'lucide-react';
import { PlatformAuthProvider, usePlatformAuth } from '@/context/PlatformAuthContext';
import { useTheme } from '@/context/ThemeContext';
import FullscreenToggleButton from '@/components/ui/FullscreenToggleButton';

const NAV_ITEMS = [
  { href: '/platform/dashboard', label: 'Panel General', icon: LayoutDashboard },
  { href: '/platform/tenants', label: 'Clientes', icon: Building2 },
  { href: '/platform/plans', label: 'Planes', icon: Package },
  { href: '/platform/pricing', label: 'Precios', icon: DollarSign },
  { href: '/platform/billing', label: 'Cobros y Alias', icon: Landmark },
  { href: '/platform/support', label: 'Soporte / Claves', icon: KeyRound },
  { href: '/platform/performance', label: 'Rendimiento', icon: Activity },
  { href: '/platform/logs', label: 'Historial y Actividad', icon: ScrollText },
];

export default function PlatformRootLayout({ children }: { children: ReactNode }) {
  return (
    <PlatformAuthProvider>
      <PlatformLayoutInner>{children}</PlatformLayoutInner>
    </PlatformAuthProvider>
  );
}

function PlatformLayoutInner({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading, logout } = usePlatformAuth();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated && pathname !== '/platform/login') {
      router.push('/platform/login');
    }
  }, [isAuthenticated, isLoading, router, pathname]);

  if (pathname === '/platform/login') {
    return <>{children}</>;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-ivory-muted">Cargando panel de administración...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) return null;

  return (
    <div className="flex h-screen bg-navy overflow-hidden">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}

      {/* Sidebar */}
      <aside
        className={clsx(
          'flex flex-col w-64 bg-navy border-r border-gold/10',
          'md:relative md:flex md:flex-shrink-0',
          sidebarOpen ? 'fixed inset-y-0 left-0 z-50 shadow-2xl' : 'hidden md:flex',
        )}
      >
        <div className="h-16 flex items-center justify-between px-5 border-b border-gold/10 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/brand-logo.png" alt="Prisma POS" className="w-8 h-8 object-contain flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-ivory truncate leading-tight">
                Plataforma
              </p>
              <span className="inline-block px-1.5 py-0.5 bg-gold/15 text-gold text-[10px] font-semibold rounded leading-tight tracking-wide uppercase">
                Super Admin
              </span>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="md:hidden p-1 text-ivory/40 hover:text-ivory"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const isActive = pathname === href || pathname.startsWith(href + '/');
            return (
              <Link
                key={href}
                href={href}
                className={clsx(
                  'group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 border',
                  isActive
                    ? 'bg-gold/12 text-gold border-gold/25 shadow-sm shadow-gold/5'
                    : 'text-ivory/60 hover:text-ivory hover:bg-white/5 border-transparent',
                )}
              >
                <Icon
                  className={clsx(
                    'w-4 h-4 flex-shrink-0 transition-colors',
                    isActive ? 'text-gold' : 'text-ivory/35 group-hover:text-ivory/80',
                  )}
                />
                <span className="flex-1 truncate">{label}</span>
                {isActive && <ChevronRight className="w-3.5 h-3.5 text-gold/50 flex-shrink-0" />}
              </Link>
            );
          })}
        </nav>

        <div className="flex-shrink-0 px-3 pb-4 pt-2 border-t border-gold/10">
          <div className="flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-white/5 transition-colors">
            <div className="w-8 h-8 bg-gradient-to-br from-gold to-gold-dark rounded-full flex items-center justify-center text-navy text-xs font-bold flex-shrink-0">
              {user?.name?.charAt(0).toUpperCase() ?? '?'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ivory truncate leading-tight">{user?.name}</p>
              <p className="text-xs text-ivory/40 truncate">{user?.email}</p>
            </div>
            <button
              onClick={logout}
              title="Cerrar sesión"
              className="p-1.5 text-ivory/35 hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors flex-shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-16 flex items-center justify-between px-4 md:px-6 border-b border-gold/10 bg-navy flex-shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen((o) => !o)}
              className="md:hidden p-2 text-ivory/60 hover:text-ivory rounded-lg hover:bg-white/5"
              aria-label="Abrir menú"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-xs font-medium text-ivory/50 hidden sm:inline">
              Centro de Control · Prisma POS SaaS
            </span>
          </div>
          <div className="flex items-center gap-2">
            <FullscreenToggleButton />
            <button
              type="button"
              onClick={(e) => toggleTheme(e)}
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="p-1.5 sm:p-2 text-ivory/55 hover:text-gold hover:bg-white/5 rounded-xl transition-all active:scale-90 flex-shrink-0"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Sistema Online
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 md:p-6 bg-navy">
          <div className="max-w-7xl mx-auto">
            <AnimatePresence mode="wait">
              <motion.div
                key={pathname}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.25, 0.46, 0.45, 0.94] }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
}
