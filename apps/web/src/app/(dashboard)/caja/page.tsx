'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Wallet, Plus, Minus, Lock, Unlock, ClipboardList, X, Check, CreditCard, Banknote, ArrowLeftRight, RefreshCw, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

interface SaleMethod { total: number; count: number; }

interface CashTerminal {
  id: string;
  name: string;
  code: string | null;
}

interface CashRegister {
  id: string;
  terminalId?: string | null;
  terminalName?: string;
  terminal?: CashTerminal | null;
  openingAmount: string;
  closingAmount: string | null;
  expectedAmount: number | string | null;
  difference: string | null;
  notes: string | null;
  status: 'OPEN' | 'CLOSED';
  openedAt: string;
  closedAt: string | null;
  openedBy: { name: string; role?: string };
  closedBy: { name: string; role?: string } | null;
  isAutoClosed?: boolean;
  lastActiveCashier?: { name: string; role?: string } | null;
  cashierSummary?: { name: string; role?: string; count: number; total: number }[];
  movements: CashMovement[];
  // enriched fields (OPEN only)
  salesByMethod?: { CASH: SaleMethod; CARD: SaleMethod; TRANSFER: SaleMethod };
  totalSales?: number;
  totalSalesCount?: number;
  movIn?: number;
  movOut?: number;
}

interface ConsolidatedCash {
  openCount: number;
  openingAmount: number;
  cashSales: number;
  cardSales: number;
  transferSales: number;
  totalSales: number;
  totalSalesCount: number;
  movIn: number;
  movOut: number;
  expectedAmount: number;
}

interface CashMovement {
  id: string;
  type: 'IN' | 'OUT';
  amount: string;
  description: string;
  createdAt: string;
}

const fmt = (n: string | number | null) =>
  n == null ? '—' : `$${Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CajaPage() {
  const { subscription, tenant } = useAuth();

  const [openRegisters, setOpenRegisters] = useState<CashRegister[]>([]);
  const [selectedRegisterId, setSelectedRegisterId] = useState<string | null>(null);
  const [consolidated, setConsolidated] = useState<ConsolidatedCash | null>(null);
  const [terminals, setTerminals] = useState<CashTerminal[]>([]);
  const [selectedTerminalId, setSelectedTerminalId] = useState<string>('');
  const [newTerminalName, setNewTerminalName] = useState('');
  const [history, setHistory]         = useState<CashRegister[]>([]);
  const [isLoading, setIsLoading]     = useState(true);
  const [tab, setTab]                 = useState<'current' | 'history'>('current');

  const register = openRegisters.find((r) => r.id === selectedRegisterId) ?? openRegisters[0] ?? null;

  // ── Open modal ────────────────────────────────────────────────────────────
  const [openModal, setOpenModal]     = useState(false);
  const [openAmount, setOpenAmount]   = useState('');
  const [openNotes, setOpenNotes]     = useState('');

  // ── Close modal ───────────────────────────────────────────────────────────
  const [closeModal, setCloseModal]   = useState(false);
  const [closeAmount, setCloseAmount] = useState('');
  const [closeNotes, setCloseNotes]   = useState('');

  // ── Movement modal ────────────────────────────────────────────────────────
  const [movModal, setMovModal]       = useState<'IN' | 'OUT' | null>(null);
  const [movAmount, setMovAmount]     = useState('');
  const [movDesc, setMovDesc]         = useState('');

  const [saving, setSaving]           = useState(false);
  const [apiError, setApiError]       = useState<string | null>(null);

  // ── Sales breakdown modal for a cash register shift ───────────────────────
  const [salesModal, setSalesModal] = useState<{
    register: CashRegister;
    loading: boolean;
    sales: Array<{ id: string; total: string; paymentMethod: string; createdAt: string; user: { name: string }; items: Array<{ quantity: number; subtotal: string; product: { name: string } }> }>;
    summary: { count: number; total: number; cash: number; card: number; transfer: number } | null;
  } | null>(null);

  const openRegisterSales = async (r: CashRegister) => {
    setSalesModal({ register: r, loading: true, sales: [], summary: null });
    try {
      const { data } = await api.get(`/caja/${r.id}/sales`);
      setSalesModal({ register: r, loading: false, sales: data.sales ?? [], summary: data.summary ?? null });
    } catch {
      setSalesModal(null);
    }
  };

  const hasLoadedRef = useRef(false);
  const load = useCallback(async () => {
    if (!hasLoadedRef.current) setIsLoading(true);
    try {
      const [openRes, termRes, histRes] = await Promise.all([
        api.get<{ registers: CashRegister[]; consolidated: ConsolidatedCash }>('/caja/open-list').catch(() => ({ data: { registers: [], consolidated: null } })),
        api.get<CashTerminal[]>('/caja/terminals').catch(() => ({ data: [] })),
        api.get<CashRegister[]>('/caja/history').catch(() => ({ data: [] })),
      ]);
      const regs = openRes.data?.registers ?? [];
      setOpenRegisters(regs);
      setConsolidated(openRes.data?.consolidated ?? null);
      setTerminals(termRes.data ?? []);
      setHistory(histRes.data ?? []);
      setSelectedRegisterId((prev) => (prev && regs.some((r) => r.id === prev) ? prev : regs[0]?.id ?? null));
      hasLoadedRef.current = true;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleCreateTerminal = async () => {
    const name = newTerminalName.trim();
    if (!name) return;
    try {
      const { data } = await api.post<CashTerminal>('/caja/terminals', { name });
      setNewTerminalName('');
      setSelectedTerminalId(data.id);
      toast.success(`Terminal "${data.name}" creada`);
      load();
    } catch {
      toast.error('No se pudo crear la terminal');
    }
  };

  // ── Open caja ─────────────────────────────────────────────────────────────
  const handleOpen = async () => {
    setSaving(true); setApiError(null);
    try {
      const { data } = await api.post<CashRegister>('/caja/open', {
        openingAmount: parseFloat(openAmount) || 0,
        terminalId: selectedTerminalId || undefined,
        notes: openNotes || undefined,
      });
      setOpenModal(false); setOpenAmount(''); setOpenNotes('');
      setSelectedRegisterId(data.id);
      toast.success(`Caja "${data.terminalName || 'Principal'}" abierta correctamente`);
      load();
    } catch (err: unknown) {
      setApiError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al abrir caja.');
    } finally { setSaving(false); }
  };

  // ── Close caja ────────────────────────────────────────────────────────────
  const handleClose = async () => {
    if (!register) return;
    const warnings: string[] = [];
    if (liveExpected !== null && liveExpected < 0) {
      warnings.push(`El efectivo esperado en caja es negativo ($${liveExpected.toLocaleString('es-AR')}).`);
    }
    if (tenant?.operatesWithTables && subscription?.hasTables) {
      try {
        const { data: tablesData } = await api.get<Array<{ activeSession?: { id: string } | null }>>('/tables');
        const openTablesCount = Array.isArray(tablesData) ? tablesData.filter((t) => Boolean(t.activeSession)).length : 0;
        if (openTablesCount > 0) {
          warnings.push(`Hay ${openTablesCount} mesa(s) abierta(s) sin cobrar en Salón.`);
        }
      } catch { /* ignorar si el módulo no responde */ }
    }
    if (warnings.length > 0) {
      const ok = await confirmDialog({
        title: '¿Cerrar caja de todas formas?',
        message: `${warnings.join(' ')} ¿Confirmás el cierre de turno?`,
        confirmLabel: 'Cerrar igual',
        variant: 'default',
      });
      if (!ok) return;
    }
    setSaving(true); setApiError(null);
    try {
      await api.post(`/caja/${register.id}/close`, { closingAmount: parseFloat(closeAmount) || 0, notes: closeNotes || undefined });
      setCloseModal(false); setCloseAmount(''); setCloseNotes('');
      toast.success('Caja cerrada correctamente');
      load();
    } catch (err: unknown) {
      setApiError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al cerrar caja.');
    } finally { setSaving(false); }
  };

  // ── Add movement ──────────────────────────────────────────────────────────
  const handleMovement = async () => {
    if (!register || !movModal) return;
    const amt = parseFloat(movAmount) || 0;
    if (movModal === 'OUT' && liveExpected !== null && liveExpected - amt < 0) {
      const ok = await confirmDialog({
        title: 'Efectivo en caja quedará negativo',
        message: `Esta salida de $${amt.toLocaleString('es-AR')} dejará el efectivo esperado en -$${Math.abs(Math.round((liveExpected - amt) * 100) / 100).toLocaleString('es-AR')}. ¿Registrar igual?`,
        confirmLabel: 'Registrar igual',
        variant: 'default',
      });
      if (!ok) return;
    }
    setSaving(true); setApiError(null);
    try {
      await api.post(`/caja/${register.id}/movement`, { type: movModal, amount: amt, description: movDesc });
      setMovModal(null); setMovAmount(''); setMovDesc('');
      toast.success(movModal === 'IN' ? 'Entrada registrada' : 'Salida registrada');
      load();
    } catch (err: unknown) {
      setApiError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al registrar movimiento.');
    } finally { setSaving(false); }
  };

  if (!subscription?.hasCashRegister) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs space-y-3">
          <Wallet className="w-12 h-12 text-ivory/20 mx-auto" />
          <p className="text-ivory/40 text-sm">El módulo de Control de Caja no está habilitado en tu plan.</p>
        </div>
      </div>
    );
  }

  const fmtDate = (d: string) => new Date(d).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const fmtOnlyDate = (d: string) => new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
  const fmtTime = (d: string) => new Date(d).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

  const liveExpected = register?.status === 'OPEN' && register.salesByMethod
    ? Number(register.expectedAmount ?? 0)
    : null;

  return (
    <div className="h-full flex flex-col p-6 gap-5">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center">
            <Wallet className="w-5 h-5 text-gold" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ivory">Control de Caja {openRegisters.length > 1 ? `(${openRegisters.length} activas)` : ''}</h2>
            <p className="text-xs text-ivory/40">
              {register?.status === 'OPEN'
                ? `${register.terminalName || 'Caja Principal'} · Abierta desde ${fmtDate(register.openedAt)}${subscription?.hasHR ? ` · ${register.openedBy.name}` : ''}`
                : 'No hay cajas abiertas'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={load} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              const openTermIds = new Set(openRegisters.map((r) => r.terminalId));
              const nextClosed = terminals.find((t) => !openTermIds.has(t.id));
              setSelectedTerminalId(nextClosed?.id ?? terminals[0]?.id ?? '');
              setOpenModal(true);
              setApiError(null);
            }}
            className="flex items-center gap-2 bg-gold hover:bg-gold-light text-navy text-sm font-bold px-3.5 py-2 rounded-xl transition-colors shadow-lg shadow-gold/20"
          >
            <Unlock className="w-4 h-4" /> {openRegisters.length > 0 ? 'Abrir otra Caja' : 'Abrir Caja'}
          </button>
          {register?.status === 'OPEN' && (
            <>
              <button onClick={() => setMovModal('IN')}  className="flex items-center gap-1.5 bg-green-500/10 hover:bg-green-500/20 text-green-400 border border-green-500/20 text-sm font-medium px-3 py-2 rounded-xl transition-colors">
                <Plus className="w-4 h-4" /> Entrada
              </button>
              <button onClick={() => setMovModal('OUT')} className="flex items-center gap-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 text-sm font-medium px-3 py-2 rounded-xl transition-colors">
                <Minus className="w-4 h-4" /> Salida
              </button>
              <button onClick={() => { setCloseModal(true); setApiError(null); }} className="flex items-center gap-2 bg-red-500 hover:bg-red-600 text-white text-sm font-bold px-4 py-2 rounded-xl transition-colors">
                <Lock className="w-4 h-4" /> Cerrar {register.terminalName || 'Caja'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Multi-Caja Selector & Consolidated Bar ── */}
      {tab === 'current' && openRegisters.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            {openRegisters.map((r) => (
              <button
                key={r.id}
                onClick={() => setSelectedRegisterId(r.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                  register?.id === r.id
                    ? 'bg-gold/15 border-gold/40 text-gold'
                    : 'bg-navy-light border-ivory/10 text-ivory/60 hover:text-ivory'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>{r.terminalName || 'Caja Principal'}</span>
                <span className="font-mono text-[11px] opacity-80">{fmt(r.totalSales ?? 0)}</span>
              </button>
            ))}
          </div>

          {consolidated && consolidated.openCount > 1 && (
            <div className="rounded-2xl bg-gold/5 border border-gold/20 px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="font-bold text-gold">Consolidado ({consolidated.openCount} cajas abiertas)</div>
              <div className="flex flex-wrap items-center gap-5 text-ivory/80 tabular-nums">
                <span>Ventas totales: <strong className="text-ivory">{fmt(consolidated.totalSales)}</strong> ({consolidated.totalSalesCount})</span>
                <span>Efectivo: <strong className="text-emerald-400">{fmt(consolidated.cashSales)}</strong></span>
                <span>Tarjeta: <strong className="text-ivory">{fmt(consolidated.cardSales)}</strong></span>
                <span>Transf.: <strong className="text-ivory">{fmt(consolidated.transferSales)}</strong></span>
                <span>Esperado en cajas: <strong className="text-gold">{fmt(consolidated.expectedAmount)}</strong></span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Tabs ── */}
      <div className="flex gap-1.5 bg-navy-light border border-ivory/15 rounded-xl p-1 w-fit shadow-xs">
        {(['current', 'history'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-all ${
              tab === t
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-ivory/65 hover:text-ivory hover:bg-white/5'
            }`}
          >
            {t === 'current' ? 'Turno actual' : 'Historial'}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center flex-1">
          <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
        </div>
      ) : tab === 'current' ? (
        /* ── Current register ── */
        register?.status === 'OPEN' ? (
          <div className="flex-1 grid grid-cols-3 gap-4 overflow-auto">

            {/* ── Left: Summary ── */}
            <div className="col-span-1 space-y-3">

              {/* Ventas totales del turno */}
              <div className="bg-navy-light border border-gold/15 rounded-2xl p-4">
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="w-3.5 h-3.5 text-gold" />
                  <p className="text-xs font-semibold text-ivory/50 uppercase tracking-wider">Ventas del turno</p>
                </div>
                <p className="text-2xl font-bold text-gold tabular-nums">{fmt(register.totalSales ?? 0)}</p>
                <p className="text-xs text-ivory/30 mt-1">{register.totalSalesCount ?? 0} transacciones</p>
              </div>

              {/* Desglose por método de pago */}
              <div className="bg-navy-light border border-gold/10 rounded-2xl p-4 space-y-2.5">
                <p className="text-xs font-semibold text-ivory/40 uppercase tracking-wider mb-1">Por método</p>
                {[
                  { key: 'CASH',     label: 'Efectivo',       icon: Banknote,      color: 'text-green-400', bg: 'bg-green-500/10' },
                  { key: 'CARD',     label: 'Tarjeta',        icon: CreditCard,    color: 'text-blue-400',  bg: 'bg-blue-500/10' },
                  { key: 'TRANSFER', label: 'Transferencia',  icon: ArrowLeftRight, color: 'text-purple-400', bg: 'bg-purple-500/10' },
                ].map(({ key, label, icon: Icon, color, bg }) => {
                  const method = register.salesByMethod?.[key as 'CASH'|'CARD'|'TRANSFER'];
                  return (
                    <div key={key} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={`w-6 h-6 ${bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                          <Icon className={`w-3 h-3 ${color}`} />
                        </div>
                        <div>
                          <p className="text-xs text-ivory">{label}</p>
                          <p className="text-[10px] text-ivory/30">{method?.count ?? 0} venta{(method?.count ?? 0) !== 1 ? 's' : ''}</p>
                        </div>
                      </div>
                      <span className={`text-sm font-bold tabular-nums ${color}`}>{fmt(method?.total ?? 0)}</span>
                    </div>
                  );
                })}
              </div>

              {/* Arqueo en tiempo real */}
              <div className="bg-navy-light border border-gold/10 rounded-2xl p-4 space-y-2">
                <p className="text-xs font-semibold text-ivory/40 uppercase tracking-wider mb-1">Caja física</p>
                {[
                  { label: 'Apertura',         value: fmt(register.openingAmount),     muted: true },
                  { label: 'Ventas efectivo',   value: `+${fmt(register.salesByMethod?.CASH.total ?? 0)}`, muted: true },
                  ...(register.movIn ? [{ label: 'Entradas manuales', value: `+${fmt(register.movIn)}`, muted: true }] : []),
                  ...(register.movOut ? [{ label: 'Salidas manuales', value: `-${fmt(register.movOut)}`, muted: true }] : []),
                ].map(({ label, value, muted }) => (
                  <div key={label} className="flex items-center justify-between">
                    <span className="text-xs text-ivory/40">{label}</span>
                    <span className={`text-xs tabular-nums ${muted ? 'text-ivory/60' : 'text-ivory font-bold'}`}>{value}</span>
                  </div>
                ))}
                <div className="border-t border-gold/10 pt-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-ivory">Esperado en caja</span>
                  <span className="text-sm font-bold text-gold tabular-nums">{fmt(liveExpected ?? 0)}</span>
                </div>
              </div>

            </div>

            {/* ── Right: Movements ── */}
            <div className="col-span-2 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-5 py-3 border-b border-gold/10 flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-gold" />
                <span className="text-sm font-semibold text-ivory">Movimientos manuales</span>
                {register.movements.length > 0 && (
                  <span className="ml-auto text-xs text-ivory/30">{register.movements.length} registro{register.movements.length !== 1 ? 's' : ''}</span>
                )}
              </div>
              {register.movements.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-ivory/25 text-sm">Sin movimientos manuales en este turno</div>
              ) : (
                <div className="flex-1 overflow-y-auto divide-y divide-gold/5">
                  {register.movements.map((m) => (
                    <div key={m.id} className="flex items-center justify-between px-5 py-3 hover:bg-white/3 transition-colors">
                      <div className="flex items-center gap-3">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${m.type === 'IN' ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                          {m.type === 'IN' ? <Plus className="w-3.5 h-3.5 text-green-400" /> : <Minus className="w-3.5 h-3.5 text-red-400" />}
                        </div>
                        <div>
                          <p className="text-sm text-ivory">{m.description}</p>
                          <p className="text-xs text-ivory/40">{fmtDate(m.createdAt)}</p>
                        </div>
                      </div>
                      <span className={`text-sm font-bold tabular-nums ${m.type === 'IN' ? 'text-green-400' : 'text-red-400'}`}>
                        {m.type === 'IN' ? '+' : '-'}{fmt(m.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 text-ivory/30">
            <Wallet className="w-14 h-14" />
            <p className="text-base font-medium">No hay caja abierta</p>
            <p className="text-sm">Abrí la caja para comenzar a registrar operaciones</p>
            <button onClick={() => { setOpenModal(true); setApiError(null); }} className="mt-2 flex items-center gap-2 bg-gold hover:bg-gold-light text-navy text-sm font-bold px-5 py-2.5 rounded-xl transition-colors">
              <Unlock className="w-4 h-4" /> Abrir Caja
            </button>
          </div>
        )
      ) : (
        /* ── History ── */
        <div className="flex-1 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          {history.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3 text-ivory/25">
              <ClipboardList className="w-10 h-10" />
              <p className="text-sm">No hay cierres de caja registrados</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gold/10">
                  {['Fecha y horario (Apertura → Cierre)', ...(subscription?.hasHR ? ['Abrió', 'Cerró'] : ['Tipo cierre']), 'Monto apertura', 'Monto cierre', 'Diferencia', 'Ventas'].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-xs font-semibold text-ivory/40 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gold/5">
                {history.map((r) => (
                  <tr key={r.id} className="hover:bg-white/3 transition-colors">
                    <td className="px-5 py-3.5 text-xs">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono font-bold text-ivory">
                          {fmtTime(r.openedAt)} → {r.closedAt ? fmtTime(r.closedAt) : 'Abierta'}
                        </span>
                        <span className="text-[11px] text-ivory/45">
                          {fmtOnlyDate(r.openedAt)}
                          {r.closedAt && fmtOnlyDate(r.closedAt) !== fmtOnlyDate(r.openedAt)
                            ? ` al ${fmtOnlyDate(r.closedAt)}`
                            : ''}
                        </span>
                      </div>
                    </td>
                    {subscription?.hasHR && (
                      <td className="px-5 py-3.5 text-ivory text-xs">
                        <span className="font-medium">{r.openedBy.name}</span>
                        {r.openedBy.role && (
                          <span className="ml-1.5 text-[10px] text-ivory/40">
                            ({r.openedBy.role === 'ADMIN' ? 'Admin' : 'Empleado'})
                          </span>
                        )}
                      </td>
                    )}
                    <td className="px-5 py-3.5 text-xs">
                      {r.closedBy ? (
                        <div>
                          <span className="text-ivory font-medium">{r.closedBy.name}</span>
                          {r.closedBy.role && (
                            <span className="ml-1.5 text-[10px] text-ivory/40">
                              ({r.closedBy.role === 'ADMIN' ? 'Admin' : 'Empleado'})
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/25">
                            Cierre automático
                          </span>
                          {subscription?.hasHR && r.lastActiveCashier && (
                            <p className="text-[10px] text-ivory/45">
                              Último cajero: {r.lastActiveCashier.name}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-ivory tabular-nums">{fmt(r.openingAmount)}</td>
                    <td className="px-5 py-3.5 text-ivory tabular-nums">{fmt(r.closingAmount)}</td>
                    <td className={`px-5 py-3.5 font-bold tabular-nums ${parseFloat(r.difference ?? '0') < 0 ? 'text-red-400' : 'text-green-400'}`}>{fmt(r.difference)}</td>
                    <td className="px-5 py-3.5">
                      <button
                        onClick={() => openRegisterSales(r)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gold/15 hover:bg-gold/25 text-gold border border-gold/30 transition-colors"
                      >
                        Ver ventas
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      )}

      {/* ── Sales breakdown modal ── */}
      {salesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
          <div className="bg-navy-light border border-ivory/15 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-ivory/10 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-ivory">Ventas de la Caja</h3>
                <p className="text-xs text-ivory/55">
                  {fmtDate(salesModal.register.openedAt)} → {salesModal.register.closedAt ? fmtDate(salesModal.register.closedAt) : 'Abierta'} · {salesModal.register.openedBy.name}
                </p>
              </div>
              <button onClick={() => setSalesModal(null)} className="p-2 text-ivory/50 hover:text-ivory hover:bg-white/5 rounded-xl">
                <X className="w-4 h-4" />
              </button>
            </div>

            {salesModal.summary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 px-6 py-3 bg-white/3 border-b border-ivory/10">
                <div><p className="text-[10px] text-ivory/50 uppercase">Total ({salesModal.summary.count})</p><p className="text-sm font-extrabold text-gold tabular-nums">{fmt(salesModal.summary.total)}</p></div>
                <div><p className="text-[10px] text-ivory/50 uppercase">Efectivo</p><p className="text-sm font-bold text-ivory tabular-nums">{fmt(salesModal.summary.cash)}</p></div>
                <div><p className="text-[10px] text-ivory/50 uppercase">Tarjeta</p><p className="text-sm font-bold text-ivory tabular-nums">{fmt(salesModal.summary.card)}</p></div>
                <div><p className="text-[10px] text-ivory/50 uppercase">Transferencia</p><p className="text-sm font-bold text-ivory tabular-nums">{fmt(salesModal.summary.transfer)}</p></div>
              </div>
            )}

            {subscription?.hasHR && salesModal.register.cashierSummary && salesModal.register.cashierSummary.length > 0 && (
              <div className="px-6 py-2.5 bg-navy/40 border-b border-ivory/10 flex flex-wrap items-center gap-2">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-ivory/45">Ventas por cajero:</span>
                {salesModal.register.cashierSummary.map((c) => (
                  <span key={c.name} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-ivory/10 text-[11px] text-ivory">
                    <span className="font-semibold">{c.name}</span>
                    <span className="text-ivory/45">({c.count})</span>
                    <span className="text-gold font-bold tabular-nums">{fmt(c.total)}</span>
                  </span>
                ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-6 space-y-2.5">
              {salesModal.loading ? (
                <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin" /></div>
              ) : salesModal.sales.length === 0 ? (
                <p className="text-sm text-ivory/50 text-center py-10">No hubo ventas registradas en este turno de caja.</p>
              ) : (
                salesModal.sales.map((s) => (
                  <div key={s.id} className="rounded-xl bg-white/5 border border-ivory/10 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold text-gold">
                          {new Date(s.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </span>
                        <span className="text-xs text-ivory/60">· {s.user?.name}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-gold/10 text-gold font-semibold">
                          {s.paymentMethod === 'CASH' ? 'Efectivo' : s.paymentMethod === 'CARD' ? 'Tarjeta' : 'Transferencia'}
                        </span>
                      </div>
                      <span className="text-sm font-extrabold text-ivory tabular-nums">{fmt(s.total)}</span>
                    </div>
                    <div className="text-xs text-ivory/60">
                      {s.items.map((it, idx) => `${it.quantity}× ${it.product.name}`).join(' · ')}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Open modal ── */}
      {openModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">Abrir Caja</h3>
              <button onClick={() => setOpenModal(false)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Puesto / Terminal de Caja *</label>
                <CustomSelect
                  value={selectedTerminalId}
                  onChange={setSelectedTerminalId}
                  placeholder="Seleccionar terminal"
                  options={terminals.map((t) => {
                    const isOpen = openRegisters.some((r) => r.terminalId === t.id);
                    return {
                      value: t.id,
                      label: `${t.name}${isOpen ? ' (Ya abierta)' : ''}`,
                      disabled: isOpen,
                    };
                  })}
                  buttonClassName="bg-navy-light border-gold/15"
                />
                <div className="flex gap-1.5 mt-2">
                  <input
                    value={newTerminalName}
                    onChange={(e) => setNewTerminalName(e.target.value)}
                    placeholder="Nueva terminal (ej: Caja 2, Barra)"
                    className="flex-1 bg-white/5 border border-ivory/10 rounded-xl px-3 py-1.5 text-xs text-ivory placeholder-ivory/30 outline-none focus:border-gold/40"
                  />
                  <button
                    type="button"
                    onClick={handleCreateTerminal}
                    disabled={!newTerminalName.trim()}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-gold disabled:opacity-40"
                  >
                    + Crear
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Monto inicial en caja *</label>
                <DecimalInput min={0} value={openAmount} onChange={(e) => setOpenAmount(e.target.value)}
                  placeholder="0.00" className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Notas <span className="text-ivory/30">(opcional)</span></label>
                <input value={openNotes} onChange={(e) => setOpenNotes(e.target.value)} placeholder="Observaciones..."
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none" />
              </div>
            </div>
            {apiError && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{apiError}</p>}
            <div className="flex gap-2">
              <button onClick={() => setOpenModal(false)} className="flex-1 py-2.5 text-sm text-ivory/50 hover:text-ivory bg-white/5 border border-white/10 rounded-xl">Cancelar</button>
              <button onClick={handleOpen} disabled={saving} className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl">
                {saving ? <div className="w-4 h-4 border-2 border-navy/30 border-t-navy rounded-full animate-spin" /> : <Unlock className="w-4 h-4" />}
                Abrir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Close modal ── */}
      {closeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">Cerrar Caja</h3>
              <button onClick={() => setCloseModal(false)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl"><X className="w-4 h-4" /></button>
            </div>

            {/* Warning banner */}
            <div className="flex items-start gap-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2.5">
              <Lock className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="text-xs text-amber-300/80 space-y-0.5">
                <p className="font-semibold text-amber-400">Esta operación es permanente</p>
                {register && (
                  <p className="font-mono text-[11px] text-amber-200/90">
                    Apertura: {fmtDate(register.openedAt)} · Cierre: {fmtTime(new Date().toISOString())}
                  </p>
                )}
                <p>Se registrarán {register?.totalSalesCount ?? 0} ventas por {fmt(register?.totalSales ?? 0)}. No se puede reabrir el turno.</p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Monto contado en caja *</label>
                <DecimalInput min={0} value={closeAmount} onChange={(e) => setCloseAmount(e.target.value)}
                  placeholder="0.00" className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Notas</label>
                <input value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)} placeholder="Observaciones del cierre..."
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none" />
              </div>
              {register && closeAmount && (
                <div className={`rounded-xl p-3 text-sm ${Number(closeAmount) - Number(register.expectedAmount ?? 0) < 0 ? 'bg-red-500/10 border border-red-500/20 text-red-400' : 'bg-green-500/10 border border-green-500/20 text-green-400'}`}>
                  Diferencia: {fmt(Number(closeAmount) - Number(register.expectedAmount ?? 0))}
                </div>
              )}
            </div>
            {apiError && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{apiError}</p>}
            <div className="flex gap-2">
              <button onClick={() => setCloseModal(false)} className="flex-1 py-2.5 text-sm text-ivory/50 hover:text-ivory bg-white/5 border border-white/10 rounded-xl">Cancelar</button>
              <button onClick={handleClose} disabled={saving || !closeAmount}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-red-500 hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold rounded-xl">
                {saving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Lock className="w-4 h-4" />}
                Cerrar Caja
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Movement modal ── */}
      {movModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">{movModal === 'IN' ? 'Registrar Entrada' : 'Registrar Salida'}</h3>
              <button onClick={() => setMovModal(null)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Monto *</label>
                <DecimalInput min={0} value={movAmount} onChange={(e) => setMovAmount(e.target.value)}
                  placeholder="0.00" className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Descripción *</label>
                <input value={movDesc} onChange={(e) => setMovDesc(e.target.value)}
                  placeholder={movModal === 'IN' ? 'ej: Depósito inicial' : 'ej: Pago proveedor'}
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none" />
              </div>
            </div>
            {apiError && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{apiError}</p>}
            <div className="flex gap-2">
              <button onClick={() => setMovModal(null)} className="flex-1 py-2.5 text-sm text-ivory/50 hover:text-ivory bg-white/5 border border-white/10 rounded-xl">Cancelar</button>
              <button onClick={handleMovement} disabled={saving || !movAmount || !movDesc.trim()}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 disabled:opacity-50 text-white text-sm font-bold rounded-xl ${movModal === 'IN' ? 'bg-green-500 hover:bg-green-600' : 'bg-red-500 hover:bg-red-600'}`}>
                {saving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Check className="w-4 h-4" />}
                Registrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
