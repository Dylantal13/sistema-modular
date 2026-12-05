'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { LogOut, Sun, Moon, Menu, ShoppingCart } from 'lucide-react';
import NotificationsDropdown from './NotificationsDropdown';
import ConnectivityIndicator from './ConnectivityIndicator';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';

const PAGE_TITLES: Record<string, string> = {
  '/dashboard':        'Dashboard',
  '/pos':              'Punto de Venta',
  '/carta':            'Carta Digital & Mesas',
  '/promociones':      'Promociones y Descuentos',
  '/ventas':           'Historial de Ventas',
  '/inventory':        'Inventario',
  '/categories':       'Categorías',
  '/stats':            'Estadísticas',
  '/billing':          'Facturación ARCA',
  '/audit':            'Auditoría',
  '/compras':          'Compras',
  '/reportes':         'Reportes Avanzados',
  '/employees':        'Empleados',
  '/caja':             'Control de Caja',
  '/proveedores':      'Proveedores',
  '/gastos':           'Gastos Operativos',
  '/cotizaciones':     'Cotizaciones',
  '/devoluciones':     'Devoluciones',
  '/clientes':         'Clientes (CRM)',
  '/cuenta-corriente': 'Cuenta Corriente',
  '/financiero':       'Reportes Financieros',
  '/pedidos-auto':     'Pedidos Automáticos',
  '/notificaciones':   'Notificaciones',
  '/turnos':           'Turnos y Agenda',
  '/live':             'Panel en Vivo',
  '/settings':         'Configuración',
  '/expiry':           'Vencimientos',
};

interface TopbarProps {
  onMenuToggle: () => void;
}

export default function Topbar({ onMenuToggle }: TopbarProps) {
  const pathname = usePathname();
  const { user, tenant, subscription, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const title = PAGE_TITLES[pathname] ?? 'Sistema Modular';

  return (
    <header className="h-14 flex-shrink-0 flex items-center justify-between px-4 md:px-6 bg-navy-light/80 backdrop-blur-xl border-b border-ivory/10 relative z-[50]">
      {/* ── Page title ──────────────────────────────────────── */}
      <div className="flex items-center gap-3">
        {/* Hamburger — solo visible en mobile */}
        <button
          onClick={onMenuToggle}
          className="md:hidden p-2 -ml-1 text-ivory/50 hover:text-ivory hover:bg-ivory/5 rounded-xl transition-colors"
          aria-label="Abrir menú"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-sm font-semibold text-ivory leading-tight">{title}</h1>
          <p className="text-[11px] text-ivory/45 leading-tight">{tenant?.name}</p>
        </div>
      </div>

      {/* ── Right actions ────────────────────────────────────── */}
      <div className="flex items-center gap-2">
        {subscription?.hasPOS && pathname !== '/pos' && (
          <Link
            href="/pos"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-semibold transition-colors"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            Abrir POS
          </Link>
        )}
        {/* Theme toggle con transición circular expansiva */}
        <button
          onClick={(e) => toggleTheme(e)}
          title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          className="p-2 text-ivory/50 hover:text-gold hover:bg-white/5 rounded-xl transition-all active:scale-90"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <ConnectivityIndicator />

        <NotificationsDropdown />

        {/* Divider */}
        <div className="w-px h-6 bg-gold/10 mx-1" />

        {/* User pill */}
        <div className="flex items-center gap-2.5 pl-1">
          <div className="w-7 h-7 bg-gradient-to-br from-gold to-gold-dark rounded-full flex items-center justify-center text-navy text-xs font-bold flex-shrink-0">
            {user?.name?.charAt(0).toUpperCase() ?? '?'}
          </div>
          <div className="hidden sm:block leading-tight">
            <p className="text-sm font-medium text-ivory">{user?.name}</p>
          </div>
          <span
            className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold tracking-wide ${
              user?.role === 'ADMIN'
                ? 'bg-gold/15 text-gold border border-gold/25'
                : 'bg-white/5 text-ivory/50 border border-white/10'
            }`}
          >
            {user?.role === 'ADMIN' ? 'Admin' : 'Empleado'}
          </span>

          <button
            onClick={logout}
            title="Cerrar sesión"
            className="ml-1 p-1.5 text-ivory/30 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
