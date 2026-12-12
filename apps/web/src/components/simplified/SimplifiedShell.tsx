'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ShoppingCart, Wallet, Lock, LayoutGrid, ArrowLeft, LogOut,
  CheckCircle2, SlidersHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { useUiMode } from '@/context/UiModeContext';
import api from '@/lib/api';

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

/**
 * Interfaz de Baja Carga Cognitiva ("Modo Simplificado / Accesible / Senior"):
 * - Tipografía grande (19px-22px), alto contraste, cero métricas complejas ni submenús.
 * - Pantalla principal con 4 botones esenciales gigantes + confirmaciones explícitas antes de cerrar turno.
 */
export default function SimplifiedShell({ children }: { children: React.ReactNode }) {
  const { user, tenant, subscription, logout } = useAuth();
  const { setUiMode } = useUiMode();
  const pathname = usePathname();
  const router = useRouter();

  const [todayTotal, setTodayTotal] = useState<number>(0);
  const [openRegister, setOpenRegister] = useState<{ id: string; terminalName?: string; expectedAmount?: number } | null>(null);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closingAmount, setClosingAmount] = useState('');
  const [closingBusy, setClosingBusy] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      const { data } = await api.get<{ registers: Array<{ id: string; terminalName?: string; totalSales?: number; expectedAmount?: number }> }>('/caja/open-list');
      const first = data.registers?.[0] ?? null;
      setOpenRegister(first);
      setTodayTotal(first?.totalSales ?? 0);
      if (first?.expectedAmount != null) setClosingAmount(String(Math.round(first.expectedAmount)));
    } catch {}
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary, pathname]);

  const handleCloseShift = async () => {
    if (!openRegister) return;
    setClosingBusy(true);
    try {
      await api.post(`/caja/${openRegister.id}/close`, {
        closingAmount: Math.max(0, Number(closingAmount) || 0),
        notes: 'Cierre desde Modo Simplificado',
      });
      toast.success('Turno de caja cerrado correctamente');
      setConfirmCloseOpen(false);
      await loadSummary();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo cerrar el turno');
    } finally {
      setClosingBusy(false);
    }
  };

  const isHome = pathname === '/dashboard';

  return (
    <div className="min-h-screen bg-navy text-ivory flex flex-col">
      {/* Barra superior grande y clara */}
      <header className="bg-navy-light border-b-2 border-gold/25 px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {!isHome && (
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="min-h-[52px] px-4 rounded-2xl bg-gold text-navy font-extrabold text-base inline-flex items-center gap-2 shadow"
            >
              <ArrowLeft className="w-5 h-5" /> Inicio
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold text-ivory truncate">{tenant?.name ?? 'Mi Comercio'}</h1>
            <p className="text-sm text-ivory/65 truncate">Hola, {user?.name} · Modo Simplificado</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-shrink-0">
          <button
            type="button"
            onClick={() => setUiMode('STANDARD')}
            className="min-h-[48px] px-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-ivory/20 text-ivory font-bold text-sm inline-flex items-center gap-2"
          >
            <SlidersHorizontal className="w-4 h-4 text-gold" /> Modo Normal
          </button>
          <button
            type="button"
            onClick={logout}
            className="min-h-[48px] px-4 rounded-2xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 font-bold text-sm inline-flex items-center gap-2"
          >
            <LogOut className="w-4 h-4" /> Salir
          </button>
        </div>
      </header>

      {/* Si estamos en /dashboard mostramos los 4 botones esenciales gigantes */}
      {isHome ? (
        <main className="flex-1 max-w-4xl w-full mx-auto p-5 sm:p-8 flex flex-col justify-center gap-6">
          {/* Resumen claro del día */}
          <div className="rounded-3xl bg-navy-light border-2 border-gold/30 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-base text-ivory/70 font-semibold">Ventas del turno actual</p>
              <p className="text-4xl font-extrabold text-gold tabular-nums mt-1">{fmtARS(todayTotal)}</p>
            </div>
            <div className="text-left sm:text-right">
              <span className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-base font-extrabold ${
                openRegister ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              }`}>
                <CheckCircle2 className="w-5 h-5" />
                {openRegister ? `Caja Abierta (${openRegister.terminalName || 'Principal'})` : 'Caja Cerrada'}
              </span>
            </div>
          </div>

          {/* 4 acciones esenciales gigantes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <Link
              href="/pos"
              className="min-h-[140px] rounded-3xl bg-gold hover:bg-gold-light text-navy p-6 flex flex-col items-center justify-center gap-3 shadow-xl shadow-gold/25 transition-transform active:scale-[0.98]"
            >
              <ShoppingCart className="w-11 h-11" />
              <span className="text-2xl font-extrabold">Nueva Venta / Cobrar</span>
            </Link>

            {subscription?.hasTables ? (
              <Link
                href="/mesas"
                className="min-h-[140px] rounded-3xl bg-navy-light hover:bg-white/10 border-2 border-gold/40 text-ivory p-6 flex flex-col items-center justify-center gap-3 transition-transform active:scale-[0.98]"
              >
                <LayoutGrid className="w-11 h-11 text-gold" />
                <span className="text-2xl font-extrabold">Ver Mesas</span>
              </Link>
            ) : (
              <Link
                href="/ventas"
                className="min-h-[140px] rounded-3xl bg-navy-light hover:bg-white/10 border-2 border-gold/40 text-ivory p-6 flex flex-col items-center justify-center gap-3 transition-transform active:scale-[0.98]"
              >
                <CheckCircle2 className="w-11 h-11 text-gold" />
                <span className="text-2xl font-extrabold">Ver Ventas de Hoy</span>
              </Link>
            )}

            <Link
              href="/caja"
              className="min-h-[140px] rounded-3xl bg-navy-light hover:bg-white/10 border-2 border-ivory/25 text-ivory p-6 flex flex-col items-center justify-center gap-3 transition-transform active:scale-[0.98]"
            >
              <Wallet className="w-11 h-11 text-emerald-400" />
              <span className="text-2xl font-extrabold">Caja del Día</span>
            </Link>

            <button
              type="button"
              disabled={!openRegister}
              onClick={() => setConfirmCloseOpen(true)}
              className="min-h-[140px] rounded-3xl bg-red-500/15 hover:bg-red-500/25 disabled:opacity-40 border-2 border-red-500/45 text-red-200 p-6 flex flex-col items-center justify-center gap-3 transition-transform active:scale-[0.98]"
            >
              <Lock className="w-11 h-11 text-red-400" />
              <span className="text-2xl font-extrabold">Cerrar Turno</span>
            </button>
          </div>
        </main>
      ) : (
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">{children}</main>
      )}

      {/* Modal de confirmación explícita antes de cerrar turno */}
      {confirmCloseOpen && openRegister && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-navy-light border-2 border-gold/40 p-6 space-y-5 shadow-2xl">
            <h2 className="text-2xl font-extrabold text-ivory">¿Seguro querés cerrar el turno?</h2>
            <p className="text-base text-ivory/75">
              Efectivo esperado en caja: <strong className="text-gold">{fmtARS(openRegister.expectedAmount ?? 0)}</strong>
            </p>
            <div>
              <label className="block text-base font-bold text-ivory/80 mb-2">Efectivo contado ($)</label>
              <input
                type="number"
                min={0}
                value={closingAmount}
                onChange={(e) => setClosingAmount(e.target.value)}
                className="w-full min-h-[56px] rounded-2xl bg-navy border-2 border-gold/40 px-4 text-2xl font-extrabold text-ivory outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmCloseOpen(false)}
                className="min-h-[56px] rounded-2xl bg-white/10 text-ivory font-bold text-lg"
              >
                No, cancelar
              </button>
              <button
                type="button"
                disabled={closingBusy}
                onClick={handleCloseShift}
                className="min-h-[56px] rounded-2xl bg-red-500 hover:bg-red-400 text-white font-extrabold text-lg disabled:opacity-50"
              >
                {closingBusy ? 'Cerrando...' : 'Sí, cerrar turno'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
