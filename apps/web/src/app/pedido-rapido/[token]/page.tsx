'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import {
  ChefHat, CheckCircle2, Clock, Hand, Loader2, RefreshCw, AlertCircle, UtensilsCrossed,
} from 'lucide-react';
import axios from 'axios';

const API_URL = typeof window !== 'undefined' ? '/backend-api' : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api');

interface ClaimOrderItem {
  name: string;
  quantity: number;
  subtotal: number;
  notes?: string;
}

interface ClaimOrder {
  id: string;
  orderNumber: number;
  tableNumber: string | null;
  customerName: string | null;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  orderType: 'TABLE' | 'TAKEAWAY' | 'DELIVERY';
  status: 'PENDING' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
  items: ClaimOrderItem[];
  total: number;
  notes: string | null;
  claimedByName: string | null;
  claimedAt: string | null;
  createdAt: string;
  tenantName: string;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function PedidoRapidoPage() {
  const params = useParams();
  const token = String(params.token || '');

  const [order, setOrder] = useState<ClaimOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [employeeName, setEmployeeName] = useState('');
  const [acting, setActing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('sm_staff_name');
      if (saved) setEmployeeName(saved);
    } catch {}
  }, []);

  const loadOrder = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await axios.get<ClaimOrder>(`${API_URL}/menu/public/claim/${token}`);
      setOrder(data);
      setError(null);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Pedido no encontrado');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadOrder();
    const t = setInterval(() => loadOrder(true), 8000);
    return () => clearInterval(t);
  }, [loadOrder]);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = employeeName.trim();
    if (clean.length < 2) return;
    setActing(true);
    setFeedback(null);
    try {
      localStorage.setItem('sm_staff_name', clean);
      await axios.post(`${API_URL}/menu/public/claim/${token}`, { employeeName: clean });
      setFeedback({ type: 'ok', text: `¡Pedido tomado por ${clean}! Ya avisamos al resto del equipo por WhatsApp.` });
      await loadOrder(true);
    } catch (err: any) {
      const msg = err?.response?.data?.error || 'No se pudo tomar el pedido';
      setFeedback({ type: 'warn', text: msg });
      await loadOrder(true);
    } finally {
      setActing(false);
    }
  };

  const handleStatus = async (status: 'READY' | 'DELIVERED') => {
    setActing(true);
    try {
      await axios.patch(`${API_URL}/menu/public/claim/${token}/status`, { status });
      setFeedback({
        type: 'ok',
        text: status === 'READY' ? 'Marcado como LISTO. Avisamos al equipo.' : 'Pedido marcado como ENTREGADO.',
      });
      await loadOrder(true);
    } catch {
      setFeedback({ type: 'warn', text: 'Error al actualizar el estado' });
    } finally {
      setActing(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center p-4">
        <Loader2 className="w-8 h-8 text-gold animate-spin" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center p-6 text-center">
        <div className="max-w-sm space-y-3">
          <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
          <h1 className="text-lg font-bold text-ivory">No pudimos abrir este pedido</h1>
          <p className="text-sm text-ivory/50">{error}</p>
        </div>
      </div>
    );
  }

  const modeLabel =
    order.orderType === 'TABLE'
      ? `Mesa ${order.tableNumber || 'S/N'}`
      : order.orderType === 'DELIVERY'
        ? 'Delivery'
        : 'Retiro en local';

  const isPending = order.status === 'PENDING' && !order.claimedAt;

  return (
    <div className="min-h-screen bg-navy text-ivory p-4 flex items-center justify-center">
      <div className="w-full max-w-md bg-navy-light border border-gold/20 rounded-3xl p-5 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-ivory/50 flex items-center gap-1.5">
              <UtensilsCrossed className="w-3.5 h-3.5 text-gold" /> {order.tenantName}
            </p>
            <h1 className="text-2xl font-extrabold text-ivory mt-0.5">
              Pedido <span className="text-gold">#{order.orderNumber}</span>
            </h1>
            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-lg bg-gold/15 border border-gold/30 text-gold text-xs font-bold">
                {modeLabel}
              </span>
              {order.customerName && (
                <span className="text-xs text-ivory/70">👤 {order.customerName}</span>
              )}
            </div>
            {(order.customerPhone || order.deliveryAddress) && (
              <div className="mt-1.5 space-y-0.5 text-xs">
                {order.customerPhone && (
                  <a
                    href={`https://wa.me/${order.customerPhone.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-emerald-400 hover:underline"
                  >
                    📱 {order.customerPhone}
                  </a>
                )}
                {order.deliveryAddress && (
                  <p className="text-sky-300">📍 {order.deliveryAddress}</p>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => loadOrder(true)}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-ivory/60 hover:text-gold"
            title="Actualizar"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {/* Estado actual / Quién lo tomó */}
        {order.status === 'CANCELLED' ? (
          <div className="p-3.5 rounded-2xl bg-red-500/15 border border-red-500/35 flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0" />
            <p className="text-sm font-bold text-red-300">Pedido cancelado</p>
          </div>
        ) : order.status === 'DELIVERED' ? (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-emerald-300">Pedido ya entregado</p>
              {order.claimedByName && (
                <p className="text-xs text-ivory/65 mt-0.5">Preparado por {order.claimedByName}</p>
              )}
            </div>
          </div>
        ) : order.claimedByName || order.status === 'PREPARING' || order.status === 'READY' ? (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-emerald-300">
                {order.claimedByName ? `Pedido tomado por ${order.claimedByName}` : 'Pedido en curso (desde el local)'}
              </p>
              <p className="text-xs text-ivory/65 mt-0.5">
                Estado actual:{' '}
                <strong>
                  {order.status === 'PREPARING' ? 'En preparación' : 'Listo para entregar'}
                </strong>
              </p>
            </div>
          </div>
        ) : (
          <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center gap-2.5">
            <Clock className="w-5 h-5 text-amber-400 flex-shrink-0" />
            <p className="text-xs font-semibold text-amber-200">
              Pendiente — Nadie tomó este pedido todavía
            </p>
          </div>
        )}

        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Detalle de platos */}
        <div className="bg-navy/70 border border-ivory/10 rounded-2xl p-4 space-y-2.5">
          {order.items.map((it, i) => (
            <div key={i} className="border-b border-ivory/5 last:border-0 pb-2 last:pb-0">
              <div className="flex justify-between gap-2 text-sm">
                <span className="font-semibold text-ivory">
                  <span className="text-gold mr-1">{it.quantity}×</span> {it.name}
                </span>
                <span className="text-ivory/60 tabular-nums">{fmtARS(it.subtotal)}</span>
              </div>
              {it.notes && (
                <p className="text-xs text-amber-300 mt-1 bg-amber-500/10 px-2 py-1 rounded-lg">
                  ⚠ {it.notes}
                </p>
              )}
            </div>
          ))}
          {order.notes && (
            <p className="text-xs text-amber-300 bg-amber-500/10 rounded-xl px-3 py-2">
              Nota general: {order.notes}
            </p>
          )}
          <div className="flex justify-between pt-2 border-t border-ivory/10">
            <span className="text-xs text-ivory/50">Total</span>
            <span className="text-base font-extrabold text-gold tabular-nums">{fmtARS(order.total)}</span>
          </div>
        </div>

        {/* Acción principal */}
        {isPending ? (
          <form onSubmit={handleClaim} className="space-y-3">
            <div>
              <label className="block text-xs text-ivory/60 mb-1">Tu nombre (se guarda en tu celular)</label>
              <input
                required
                value={employeeName}
                onChange={(e) => setEmployeeName(e.target.value)}
                placeholder="Ej: Lucas, Sofía, Cocina 1..."
                className="w-full px-4 py-3 bg-navy border border-gold/25 focus:border-gold rounded-xl text-sm text-ivory outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={acting || employeeName.trim().length < 2}
              className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-navy font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-40 transition-colors"
            >
              {acting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Hand className="w-4 h-4" />}
              Tomar este pedido (Yo lo preparo)
            </button>
          </form>
        ) : order.status === 'PREPARING' ? (
          <button
            type="button"
            disabled={acting}
            onClick={() => handleStatus('READY')}
            className="w-full py-3.5 rounded-2xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
          >
            {acting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChefHat className="w-4 h-4" />}
            Marcar Listo para entregar
          </button>
        ) : order.status === 'READY' ? (
          <button
            type="button"
            disabled={acting}
            onClick={() => handleStatus('DELIVERED')}
            className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-navy font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
          >
            {acting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            Marcar Entregado
          </button>
        ) : null}
      </div>
    </div>
  );
}
