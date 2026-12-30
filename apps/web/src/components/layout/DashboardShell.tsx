'use client';

import { useState, useEffect, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { clsx } from 'clsx';
import { Lock } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useUiMode } from '@/context/UiModeContext';
import { useRealtime } from '@/context/RealtimeContext';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import BillingGraceBanner from '@/components/billing/BillingGraceBanner';
import OfflineBanner from '@/components/pwa/OfflineBanner';
import ActingBranchBanner from './ActingBranchBanner';
import OperationalHealthBanner from './OperationalHealthBanner';
import { applyThemeAccentColor, getSavedThemeAccent, TENANT_THEME_ROOT_ID } from '@/lib/theme-accent';
import { applyPerfModeClass, isLowPerfActive } from '@/lib/perf-mode';
import { KEEP_ALIVE_MODULES, preloadModulesIdle, warmupActiveModuleData } from '@/lib/keep-alive-registry';
import { invalidateApiCache } from '@/lib/api';
import { syncManager } from '@/lib/sync-manager';

// Code splitting real: modales/overlays pesados cargados bajo demanda (no inflan el bundle inicial)
const ProductTour = dynamic(() => import('@/components/onboarding/ProductTour'), { ssr: false });
const SimplifiedShell = dynamic(() => import('@/components/simplified/SimplifiedShell'), { ssr: false });
const AccountSuspendedScreen = dynamic(() => import('@/components/billing/AccountSuspendedScreen'), { ssr: false });
const BusinessSetupWizard = dynamic(() => import('@/components/onboarding/BusinessSetupWizard'), { ssr: false });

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
  '/franquicias':      'mod:franquicias',
  '/rutas':            'hasRoutes',
  '/cuenta-corriente': 'hasCreditAccount',
  '/compras':          'mod:compras',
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
  '/pedidos-auto',
  '/stats',
  '/live',
]);

interface DashboardShellProps {
  children: ReactNode;
}

export default function DashboardShell({ children }: DashboardShellProps) {
  const { isAuthenticated, isLoading, tenant, user, subscription, isDemo, demoExpiresAt, logout, refreshSession } = useAuth();
  const { isSimplifiedMode } = useUiMode();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [wizardDismissed, setWizardDismissed] = useState(false);
  const [lowPerf, setLowPerf] = useState(false);
  const [demoSecondsLeft, setDemoSecondsLeft] = useState<number | null>(null);
  const [mountedRoutes, setMountedRoutes] = useState<string[]>(() =>
    pathname && pathname in KEEP_ALIVE_MODULES ? [pathname] : [],
  );

  // EXCLUSIVO PARA DEMOS (isDemo === true): cuenta regresiva de 2 min + expulsión automática al vencer
  useEffect(() => {
    if (!isDemo || !demoExpiresAt) {
      setDemoSecondsLeft(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((demoExpiresAt - Date.now()) / 1000));
      setDemoSecondsLeft(left);
      if (left <= 0) {
        invalidateApiCache();
        logout();
        window.location.replace('/login?demoExpired=1');
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isDemo, demoExpiresAt, logout]);

  // EXCLUSIVO PARA DEMOS: al cambiar de módulo, limpiar caché y desmontar el módulo anterior
  // para que cualquier cambio hecho desaparezca al cambiar de pantalla.
  useEffect(() => {
    if (!isDemo) return;
    invalidateApiCache();
    setMountedRoutes([]);
  }, [isDemo, pathname]);

  // Sincronización automática del catálogo offline SOLO para usuarios reales (no demos)
  useEffect(() => {
    if (!isAuthenticated || isDemo || !tenant?.id) return;
    const stop = syncManager.startAutoSync();
    return stop;
  }, [isAuthenticated, isDemo, tenant?.id]);

  // Aplicar Modo Rendimiento / PC Antigua (auto-detecta Win7 / Chrome <= 109 / <= 4GB RAM)
  useEffect(() => {
    setLowPerf(applyPerfModeClass());
    const onPerfChange = () => setLowPerf(isLowPerfActive());
    window.addEventListener('sm:perf-mode-changed', onPerfChange);
    return () => window.removeEventListener('sm:perf-mode-changed', onPerfChange);
  }, []);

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

  // Cierra el sidebar en mobile al cambiar de ruta y registra el módulo en el pool Keep-Alive (LRU acotado)
  useEffect(() => {
    setSidebarOpen(false);
    if (!pathname || !(pathname in KEEP_ALIVE_MODULES)) return;
    setMountedRoutes((prev) => {
      const maxPool = lowPerf ? 2 : 5;
      const withoutCurrent = prev.filter((r) => r !== pathname);

      // En modo normal pre-montar el par POS <-> Pedidos para alternancia instantánea
      const extras: string[] = [];
      if (!lowPerf) {
        if (pathname === '/pos' && !withoutCurrent.includes('/pedidos')) extras.push('/pedidos');
        if (pathname === '/pedidos' && !withoutCurrent.includes('/pos')) extras.push('/pos');
      }

      const combined = [...withoutCurrent, ...extras, pathname];
      if (combined.length <= maxPool) {
        return combined.length === prev.length && combined.every((r, i) => r === prev[i])
          ? prev
          : combined;
      }

      // Evicción LRU: priorizar conservar /pos si estaba montado y descartar los menos recientes
      const trimmed = combined.slice(-maxPool);
      if (!lowPerf && combined.includes('/pos') && !trimmed.includes('/pos')) {
        trimmed[0] = '/pos';
      }
      return trimmed;
    });
  }, [pathname, lowPerf]);

  // Al cambiar de comercio o cerrar sesión, reiniciar el pool de módulos montados
  useEffect(() => {
    setMountedRoutes(pathname && pathname in KEEP_ALIVE_MODULES ? [pathname] : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant?.id]);

  // Pre-carga inteligente en segundo plano al iniciar sesión:
  // 1) Pre-descarga chunks JS de módulos activos en idle
  // 2) Pre-calienta los GET principales en la caché RAM de api.ts
  // 3) Pre-monta silenciosamente hasta los 2 módulos operativos principales (POS / Carta / Pedidos)
  useEffect(() => {
    if (!isAuthenticated || !tenant?.id || isLoading || lowPerf) return;
    const disabled = tenant.disabledModules ?? [];
    const empAllowed = new Set(tenant.employeeAllowedModules ?? DEFAULT_EMPLOYEE_MODULES);
    const isRouteAllowed = (route: string): boolean => {
      if (user?.role === 'EMPLOYEE' && ADMIN_ONLY_ROUTES.has(route)) return false;
      const gKey = ROUTE_MODULE_GUARD[route];
      if (gKey && disabled.includes(gKey)) return false;
      if (route === '/mesas' && tenant.operatesWithTables === false) return false;
      if (route === '/pos' && !subscription?.hasPOS) return false;
      if (route === '/carta' && !subscription?.hasMenu) return false;
      if (route === '/pedidos') {
        const isGastroProfile = tenant.businessProfile === 'GASTRONOMY' || tenant.businessProfile === 'HYBRID';
        if (isGastroProfile) {
          if (!subscription?.hasOnlineOrders || disabled.includes('hasMenu')) return false;
        } else {
          if (!subscription?.hasOnlineOrders && !subscription?.hasEcommerce && !subscription?.hasRoutes) return false;
        }
      }
      if (route === '/caja' && !subscription?.hasCashRegister) return false;
      if (route === '/billing' && !subscription?.hasBilling) return false;
      if (route === '/clientes' && !subscription?.hasCRM) return false;
      if (route === '/stats' && !subscription?.hasStats && !subscription?.hasFinancialReports) return false;
      if (route === '/live' && !subscription?.hasLiveDashboard) return false;
      if (route === '/employees' && !subscription?.hasHR) return false;
      const routesActive = Boolean(subscription?.hasRoutes && !disabled.includes('hasRoutes'));
      if (user?.role === 'EMPLOYEE' && gKey && !empAllowed.has(gKey) && !(gKey === 'mod:pedidos' && routesActive)) return false;
      return true;
    };

    const activeRoutes = Object.keys(KEEP_ALIVE_MODULES).filter(isRouteAllowed);
    const cancelPreload = preloadModulesIdle(activeRoutes);
    const cancelWarmup = warmupActiveModuleData(activeRoutes);

    const priorityToPremount = ['/pos', '/carta', '/pedidos'].filter(isRouteAllowed).slice(0, 2);
    const premountTimer = setTimeout(() => {
      if (priorityToPremount.length === 0) return;
      setMountedRoutes((prev) => {
        const next = new Set(prev);
        priorityToPremount.forEach((r) => next.add(r));
        return next.size === prev.length ? prev : Array.from(next);
      });
    }, 900);

    return () => {
      cancelPreload();
      cancelWarmup();
      clearTimeout(premountTimer);
    };
  }, [isAuthenticated, isLoading, lowPerf, tenant?.id, tenant?.disabledModules, tenant?.operatesWithTables, tenant?.employeeAllowedModules, user?.role, subscription]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      // Navegación dura con ?logged_out=1 para:
      // 1) Evitar que la PWA quede colgada en "Redirigiendo al inicio de sesión..." tras un deploy con chunks viejos
      // 2) Asegurar que middleware.ts borre cualquier cookie HttpOnly sm_session vencida sin rebotar a /dashboard
      window.location.replace('/login?logged_out=1');
    }
  }, [isAuthenticated, isLoading]);

  const employeeAllowedSet = new Set(tenant?.employeeAllowedModules ?? DEFAULT_EMPLOYEE_MODULES);
  const routesActiveForEmp = Boolean(subscription?.hasRoutes && !(tenant?.disabledModules ?? []).includes('hasRoutes'));
  const guardKey = ROUTE_MODULE_GUARD[pathname];
  const isEmployeeBlockedRoute = Boolean(
    isAuthenticated &&
    user?.role === 'EMPLOYEE' &&
    (ADMIN_ONLY_ROUTES.has(pathname) || (guardKey && !employeeAllowedSet.has(guardKey) && !(guardKey === 'mod:pedidos' && routesActiveForEmp))),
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

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-ivory/50">Redirigiendo al inicio de sesión...</p>
        </div>
      </div>
    );
  }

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
  const isKeepAliveActive = Boolean(!isDemo && pathname && pathname in KEEP_ALIVE_MODULES && !isRouteRestricted);
  const disabledModules = tenant?.disabledModules ?? [];
  const canMountRoute = (route: string): boolean => {
    if (user?.role === 'EMPLOYEE' && ADMIN_ONLY_ROUTES.has(route)) return false;
    const gKey = ROUTE_MODULE_GUARD[route];
    if (gKey && disabledModules.includes(gKey)) return false;
    if (route === '/mesas' && tenant?.operatesWithTables === false) return false;
    if (route === '/pos' && !subscription?.hasPOS) return false;
    if (route === '/pedidos') {
      const isGastroProfile = tenant?.businessProfile === 'GASTRONOMY' || tenant?.businessProfile === 'HYBRID';
      if (isGastroProfile) {
        if (!subscription?.hasOnlineOrders || disabledModules.includes('hasMenu')) return false;
      } else {
        if (!subscription?.hasOnlineOrders && !subscription?.hasEcommerce && !subscription?.hasRoutes) return false;
      }
    }
    if (user?.role === 'EMPLOYEE' && gKey && !employeeAllowedSet.has(gKey) && !(gKey === 'mod:pedidos' && routesActiveForEmp)) return false;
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

  const demoBanner = isDemo && demoSecondsLeft !== null ? (
    <div className="px-4 py-1.5 bg-amber-500/15 border-b border-amber-500/35 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
      <span className="font-semibold">
        Modo Demo · Los cambios son temporales y se borran al cambiar de módulo
      </span>
      <span className="font-mono font-extrabold text-amber-300 tabular-nums">
        Tiempo restante: {String(Math.floor(demoSecondsLeft / 60)).padStart(2, '0')}:{String(demoSecondsLeft % 60).padStart(2, '0')}
      </span>
    </div>
  ) : null;

  if (isSimplifiedMode) {
    return (
      <div id={TENANT_THEME_ROOT_ID} className="min-h-screen flex flex-col bg-navy">
        {demoBanner}
        <ActingBranchBanner />
        <BillingGraceBanner />
        <OfflineBanner />
        <OperationalHealthBanner />
        <div className="flex-1 min-h-0">
          <SimplifiedShell>
            {persistentWorkspace}
            {!isKeepAliveActive && renderedContent}
          </SimplifiedShell>
        </div>
        {showInitialWizard && <BusinessSetupWizard onClose={() => setWizardDismissed(true)} />}
      </div>
    );
  }

  return (
    <div id={TENANT_THEME_ROOT_ID} className="flex h-screen bg-navy overflow-hidden">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Topbar onMenuToggle={() => setSidebarOpen((o) => !o)} />
        {demoBanner}
        <ActingBranchBanner />
        <BillingGraceBanner />
        <OfflineBanner />
        <OperationalHealthBanner />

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
    </div>
  );
}
