'use client';

import { useState, useEffect, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { clsx } from 'clsx';
import { Lock } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useUiMode } from '@/context/UiModeContext';
import { useRealtime } from '@/context/RealtimeContext';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import ProductTour from '@/components/onboarding/ProductTour';
import SimplifiedShell from '@/components/simplified/SimplifiedShell';
import BillingGraceBanner from '@/components/billing/BillingGraceBanner';
import AccountSuspendedScreen from '@/components/billing/AccountSuspendedScreen';
import BusinessSetupWizard from '@/components/onboarding/BusinessSetupWizard';
import VirtualKeyboard from '@/components/ui/VirtualKeyboard';
import { applyThemeAccentColor, clearThemeAccentFromDom, getSavedThemeAccent } from '@/lib/theme-accent';

const PersistentPosPage = dynamic(() => import('@/app/(dashboard)/pos/page'), { ssr: false });
const PersistentPedidosPage = dynamic(() => import('@/app/(dashboard)/pedidos/page'), { ssr: false });

const DEFAULT_EMPLOYEE_MODULES = ['hasPOS', 'mod:inventory', 'hasMenu'];

const ROUTE_MODULE_GUARD: Record<string, string> = {
  '/pos':              'hasPOS',
  '/mesas':            'hasTables',
  '/pedidos':          'mod:pedidos',
  '/carta':            'hasMenu',
  '/promociones':      'mod:promociones',
  '/ventas':           'mod:ventas',
  '/caja':             'hasCashRegister',
  '/turnos':           'hasAppointments',
  '/abonos':           'mod:abonos',
  '/expiry':           'hasExpiry',
  '/cotizaciones':     'hasQuotes',
  '/inventory':        'mod:inventory',
  '/billing':          'hasBilling',
  '/clientes':         'hasCRM',
  '/devoluciones':     'hasReturns',
};

const ADMIN_ONLY_ROUTES = new Set([
  '/dashboard',
  '/settings',
  '/employees',
  '/audit',
  '/franquicias',
  '/notificaciones',
  '/gastos',
  '/financiero',
  '/proveedores',
  '/compras',
  '/pedidos-auto',
  '/cuenta-corriente',
  '/stats',
  '/live',
]);

interface DashboardShellProps {
  children: ReactNode;
}

export default function DashboardShell({ children }: DashboardShellProps) {
  const { isAuthenticated, isLoading, tenant, user, subscription, refreshSession } = useAuth();
  const { isSimplifiedMode } = useUiMode();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [wizardDismissed, setWizardDismissed] = useState(false);
  const [workspaceMounted, setWorkspaceMounted] = useState(
    () => pathname === '/pos' || pathname === '/pedidos',
  );

  // Sincronización en tiempo real: si el admin cambia módulos o permisos de empleados, actualizar al instante
  useRealtime(['tenant:updated'], () => {
    refreshSession();
  });

  // Marcar que estamos dentro del panel del comercio y limpiar tema/colores al salir
  // (para que la landing page, login, carta pública y platform nunca hereden los colores del comercio)
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-dashboard-shell', 'true');
    const savedTheme = localStorage.getItem('theme');
    root.classList.toggle('light', savedTheme === 'light');
    return () => {
      root.removeAttribute('data-dashboard-shell');
      root.classList.remove('light');
      clearThemeAccentFromDom();
    };
  }, []);

  // Aplicar paleta de color personalizada del comercio únicamente dentro del dashboard
  useEffect(() => {
    const saved = getSavedThemeAccent();
    if (tenant?.themeAccentColor) {
      applyThemeAccentColor(tenant.themeAccentColor);
    } else if (tenant && !tenant.themeAccentColor) {
      applyThemeAccentColor(null);
    } else if (saved) {
      applyThemeAccentColor(saved);
    }
  }, [tenant?.themeAccentColor, tenant]);

  // Cierra el sidebar en mobile al cambiar de ruta y activa el workspace persistente POS <-> Pedidos
  useEffect(() => {
    setSidebarOpen(false);
    if (pathname === '/pos' || pathname === '/pedidos') {
      setWorkspaceMounted(true);
    }
  }, [pathname]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, isLoading, router]);

  const employeeAllowedSet = new Set(tenant?.employeeAllowedModules ?? DEFAULT_EMPLOYEE_MODULES);
  const guardKey = ROUTE_MODULE_GUARD[pathname];
  const isEmployeeBlockedRoute = Boolean(
    isAuthenticated &&
    user?.role === 'EMPLOYEE' &&
    (ADMIN_ONLY_ROUTES.has(pathname) || (guardKey && !employeeAllowedSet.has(guardKey))),
  );

  useEffect(() => {
    if (!isLoading && isEmployeeBlockedRoute && pathname !== '/pos') {
      router.replace('/pos');
    }
  }, [isLoading, isEmployeeBlockedRoute, pathname, router]);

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

  // Bloqueo automático por mora (>= 3 días de gracia vencidos o comprobante rechazado)
  if (subscription?.billingStatus?.isBlocked || subscription?.isBlocked) {
    return <AccountSuspendedScreen />;
  }

  // Restricción consistente por rubro / módulos deshabilitados / permisos de empleados al navegar por URL directa
  const isRouteRestricted = Boolean(
    (guardKey && (tenant?.disabledModules ?? []).includes(guardKey)) ||
    (pathname === '/mesas' && tenant?.operatesWithTables === false) ||
    isEmployeeBlockedRoute,
  );
  const renderedContent = isRouteRestricted ? (
    <div className="max-w-lg mx-auto py-16 text-center space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-gold/10 border border-gold/25 flex items-center justify-center mx-auto">
        <Lock className="w-6 h-6 text-gold" />
      </div>
      <h2 className="text-lg font-bold text-ivory">
        {isEmployeeBlockedRoute ? 'Sección reservada para administradores' : 'Módulo desactivado para tu rubro actual'}
      </h2>
      <p className="text-sm text-ivory/55">
        {isEmployeeBlockedRoute
          ? 'Tu cuenta de empleado no tiene habilitado este módulo. Un administrador puede habilitarlo desde Configuración.'
          : 'Esta sección está oculta según la configuración del negocio. Podés habilitarla nuevamente desde Configuración si la necesitás.'}
      </p>
      <div className="flex justify-center gap-2 pt-2">
        <Link href={user?.role === 'EMPLOYEE' ? '/pos' : '/dashboard'} className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-ivory text-xs font-bold">
          {user?.role === 'EMPLOYEE' ? 'Volver al POS' : 'Volver al Inicio'}
        </Link>
        {user?.role === 'ADMIN' && (
          <Link href="/settings" className="px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold">
            Ir a Configuración
          </Link>
        )}
      </div>
    </div>
  ) : children;

  const isPos = pathname === '/pos';
  const isPedidos = pathname === '/pedidos';
  const isPosOrPedidos = (isPos || isPedidos) && !isRouteRestricted;
  const disabledModules = tenant?.disabledModules ?? [];
  const canMountPos = Boolean(
    subscription?.hasPOS &&
    !disabledModules.includes('hasPOS') &&
    (user?.role !== 'EMPLOYEE' || employeeAllowedSet.has('hasPOS')),
  );
  const canMountPedidos = Boolean(
    subscription?.hasOnlineOrders &&
    !disabledModules.includes('hasMenu') &&
    !disabledModules.includes('mod:pedidos') &&
    (user?.role !== 'EMPLOYEE' || employeeAllowedSet.has('mod:pedidos')),
  );

  const persistentWorkspace = workspaceMounted ? (
    <div className={clsx(isPosOrPedidos ? (isPos ? 'h-full' : 'min-h-full pb-8 md:pb-10') : 'hidden')}>
      {canMountPos && (
        <div className={isPos ? 'h-full' : 'hidden'}>
          <PersistentPosPage />
        </div>
      )}
      {canMountPedidos && (
        <div className={isPedidos ? 'min-h-full' : 'hidden'}>
          <PersistentPedidosPage />
        </div>
      )}
    </div>
  ) : null;

  const showInitialWizard = Boolean(
    user?.role === 'ADMIN' &&
    tenant &&
    tenant.onboardingCompleted === false &&
    !wizardDismissed,
  );

  if (isSimplifiedMode) {
    return (
      <div className="min-h-screen flex flex-col bg-navy">
        <BillingGraceBanner />
        <div className="flex-1 min-h-0">
          <SimplifiedShell>
            {persistentWorkspace}
            {!isPosOrPedidos && renderedContent}
          </SimplifiedShell>
        </div>
        {showInitialWizard && <BusinessSetupWizard onClose={() => setWizardDismissed(true)} />}
        <VirtualKeyboard />
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-navy overflow-hidden">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Topbar onMenuToggle={() => setSidebarOpen((o) => !o)} />
        <BillingGraceBanner />

        <main
          className={clsx(
            'flex-1 overflow-y-auto bg-navy',
            isPos ? 'p-4 md:p-6' : 'p-4 md:p-6 pb-10',
          )}
        >
          {persistentWorkspace}
          {!isPosOrPedidos && (
            <AnimatePresence mode="wait">
              <motion.div
                key={pathname}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="min-h-full pb-8 md:pb-10"
              >
                {renderedContent}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>
      <ProductTour />
      {showInitialWizard && <BusinessSetupWizard onClose={() => setWizardDismissed(true)} />}
      <VirtualKeyboard />
    </div>
  );
}
