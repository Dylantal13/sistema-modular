'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { LogOut, Sun, Moon, Menu, ShoppingCart, Undo2, Redo2, HelpCircle, UsersRound, Clock } from 'lucide-react';
import NotificationsDropdown from './NotificationsDropdown';
import ConnectivityIndicator from './ConnectivityIndicator';
import PinSwitchModal from './PinSwitchModal';
import PinClockModal from '@/components/hr/PinClockModal';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { useUndoRedo } from '@/context/UndoRedoContext';
import { useTour } from '@/context/TourContext';
import { getOrderMonitorLabel } from '@/components/ui/OrderMonitorIcon';
import { ACTION_BTN } from '@/lib/color-system';

const PAGE_TITLES: Record<string, string> = {
  '/dashboard':        'Dashboard',
  '/pos':              'Punto de Venta',
  '/mesas':            'Mesas',
  '/franquicias':      'Franquicias HQ',
  '/carta':            'Carta Digital QR',
  '/pedidos':          'Monitor de Pedidos / Cocina',
  '/abonos':           'Abonos y Cuotas',
  '/promociones':      'Descuentos',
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
  const { tenant, subscription, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { canUndo, canRedo, undo, redo, undoLabel, redoLabel } = useUndoRedo();
  const { startModuleTour } = useTour();
  const [showPinSwitch, setShowPinSwitch] = useState(false);
  const [showPinClock, setShowPinClock] = useState(false);
  const posEnabled = Boolean(subscription?.hasPOS && !(tenant?.disabledModules ?? []).includes('hasPOS'));

  const title =
    pathname === '/pedidos'
      ? getOrderMonitorLabel(tenant?.orderMonitorIcon, tenant?.businessProfile)
      : (PAGE_TITLES[pathname] ?? 'Sistema Modular');

  return (
    <header
      data-tour="topbar"
      className="h-14 flex-shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 md:px-6 bg-navy-light/80 backdrop-blur-xl border-b border-ivory/10 relative z-30 overflow-visible"
    >
      {/* ── Page title ──────────────────────────────────────── */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {/* Hamburger — solo visible en mobile */}
        <button
          onClick={onMenuToggle}
          className="md:hidden p-2 -ml-1 text-ivory/50 hover:text-ivory hover:bg-ivory/5 rounded-xl transition-colors flex-shrink-0"
          aria-label="Abrir menú"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-sm font-semibold text-ivory leading-tight truncate">{title}</h1>
        </div>
      </div>

      {/* ── Right actions ────────────────────────────────────── */}
      <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
        {/* Global Undo / Redo controls (Ctrl+Z / Ctrl+Y) */}
        <div className="hidden md:flex items-center gap-0.5 bg-white/[0.03] border border-ivory/10 rounded-xl p-0.5 flex-shrink-0">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title={undoLabel ? `Deshacer: ${undoLabel} (Ctrl+Z)` : 'Deshacer (Ctrl+Z)'}
            className="p-1.5 rounded-lg text-ivory/50 hover:text-gold hover:bg-white/5 disabled:opacity-25 disabled:hover:text-ivory/50 disabled:hover:bg-transparent transition-colors"
            aria-label="Deshacer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title={redoLabel ? `Rehacer: ${redoLabel} (Ctrl+Y)` : 'Rehacer (Ctrl+Y)'}
            className="p-1.5 rounded-lg text-ivory/50 hover:text-gold hover:bg-white/5 disabled:opacity-25 disabled:hover:text-ivory/50 disabled:hover:bg-transparent transition-colors"
            aria-label="Rehacer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Guided Module Tour (?) — misma proporción y estilo que el resto de controles */}
        <button
          type="button"
          onClick={() => startModuleTour(pathname)}
          title="Guía interactiva de esta pantalla (?)"
          aria-label="Abrir tutorial guiado"
          className="p-1.5 sm:p-2 text-ivory/50 hover:text-gold hover:bg-white/5 rounded-xl transition-colors flex-shrink-0"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        {posEnabled && pathname !== '/pos' && (
          <Link
            href="/pos"
            className={`hidden lg:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap flex-shrink-0 transition-all active:scale-95 ${ACTION_BTN.pos}`}
          >
            <ShoppingCart className="w-3.5 h-3.5 flex-shrink-0" />
            Abrir POS
          </Link>
        )}
        {/* Theme toggle con transición circular expansiva */}
        <button
          onClick={(e) => toggleTheme(e)}
          title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          className="p-1.5 sm:p-2 text-ivory/50 hover:text-gold hover:bg-white/5 rounded-xl transition-all active:scale-90 flex-shrink-0"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <ConnectivityIndicator />

        <NotificationsDropdown />

        {/* Divider */}
        <div className="hidden sm:block w-px h-6 bg-gold/10 mx-0.5 flex-shrink-0" />

        {/* Acciones de turno y sesión */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {subscription?.hasHR && (
            <>
              <button
                type="button"
                onClick={() => setShowPinClock(true)}
                title="Marcar entrada o salida con PIN de 4 dígitos"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-xs font-semibold transition-colors flex-shrink-0"
              >
                <Clock className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Fichar</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPinSwitch(true)}
                title="Cambiar cajero rápido con PIN de 4 dígitos"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/35 text-ivory/75 hover:text-gold text-xs font-semibold transition-colors flex-shrink-0"
              >
                <UsersRound className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Cambiar cajero</span>
              </button>
            </>
          )}

          <button
            onClick={logout}
            title="Cerrar sesión"
            className="p-1.5 text-ivory/35 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors flex-shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showPinSwitch && <PinSwitchModal onClose={() => setShowPinSwitch(false)} />}
      {showPinClock && <PinClockModal onClose={() => setShowPinClock(false)} />}
    </header>
  );
}
