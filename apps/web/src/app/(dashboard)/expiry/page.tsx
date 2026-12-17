'use client';

import { useState, useEffect } from 'react';
import {
  AlertTriangle, Calendar, Package, Loader2, CheckCircle2, XCircle, RefreshCw,
  ChevronLeft, ChevronRight, Clock,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface ExpiryBatch {
  id: string;
  productId: string;
  quantity: number;
  remainingQuantity: number;
  unitCost: string;
  expiryDate: string;
  product: { id: string; name: string; sku: string; category: { name: string } };
  purchase: { id: string; supplier: { name: string }; createdAt: string };
}

interface DashboardData {
  today: string;
  expiredCount: number;
  countsByWindow: Record<string, number>;
  totalBatches: number;
  windows: number[];
}

const WINDOW_LABELS: Record<number, string> = {
  7: 'Próximos 7 días',
  15: 'Próximos 15 días',
  30: 'Próximos 30 días',
  60: 'Próximos 60 días',
};

const WINDOW_COLORS: Record<number, { card: string; badge: string; label: string }> = {
  7:  { card: 'bg-rose-500/15 border-2 border-rose-500/50',   badge: 'bg-rose-600 text-white',   label: 'text-rose-400' },
  15: { card: 'bg-orange-500/15 border-2 border-orange-500/50', badge: 'bg-orange-500 text-white', label: 'text-orange-400' },
  30: { card: 'bg-amber-500/15 border-2 border-amber-500/50', badge: 'bg-amber-500 text-white',  label: 'text-amber-400' },
  60: { card: 'bg-sky-500/15 border-2 border-sky-500/50',     badge: 'bg-sky-600 text-white',    label: 'text-sky-400' },
};

export default function ExpiryPage() {
  const { subscription } = useAuth();
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [batches, setBatches] = useState<ExpiryBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedWindow, setSelectedWindow] = useState<number>(60);

  const loadData = async () => {
    setLoading(true);
    try {
      const [dashRes, reportRes] = await Promise.all([
        api.get('/expiry/dashboard'),
        api.get('/expiry/report', { params: { days: selectedWindow, page, limit: 20 } }),
      ]);
      setDashboard(dashRes.data);
      setBatches(reportRes.data.data);
      setTotalPages(reportRes.data.meta.pages);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [page, selectedWindow]);

  const handleCheckNow = async () => {
    try {
      const { data } = await api.post('/expiry/check');
      if (data.generated > 0) {
        loadData();
      }
    } catch { /* ignore */ }
  };

  if (!subscription?.hasExpiry) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs">
          <Calendar className="w-12 h-12 text-ivory/20 mx-auto mb-3" />
          <h2 className="text-ivory font-semibold mb-1">Vencimientos no habilitado</h2>
          <p className="text-ivory/40 text-sm">Actualizá tu plan para acceder al control de vencimientos.</p>
        </div>
      </div>
    );
  }

  const fmtDate = (d: string) => new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  const daysUntil = (dateStr: string) => {
    const diff = new Date(dateStr).getTime() - Date.now();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
            <Calendar className="w-4 h-4 text-gold" /> Control de Vencimientos
          </h2>
          <p className="text-sm text-ivory/40 mt-0.5">Productos próximos a vencer por lote de compra</p>
        </div>
        <button
          onClick={handleCheckNow}
          className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white border border-indigo-700 text-xs font-bold rounded-xl shadow-sm transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Actualizar alertas
        </button>
      </div>

      {dashboard && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-red-500/15 border-2 border-red-500/55 rounded-2xl p-4 flex flex-col justify-between shadow-sm">
            <p className="text-xs font-bold text-red-400 uppercase tracking-wide mb-2">Vencidos</p>
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-0.5 rounded-lg bg-red-600 text-white text-lg font-extrabold tabular-nums">
                {dashboard.expiredCount}
              </span>
              <XCircle className="w-5 h-5 text-red-400" />
            </div>
          </div>
          {dashboard.windows.map((w) => {
            const st = WINDOW_COLORS[w] ?? { card: 'bg-navy-light border-2 border-ivory/20', badge: 'bg-slate-600 text-white', label: 'text-ivory/75' };
            return (
              <button
                key={w}
                onClick={() => setSelectedWindow(w)}
                className={`rounded-2xl p-4 text-left transition-all shadow-sm ${st.card} ${selectedWindow === w ? 'ring-2 ring-indigo-500 scale-[1.01]' : 'opacity-85 hover:opacity-100'}`}
              >
                <p className={`text-xs font-bold uppercase tracking-wide mb-2 ${st.label}`}>{WINDOW_LABELS[w] || `${w}d`}</p>
                <span className={`inline-block px-2.5 py-0.5 rounded-lg text-lg font-extrabold tabular-nums ${st.badge}`}>
                  {dashboard.countsByWindow[`within${w}`] || 0}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-gold/10 flex items-center gap-2">
          <Package className="w-3.5 h-3.5 text-gold/60" />
          <h3 className="text-sm font-semibold text-ivory">Lotes próximos a vencer</h3>
          <span className="text-xs text-ivory/30 ml-auto">
            Dentro de {selectedWindow} días
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 text-gold animate-spin" />
          </div>
        ) : batches.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-2">
            <CheckCircle2 className="w-10 h-10 text-green-400/40" />
            <p className="text-sm text-ivory/30">No hay lotes próximos a vencer</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gold/5 text-xs text-ivory/40 uppercase tracking-wider">
                    <th className="text-left px-5 py-2.5 font-medium">Producto</th>
                    <th className="text-left px-5 py-2.5 font-medium">Lote</th>
                    <th className="text-center px-5 py-2.5 font-medium">Stock</th>
                    <th className="text-center px-5 py-2.5 font-medium">Proveedor</th>
                    <th className="text-right px-5 py-2.5 font-medium">Vencimiento</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => {
                    const remaining = daysUntil(b.expiryDate);
                    const urgencyClass =
                      remaining <= 0 ? 'text-red-400' :
                      remaining <= 7 ? 'text-red-400' :
                      remaining <= 15 ? 'text-amber-400' :
                      remaining <= 30 ? 'text-yellow-400' : 'text-ivory/60';

                    return (
                      <tr key={b.id} className="border-b border-gold/5 hover:bg-white/3 transition-colors">
                        <td className="px-5 py-3">
                          <p className="text-ivory font-medium">{b.product.name}</p>
                          <p className="text-xs text-ivory/30">{b.product.sku}{b.product.category?.name ? ` · ${b.product.category.name}` : ''}</p>
                        </td>
                        <td className="px-5 py-3 text-ivory/50 text-xs">
                          Lote {b.id.slice(-6)}
                        </td>
                        <td className="px-5 py-3 text-center">
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded-lg ${b.remainingQuantity <= 2 ? 'bg-red-500/10 text-red-400' : 'bg-gold/10 text-gold'}`}>
                            {b.remainingQuantity} / {b.quantity}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-ivory/50 text-xs text-center">{b.purchase.supplier.name}</td>
                        <td className="px-5 py-3 text-right">
                          <div className={`flex items-center justify-end gap-1.5 ${urgencyClass}`}>
                            <Clock className="w-3 h-3" />
                            <span className="text-xs font-semibold">
                              {remaining <= 0 ? `Vencido (${fmtDate(b.expiryDate)})` : `${remaining} días`}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 px-5 py-3 border-t border-gold/5">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="p-1.5 text-ivory/30 hover:text-ivory disabled:opacity-20 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs text-ivory/40">{page} de {totalPages}</span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="p-1.5 text-ivory/30 hover:text-ivory disabled:opacity-20 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
