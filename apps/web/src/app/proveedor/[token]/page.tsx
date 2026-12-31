'use client';

import { CustomDatePicker } from '@/components/ui/CustomDatePicker';

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { Loader2, Download, Lock, RefreshCw, Package, Calendar, Store, CheckCircle2, History, ClipboardList } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api-base';

interface PortalItem {
  productId: string;
  name: string;
  sku: string | null;
  unit: string;
  takenQty: number;
  takenCostTotal: number;
  avgUnitCost: number;
  soldQty: number;
  soldRevenue: number;
}

interface PortalPurchase {
  id: string;
  purchaseDate: string;
  createdAt: string;
  invoiceNumber: string | null;
  total: number;
  paymentStatus: string;
  notes: string | null;
  supplierConfirmedAt: string | null;
  items: Array<{
    id: string;
    productId: string;
    name: string;
    unit: string;
    quantity: number;
    unitCost: number;
    subtotal: number;
  }>;
}

interface PortalPayload {
  supplier: { id: string; name: string; cuit: string | null };
  store: { name: string; phone: string | null; logoUrl: string | null };
  showSoldColumn: boolean;
  period: { from: string; to: string };
  totals: { purchaseCount: number; totalCost: number; totalSoldRevenue: number };
  items: PortalItem[];
  purchases?: PortalPurchase[];
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function SupplierPublicPortalPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';

  const [data, setData] = useState<PortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pinRequired, setPinRequired] = useState(false);
  const [pinMeta, setPinMeta] = useState<{ supplierName?: string; storeName?: string; storeLogoUrl?: string | null }>({});
  const [pin, setPin] = useState('');
  const [activeTab, setActiveTab] = useState<'summary' | 'history'>('history');
  const [confirmingPurchaseId, setConfirmingPurchaseId] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA');
  });
  const [toDate, setToDate] = useState(() => new Date().toLocaleDateString('en-CA'));

  const load = useCallback(async (overridePin?: string) => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const apiBase = getApiBaseUrl();
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const activePin = overridePin !== undefined ? overridePin : pin;
      if (activePin) qs.set('pin', activePin);

      const res = await fetch(`${apiBase}/suppliers/public/${encodeURIComponent(token)}?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 401 && json?.pinRequired) {
        setPinRequired(true);
        setPinMeta({ supplierName: json.supplierName, storeName: json.storeName, storeLogoUrl: json.storeLogoUrl ?? null });
        if (json.error) setError(json.error);
        setData(null);
        return;
      }
      if (!res.ok) {
        setError(json?.error || 'No se pudo cargar el portal');
        setData(null);
        return;
      }
      setPinRequired(false);
      setData(json as PortalPayload);
    } catch {
      setError('Error de conexión con el servidor');
    } finally {
      setLoading(false);
    }
  }, [token, fromDate, toDate, pin]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, fromDate, toDate]);

  const handleToggleSupplierConfirm = async (purchase: PortalPurchase) => {
    if (!token) return;
    setConfirmingPurchaseId(purchase.id);
    try {
      const apiBase = getApiBaseUrl();
      const nextConfirmed = !purchase.supplierConfirmedAt;
      const res = await fetch(
        `${apiBase}/suppliers/public/${encodeURIComponent(token)}/purchases/${encodeURIComponent(purchase.id)}/confirm`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmed: nextConfirmed, ...(pin ? { pin } : {}) }),
        },
      );
      if (!res.ok) return;
      const json = (await res.json()) as { id: string; supplierConfirmedAt: string | null };
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          purchases: (prev.purchases ?? []).map((p) =>
            p.id === purchase.id ? { ...p, supplierConfirmedAt: json.supplierConfirmedAt } : p,
          ),
        };
      });
    } finally {
      setConfirmingPurchaseId(null);
    }
  };

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      'Producto',
      'SKU',
      'Unidad',
      'Cant. Retirada / Comprada',
      'Costo Unit. Prom.',
      'Total al Costo ($)',
      ...(data.showSoldColumn ? ['Cant. Vendida', 'Facturado ($)'] : []),
    ];
    const rows = data.items.map((i) => [
      `"${i.name.replace(/"/g, '""')}"`,
      i.sku || '',
      i.unit,
      i.takenQty,
      i.avgUnitCost,
      i.takenCostTotal,
      ...(data.showSoldColumn ? [i.soldQty, i.soldRevenue] : []),
    ]);
    const csv = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `resumen-${data.supplier.name.toLowerCase().replace(/\s+/g, '-')}-${fromDate}-a-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (pinRequired) {
    return (
      <div className="min-h-screen bg-navy text-ivory flex items-center justify-center p-4">
        <form
          onSubmit={(e) => { e.preventDefault(); load(pin); }}
          className="w-full max-w-sm bg-navy-light border border-gold/25 rounded-2xl p-6 space-y-4 shadow-2xl"
        >
          <div className="flex items-center gap-3">
            {pinMeta.storeLogoUrl ? (
              <div className="w-11 h-11 rounded-xl bg-navy border border-ivory/15 overflow-hidden flex items-center justify-center shrink-0">
                <img src={pinMeta.storeLogoUrl} alt={pinMeta.storeName || 'Logo'} className="w-full h-full object-contain p-1" />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-gold" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-ivory">Portal de Proveedor</h1>
              <p className="text-xs text-ivory/50 truncate">{pinMeta.supplierName} · {pinMeta.storeName}</p>
            </div>
          </div>
          {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded-xl px-3 py-2">{error}</p>}
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="Ingresá el PIN de acceso..."
            className="w-full bg-navy border border-ivory/20 focus:border-gold rounded-xl px-3.5 py-2.5 text-sm text-ivory tracking-widest text-center outline-none"
          />
          <button
            type="submit"
            disabled={pin.length < 4 || loading}
            className="w-full py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-sm font-extrabold disabled:opacity-40"
          >
            {loading ? 'Verificando...' : 'Ingresar'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-navy text-ivory">
      <header className="border-b border-ivory/10 bg-navy-light/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {data?.store.logoUrl ? (
              <div className="w-11 h-11 rounded-xl bg-navy border border-ivory/15 overflow-hidden flex items-center justify-center shrink-0">
                <img src={data.store.logoUrl} alt={data.store.name || 'Logo'} className="w-full h-full object-contain p-1" />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center shrink-0">
                <Store className="w-5 h-5 text-gold" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-gold font-bold">
                Portal en vivo · Proveedor
              </p>
              <h1 className="text-base sm:text-lg font-extrabold text-ivory truncate">
                {data?.supplier.name ?? 'Cargando...'}
                {data?.store.name ? <span className="text-ivory/45 font-normal"> · {data.store.name}</span> : null}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => load()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualizar
            </button>
            {data && data.items.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
              >
                <Download className="w-3.5 h-3.5" /> Exportar Excel/CSV
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-5">
        {/* Filtros temporales */}
        <div className="bg-navy-light border border-ivory/10 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ivory/70">
            <Calendar className="w-4 h-4 text-gold shrink-0" />
            <span className="font-semibold">Período:</span>
            <CustomDatePicker value={fromDate} onChange={setFromDate} className="w-36" buttonClassName="!py-1.5 !px-2.5" />
            <span className="text-ivory/40">a</span>
            <CustomDatePicker value={toDate} onChange={setToDate} className="w-36" buttonClassName="!py-1.5 !px-2.5" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {([
              { label: 'Hoy', days: 0 },
              { label: '7 días', days: 6 },
              { label: '30 días', days: 29 },
            ]).map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  const end = new Date();
                  const start = new Date();
                  start.setDate(start.getDate() - p.days);
                  setFromDate(start.toLocaleDateString('en-CA'));
                  setToDate(end.toLocaleDateString('en-CA'));
                }}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/15 text-[11px] font-semibold text-ivory/80 hover:text-gold"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {loading && !data ? (
          <div className="py-20 flex items-center justify-center gap-2 text-ivory/50 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-gold" /> Cargando resumen actualizado...
          </div>
        ) : error ? (
          <div className="p-6 rounded-2xl bg-red-500/10 border border-red-500/30 text-center text-sm text-red-300">
            {error}
          </div>
        ) : data ? (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-navy-light border border-gold/20 rounded-2xl p-4">
                <p className="text-[11px] uppercase tracking-wider text-ivory/50">Total retirado al costo</p>
                <p className="text-2xl font-extrabold text-gold tabular-nums mt-1">{fmtARS(data.totals.totalCost)}</p>
              </div>
              <div className="bg-navy-light border border-ivory/10 rounded-2xl p-4">
                <p className="text-[11px] uppercase tracking-wider text-ivory/50">Productos / Remitos</p>
                <p className="text-2xl font-extrabold text-ivory tabular-nums mt-1">
                  {data.items.length} <span className="text-xs font-normal text-ivory/50">({data.totals.purchaseCount} mov.)</span>
                </p>
              </div>
              {data.showSoldColumn && (
                <div className="bg-navy-light border border-emerald-500/25 rounded-2xl p-4">
                  <p className="text-[11px] uppercase tracking-wider text-emerald-300/80">Vendido en el período</p>
                  <p className="text-2xl font-extrabold text-emerald-400 tabular-nums mt-1">
                    {fmtARS(data.totals.totalSoldRevenue)}
                  </p>
                </div>
              )}
            </div>

            {/* Pestañas: Historial de ventas al negocio | Resumen por producto */}
            <div className="flex items-center gap-2 border-b border-ivory/10 pb-2">
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  activeTab === 'history'
                    ? 'bg-gold text-navy border-gold'
                    : 'bg-navy-light border-ivory/15 text-ivory/75 hover:text-ivory'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Historial de ventas ({(data.purchases ?? []).length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  activeTab === 'summary'
                    ? 'bg-gold text-navy border-gold'
                    : 'bg-navy-light border-ivory/15 text-ivory/75 hover:text-ivory'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Resumen por producto ({data.items.length})</span>
              </button>
            </div>

            {activeTab === 'history' ? (
              <div className="space-y-3">
                <p className="text-xs text-ivory/55">
                  Registro de tus ventas a <strong className="text-ivory">{data.store.name}</strong> en el período seleccionado. Podés tildar cada operación como <strong>Confirmada</strong> para tu control interno.
                </p>
                {(data.purchases ?? []).length === 0 ? (
                  <div className="bg-navy-light border border-ivory/10 rounded-2xl py-16 text-center space-y-2">
                    <Package className="w-8 h-8 text-ivory/25 mx-auto" />
                    <p className="text-sm text-ivory/60">No hay ventas registradas en este período.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(data.purchases ?? []).map((p) => {
                      const isConfirmed = Boolean(p.supplierConfirmedAt);
                      const isBusy = confirmingPurchaseId === p.id;
                      const payLabel =
                        p.paymentStatus === 'PAID'
                          ? { text: 'Pagada', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400' }
                          : p.paymentStatus === 'PARTIAL'
                            ? { text: 'Pago parcial', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-400' }
                            : { text: 'Pendiente de pago', cls: 'bg-amber-500/15 border-amber-500/30 text-amber-400' };
                      return (
                        <div
                          key={p.id}
                          className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                            isConfirmed
                              ? 'bg-emerald-500/10 border-emerald-500/30'
                              : 'bg-navy-light border-ivory/15'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-extrabold text-ivory">
                                  {new Date(p.purchaseDate || p.createdAt).toLocaleDateString('es-AR', {
                                    day: '2-digit', month: '2-digit', year: 'numeric',
                                  })}
                                </span>
                                {p.invoiceNumber && (
                                  <span className="px-2 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-[11px] font-mono text-ivory/80">
                                    Comp. {p.invoiceNumber}
                                  </span>
                                )}
                                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${payLabel.cls}`}>
                                  {payLabel.text}
                                </span>
                              </div>
                              {isConfirmed && p.supplierConfirmedAt && (
                                <p className="text-[11px] text-emerald-400 font-semibold">
                                  ✓ Confirmada en tu control interno el{' '}
                                  {new Date(p.supplierConfirmedAt).toLocaleString('es-AR', {
                                    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
                                  })}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <div className="text-right">
                                <p className="text-[10px] uppercase tracking-wider text-ivory/45">Total</p>
                                <p className="text-base font-extrabold text-gold tabular-nums">{fmtARS(p.total)}</p>
                              </div>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleSupplierConfirm(p)}
                                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors disabled:opacity-50 ${
                                  isConfirmed
                                    ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-500/40 text-emerald-300'
                                    : 'bg-gold hover:bg-gold-light border-gold text-navy font-extrabold'
                                }`}
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )}
                                <span>{isConfirmed ? 'Confirmada' : 'Confirmar'}</span>
                              </button>
                            </div>
                          </div>

                          <div className="border-t border-ivory/10 pt-2.5 space-y-1">
                            {p.items.map((it) => (
                              <div key={it.id} className="flex items-center justify-between gap-2 text-xs">
                                <span className="text-ivory/85 min-w-0 truncate">
                                  <strong className="text-gold tabular-nums">{it.quantity} {it.unit}</strong> · {it.name}
                                </span>
                                <span className="text-ivory/75 tabular-nums font-semibold shrink-0">
                                  {fmtARS(it.subtotal)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
            /* Tabla */
            <div className="bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
              {data.items.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <Package className="w-8 h-8 text-ivory/25 mx-auto" />
                  <p className="text-sm text-ivory/60">No hay retiros ni compras registradas en este período.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-ivory/10 bg-navy/60 text-ivory/55 uppercase text-[10px]">
                        <th className="text-left px-4 py-3">Producto</th>
                        <th className="text-right px-4 py-3">Tomado / Retirado</th>
                        <th className="text-right px-4 py-3">Costo Unit.</th>
                        <th className="text-right px-4 py-3">Total al Costo</th>
                        {data.showSoldColumn && (
                          <th className="text-right px-4 py-3 text-emerald-300">Vendido en período</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ivory/10">
                      {data.items.map((item) => (
                        <tr key={item.productId} className="hover:bg-white/[0.02]">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-ivory">{item.name}</p>
                            {item.sku && <p className="text-[10px] font-mono text-ivory/40">{item.sku}</p>}
                          </td>
                          <td className="px-4 py-3 text-right font-bold tabular-nums text-ivory">
                            {item.takenQty} {item.unit}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-ivory/70">
                            {fmtARS(item.avgUnitCost)}
                          </td>
                          <td className="px-4 py-3 text-right font-extrabold tabular-nums text-gold">
                            {fmtARS(item.takenCostTotal)}
                          </td>
                          {data.showSoldColumn && (
                            <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-400">
                              {item.soldQty} {item.unit}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
