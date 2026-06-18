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
  LogOut,
  ChevronRight,
  Shield,
} from 'lucide-react';
import { PlatformAuthProvider, usePlatformAuth } from '@/context/PlatformAuthContext';

export default function PlatformRootLayout({ children }: { children: ReactNode }) {
  return (
    <PlatformAuthProvider>
      <PlatformLayoutInner>{children}</PlatformLayoutInner>
    </PlatformAuthProvider>
  );
}

function PlatformLayoutInner({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading, logout } = usePlatformAuth();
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

  // Login page: render standalone, sin sidebar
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
      {/* Sidebar */}
      <>
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-40 bg-black/60 md:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden
          />
        )}

        <aside
          className={clsx(
            'flex flex-col w-64 bg-navy border-r border-gold/10',
            'md:relative md:flex md:flex-shrink-0',
            sidebarOpen ? 'fixed inset-y-0 left-0 z-50' : 'hidden md:flex',
          )}
        >
          <div className="h-16 flex items-center gap-3 px-5 border-b border-gold/10 flex-shrink-0">
            <div className="w-8 h-8 bg-gold/15 border border-gold/30 rounded-xl flex items-center justify-center shadow-lg shadow-gold/10">
              <Shield className="w-4 h-4 text-gold" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ivory truncate leading-tight">
                Plataforma
              </p>
              <span className="inline-block px-1.5 py-0.5 bg-gold/15 text-gold text-[10px] font-semibold rounded leading-tight tracking-wide uppercase">
                Super Admin
              </span>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
            {[
              { href: '/platform/dashboard', label: 'Dashboard', icon: LayoutDashboard },
              { href: '/platform/tenants', label: 'Clientes', icon: Building2 },
              { href: '/platform/plans', label: 'Planes', icon: Package },
            ].map(({ href, label, icon: Icon }) => {
              const isActive = pathname === href || pathname.startsWith(href + '/');
              return (
                <Link
                  key={href}
                  href={href}
                  className={clsx(
                    'group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 border',
                    isActive
                      ? 'bg-gold/10 text-gold border-gold/25 shadow-sm shadow-gold/5'
                      : 'text-ivory/50 hover:text-ivory hover:bg-white/5 border-transparent',
                  )}
                >
                  <Icon
                    className={clsx(
                      'w-4 h-4 flex-shrink-0 transition-colors',
                      isActive ? 'text-gold' : 'text-ivory/30 group-hover:text-ivory/70',
                    )}
                  />
                  <span className="flex-1 truncate">{label}</span>
                  {isActive && <ChevronRight className="w-3 h-3 text-gold/40 flex-shrink-0" />}
                </Link>
              );
            })}
          </nav>

          <div className="flex-shrink-0 px-3 pb-4 pt-2 border-t border-gold/10">
            <div className="flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-white/5 transition-colors group">
              <div className="w-8 h-8 bg-gradient-to-br from-gold to-gold-dark rounded-full flex items-center justify-center text-navy text-xs font-bold flex-shrink-0">
                {user?.name?.charAt(0).toUpperCase() ?? '?'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ivory truncate leading-tight">{user?.name}</p>
                <p className="text-xs text-ivory/40 truncate">Super Admin</p>
              </div>
              <button
                onClick={logout}
                title="Cerrar sesión"
                className="p-1.5 text-ivory/30 hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors flex-shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>
      </>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-16 flex items-center justify-between px-4 md:px-6 border-b border-gold/10 bg-navy flex-shrink-0">
          <button
            onClick={() => setSidebarOpen((o) => !o)}
            className="md:hidden p-2 text-ivory/60 hover:text-ivory rounded-lg hover:bg-white/5"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M3 5h14M3 10h14M3 15h14" />
            </svg>
          </button>
          <div className="hidden md:block" />
          <p className="text-xs text-ivory/40">Panel de Administración de Plataforma</p>
        </header>

        <main className="flex-1 overflow-y-auto p-4 md:p-6 bg-navy">
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.25, 0.46, 0.45, 0.94] }}
              className="h-full"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
