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
  Fish,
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
} from 'lucide-react';
import { useAuth, type AuthSubscription } from '@/context/AuthContext';
import { clsx } from 'clsx';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

// ── Nav items definition ──────────────────────────────────────────────────

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  flag: keyof AuthSubscription | null;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard',   label: 'Dashboard',        icon: LayoutDashboard, flag: null },
  { href: '/pos',         label: 'Punto de Venta',   icon: ShoppingCart,    flag: 'hasPOS' },
  { href: '/ventas',      label: 'Historial de Ventas', icon: Receipt,       flag: 'hasPOS' },
  { href: '/inventory',   label: 'Inventario',        icon: Package,         flag: null },
  { href: '/categories',  label: 'Categorías',        icon: Tag,             flag: null, adminOnly: true },
  { href: '/caja',        label: 'Control de Caja',   icon: Wallet,          flag: 'hasCashRegister' },
  { href: '/proveedores', label: 'Proveedores',       icon: Truck,           flag: 'hasSuppliers', adminOnly: true },
  { href: '/stats',       label: 'Estadísticas',      icon: BarChart3,       flag: 'hasStats' },
  { href: '/billing',     label: 'Facturación',       icon: FileText,        flag: 'hasBilling' },
  { href: '/compras',     label: 'Compras',           icon: ShoppingBag,     flag: 'hasSuppliers', adminOnly: true },
  { href: '/employees',   label: 'Empleados',         icon: Users,           flag: null, adminOnly: true },
  { href: '/reportes',    label: 'Reportes Avanzados', icon: TrendingUp,      flag: 'hasStats' },
  { href: '/gastos',      label: 'Gastos operativos', icon: DollarSign,      flag: 'hasExpenses', adminOnly: true },
  { href: '/cotizaciones',label: 'Cotizaciones',       icon: ClipboardList,   flag: 'hasQuotes' },
  { href: '/devoluciones',label: 'Devoluciones',       icon: RotateCcw,       flag: 'hasReturns' },
  { href: '/audit',       label: 'Auditoría',         icon: ShieldCheck,     flag: null, adminOnly: true },
  { href: '/settings',    label: 'Configuración',     icon: Settings,        flag: null, adminOnly: true },
];

// ── Component ─────────────────────────────────────────────────────────────

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const { user, tenant, subscription, logout } = useAuth();
  const pathname = usePathname();

  /** Filtra ítems según feature flags y rol */
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.adminOnly && user?.role !== 'ADMIN') return false;
    if (item.flag && subscription && !subscription[item.flag]) return false;
    return true;
  });

  const planLabel = subscription?.plan
    ? subscription.plan.charAt(0) + subscription.plan.slice(1).toLowerCase()
    : '—';

  return (
    <>
      {/* Backdrop mobile */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}

      <aside className={clsx(
        'flex flex-col w-64 bg-navy border-r border-gold/10',
        'md:relative md:flex md:flex-shrink-0',
        isOpen ? 'fixed inset-y-0 left-0 z-50' : 'hidden md:flex',
      )}>

      {/* ── Brand ─────────────────────────────────────────── */}
      <div className="h-16 flex items-center gap-3 px-5 border-b border-gold/10 flex-shrink-0">
        <div className="w-8 h-8 bg-gold/15 border border-gold/30 rounded-xl flex items-center justify-center shadow-lg shadow-gold/10">
          <Fish className="w-4 h-4 text-gold" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ivory truncate leading-tight">
            {tenant?.name ?? 'Sistema Modular'}
          </p>
          <span className="inline-block px-1.5 py-0.5 bg-gold/15 text-gold text-[10px] font-semibold rounded leading-tight tracking-wide uppercase">
            {planLabel}
          </span>
        </div>
      </div>

      {/* ── Navigation ────────────────────────────────────── */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
        {visibleItems.map(({ href, label, icon: Icon }) => {
          const isActive = pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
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

      {/* ── Feature flags badge strip ─────────────────────── */}
      {subscription && (
        <div className="px-4 py-3 border-t border-gold/10">
          <p className="text-[10px] text-ivory/30 font-semibold uppercase tracking-widest mb-2">Módulos activos</p>
          <div className="flex flex-wrap gap-1">
            {subscription.hasPOS && (
              <span className="px-1.5 py-0.5 bg-gold/10 text-gold text-[10px] rounded border border-gold/20">POS</span>
            )}
            {subscription.hasStats && (
              <span className="px-1.5 py-0.5 bg-gold/10 text-gold text-[10px] rounded border border-gold/20">Stats</span>
            )}
            {subscription.hasBilling && (
              <span className="px-1.5 py-0.5 bg-gold/10 text-gold text-[10px] rounded border border-gold/20">Facturación</span>
            )}
            {subscription.hasCashRegister && (
              <span className="px-1.5 py-0.5 bg-gold/10 text-gold text-[10px] rounded border border-gold/20">Caja</span>
            )}
            {subscription.hasSuppliers && (
              <span className="px-1.5 py-0.5 bg-gold/10 text-gold text-[10px] rounded border border-gold/20">Proveedores</span>
            )}
          </div>
        </div>
      )}

      {/* ── User info + logout ────────────────────────────── */}
      <div className="flex-shrink-0 px-3 pb-4 pt-2 border-t border-gold/10">
        <div className="flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-white/5 transition-colors group">
          <div className="w-8 h-8 bg-gradient-to-br from-gold to-gold-dark rounded-full flex items-center justify-center text-navy text-xs font-bold flex-shrink-0">
            {user?.name?.charAt(0).toUpperCase() ?? '?'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ivory truncate leading-tight">{user?.name}</p>
            <p className="text-xs text-ivory/40 truncate">
              {user?.role === 'ADMIN' ? 'Administrador' : 'Empleado'}
            </p>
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
  );
}
