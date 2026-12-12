'use client';

import { useState, useEffect, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { clsx } from 'clsx';
import { useAuth } from '@/context/AuthContext';
import { useUiMode } from '@/context/UiModeContext';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import ProductTour from '@/components/onboarding/ProductTour';
import SimplifiedShell from '@/components/simplified/SimplifiedShell';

interface DashboardShellProps {
  children: ReactNode;
}

export default function DashboardShell({ children }: DashboardShellProps) {
  const { isAuthenticated, isLoading } = useAuth();
  const { isSimplifiedMode } = useUiMode();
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

  if (isSimplifiedMode) {
    return <SimplifiedShell>{children}</SimplifiedShell>;
  }

  const isPos = pathname === '/pos';

  return (
    <div className="flex h-screen bg-navy overflow-hidden">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Topbar onMenuToggle={() => setSidebarOpen((o) => !o)} />

        <main
          className={clsx(
            'flex-1 overflow-y-auto bg-navy',
            isPos ? 'p-4 md:p-6' : 'p-4 md:p-6 pb-10',
          )}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className={clsx(isPos ? 'h-full' : 'min-h-full pb-8 md:pb-10')}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <ProductTour />
    </div>
  );
}
