'use client';

import { useState, useEffect, ReactNode, ComponentType } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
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
import { applyThemeAccentColor, getSavedThemeAccent, TENANT_THEME_ROOT_ID } from '@/lib/theme-accent';

// ── Registro Keep-Alive de módulos operativos ───────────────────────────────
// Cada módulo se carga bajo demanda la primera vez que se visita (next/dynamic)
// y permanece montado en memoria para que cambiar entre pestañas tenga latencia 0 ms,
// sin recargar la página ni perder filtros, scroll ni pantalla completa.
const KEEP_ALIVE_MODULES: Record<string, ComponentType> = {
  '/pos':          dynamic(() => import('@/app/(dashboard)/pos/page'), { ssr: false }),
  '/pedidos':      dynamic(() => import('@/app/(dashboard)/pedidos/page'), { ssr: false }),
  '/mesas':        dynamic(() => import('@/app/(dashboard)/mesas/page'), { ssr: false }),
  '/carta':        dynamic(() => import('@/app/(dashboard)/carta/page'), { ssr: false }),
  '/caja':         dynamic(() => import('@/app/(dashboard)/caja/page'), { ssr: false }),
  '/ventas':       dynamic(() => import('@/app/(dashboard)/ventas/page'), { ssr: false }),
  '/inventory':    dynamic(() => import('@/app/(dashboard)/inventory/page'), { ssr: false }),
  '/clientes':     dynamic(() => import('@/app/(dashboard)/clientes/page'), { ssr: false }),
  '/promociones':  dynamic(() => import('@/app/(dashboard)/promociones/page'), { ssr: false }),
  '/categories':   dynamic(() => import('@/app/(dashboard)/categories/page'), { ssr: false }),
  '/billing':      dynamic(() => import('@/app/(dashboard)/billing/page'), { ssr: false }),
  '/stats':        dynamic(() => import('@/app/(dashboard)/stats/page'), { ssr: false }),
  '/employees':    dynamic(() => import('@/app/(dashboard)/employees/page'), { ssr: false }),
  '/live':         dynamic(() => import('@/app/(dashboard)/live/page'), { ssr: false }),
  '/settings':     dynamic(() => import('@/app/(dashboard)/settings/page'), { ssr: false }),
};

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
  const [mountedRoutes, setMountedRoutes] = useState<string[]>(() =>
    pathname && pathname in KEEP_ALIVE_MODULES ? [pathname] : [],
  );

  // Sincronización en tiempo real: si el admin cambia módulos o permisos de empleados, actualizar al instante
  useRealtime(['tenant:updated'], () => {
    refreshSession();
  });

  // Aplicar paleta de color personalizada exclusivamente sobre #tenant-dashboard-root
  useEffect(() => {
    const saved = getSavedThemeAccent();
    if (tenant?.themeAccentColor) {
      applyThemeAccentColor(tenant.themeAccentColor);
    } else if (tenant && !tenant.themeAccentColor) {
      applyThemeAccentColor(null);
    } else if (saved) {
      applyThemeAccentColor(saved);
    }
  }, [tenant?.themeAccentColor, tenant, isSimplifiedMode]);

  // Cierra el sidebar en mobile al cambiar de ruta y registra el módulo en el pool Keep-Alive
  useEffect(() => {
    setSidebarOpen(false);
    if (!pathname || !(pathname in KEEP_ALIVE_MODULES)) return;
    setMountedRoutes((prev) => {
      const next = new Set(prev);
      next.add(pathname);
      // Pre-montar el par POS <-> Pedidos juntos para alternancia instantánea desde el primer clic
      if (pathname === '/pos') next.add('/pedidos');
      if (pathname === '/pedidos') next.add('/pos');
      return next.size === prev.length ? prev : Array.from(next);
    });
  }, [pathname]);

  // Al cambiar de comercio o cerrar sesión, reiniciar el pool de módulos montados
  useEffect(() => {
    setMountedRoutes(pathname && pathname in KEEP_ALIVE_MODULES ? [pathname] : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant?.id]);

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
  const isKeepAliveActive = Boolean(pathname && pathname in KEEP_ALIVE_MODULES && !isRouteRestricted);
  const disabledModules = tenant?.disabledModules ?? [];
  const canMountRoute = (route: string): boolean => {
    if (user?.role === 'EMPLOYEE' && ADMIN_ONLY_ROUTES.has(route)) return false;
    const gKey = ROUTE_MODULE_GUARD[route];
    if (gKey && disabledModules.includes(gKey)) return false;
    if (route === '/mesas' && tenant?.operatesWithTables === false) return false;
    if (route === '/pos' && !subscription?.hasPOS) return false;
    if (route === '/pedidos' && (!subscription?.hasOnlineOrders || disabledModules.includes('hasMenu'))) return false;
    if (user?.role === 'EMPLOYEE' && gKey && !employeeAllowedSet.has(gKey)) return false;
    return true;
  };

  const activeMountedRoutes = mountedRoutes.filter((r) => r in KEEP_ALIVE_MODULES && canMountRoute(r));

  const persistentWorkspace = activeMountedRoutes.length > 0 ? (
    <div key={tenant?.id ?? 'default'} className={clsx(isKeepAliveActive ? (isPos ? 'h-full' : 'min-h-full pb-8 md:pb-10') : 'hidden')}>
      {activeMountedRoutes.map((route) => {
        const PageComponent = KEEP_ALIVE_MODULES[route];
        const isActive = pathname === route && !isRouteRestricted;
        return (
          <div key={route} className={isActive ? (route === '/pos' ? 'h-full' : 'min-h-full') : 'hidden'}>
            <PageComponent />
          </div>
        );
      })}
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
      <div id={TENANT_THEME_ROOT_ID} className="min-h-screen flex flex-col bg-navy">
        <BillingGraceBanner />
        <div className="flex-1 min-h-0">
          <SimplifiedShell>
            {persistentWorkspace}
            {!isKeepAliveActive && renderedContent}
          </SimplifiedShell>
        </div>
        {showInitialWizard && <BusinessSetupWizard onClose={() => setWizardDismissed(true)} />}
        <VirtualKeyboard />
      </div>
    );
  }

  return (
    <div id={TENANT_THEME_ROOT_ID} className="flex h-screen bg-navy overflow-hidden">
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
          {!isKeepAliveActive && (
            <div className="min-h-full pb-8 md:pb-10">
              {renderedContent}
            </div>
          )}
        </main>
      </div>
      <ProductTour />
      {showInitialWizard && <BusinessSetupWizard onClose={() => setWizardDismissed(true)} />}
      <VirtualKeyboard />
    </div>
  );
}
