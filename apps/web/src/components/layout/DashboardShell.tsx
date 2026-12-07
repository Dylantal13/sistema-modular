'use client';

import { useState, useEffect, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { LayoutDashboard, ShoppingCart, Receipt, Package, Menu } from 'lucide-react';
import { clsx } from 'clsx';
import { useAuth } from '@/context/AuthContext';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import ProductTour from '@/components/onboarding/ProductTour';

interface DashboardShellProps {
  children: ReactNode;
}

const MOBILE_TABS = [
  { href: '/dashboard', label: 'Inicio',     icon: LayoutDashboard },
  { href: '/pos',       label: 'POS',        icon: ShoppingCart },
  { href: '/ventas',    label: 'Ventas',     icon: Receipt },
  { href: '/inventory', label: 'Stock',      icon: Package },
];

export default function DashboardShell({ children }: DashboardShellProps) {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Cierra el sidebar en mobile al cambiar de ruta
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-ivory/50">Cargando sesión...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) return null;

  const isPos = pathname === '/pos';

  return (
    <div className="flex h-screen bg-navy overflow-hidden">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Topbar onMenuToggle={() => setSidebarOpen((o) => !o)} />

        <main
          className={clsx(
            'flex-1 overflow-y-auto bg-navy',
            isPos ? 'p-4 md:p-6 pb-20 md:pb-6' : 'p-4 md:p-6 pb-24 md:pb-6',
          )}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="h-full"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* ── Mobile Native-style Bottom Navigation Bar ── */}
        <nav
          aria-label="Navegación móvil"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-navy-light/95 backdrop-blur-xl border-t border-ivory/10 px-2 py-1.5"
        >
          <div className="grid grid-cols-5 gap-1">
            {MOBILE_TABS.map((tab) => {
              const active = pathname === tab.href || (tab.href !== '/dashboard' && pathname.startsWith(tab.href));
              const Icon = tab.icon;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={clsx(
                    'relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-medium transition-colors active:scale-95',
                    active ? 'text-gold' : 'text-ivory/45 active:text-ivory',
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="mobileNavPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-gold/12 border border-gold/20"
                    />
                  )}
                  <Icon className="relative z-10 w-5 h-5" />
                  <span className="relative z-10">{tab.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-medium text-ivory/45 active:text-ivory transition-colors"
            >
              <Menu className="w-5 h-5" />
              <span>Más</span>
            </button>
          </div>
        </nav>
      </div>
      <ProductTour />
    </div>
  );
}
