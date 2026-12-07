'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  BarChart3,
  FileText,
  Settings,
  ShieldCheck,
  LogOut,
  ChevronRight,
  ChevronDown,
  Tag,
  Users,
  Wallet,
  Truck,
  ShoppingBag,
  TrendingUp,
  Receipt,
  DollarSign,
  ClipboardList,
  RotateCcw,
  UserRound,
  CreditCard,
  Bell,
  CalendarCheck,
  Radio,
  Calendar,
  Lock,
  Sparkles,
  Percent,
  UtensilsCrossed,
  ChefHat,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { useAuth, type AuthSubscription } from '@/context/AuthContext';
import { clsx } from 'clsx';
import { motion } from 'framer-motion';
import UpgradeModal from './UpgradeModal';
import BrandLogo from '@/components/ui/BrandLogo';
import { useState, useEffect } from 'react';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  flag: keyof AuthSubscription | null;
  adminOnly?: boolean;
  group: 'operacion' | 'catalogo' | 'finanzas' | 'sistema';
}

const GROUPS: { key: NavItem['group']; title: string }[] = [
  { key: 'operacion', title: 'Operación' },
  { key: 'catalogo',  title: 'Catálogo y Stock' },
  { key: 'finanzas',  title: 'Facturación y Finanzas' },
  { key: 'sistema',   title: 'Administración' },
];

const NAV_ITEMS: NavItem[] = [
  // Operación
  { href: '/dashboard',    label: 'Inicio',           icon: LayoutDashboard, flag: null,              group: 'operacion' },
  { href: '/pos',          label: 'Punto de Venta',   icon: ShoppingCart,    flag: 'hasPOS',          group: 'operacion' },
  { href: '/carta',        label: 'Carta Digital QR', icon: UtensilsCrossed, flag: 'hasMenu',         group: 'operacion' },
  { href: '/pedidos',      label: 'Monitor Pedidos',  icon: ChefHat,         flag: 'hasMenu',         group: 'operacion' },
  { href: '/promociones',  label: 'Promociones',      icon: Percent,         flag: 'hasPOS',          group: 'operacion' },
  { href: '/ventas',       label: 'Ventas',           icon: Receipt,         flag: 'hasPOS',          group: 'operacion' },
  { href: '/caja',         label: 'Caja',             icon: Wallet,          flag: 'hasCashRegister', group: 'operacion' },
  { href: '/turnos',       label: 'Turnos',           icon: CalendarCheck,   flag: 'hasAppointments', group: 'operacion' },
  { href: '/live',         label: 'Panel en Vivo',    icon: Radio,           flag: 'hasLiveDashboard',group: 'operacion' },

  // Catálogo y Stock
  { href: '/inventory',    label: 'Inventario',       icon: Package,         flag: null,              group: 'catalogo' },
  { href: '/categories',   label: 'Categorías',       icon: Tag,             flag: null,              adminOnly: true, group: 'catalogo' },
  { href: '/proveedores',  label: 'Proveedores',      icon: Truck,           flag: 'hasSuppliers',    adminOnly: true, group: 'catalogo' },
  { href: '/compras',      label: 'Compras',          icon: ShoppingBag,     flag: 'hasSuppliers',    adminOnly: true, group: 'catalogo' },
  { href: '/pedidos-auto', label: 'Reposición',       icon: ShoppingBag,     flag: 'hasAutoPurchases',adminOnly: true, group: 'catalogo' },
  { href: '/expiry',       label: 'Vencimientos',     icon: Calendar,        flag: 'hasExpiry',       group: 'catalogo' },

  // Facturación y Finanzas
  { href: '/billing',          label: 'Facturación ARCA', icon: FileText,      flag: 'hasBilling',          group: 'finanzas' },
  { href: '/clientes',         label: 'Clientes',         icon: UserRound,     flag: 'hasCRM',              group: 'finanzas' },
  { href: '/abonos',           label: 'Abonos / Cuotas',  icon: CalendarCheck, flag: 'hasCRM',              group: 'finanzas' },
  { href: '/cuenta-corriente', label: 'Cta. Corriente',   icon: CreditCard,    flag: 'hasCreditAccount',    adminOnly: true, group: 'finanzas' },
  { href: '/cotizaciones',     label: 'Presupuestos',     icon: ClipboardList, flag: 'hasQuotes',           group: 'finanzas' },
  { href: '/devoluciones',     label: 'Devoluciones',     icon: RotateCcw,     flag: 'hasReturns',          group: 'finanzas' },
  { href: '/gastos',           label: 'Gastos',           icon: DollarSign,    flag: 'hasExpenses',         adminOnly: true, group: 'finanzas' },
  { href: '/stats',            label: 'Estadísticas',     icon: BarChart3,     flag: 'hasStats',            group: 'finanzas' },
  { href: '/financiero',       label: 'Finanzas',         icon: TrendingUp,    flag: 'hasFinancialReports', adminOnly: true, group: 'finanzas' },

  // Administración
  { href: '/employees',      label: 'Empleados',      icon: Users,       flag: null,               adminOnly: true, group: 'sistema' },
  { href: '/notificaciones', label: 'Alertas',        icon: Bell,        flag: 'hasNotifications', adminOnly: true, group: 'sistema' },
  { href: '/audit',          label: 'Auditoría',      icon: ShieldCheck, flag: null,               adminOnly: true, group: 'sistema' },
  { href: '/settings',       label: 'Configuración',  icon: Settings,    flag: null,               adminOnly: true, group: 'sistema' },
];

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const { user, tenant, subscription, logout } = useAuth();
  const pathname = usePathname();
  const [upgradeModal, setUpgradeModal] = useState<{ feature: string; planName: string } | null>(null);
  const [showLocked, setShowLocked] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem('sidebar_collapsed') === '1') {
        setCollapsed(true);
      }
    } catch {}
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sidebar_collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const disabledSet = new Set(tenant?.disabledModules ?? []);

  // Si el comercio contrató SOLO Carta Digital (hasMenu sin hasPOS), ocultar Inventario/Categorías redundantes
  const isMenuOnly = Boolean(subscription?.hasMenu && !subscription?.hasPOS);
  const roleFiltered = NAV_ITEMS.filter((item) => {
    if (item.adminOnly && user?.role !== 'ADMIN') return false;
    if (isMenuOnly && (item.href === '/inventory' || item.href === '/categories')) return false;
    // Ocultar módulos que el propio comercio desactivó en Configuración > Módulos de tu plan
    if (item.flag && disabledSet.has(String(item.flag))) return false;
    return true;
  });

  const isLocked = (item: NavItem) => {
    if (!item.flag || !subscription) return false;
    return subscription[item.flag] !== true;
  };

  const activeItems = roleFiltered.filter((i) => !isLocked(i));
  const lockedItems = roleFiltered.filter((i) => isLocked(i));

  const planLabel = subscription?.planName || subscription?.plan
    ? (subscription.planName || subscription.plan?.charAt(0) + subscription.plan?.slice(1).toLowerCase())
    : 'Inicial';

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}

      <aside
        data-tour="sidebar"
        className={clsx(
          'flex flex-col bg-navy-light/95 border-r border-ivory/10 transition-all duration-200',
          collapsed ? 'w-64 md:w-[76px]' : 'w-64',
          'md:relative md:flex md:flex-shrink-0',
          isOpen ? 'fixed inset-y-0 left-0 z-50 shadow-2xl' : 'hidden md:flex',
        )}
      >
        {/* Brand + Collapse Toggle */}
        <div
          className={clsx(
            'h-16 flex items-center border-b border-ivory/10 flex-shrink-0 transition-all',
            collapsed ? 'justify-center px-2 md:gap-1' : 'justify-between gap-2 px-4',
          )}
        >
          <div className={clsx('flex items-center gap-3 min-w-0', collapsed && 'md:hidden')}>
            <BrandLogo size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ivory truncate leading-tight">
                {tenant?.name ?? 'Sistema Modular'}
              </p>
              <span className="inline-block mt-0.5 px-1.5 py-0.5 bg-gold/15 text-gold text-[10px] font-semibold rounded leading-tight tracking-wide uppercase">
                {planLabel}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleCollapsed}
            title={collapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
            aria-label={collapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
            className="hidden md:inline-flex items-center justify-center p-2 rounded-xl text-ivory/45 hover:text-gold hover:bg-white/5 transition-colors flex-shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {/* Navigation agrupada por secciones (solo módulos activos visibles por defecto) */}
        <nav className={clsx('flex-1 overflow-y-auto py-4 space-y-5', collapsed ? 'px-2' : 'px-3')}>
          {GROUPS.map((group) => {
            const items = activeItems.filter((i) => i.group === group.key);
            if (items.length === 0) return null;
            return (
              <div key={group.key}>
                {!collapsed ? (
                  <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ivory/35">
                    {group.title}
                  </p>
                ) : (
                  <div className="hidden md:block h-px bg-ivory/10 mx-2 mb-2" />
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={onClose}
                        title={collapsed ? item.label : undefined}
                        data-tour={item.href === '/settings' ? 'nav-settings' : undefined}
                        className={clsx(
                          'relative group flex items-center rounded-xl text-sm font-medium transition-colors duration-150',
                          collapsed ? 'justify-center px-2 py-2.5 md:gap-0 gap-3' : 'gap-3 px-3 py-2',
                          isActive
                            ? 'text-gold'
                            : 'text-ivory/60 hover:text-ivory hover:bg-white/5',
                        )}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="sidebarActivePill"
                            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                            className="absolute inset-0 rounded-xl bg-gold/12 border border-gold/25 shadow-sm"
                          />
                        )}
                        <Icon className={clsx('relative z-10 w-4 h-4 flex-shrink-0', isActive ? 'text-gold' : 'text-ivory/40 group-hover:text-ivory/80')} />
                        <span className={clsx('relative z-10 flex-1 truncate', collapsed && 'md:hidden')}>{item.label}</span>
                        {isActive && <ChevronRight className={clsx('relative z-10 w-3.5 h-3.5 text-gold/60 flex-shrink-0', collapsed && 'md:hidden')} />}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Módulos disponibles para upgrade (colapsado por defecto para cero ruido) */}
          {lockedItems.length > 0 && !collapsed && (
            <div className="pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={() => setShowLocked((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-ivory/45 hover:text-gold transition-colors rounded-xl hover:bg-white/5"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-gold/70" />
                  Más módulos ({lockedItems.length})
                </span>
                <ChevronDown className={clsx('w-3.5 h-3.5 transition-transform', showLocked && 'rotate-180')} />
              </button>
              {showLocked && (
                <div className="mt-1 space-y-0.5">
                  {lockedItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.href}
                        onClick={() => setUpgradeModal({ feature: item.label, planName: 'superior' })}
                        className="flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium w-full text-left text-ivory/35 hover:text-ivory/60 hover:bg-white/5 transition-colors"
                      >
                        <Icon className="w-3.5 h-3.5 flex-shrink-0 opacity-60" />
                        <span className="flex-1 truncate">{item.label}</span>
                        <Lock className="w-3 h-3 opacity-50 flex-shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </nav>

        {/* User footer */}
        <div className={clsx('border-t border-ivory/10 flex-shrink-0', collapsed ? 'p-2' : 'p-3')}>
          <div className={clsx('flex items-center rounded-xl bg-white/5', collapsed ? 'justify-center p-2' : 'gap-2 px-2 py-1.5')}>
            <Link
              href="/settings#mi-cuenta"
              onClick={onClose}
              title={collapsed ? `${user?.name ?? ''} — Ir a Mi cuenta` : 'Ir a Mi cuenta y Configuración'}
              className={clsx(
                'flex items-center min-w-0 rounded-lg hover:bg-white/5 transition-colors group',
                collapsed ? 'justify-center' : 'flex-1 gap-2.5 py-0.5 pr-1',
              )}
            >
              <div className="w-8 h-8 bg-gradient-to-br from-gold to-gold-dark rounded-full flex items-center justify-center text-navy text-xs font-bold flex-shrink-0 group-hover:ring-2 group-hover:ring-gold/50 transition-all">
                {user?.name?.charAt(0).toUpperCase() ?? '?'}
              </div>
              <div className={clsx('flex-1 min-w-0', collapsed && 'md:hidden')}>
                <p className="text-xs font-semibold text-ivory group-hover:text-gold truncate transition-colors">{user?.name}</p>
                <p className="text-[10px] text-ivory/45 truncate">{user?.role === 'ADMIN' ? 'Administrador' : 'Empleado'}</p>
              </div>
            </Link>
            <button
              onClick={logout}
              title="Cerrar sesión"
              className={clsx('p-1.5 text-ivory/40 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors flex-shrink-0', collapsed && 'md:hidden')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {upgradeModal && (
        <UpgradeModal
          open={true}
          featureName={upgradeModal.feature}
          requiredPlanName={upgradeModal.planName}
          onClose={() => setUpgradeModal(null)}
        />
      )}
    </>
  );
}
