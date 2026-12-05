'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  UtensilsCrossed, QrCode, RefreshCw, CheckCircle2, ChefHat,
  Bell, DollarSign, ExternalLink, Copy, Printer, XCircle, Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface MenuOrder {
  id: string;
  orderNumber: number;
  tableNumber: string | null;
  customerName: string | null;
  orderType: 'TABLE' | 'TAKEAWAY' | 'DELIVERY';
  status: 'PENDING' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
  items: Array<{ productId: string; name: string; quantity: number; unitPrice: number; subtotal: number }>;
  total: string;
  notes: string | null;
  saleId: string | null;
  createdAt: string;
}

const STATUS_META: Record<MenuOrder['status'], { label: string; cls: string }> = {
  PENDING:   { label: 'Nuevo pedido',   cls: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  PREPARING: { label: 'En preparación', cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  READY:     { label: 'Listo',          cls: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
  DELIVERED: { label: 'Cobrado',        cls: 'bg-ivory/10 text-ivory/60 border-ivory/15' },
  CANCELLED: { label: 'Cancelado',      cls: 'bg-red-500/15 text-red-400 border-red-500/30' },
};

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

export default function CartaAdminPage() {
  const { tenant } = useAuth();
  const [tab, setTab] = useState<'orders' | 'qr'>('orders');
  const [orders, setOrders] = useState<MenuOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableCount, setTableCount] = useState(8);
  const [chargingId, setChargingId] = useState<string | null>(null);
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const loadOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await api.get<MenuOrder[]>('/menu/orders');
      setOrders(data);
    } catch {
      if (!silent) toast.error('Error al cargar pedidos de la carta');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
    const t = setInterval(() => loadOrders(true), 8000);
    return () => clearInterval(t);
  }, [loadOrders]);

  const updateStatus = async (id: string, status: MenuOrder['status']) => {
    try {
      await api.patch(`/menu/orders/${id}/status`, { status });
      toast.success(`Pedido actualizado a "${STATUS_META[status].label}"`);
      loadOrders(true);
    } catch {
      toast.error('Error al cambiar estado');
    }
  };

  const handleChargeOrder = async (order: MenuOrder, paymentMethod: 'CASH' | 'CARD' | 'TRANSFER') => {
    setChargingId(order.id);
    try {
      await api.post(`/menu/orders/${order.id}/convert-sale`, { paymentMethod });
      toast.success(`Pedido #${order.orderNumber} cobrado y registrado en Ventas/Caja`);
      loadOrders(true);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al cobrar';
      toast.error(msg);
    } finally {
      setChargingId(null);
    }
  };

  const baseCartaUrl = tenant?.slug ? `${origin}/carta/${tenant.slug}` : '';
  const pendingCount = orders.filter((o) => o.status === 'PENDING').length;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-ivory flex items-center gap-2">
            <UtensilsCrossed className="w-5 h-5 text-gold" />
            Carta Digital &amp; Pedidos de Mesas
          </h2>
          <p className="text-sm text-ivory/60 mt-0.5">
            Tus clientes escanean el QR, piden desde su celular y el pedido llega acá sincronizado con Caja y Stock.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {baseCartaUrl && (
            <a
              href={baseCartaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
            >
              <ExternalLink className="w-3.5 h-3.5 text-gold" /> Ver Carta Pública
            </a>
          )}
          <button
            onClick={() => loadOrders()}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-gold"
            title="Actualizar pedidos"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        <button
          onClick={() => setTab('orders')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all',
            tab === 'orders'
              ? 'bg-gold/15 text-gold border-gold/35'
              : 'bg-navy-light text-ivory/60 border-ivory/10 hover:text-ivory',
          )}
        >
          <Bell className="w-4 h-4" />
          Pedidos en Vivo
          {pendingCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-gold text-navy text-[10px] font-extrabold">
              {pendingCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('qr')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all',
            tab === 'qr'
              ? 'bg-gold/15 text-gold border-gold/35'
              : 'bg-navy-light text-ivory/60 border-ivory/10 hover:text-ivory',
          )}
        >
          <QrCode className="w-4 h-4" />
          Códigos QR de Mesas
        </button>
      </div>

      {/* TAB: PEDIDOS EN VIVO */}
      {tab === 'orders' && (
        loading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-gold" /></div>
        ) : orders.length === 0 ? (
          <div className="rounded-2xl bg-navy-light border border-ivory/10 p-10 text-center">
            <UtensilsCrossed className="w-10 h-10 text-gold/40 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-ivory">Todavía no hay pedidos desde la Carta QR</h3>
            <p className="text-sm text-ivory/55 mt-1">
              Compartí el enlace o imprimí los QR desde la pestaña &quot;Códigos QR de Mesas&quot; para recibir pedidos en vivo.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {orders.map((order) => {
              const meta = STATUS_META[order.status];
              return (
                <div
                  key={order.id}
                  className={clsx(
                    'rounded-2xl bg-navy-light border p-5 flex flex-col justify-between gap-4',
                    order.status === 'PENDING' ? 'border-amber-500/40 shadow-lg shadow-amber-500/5' : 'border-ivory/10',
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-extrabold text-ivory">Pedido #{order.orderNumber}</span>
                          {order.tableNumber && (
                            <span className="px-2 py-0.5 rounded-lg bg-gold/15 text-gold text-xs font-bold">
                              Mesa {order.tableNumber}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ivory/50 mt-0.5">
                          {new Date(order.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                          {order.customerName ? ` · ${order.customerName}` : ''}
                          {order.orderType === 'TAKEAWAY' ? ' · Retiro' : order.orderType === 'DELIVERY' ? ' · Delivery' : ''}
                        </p>
                      </div>
                      <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${meta.cls}`}>
                        {meta.label}
                      </span>
                    </div>

                    <div className="space-y-1.5 border-y border-ivory/10 py-3">
                      {order.items.map((it, idx) => (
                        <div key={idx} className="flex justify-between text-xs">
                          <span className="text-ivory font-medium">{it.quantity}× {it.name}</span>
                          <span className="text-ivory/60 tabular-nums">{fmtARS(it.subtotal)}</span>
                        </div>
                      ))}
                    </div>

                    {order.notes && (
                      <p className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                        Nota: {order.notes}
                      </p>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="text-xs text-ivory/55">Total</span>
                      <span className="text-lg font-extrabold text-gold tabular-nums">{fmtARS(order.total)}</span>
                    </div>
                  </div>

                  {/* Acciones de cocina y cobro */}
                  {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
                    <div className="space-y-2 pt-2 border-t border-ivory/10">
                      <div className="grid grid-cols-2 gap-2">
                        {order.status === 'PENDING' && (
                          <button
                            onClick={() => updateStatus(order.id, 'PREPARING')}
                            className="py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-400 text-xs font-bold inline-flex items-center justify-center gap-1"
                          >
                            <ChefHat className="w-3.5 h-3.5" /> Preparar
                          </button>
                        )}
                        {order.status !== 'READY' && (
                          <button
                            onClick={() => updateStatus(order.id, 'READY')}
                            className="py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-500 text-xs font-bold inline-flex items-center justify-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Listo
                          </button>
                        )}
                        <button
                          onClick={() => updateStatus(order.id, 'CANCELLED')}
                          className="py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 text-xs font-semibold inline-flex items-center justify-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Cancelar
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {([
                          { m: 'CASH', l: 'Efectivo' },
                          { m: 'CARD', l: 'Tarjeta' },
                          { m: 'TRANSFER', l: 'Transf.' },
                        ] as const).map((pm) => (
                          <button
                            key={pm.m}
                            disabled={chargingId === order.id}
                            onClick={() => handleChargeOrder(order, pm.m)}
                            className="py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-[11px] font-extrabold inline-flex items-center justify-center gap-1 disabled:opacity-50"
                          >
                            <DollarSign className="w-3 h-3" /> {pm.l}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {/* TAB: CÓDIGOS QR POR MESA */}
      {tab === 'qr' && baseCartaUrl && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-ivory">Link directo de tu Carta Digital</h3>
              <p className="text-xs text-gold font-mono break-all">{baseCartaUrl}</p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <label className="text-xs text-ivory/60">Mesas:</label>
              <input
                type="number"
                min={1}
                max={40}
                value={tableCount}
                onChange={(e) => setTableCount(Math.max(1, Math.min(40, Number(e.target.value) || 1)))}
                className="w-16 bg-white/5 border border-ivory/15 rounded-xl px-2.5 py-1.5 text-sm text-ivory text-center"
              />
              <button
                onClick={() => { navigator.clipboard.writeText(baseCartaUrl); toast.success('Link copiado'); }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
              >
                <Copy className="w-3.5 h-3.5" /> Copiar
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gold text-navy text-xs font-bold"
              >
                <Printer className="w-3.5 h-3.5" /> Imprimir QRs
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {Array.from({ length: tableCount }, (_, idx) => idx + 1).map((mesa) => {
              const url = `${baseCartaUrl}?mesa=${mesa}`;
              const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`;
              return (
                <div key={mesa} className="rounded-2xl bg-navy-light border border-ivory/10 p-4 flex flex-col items-center text-center gap-2.5">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-gold">Mesa {mesa}</span>
                  <div className="bg-white p-2.5 rounded-xl">
                    <img src={qrSrc} alt={`QR Mesa ${mesa}`} width={140} height={140} className="block" />
                  </div>
                  <p className="text-[11px] text-ivory/55">{tenant?.name}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
