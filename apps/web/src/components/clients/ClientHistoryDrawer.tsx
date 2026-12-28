'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  X, Award, Gift, Plus, Minus, Loader2, History, ShoppingCart,
  QrCode, Sliders, RotateCcw, Wallet, AlertTriangle, ShoppingBag,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

const ClientQuickOrderModal = dynamic(() => import('./ClientQuickOrderModal'), { ssr: false });

interface LedgerEntry {
  id: string;
  orderRef: string | null;
  source: string;
  type: string;
  pointsDelta: number;
  balanceAfter: number;
  description: string;
  createdAt: string;
}

interface ClientLedgerResponse {
  client: {
    id: string;
    customerCode: string | null;
    name: string;
    phone: string | null;
    email: string | null;
    document: string | null;
    pointsBalance: number;
    source: string;
  };
  pointsLabel: string;
  programEnabled: boolean;
  availableRewards: Array<{ id: string; name: string; pointsCost: number }>;
  ledger: LedgerEntry[];
  sales: Array<{
    id: string;
    total: number;
    paymentMethod: string;
    pointsEarned: number;
    pointsRedeemed: number;
    rewardAppliedName: string | null;
    createdAt: string;
  }>;
  menuOrders: Array<{
    id: string;
    orderNumber: number;
    total: number;
    status: string;
    orderType: string;
    pointsEarned: number;
    pointsAwarded: boolean;
    createdAt: string;
  }>;
}

interface ClientHistoryDrawerProps {
  clientId: string;
  onClose: () => void;
  onPointsChanged?: () => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', {
    day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
  });

export default function ClientHistoryDrawer({ clientId, onClose, onPointsChanged }: ClientHistoryDrawerProps) {
  const { user, tenant, subscription } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [data, setData] = useState<ClientLedgerResponse | null>(null);
  const [creditData, setCreditData] = useState<{
    id: string;
    balance: number;
    limit: number;
    updatedAt: string;
    movements: Array<{ id: string; type: string; amount: number; description: string | null; saleId: string | null; createdAt: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'ledger' | 'purchases'>('ledger');
  const [quickOrderOpen, setQuickOrderOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);

  // Ajuste manual
  const [adjMode, setAdjMode] = useState<'add' | 'sub'>('add');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ledgerRes, clientRes] = await Promise.all([
        api.get<ClientLedgerResponse>(`/loyalty/clients/${clientId}/ledger`),
        api.get<any>(`/clients/${clientId}`).catch(() => ({ data: null })),
      ]);
      setData(ledgerRes.data);
      if (!ledgerRes.data.programEnabled) {
        setTab('purchases');
      }
      const ca = clientRes.data?.creditAccount;
      if (ca) {
        setCreditData({
          id: ca.id,
          balance: Number(ca.balance ?? 0),
          limit: Number(ca.limit ?? 0),
          updatedAt: ca.updatedAt,
          movements: Array.isArray(ca.movements)
            ? ca.movements.map((m: any) => ({
                id: m.id,
                type: m.type,
                amount: Number(m.amount ?? 0),
                description: m.description ?? null,
                saleId: m.saleId ?? null,
                createdAt: m.createdAt,
              }))
            : [],
        });
      } else {
        setCreditData(null);
      }
    } catch {
      toast.error('No se pudo cargar el historial del cliente');
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  const handleCreditPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseFloat(payAmount.replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) {
      toast.warning('Ingresá un monto válido mayor a 0');
      return;
    }
    setPaying(true);
    try {
      await api.post(`/credit-accounts/${clientId}/payment`, {
        amount: num,
        method: payMethod,
        notes: payNotes.trim() || 'Pago parcial desde ficha de cliente',
      });
      toast.success(`Pago de ${fmtARS(num)} registrado`);
      setPayAmount('');
      setPayNotes('');
      await load();
      onPointsChanged?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo registrar el pago');
    } finally {
      setPaying(false);
    }
  };

  useEffect(() => {
    load();
  }, [load]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Math.floor(Number(adjAmount) || 0);
    if (num <= 0) {
      toast.error('Ingresá una cantidad válida mayor a 0');
      return;
    }
    if (adjReason.trim().length < 3) {
      toast.error('El motivo es obligatorio (mínimo 3 caracteres)');
      return;
    }
    setAdjusting(true);
    try {
      const pointsDelta = adjMode === 'add' ? num : -num;
      await api.post(`/loyalty/clients/${clientId}/adjust`, {
        pointsDelta,
        reason: adjReason.trim(),
      });
      toast.success('Ajuste de puntos registrado');
      setAdjAmount('');
      setAdjReason('');
      await load();
      onPointsChanged?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al ajustar puntos');
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center sm:justify-end bg-black/75 backdrop-blur-sm p-3 sm:p-0"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-xl h-[92vh] sm:h-full bg-navy border border-gold/20 sm:border-y-0 sm:border-r-0 sm:rounded-none rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-scale-in">
        {/* Header */}
        <div className="px-5 py-4 bg-navy-light border-b border-ivory/10 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-ivory truncate">{data?.client.name ?? 'Cargando...'}</h3>
              {data?.client.customerCode && (
                <span className="px-2 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-[10px] font-mono text-ivory/65">
                  {data.client.customerCode}
                </span>
              )}
            </div>
            <p className="text-xs text-ivory/45 truncate mt-0.5">
              {[data?.client.phone, data?.client.document].filter(Boolean).join(' · ') || 'Sin contacto cargado'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-ivory/45 hover:text-ivory hover:bg-white/5 transition-colors shrink-0"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading || !data ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-gold" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Acción principal: Venta / Pedido directo sin entrar al POS */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-2xl bg-gold/10 border border-gold/30">
              <div className="min-w-0">
                <p className="text-xs font-bold text-gold">Operación directa sobre {data.client.name}</p>
                <p className="text-[11px] text-ivory/60">Creá un pedido a depósito o cerrá una venta con Proforma sin abrir el POS.</p>
              </div>
              <button
                type="button"
                onClick={() => setQuickOrderOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold shrink-0"
              >
                <ShoppingBag className="w-3.5 h-3.5" /> Nueva Venta / Pedido
              </button>
            </div>

            {/* Cuenta Corriente integrada directamente en Clientes */}
            {subscription?.hasCreditAccount && (
              <div className="rounded-2xl bg-navy-light border border-ivory/15 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-amber-400" />
                    <div>
                      <p className="text-[11px] uppercase tracking-wider font-semibold text-ivory/50">
                        Cuenta Corriente / Deuda actual
                      </p>
                      <p className={`text-xl font-extrabold tabular-nums ${(creditData?.balance ?? 0) > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
                        {fmtARS(creditData?.balance ?? 0)}
                      </p>
                    </div>
                  </div>
                  {(() => {
                    const bal = creditData?.balance ?? 0;
                    if (bal <= 0) return <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300">Al día</span>;
                    const maxAmt = tenant?.creditAlertMaxAmount != null ? Number(tenant.creditAlertMaxAmount) : null;
                    const alertDays = tenant?.creditAlertDays ?? null;
                    const oldestCharge = creditData?.movements.filter((m) => m.type === 'CHARGE').slice(-1)[0];
                    const daysOld = oldestCharge ? Math.floor((Date.now() - new Date(oldestCharge.createdAt).getTime()) / 86_400_000) : 0;
                    const isOverAmount = maxAmt != null && maxAmt > 0 && bal >= maxAmt;
                    const isOverDays = alertDays != null && alertDays > 0 && daysOld >= alertDays;
                    if (isOverAmount || isOverDays) {
                      return (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-[10px] font-bold text-red-300">
                          <AlertTriangle className="w-3 h-3" />
                          Morosidad{isOverDays ? ` (${daysOld}d)` : ''}{isOverAmount ? ' · Supera tope' : ''}
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>

                {creditData && creditData.balance > 0 && (
                  <form onSubmit={handleCreditPayment} className="pt-2.5 border-t border-ivory/10 space-y-2">
                    <p className="text-[11px] font-semibold text-ivory/70">Registrar pago parcial o total</p>
                    <div className="flex flex-wrap gap-1.5">
                      <input
                        type="number"
                        min="1"
                        step="any"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        placeholder={`Monto (máx ${Math.round(creditData.balance)})`}
                        className="w-36 bg-navy border border-ivory/15 focus:border-gold rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none"
                      />
                      {(['CASH', 'TRANSFER', 'CARD'] as const).map((pm) => (
                        <button
                          key={pm}
                          type="button"
                          onClick={() => setPayMethod(pm)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${
                            payMethod === pm ? 'bg-gold text-navy border-gold' : 'bg-navy border-ivory/15 text-ivory/65'
                          }`}
                        >
                          {pm === 'CASH' ? 'Efectivo' : pm === 'TRANSFER' ? 'Transf.' : 'Tarjeta'}
                        </button>
                      ))}
                      <button
                        type="submit"
                        disabled={paying || !payAmount}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy text-xs font-extrabold disabled:opacity-40"
                      >
                        {paying ? '...' : 'Registrar pago'}
                      </button>
                    </div>
                  </form>
                )}

                {creditData && creditData.movements.length > 0 && (
                  <div className="pt-2 border-t border-ivory/10 space-y-1 max-h-36 overflow-y-auto">
                    {creditData.movements.slice(0, 8).map((m) => (
                      <div key={m.id} className="flex items-center justify-between text-[11px] gap-2">
                        <span className="text-ivory/70 truncate">
                          <span className={m.type === 'CHARGE' ? 'text-amber-300 font-bold' : 'text-emerald-300 font-bold'}>
                            {m.type === 'CHARGE' ? 'Cargo' : 'Pago'}
                          </span>
                          {' · '}{m.description || 'Movimiento'} <span className="text-ivory/35">({fmtDate(m.createdAt)})</span>
                        </span>
                        <span className={`font-bold tabular-nums shrink-0 ${m.type === 'CHARGE' ? 'text-amber-300' : 'text-emerald-300'}`}>
                          {m.type === 'CHARGE' ? '+' : '-'}{fmtARS(m.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tarjeta de saldo + recompensas disponibles (solo si el Programa de Puntos está activo) */}
            {data.programEnabled && (
            <>
            <div className="rounded-2xl bg-gradient-to-br from-gold/12 via-navy-light to-navy-light border border-gold/25 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-gold/15 border border-gold/35 flex items-center justify-center">
                    <Award className="w-5 h-5 text-gold" />
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider font-semibold text-ivory/50">
                      Saldo actual ({data.pointsLabel})
                    </p>
                    <p className="text-2xl font-extrabold text-gold tabular-nums">
                      {data.client.pointsBalance} <span className="text-xs font-semibold text-ivory/60">{data.pointsLabel}</span>
                    </p>
                  </div>
                </div>
                {data.client.source === 'QR_MENU' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/30 text-[10px] font-bold text-sky-300">
                    <QrCode className="w-3 h-3" /> Alta por Carta QR
                  </span>
                )}
              </div>

              {data.availableRewards.length > 0 && (
                <div className="pt-2.5 border-t border-gold/15 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 mr-1">
                    <Gift className="w-3.5 h-3.5" /> Canjeables ahora:
                  </span>
                  {data.availableRewards.map((rw) => (
                    <span
                      key={rw.id}
                      className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-200"
                    >
                      {rw.name} ({rw.pointsCost} pts)
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Ajuste manual de puntos (solo Admin) */}
            {isAdmin && (
              <form onSubmit={handleAdjust} className="rounded-2xl bg-navy-light border border-ivory/10 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-ivory/80">
                  <Sliders className="w-3.5 h-3.5 text-gold" />
                  Ajuste manual de {data.pointsLabel.toLowerCase()}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-4 grid grid-cols-2 gap-1 bg-navy rounded-xl p-1 border border-ivory/10">
                    <button
                      type="button"
                      onClick={() => setAdjMode('add')}
                      className={`py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                        adjMode === 'add' ? 'bg-emerald-500/20 text-emerald-300' : 'text-ivory/50'
                      }`}
                    >
                      <Plus className="w-3 h-3" /> Sumar
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjMode('sub')}
                      className={`py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                        adjMode === 'sub' ? 'bg-red-500/20 text-red-300' : 'text-ivory/50'
                      }`}
                    >
                      <Minus className="w-3 h-3" /> Restar
                    </button>
                  </div>
                  <input
                    type="number"
                    min={1}
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    placeholder="Cant."
                    className="sm:col-span-3 bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                  <input
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    placeholder="Motivo obligatorio (ej: Promo cumpleaños)..."
                    className="sm:col-span-5 bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={adjusting || !adjAmount || adjReason.trim().length < 3}
                    className="px-4 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-40 transition-colors inline-flex items-center gap-1.5"
                  >
                    {adjusting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Aplicar ajuste
                  </button>
                </div>
              </form>
            )}
            </>
            )}

            {/* Tabs Historial de Puntos vs Compras/Pedidos */}
            <div className="flex gap-2">
              {data.programEnabled && (
                <button
                  type="button"
                  onClick={() => setTab('ledger')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition-colors ${
                    tab === 'ledger'
                      ? 'bg-gold/15 border-gold/40 text-gold'
                      : 'bg-navy-light border-ivory/10 text-ivory/55 hover:text-ivory'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  Movimientos de puntos ({data.ledger.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab('purchases')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition-colors ${
                  tab === 'purchases'
                    ? 'bg-gold/15 border-gold/40 text-gold'
                    : 'bg-navy-light border-ivory/10 text-ivory/55 hover:text-ivory'
                }`}
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                Compras y Pedidos ({data.sales.length + data.menuOrders.length})
              </button>
            </div>

            {tab === 'ledger' ? (
              data.ledger.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-ivory/15 py-10 text-center text-xs text-ivory/40">
                  Todavía no hay movimientos de puntos registrados para este cliente.
                </div>
              ) : (
                <div className="divide-y divide-ivory/8 rounded-2xl border border-ivory/10 bg-navy-light overflow-hidden">
                  {data.ledger.map((row) => {
                    const isPositive = row.pointsDelta > 0;
                    return (
                      <div key={row.id} className="px-4 py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-ivory">{row.description}</span>
                            <span className="px-1.5 py-0.5 rounded bg-white/5 border border-ivory/10 text-[10px] font-semibold text-ivory/55">
                              {row.source === 'QR_MENU' ? 'Carta QR' : row.source === 'MANUAL' ? 'Manual' : 'POS'}
                            </span>
                            {row.type === 'REVERSAL' && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-500/15 text-[10px] font-semibold text-red-300">
                                <RotateCcw className="w-2.5 h-2.5" /> Reversión
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-ivory/40">
                            {fmtDate(row.createdAt)}{row.orderRef ? ` · ${row.orderRef}` : ''} · Saldo luego: {row.balanceAfter}
                          </p>
                        </div>
                        <span
                          className={`text-sm font-extrabold tabular-nums shrink-0 ${
                            isPositive ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                        >
                          {isPositive ? `+${row.pointsDelta}` : row.pointsDelta}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="space-y-3">
                {data.sales.length === 0 && data.menuOrders.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-ivory/15 py-10 text-center text-xs text-ivory/40">
                    Todavía no hay compras ni pedidos vinculados a este cliente.
                  </div>
                ) : (
                  <div className="divide-y divide-ivory/8 rounded-2xl border border-ivory/10 bg-navy-light overflow-hidden">
                    {[
                      ...data.sales.map((s) => ({
                        key: `sale-${s.id}`,
                        date: s.createdAt,
                        title: `Venta POS #${s.id.slice(-6).toUpperCase()}`,
                        source: 'POS',
                        total: s.total,
                        pointsEarned: s.pointsEarned,
                        pointsRedeemed: s.pointsRedeemed,
                        extra: s.rewardAppliedName ? `Canje: ${s.rewardAppliedName}` : s.paymentMethod,
                      })),
                      ...data.menuOrders.map((o) => ({
                        key: `qr-${o.id}`,
                        date: o.createdAt,
                        title: `Pedido Carta QR #${String(o.orderNumber).padStart(3, '0')}`,
                        source: 'QR',
                        total: o.total,
                        pointsEarned: o.pointsEarned,
                        pointsRedeemed: 0,
                        extra: o.status,
                      })),
                    ]
                      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                      .map((item) => (
                        <div key={item.key} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-ivory truncate">{item.title}</p>
                            <p className="text-[11px] text-ivory/45">
                              {fmtDate(item.date)} · {item.extra}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-extrabold text-gold tabular-nums">{fmtARS(item.total)}</p>
                            {(item.pointsEarned > 0 || item.pointsRedeemed > 0) && (
                              <p className="text-[10px] font-semibold">
                                {item.pointsEarned > 0 && <span className="text-emerald-400">+{item.pointsEarned} pts </span>}
                                {item.pointsRedeemed > 0 && <span className="text-amber-300">-{item.pointsRedeemed} pts</span>}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {quickOrderOpen && data && (
        <ClientQuickOrderModal
          client={{
            id: data.client.id,
            name: data.client.name,
            phone: data.client.phone,
            document: data.client.document,
          }}
          onClose={() => setQuickOrderOpen(false)}
          onSuccess={() => {
            load();
            onPointsChanged?.();
          }}
        />
      )}
    </div>
  );
}
