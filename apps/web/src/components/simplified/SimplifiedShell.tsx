'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ShoppingCart, Wallet, Lock, Unlock, ArrowLeft, LogOut,
  CheckCircle2, SlidersHorizontal, CalendarCheck, Receipt, Package,
  UtensilsCrossed, Armchair, Percent, Radio, Truck, ShoppingBag,
  Calendar, FileText, UserRound, CreditCard, ClipboardList, RotateCcw,
  DollarSign, BarChart3, TrendingUp, Users, Building2, Bell, ShieldCheck,
  Settings, Search, ChevronRight, Home,
} from 'lucide-react';
import { clsx } from 'clsx';
import { toast } from 'sonner';
import { useAuth, type AuthSubscription } from '@/context/AuthContext';
import { useUiMode } from '@/context/UiModeContext';
import { useRealtime } from '@/context/RealtimeContext';
import { resolveBusinessProfile, resolveDomainLabels } from '@/lib/business-profiles';
import { getOrderMonitorIcon } from '@/components/ui/OrderMonitorIcon';
import BrandLogo from '@/components/ui/BrandLogo';
import api from '@/lib/api';
import { DecimalInput } from '@/components/ui/DecimalInput';

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

type ModuleCategory = 'operacion' | 'catalogo' | 'finanzas' | 'sistema';

interface SimplifiedModule {
  href: string;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  flag: keyof AuthSubscription | null;
  moduleKey?: string;
  adminOnly?: boolean;
  group: ModuleCategory;
  accent?: string;
}

const CATEGORY_TABS: Array<{ key: 'all' | ModuleCategory; label: string }> = [
  { key: 'all',       label: 'Todos' },
  { key: 'operacion', label: 'Operación' },
  { key: 'catalogo',  label: 'Catálogo' },
  { key: 'finanzas',  label: 'Finanzas' },
  { key: 'sistema',   label: 'Administración' },
];

const DEFAULT_EMPLOYEE_MODULES = ['hasPOS', 'mod:inventory', 'hasMenu'];

export default function SimplifiedShell({ children }: { children: React.ReactNode }) {
  const { user, tenant, subscription, logout } = useAuth();
  const { setUiMode } = useUiMode();
  const pathname = usePathname();
  const router = useRouter();

  const disabledSet = useMemo(() => new Set(tenant?.disabledModules ?? []), [tenant?.disabledModules]);
  const employeeAllowedSet = useMemo(
    () => new Set(tenant?.employeeAllowedModules ?? DEFAULT_EMPLOYEE_MODULES),
    [tenant?.employeeAllowedModules],
  );
  const profile = useMemo(() => resolveBusinessProfile(tenant?.businessProfile), [tenant?.businessProfile]);
  const domainLabels = useMemo(
    () => resolveDomainLabels(tenant?.businessPreset, tenant?.businessProfile),
    [tenant?.businessPreset, tenant?.businessProfile],
  );
  const MonitorIcon = getOrderMonitorIcon(tenant?.orderMonitorIcon, tenant?.businessProfile);

  const isMenuOnly = Boolean(subscription?.hasMenu && !subscription?.hasPOS);
  const isGastro = tenant?.businessProfile === 'GASTRONOMY' || tenant?.businessProfile === 'HYBRID';
  const cashEnabled = Boolean(
    subscription?.hasCashRegister &&
    !disabledSet.has('hasCashRegister') &&
    (user?.role !== 'EMPLOYEE' || employeeAllowedSet.has('hasCashRegister')),
  );
  const routesActive = Boolean(subscription?.hasRoutes && !disabledSet.has('hasRoutes'));
  const pedidosVisible = Boolean(
    !disabledSet.has('mod:pedidos') &&
    (isGastro
      ? subscription?.hasMenu && subscription?.hasOnlineOrders && !disabledSet.has('hasMenu')
      : (subscription?.hasOnlineOrders || subscription?.hasEcommerce || subscription?.hasRoutes)) &&
    (user?.role !== 'EMPLOYEE' || employeeAllowedSet.has('mod:pedidos') || routesActive),
  );

  // Estado de caja y pedidos pendientes en vivo
  const [todayTotal, setTodayTotal] = useState<number>(0);
  const [openRegister, setOpenRegister] = useState<{ id: string; terminalName?: string; expectedAmount?: number } | null>(null);
  const [pendingOrdersCount, setPendingOrdersCount] = useState<number>(0);

  // Modales de apertura / cierre de caja
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [confirmOpenCash, setConfirmOpenCash] = useState(false);
  const [cashAmountInput, setCashAmountInput] = useState('0');
  const [cashBusy, setCashBusy] = useState(false);

  // Filtros en la vista de inicio
  const [activeCategory, setActiveCategory] = useState<'all' | ModuleCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [recentHrefs, setRecentHrefs] = useState<string[]>([]);

  const recentStorageKey = `simplified_recent_modules_${user?.id ?? 'default'}`;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(recentStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentHrefs(parsed.filter((x): x is string => typeof x === 'string'));
        }
      }
    } catch {}
  }, [recentStorageKey]);

  const loadSummary = useCallback(async () => {
    if (!cashEnabled) {
      setOpenRegister(null);
      return;
    }
    try {
      const { data } = await api.get<{
        registers: Array<{ id: string; terminalName?: string; totalSales?: number; expectedAmount?: number }>;
        consolidated?: { totalSales?: number };
      }>('/caja/open-list');
      const first = data.registers?.[0] ?? null;
      setOpenRegister(first);
      setTodayTotal(data.consolidated?.totalSales ?? first?.totalSales ?? 0);
      if (first?.expectedAmount != null) {
        setCashAmountInput(String(Math.round(first.expectedAmount)));
      }
    } catch {
      setOpenRegister(null);
    }
  }, [cashEnabled]);

  const loadPendingOrders = useCallback(async () => {
    if (!pedidosVisible) {
      setPendingOrdersCount(0);
      return;
    }
    try {
      const { data } = await api.get<Array<{ status: string }>>('/menu/orders');
      if (Array.isArray(data)) {
        setPendingOrdersCount(data.filter((o) => o.status === 'PENDING').length);
      }
    } catch {
      // silent
    }
  }, [pedidosVisible]);

  useEffect(() => {
    loadSummary();
    loadPendingOrders();
  }, [loadSummary, loadPendingOrders, pathname]);

  useRealtime(['cash:updated', 'sale:created'], () => {
    loadSummary();
  });

  useRealtime(['kds:updated', 'menu:updated', 'sale:created'], () => {
    loadPendingOrders();
  });

  // Catálogo completo de módulos habilitados para el usuario actual
  const allAvailableModules = useMemo<SimplifiedModule[]>(() => {
    const raw: SimplifiedModule[] = [
      // Operación
      { href: '/pos',          label: 'Punto de Venta',   desc: 'Cobrar ventas y emitir tickets',      icon: ShoppingCart,  flag: 'hasPOS',           group: 'operacion', accent: 'text-gold' },
      { href: '/mesas',        label: domainLabels.tablesLabel, desc: 'Mapa de salón y comandas',      icon: Armchair,      flag: 'hasTables',        group: 'operacion', accent: 'text-amber-300' },
      { href: '/pedidos',      label: 'Pedidos',          desc: 'Pedidos entrantes y preparación',     icon: MonitorIcon,   flag: 'hasOnlineOrders',  moduleKey: 'mod:pedidos', group: 'operacion', accent: 'text-orange-300' },
      { href: '/caja',         label: 'Caja',             desc: 'Turnos, ingresos, retiros y arqueo',  icon: Wallet,        flag: 'hasCashRegister',  group: 'operacion', accent: 'text-emerald-400' },
      { href: '/ventas',       label: 'Ventas',           desc: 'Historial de tickets y cobros',       icon: Receipt,       flag: 'hasPOS',           moduleKey: 'mod:ventas', group: 'operacion', accent: 'text-sky-400' },
      { href: '/promociones',  label: 'Descuentos',       desc: 'Descuentos y ofertas activas',        icon: Percent,       flag: null,               moduleKey: 'mod:promociones', group: 'operacion', accent: 'text-pink-300' },
      { href: '/turnos',       label: 'Turnos',           desc: 'Agenda y reservas de servicios',      icon: CalendarCheck, flag: 'hasAppointments',  group: 'operacion', accent: 'text-violet-300' },
      { href: '/live',         label: 'Panel en Vivo',    desc: 'Actividad del local en tiempo real',  icon: Radio,         flag: 'hasLiveDashboard', group: 'operacion', accent: 'text-rose-400' },

      // Catálogo
      { href: '/carta',        label: 'Carta Digital QR', desc: 'Platos, precios, agotados y QR',      icon: UtensilsCrossed, flag: 'hasMenu',        group: 'catalogo',  accent: 'text-gold' },
      { href: '/inventory',    label: domainLabels.inventoryLabel, desc: 'Productos, precios y stock',   icon: Package,       flag: null,               moduleKey: 'mod:inventory', group: 'catalogo', accent: 'text-amber-300' },
      { href: '/proveedores',  label: 'Proveedores',      desc: 'Directorio de proveedores',           icon: Truck,         flag: 'hasSuppliers',     adminOnly: true, group: 'catalogo', accent: 'text-sky-300' },
      { href: '/compras',      label: 'Compras',          desc: 'Órdenes y recepción de mercadería',   icon: ShoppingBag,   flag: 'hasSuppliers',     adminOnly: true, group: 'catalogo', accent: 'text-teal-300' },
      { href: '/pedidos-auto', label: 'Reposición',       desc: 'Alertas y sugerencias de compra',     icon: ShoppingBag,   flag: 'hasAutoPurchases', adminOnly: true, group: 'catalogo', accent: 'text-indigo-300' },
      { href: '/expiry',       label: 'Vencimientos',     desc: 'Control de lotes próximos a vencer',  icon: Calendar,      flag: 'hasExpiry',        group: 'catalogo',  accent: 'text-orange-300' },

      // Finanzas
      { href: '/billing',          label: 'Facturación ARCA', desc: 'Comprobantes electrónicos y remitos', icon: FileText,      flag: 'hasBilling',          group: 'finanzas', accent: 'text-sky-400' },
      { href: '/clientes',         label: domainLabels.clientsLabel, desc: 'Base de clientes e historial', icon: UserRound,     flag: 'hasCRM',              group: 'finanzas', accent: 'text-emerald-300' },
      { href: '/abonos',           label: 'Abonos / Cuotas',  desc: 'Planes mensuales y cobros',           icon: CalendarCheck, flag: 'hasCRM',              moduleKey: 'mod:abonos', group: 'finanzas', accent: 'text-teal-300' },
      { href: '/cuenta-corriente', label: 'Cta. Corriente',   desc: 'Saldos y pagos a cuenta',             icon: CreditCard,    flag: 'hasCreditAccount',    adminOnly: true, group: 'finanzas', accent: 'text-amber-300' },
      { href: '/cotizaciones',     label: 'Presupuestos',     desc: 'Cotizaciones convertibles en venta',  icon: ClipboardList, flag: 'hasQuotes',           group: 'finanzas', accent: 'text-indigo-300' },
      { href: '/devoluciones',     label: 'Devoluciones',     desc: 'Reintegros y devolución de stock',    icon: RotateCcw,     flag: 'hasReturns',          group: 'finanzas', accent: 'text-rose-300' },
      { href: '/gastos',           label: 'Gastos',           desc: 'Egresos y costos operativos',         icon: DollarSign,    flag: 'hasExpenses',         adminOnly: true, group: 'finanzas', accent: 'text-red-300' },
      { href: '/stats',            label: 'Estadísticas',     desc: 'Métricas de ventas y tendencias',     icon: BarChart3,     flag: 'hasStats',            group: 'finanzas', accent: 'text-gold' },
      { href: '/financiero',       label: 'Finanzas',         desc: 'Rentabilidad y flujo de caja',        icon: TrendingUp,    flag: 'hasFinancialReports', adminOnly: true, group: 'finanzas', accent: 'text-emerald-400' },

      // Administración
      { href: '/employees',      label: 'Personal',       desc: 'Usuarios, roles, PIN y nómina',       icon: Users,       flag: null,               moduleKey: 'mod:employees', adminOnly: true, group: 'sistema', accent: 'text-sky-300' },
      { href: '/franquicias',    label: 'Franquicias HQ', desc: 'Panel consolidado multi-sucursal',    icon: Building2,   flag: 'hasFranchise',     adminOnly: true, group: 'sistema', accent: 'text-gold' },
      { href: '/notificaciones', label: 'Alertas',        desc: 'Avisos automáticos del sistema',      icon: Bell,        flag: 'hasNotifications', adminOnly: true, group: 'sistema', accent: 'text-amber-300' },
      { href: '/audit',          label: 'Auditoría',      desc: 'Historial de movimientos críticos',   icon: ShieldCheck, flag: null,               moduleKey: 'mod:audit', adminOnly: true, group: 'sistema', accent: 'text-ivory/75' },
      { href: '/settings',       label: 'Configuración',  desc: 'Comercio, rubro, módulos y cuenta',   icon: Settings,    flag: null,               adminOnly: true, group: 'sistema', accent: 'text-gold' },
    ];

    return raw.filter((item) => {
      if (item.adminOnly && user?.role !== 'ADMIN') return false;
      if (isMenuOnly && item.href === '/inventory') return false;
      if (item.href === '/mesas' && tenant?.operatesWithTables === false) return false;
      if (item.href === '/pedidos') {
        const hasPlan = isGastro
          ? Boolean(subscription?.hasMenu && subscription?.hasOnlineOrders)
          : Boolean(subscription?.hasOnlineOrders || subscription?.hasEcommerce || subscription?.hasRoutes);
        if (!hasPlan) return false;
        if (isGastro && disabledSet.has('hasMenu')) return false;
        if (!isGastro && !subscription?.hasOnlineOrders && !subscription?.hasRoutes && disabledSet.has('hasEcommerce')) return false;
      } else if (item.href === '/stats') {
        if (subscription && !subscription.hasStats && !subscription.hasFinancialReports) return false;
      } else if (item.flag && subscription && subscription[item.flag] !== true) {
        return false;
      }
      if (item.flag && item.href !== '/pedidos' && disabledSet.has(String(item.flag))) return false;
      if (item.moduleKey && disabledSet.has(item.moduleKey)) return false;
      if (user?.role === 'EMPLOYEE') {
        const empKey = item.moduleKey ?? (item.flag ? String(item.flag) : null);
        if (empKey === 'mod:pedidos' && routesActive) return true;
        if (!empKey || !employeeAllowedSet.has(empKey)) return false;
      }
      return true;
    });
  }, [
    user?.role,
    isMenuOnly,
    tenant?.operatesWithTables,
    subscription,
    disabledSet,
    employeeAllowedSet,
    domainLabels,
    MonitorIcon,
  ]);

  // Registrar automáticamente los módulos visitados recientemente
  useEffect(() => {
    if (!pathname || pathname === '/dashboard') return;
    const matched = allAvailableModules.find(
      (m) => pathname === m.href || pathname.startsWith(`${m.href}/`),
    );
    if (!matched) return;
    setRecentHrefs((prev) => {
      const next = [matched.href, ...prev.filter((h) => h !== matched.href)].slice(0, 8);
      try {
        localStorage.setItem(recentStorageKey, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, [pathname, allAvailableModules, recentStorageKey]);

  // Módulos más recientes (Nivel 1 — completa hasta 4 con los principales del rubro si aún hay pocos)
  const primaryModules = useMemo(() => {
    const picks: SimplifiedModule[] = [];
    for (const href of recentHrefs) {
      const found = allAvailableModules.find((m) => m.href === href);
      if (found && picks.length < 4) picks.push(found);
    }

    const fallbackOrder =
      tenant?.businessProfile === 'GASTRONOMY'
        ? ['/pos', '/pedidos', '/mesas', '/carta', '/caja']
        : tenant?.businessProfile === 'SERVICES'
          ? ['/pos', '/turnos', '/inventory', '/clientes', '/caja']
          : ['/pos', '/inventory', '/ventas', '/caja', '/clientes'];

    for (const href of fallbackOrder) {
      const found = allAvailableModules.find((m) => m.href === href);
      if (found && !picks.some((p) => p.href === found.href) && picks.length < 4) {
        picks.push(found);
      }
    }
    if (picks.length < 4) {
      for (const m of allAvailableModules) {
        if (!picks.some((p) => p.href === m.href) && picks.length < 4) {
          picks.push(m);
        }
      }
    }
    return picks;
  }, [allAvailableModules, recentHrefs, tenant?.businessProfile]);

  const availableCategories = useMemo(() => {
    const present = new Set(allAvailableModules.map((m) => m.group));
    return CATEGORY_TABS.filter((c) => c.key === 'all' || present.has(c.key));
  }, [allAvailableModules]);

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allAvailableModules.filter((m) => {
      if (activeCategory !== 'all' && m.group !== activeCategory) return false;
      if (!q) return true;
      return m.label.toLowerCase().includes(q) || m.desc.toLowerCase().includes(q);
    });
  }, [allAvailableModules, activeCategory, searchQuery]);

  const handleOpenShift = async () => {
    setCashBusy(true);
    try {
      await api.post('/caja/open', {
        openingAmount: Math.max(0, Number(cashAmountInput) || 0),
        notes: 'Apertura desde Modo Simplificado',
      });
      toast.success('Caja abierta correctamente');
      setConfirmOpenCash(false);
      await loadSummary();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo abrir la caja');
    } finally {
      setCashBusy(false);
    }
  };

  const handleCloseShift = async () => {
    if (!openRegister) return;
    setCashBusy(true);
    try {
      await api.post(`/caja/${openRegister.id}/close`, {
        closingAmount: Math.max(0, Number(cashAmountInput) || 0),
        notes: 'Cierre desde Modo Simplificado',
      });
      toast.success('Turno de caja cerrado correctamente');
      setConfirmCloseOpen(false);
      await loadSummary();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo cerrar el turno');
    } finally {
      setCashBusy(false);
    }
  };

  const isHome = pathname === '/dashboard';
  const isPos = pathname === '/pos';

  return (
    <div className="min-h-screen bg-navy text-ivory flex flex-col">
      {/* ── Header superior limpio y funcional (altura fija en todas las pantallas) ── */}
      <header className="sticky top-0 z-30 h-16 flex items-center bg-navy-light/95 backdrop-blur-md border-b border-ivory/10 px-4 sm:px-6">
        <div className="w-full max-w-7xl mx-auto flex items-center justify-between gap-3 flex-nowrap min-w-0">
          {/* Identidad + navegación rápida cuando estás dentro de un módulo */}
          <div className="flex items-center gap-3 min-w-0 flex-1 overflow-hidden">
            {!isHome ? (
              <button
                type="button"
                onClick={() => router.push('/dashboard')}
                className="h-10 px-3.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center gap-2 shadow-sm shadow-gold/20 transition-colors flex-shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Inicio</span>
              </button>
            ) : (
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="text-sm sm:text-base font-extrabold text-ivory truncate leading-tight">
                      {tenant?.name ?? 'Mi Comercio'}
                    </h1>
                    <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-gold/12 border border-gold/25 text-gold text-[10px] font-bold uppercase tracking-wide flex-shrink-0">
                      {profile.shortLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-ivory/50 truncate leading-tight">
                    Hola, {user?.name} · Vista Simplificada
                  </p>
                </div>
              </div>
            )}

            {/* Accesos rápidos en el header cuando estás dentro de una sección */}
            {!isHome && (
              <nav className="hidden md:flex items-center gap-1.5 pl-2 border-l border-ivory/10 overflow-x-auto no-scrollbar min-w-0">
                {primaryModules.map((m) => {
                  const Icon = m.icon;
                  const active = pathname === m.href || pathname.startsWith(`${m.href}/`);
                  return (
                    <Link
                      key={m.href}
                      href={m.href}
                      className={clsx(
                        'h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 transition-all',
                        active
                          ? 'bg-gold/15 text-gold border border-gold/30'
                          : 'text-ivory/65 hover:text-ivory hover:bg-white/5 border border-transparent',
                      )}
                    >
                      <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{m.label}</span>
                      {m.href === '/pedidos' && pendingOrdersCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold leading-none">
                          {pendingOrdersCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            )}
          </div>

          {/* Derecha: Estado interactivo de Caja + Modo Normal + Salir */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {cashEnabled && (
              openRegister ? (
                <button
                  type="button"
                  onClick={() => setConfirmCloseOpen(true)}
                  title="Ver turno actual o cerrar caja"
                  className="h-10 px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center gap-2 transition-colors"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="hidden sm:inline">Caja abierta ·</span>
                  <span className="tabular-nums text-emerald-200">{fmtARS(todayTotal)}</span>
                  <Lock className="w-3.5 h-3.5 opacity-75" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => { setCashAmountInput('0'); setConfirmOpenCash(true); }}
                  className="h-10 px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Abrir Caja</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setUiMode('STANDARD')}
              className="h-10 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 hover:text-ivory font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-gold" />
              <span className="hidden sm:inline">Modo Normal</span>
            </button>

            <button
              type="button"
              onClick={logout}
              title="Cerrar sesión"
              className="h-10 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      {/* ── Inicio Simplificado (2 niveles: Operación diaria + Todas las herramientas) ── */}
      {isHome ? (
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
          {/* Nivel 1: Módulos recientes */}
          <section className="space-y-3.5">
            <div className="flex items-end justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-lg sm:text-xl font-extrabold text-ivory tracking-tight">
                  Recientes
                </h2>
                <p className="text-xs sm:text-sm text-ivory/50">
                  Tus últimos módulos usados en {tenant?.name ?? 'tu comercio'}
                </p>
              </div>
              {cashEnabled && (
                <div className="flex items-center gap-2 text-xs text-ivory/60">
                  <CheckCircle2 className={clsx('w-4 h-4', openRegister ? 'text-emerald-400' : 'text-amber-400')} />
                  <span>
                    {openRegister
                      ? `Turno activo (${openRegister.terminalName || 'Caja Principal'}) · `
                      : 'Caja cerrada · '}
                    <strong className="text-gold tabular-nums">{fmtARS(todayTotal)}</strong> hoy
                  </span>
                </div>
              )}
            </div>

            <div className={clsx(
              'grid grid-cols-1 sm:grid-cols-2 gap-3.5',
              primaryModules.length >= 4 ? 'lg:grid-cols-4' : primaryModules.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2',
            )}>
              {primaryModules.map((mod, idx) => {
                const Icon = mod.icon;
                const isMainCta = idx === 0 && mod.href === '/pos';
                const showPedidosBadge = mod.href === '/pedidos' && pendingOrdersCount > 0;

                return (
                  <Link
                    key={mod.href}
                    href={mod.href}
                    className={clsx(
                      'group relative rounded-2xl p-5 flex flex-col justify-between gap-4 transition-all duration-150 active:scale-[0.99]',
                      isMainCta
                        ? 'bg-gradient-to-br from-gold to-gold-dark text-navy shadow-lg shadow-gold/20 hover:brightness-105'
                        : 'bg-navy-light hover:bg-white/[0.06] border border-ivory/10 hover:border-gold/35 text-ivory',
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className={clsx(
                        'w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0',
                        isMainCta
                          ? 'bg-navy/15 text-navy'
                          : 'bg-white/5 border border-ivory/10',
                      )}>
                        <Icon className={clsx('w-5 h-5', isMainCta ? 'text-navy' : mod.accent || 'text-gold')} />
                      </div>

                      {showPedidosBadge ? (
                        <span className="px-2.5 py-1 rounded-full bg-red-500 text-white text-xs font-extrabold tabular-nums shadow-sm shadow-red-500/40 animate-pulse">
                          {pendingOrdersCount} pendiente{pendingOrdersCount > 1 ? 's' : ''}
                        </span>
                      ) : mod.href === '/caja' && cashEnabled ? (
                        <span className={clsx(
                          'px-2 py-0.5 rounded-lg text-[11px] font-bold border',
                          openRegister
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : 'bg-amber-500/15 border-amber-500/30 text-amber-300',
                        )}>
                          {openRegister ? 'Abierta' : 'Cerrada'}
                        </span>
                      ) : (
                        <ChevronRight className={clsx(
                          'w-4 h-4 transition-transform group-hover:translate-x-0.5',
                          isMainCta ? 'text-navy/60' : 'text-ivory/30 group-hover:text-gold',
                        )} />
                      )}
                    </div>

                    <div>
                      <p className={clsx('text-base sm:text-lg font-extrabold leading-snug', isMainCta ? 'text-navy' : 'text-ivory')}>
                        {isMainCta ? 'Nueva Venta / Cobrar' : mod.label}
                      </p>
                      <p className={clsx('text-xs mt-0.5 line-clamp-1', isMainCta ? 'text-navy/75 font-medium' : 'text-ivory/50')}>
                        {mod.desc}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Nivel 2: Todas las herramientas del comercio */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-ivory">Todas las herramientas</h2>
                <p className="text-xs text-ivory/45">
                  Acceso completo a todos los módulos activos de tu negocio sin salir de esta vista
                </p>
              </div>

              {/* Buscador rápido */}
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar módulo..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-navy-light border border-ivory/15 focus:border-gold/50 text-xs text-ivory placeholder:text-ivory/35 outline-none transition-colors"
                />
              </div>
            </div>

            {/* Filtros por categoría */}
            {availableCategories.length > 2 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {availableCategories.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setActiveCategory(cat.key)}
                    className={clsx(
                      'px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all',
                      activeCategory === cat.key
                        ? 'bg-gold/15 border-gold/40 text-gold'
                        : 'bg-navy-light border-ivory/10 text-ivory/60 hover:text-ivory hover:border-ivory/25',
                    )}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            )}

            {/* Grilla limpia y respirable de todos los módulos */}
            {filteredModules.length === 0 ? (
              <div className="rounded-2xl bg-navy-light/60 border border-ivory/10 p-8 text-center text-sm text-ivory/45">
                No se encontraron módulos que coincidan con &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {filteredModules.map((mod) => {
                  const Icon = mod.icon;
                  const showBadge = mod.href === '/pedidos' && pendingOrdersCount > 0;
                  return (
                    <Link
                      key={mod.href}
                      href={mod.href}
                      className="group rounded-2xl bg-navy-light hover:bg-white/[0.06] border border-ivory/10 hover:border-gold/30 p-4 flex items-center gap-3.5 transition-all active:scale-[0.99]"
                    >
                      <div className="w-10 h-10 rounded-xl bg-navy border border-ivory/10 group-hover:border-gold/30 flex items-center justify-center flex-shrink-0 transition-colors">
                        <Icon className={clsx('w-5 h-5', mod.accent || 'text-gold')} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-ivory group-hover:text-gold truncate transition-colors">
                            {mod.label}
                          </p>
                          {showBadge && (
                            <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold leading-none flex-shrink-0">
                              {pendingOrdersCount}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-ivory/45 truncate mt-0.5">{mod.desc}</p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-ivory/25 group-hover:text-gold flex-shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      ) : (
        <main className={clsx('flex-1 bg-navy', isPos ? 'p-3 sm:p-5' : 'p-4 sm:p-6 pb-12')}>
          <div className="max-w-7xl mx-auto h-full">
            {children}
          </div>
        </main>
      )}

      {/* Modal Abrir Caja */}
      {confirmOpenCash && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-navy-light border border-emerald-500/35 rounded-3xl p-6 max-w-md w-full space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Unlock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-ivory">Abrir Turno de Caja</h2>
                <p className="text-xs text-ivory/60">Ingresá el fondo inicial en efectivo.</p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ivory/75 mb-1.5">Monto inicial ($)</label>
              <DecimalInput
                min={0}
                value={cashAmountInput}
                onChange={(e) => setCashAmountInput(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-navy border border-gold/30 text-xl font-extrabold text-ivory text-center outline-none focus:border-gold tabular-nums"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmOpenCash(false)}
                className="py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-ivory font-semibold text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={cashBusy}
                onClick={handleOpenShift}
                className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm disabled:opacity-50"
              >
                {cashBusy ? 'Abriendo...' : 'Abrir Caja'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmación de Cierre de Turno */}
      {confirmCloseOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-navy-light border border-red-500/35 rounded-3xl p-6 max-w-md w-full space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-ivory">Cerrar Turno de Caja</h2>
                <p className="text-xs text-ivory/60">
                  Ventas registradas: <strong className="text-gold">{fmtARS(todayTotal)}</strong>
                </p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ivory/75 mb-1.5">Efectivo contado al cierre ($)</label>
              <DecimalInput
                min={0}
                value={cashAmountInput}
                onChange={(e) => setCashAmountInput(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-navy border border-gold/30 text-xl font-extrabold text-ivory text-center outline-none focus:border-gold tabular-nums"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmCloseOpen(false)}
                className="py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-ivory font-semibold text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={cashBusy}
                onClick={handleCloseShift}
                className="py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm disabled:opacity-50"
              >
                {cashBusy ? 'Cerrando...' : 'Confirmar cierre'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
