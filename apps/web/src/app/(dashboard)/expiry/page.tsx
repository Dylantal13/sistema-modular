'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Calendar, Package, Loader2, CheckCircle2, RefreshCw,
  ChevronLeft, ChevronRight, Plus, X, Check, AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface ExpiryBatch {
  id: string;
  productId: string;
  quantity: number;
  remainingQuantity: number;
  unitCost: string;
  lotNumber?: string | null;
  expiryDate: string;
  product: { id: string; name: string; sku: string | null; category: { name: string } | null };
  purchase: { id: string; supplier: { name: string }; createdAt: string };
}

interface DashboardData {
  today: string;
  expiredCount: number;
  countsByWindow: Record<string, number>;
  totalBatches: number;
  windows: number[];
}

interface LiteProduct {
  id: string;
  name: string;
  sku?: string | null;
  unit?: string;
}

const WINDOW_TABS: Array<{ days: number; label: string; shortLabel: string }> = [
  { days: 7,  label: '7 días',  shortLabel: '7d' },
  { days: 15, label: '15 días', shortLabel: '15d' },
  { days: 30, label: '30 días', shortLabel: '30d' },
  { days: 60, label: '60 días', shortLabel: '60d' },
];

export default function ExpiryPage() {
  const { subscription, user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [batches, setBatches] = useState<ExpiryBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedWindow, setSelectedWindow] = useState<number>(60);

  // Modal de carga directa de lote / vencimiento
  const [addOpen, setAddOpen] = useState(false);
  const [products, setProducts] = useState<LiteProduct[]>([]);
  const [formProductId, setFormProductId] = useState('');
  const [formExpiryDate, setFormExpiryDate] = useState('');
  const [formQty, setFormQty] = useState('1');
  const [formLot, setFormLot] = useState('');
  const [savingBatch, setSavingBatch] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, reportRes] = await Promise.all([
        api.get('/expiry/dashboard'),
        api.get('/expiry/report', { params: { days: selectedWindow, page, limit: 20 } }),
      ]);
      setDashboard(dashRes.data);
      setBatches(reportRes.data.data ?? []);
      setTotalPages(reportRes.data.meta?.pages ?? 1);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [page, selectedWindow]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openAddModal = async () => {
    setAddOpen(true);
    if (products.length === 0) {
      try {
        const { data } = await api.get<LiteProduct[]>('/products?lite=true&onlyOwn=true');
        setProducts(Array.isArray(data) ? data : []);
      } catch { /* ignore */ }
    }
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formProductId || !formExpiryDate) {
      toast.error('Elegí un producto y una fecha de vencimiento');
      return;
    }
    setSavingBatch(true);
    try {
      await api.post('/expiry/batches', {
        productId: formProductId,
        expiryDate: formExpiryDate,
        quantity: Number(formQty) || 1,
        lotNumber: formLot.trim() || undefined,
      });
      toast.success('Lote y vencimiento registrados');
      setAddOpen(false);
      setFormProductId('');
      setFormExpiryDate('');
      setFormQty('1');
      setFormLot('');
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo cargar el vencimiento');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleCheckNow = async () => {
    try {
      const { data } = await api.post('/expiry/check');
      toast.success(data.generated > 0 ? `${data.generated} alerta(s) nueva(s) generada(s)` : 'Alertas actualizadas');
      loadData();
    } catch {
      toast.error('No se pudieron actualizar las alertas');
    }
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

  const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  const daysUntil = (dateStr: string) => {
    const diff = new Date(dateStr).getTime() - Date.now();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  };

  return (
    <div className="space-y-4 max-w-6xl animate-fade-in">
      {/* Encabezado limpio y responsive */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            <Calendar className="w-5 h-5 text-gold" /> Control de Vencimientos
          </h1>
          <p className="text-xs text-ivory/50 mt-0.5">
            Seguimiento de lotes por fecha de caducidad (cargados desde Compras, Inventario o directo acá)
          </p>
        </div>
        <div className="w-full sm:w-auto flex items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={openAddModal}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-gold hover:bg-gold-light text-navy text-xs font-extrabold rounded-xl transition-colors"
            >
              <Plus className="w-4 h-4" /> Cargar vencimiento
            </button>
          )}
          <button
            type="button"
            onClick={handleCheckNow}
            title="Actualizar alertas"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 text-xs font-semibold rounded-xl transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-gold" />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      {/* Tira única compacta de resumen + selector de horizonte */}
      {dashboard && (
        <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-1 rounded-lg text-sm font-extrabold tabular-nums ${
                dashboard.expiredCount > 0 ? 'bg-red-500/15 text-red-400 border border-red-500/35' : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
              }`}>
                {dashboard.expiredCount}
              </span>
              <div>
                <p className="text-xs font-bold text-ivory">Vencidos</p>
                <p className="text-[10px] text-ivory/45">Con stock activo</p>
              </div>
            </div>
            <div className="w-px h-7 bg-ivory/10" />
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg text-sm font-extrabold tabular-nums bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {dashboard.countsByWindow[`within${selectedWindow}`] ?? 0}
              </span>
              <div>
                <p className="text-xs font-bold text-ivory">Por vencer</p>
                <p className="text-[10px] text-ivory/45">Próximos {selectedWindow} días</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 sm:inline-flex rounded-xl bg-navy border border-ivory/15 p-0.5 gap-0.5">
            {WINDOW_TABS.map((w) => {
              const active = selectedWindow === w.days;
              const cnt = dashboard.countsByWindow[`within${w.days}`] ?? 0;
              return (
                <button
                  key={w.days}
                  type="button"
                  onClick={() => { setSelectedWindow(w.days); setPage(1); }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors text-center ${
                    active ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                  }`}
                >
                  {w.label}{cnt > 0 ? ` (${cnt})` : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Listado responsive (tarjetas en mobile, tabla en escritorio) */}
      <div className="bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-ivory/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-gold" />
            <h3 className="text-sm font-bold text-ivory">Lotes con vencimiento</h3>
          </div>
          <span className="text-xs text-ivory/45">Hasta {selectedWindow} días</span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-14">
            <Loader2 className="w-6 h-6 text-gold animate-spin" />
          </div>
        ) : batches.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center gap-2">
            <CheckCircle2 className="w-9 h-9 text-emerald-400/60" />
            <p className="text-sm font-semibold text-ivory/80">No hay lotes próximos a vencer</p>
            <p className="text-xs text-ivory/45 max-w-sm">
              Cargá un lote desde el botón <strong>+ Cargar vencimiento</strong> o al registrar una Compra.
            </p>
          </div>
        ) : (
          <>
            {/* Tarjetas mobile */}
            <div className="sm:hidden divide-y divide-ivory/10">
              {batches.map((b) => {
                const remaining = daysUntil(b.expiryDate);
                const badgeCls =
                  remaining <= 0
                    ? 'bg-red-500/15 text-red-400 border-red-500/35'
                    : remaining <= 7
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/35'
                      : remaining <= 15
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : 'bg-sky-500/15 text-sky-300 border-sky-500/35';
                return (
                  <div key={b.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-ivory truncate">{b.product.name}</p>
                        <p className="text-[11px] text-ivory/45 truncate">
                          {b.lotNumber ? `Lote ${b.lotNumber}` : `Lote ${b.id.slice(-6)}`} · {b.purchase.supplier.name}
                        </p>
                      </div>
                      <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}`}>
                        {remaining <= 0 ? 'Vencido' : `${remaining}d`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-ivory/60">
                      <span>Stock: <strong className="text-ivory">{b.remainingQuantity}</strong> / {b.quantity}</span>
                      <span className="font-semibold tabular-nums">{fmtDate(b.expiryDate)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tabla escritorio */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-ivory/10 text-xs text-ivory/45 uppercase tracking-wider">
                    <th className="text-left px-5 py-2.5 font-semibold">Producto</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Lote</th>
                    <th className="text-center px-4 py-2.5 font-semibold">Stock</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Proveedor</th>
                    <th className="text-right px-5 py-2.5 font-semibold">Vencimiento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory/10">
                  {batches.map((b) => {
                    const remaining = daysUntil(b.expiryDate);
                    const badgeCls =
                      remaining <= 0
                        ? 'bg-red-500/15 text-red-400 border-red-500/35'
                        : remaining <= 7
                          ? 'bg-rose-500/15 text-rose-400 border-rose-500/35'
                          : remaining <= 15
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            : 'bg-sky-500/15 text-sky-300 border-sky-500/35';
                    return (
                      <tr key={b.id} className="hover:bg-white/[0.025]">
                        <td className="px-5 py-3">
                          <p className="text-ivory font-semibold">{b.product.name}</p>
                          <p className="text-xs text-ivory/40">
                            {b.product.sku || ''}{b.product.category?.name ? ` · ${b.product.category.name}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-ivory/60 text-xs font-mono">
                          {b.lotNumber || b.id.slice(-6)}
                        </td>
                        <td className="px-4 py-3 text-center tabular-nums">
                          <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-gold/10 text-gold">
                            {b.remainingQuantity} / {b.quantity}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-ivory/60 text-xs">{b.purchase.supplier.name}</td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <span className="text-xs font-bold text-ivory tabular-nums mr-2">{fmtDate(b.expiryDate)}</span>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}`}>
                            {remaining <= 0 && <AlertTriangle className="w-2.5 h-2.5" />}
                            {remaining <= 0 ? 'Vencido' : `${remaining}d`}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-5 py-3 border-t border-ivory/10 flex items-center justify-between text-xs text-ivory/50">
                <span>Página {page} de {totalPages}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal Cargar Lote / Vencimiento */}
      {addOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setAddOpen(false); }}
        >
          <div className="bg-navy-light border border-gold/25 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between">
              <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                <Calendar className="w-4 h-4 text-gold" /> Cargar lote / vencimiento
              </h3>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1 rounded-lg text-ivory/45 hover:text-ivory hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveBatch} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">Producto *</label>
                <CustomSelect
                  searchable
                  searchPlaceholder="Buscar producto..."
                  value={formProductId}
                  onChange={setFormProductId}
                  placeholder="Elegí un producto del inventario..."
                  options={products.map((p) => ({
                    value: p.id,
                    label: p.name,
                    sublabel: p.sku || undefined,
                  }))}
                  buttonClassName="!py-2 !px-3 !text-xs !rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">Fecha de vencimiento *</label>
                  <input
                    type="date"
                    required
                    value={formExpiryDate}
                    onChange={(e) => setFormExpiryDate(e.target.value)}
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">Cantidad del lote</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    inputMode="decimal"
                    value={formQty}
                    onChange={(e) => setFormQty(e.target.value)}
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">Número de lote (opc.)</label>
                <input
                  value={formLot}
                  onChange={(e) => setFormLot(e.target.value)}
                  placeholder="Ej: L-2026-04"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                />
              </div>
              <div className="pt-2 border-t border-ivory/10 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-ivory/75"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingBatch || !formProductId || !formExpiryDate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-45"
                >
                  {savingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Guardar vencimiento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
