'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  ShoppingBag, AlertTriangle, Send, MessageCircle,
  RefreshCw, Loader2, SlidersHorizontal, CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface Suggestion {
  productId: string;
  name: string;
  sku: string | null;
  category: string;
  stock: number;
  minStock: number;
  dailyAvg: number;
  suggestedQuantity: number;
  lastCost: number;
  estimatedCost: number;
  defaultSupplierId: string | null;
  defaultSupplierName: string | null;
  defaultSupplierPhone: string | null;
}

interface SupplierItem {
  id: string;
  name: string;
  phone: string | null;
  contact: string | null;
}

const formatCurrency = (v: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v);

export default function AutoPurchasePage() {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [unconfiguredCount, setUnconfiguredCount] = useState(0);
  const [trackedCount, setTrackedCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [costMap, setCostMap] = useState<Record<string, number>>({});
  const [supplierId, setSupplierId] = useState('');
  const [filterSupplierId, setFilterSupplierId] = useState('ALL');
  const [generating, setGenerating] = useState(false);

  // Umbral global rápido para productos sin stock mínimo configurado
  const [defaultThreshold, setDefaultThreshold] = useState('5');
  const [applyingThreshold, setApplyingThreshold] = useState(false);

  const hasLoadedRef = useRef(false);
  const load = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const { data } = await api.get<{
        suggestions: Suggestion[];
        unconfiguredCount: number;
        trackedCount: number;
        suppliers: SupplierItem[];
      }>('/auto-purchases/overview');

      const list = data.suggestions ?? [];
      setSuggestions(list);
      setSuppliers(data.suppliers ?? []);
      setUnconfiguredCount(data.unconfiguredCount ?? 0);
      setTrackedCount(data.trackedCount ?? 0);

      const qInit: Record<string, number> = {};
      const cInit: Record<string, number> = {};
      for (const s of list) {
        qInit[s.productId] = s.suggestedQuantity;
        cInit[s.productId] = s.lastCost;
      }
      setQtyMap(qInit);
      setCostMap(cInit);

      setSupplierId((prev) => prev || data.suppliers?.[0]?.id || '');
      hasLoadedRef.current = true;
    } catch {
      toast.error('Error al cargar reposición');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visibleSuggestions =
    filterSupplierId === 'ALL'
      ? suggestions
      : filterSupplierId === 'NONE'
        ? suggestions.filter((s) => !s.defaultSupplierId)
        : suggestions.filter((s) => s.defaultSupplierId === filterSupplierId);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selected.size === visibleSuggestions.length && visibleSuggestions.length > 0) {
      setSelected(new Set());
    } else {
      setSelected(new Set(visibleSuggestions.map((s) => s.productId)));
    }
  };

  const selectedItems = visibleSuggestions.filter((s) => selected.has(s.productId));
  const selectedTotal = selectedItems.reduce(
    (sum, s) => sum + (qtyMap[s.productId] ?? s.suggestedQuantity) * (costMap[s.productId] ?? s.lastCost),
    0,
  );
  const activeSupplier = suppliers.find((s) => s.id === supplierId) ?? null;

  const applyDefaultMinStock = async () => {
    const val = Math.max(1, Math.floor(Number(defaultThreshold) || 0));
    setApplyingThreshold(true);
    try {
      const { data } = await api.patch<{ updatedCount: number }>('/auto-purchases/min-stock', {
        applyToUnconfigured: true,
        minStock: val,
      });
      toast.success(`Stock mínimo fijado en ${val} u. para ${data.updatedCount} producto(s)`);
      load();
    } catch {
      toast.error('No se pudo aplicar el stock mínimo');
    } finally {
      setApplyingThreshold(false);
    }
  };

  const handleSendWhatsApp = () => {
    if (selectedItems.length === 0) {
      toast.error('Seleccioná al menos un producto');
      return;
    }
    const phoneDigits = activeSupplier?.phone?.replace(/\D/g, '') ?? '';
    const lines = [
      `Hola${activeSupplier ? ` ${activeSupplier.name}` : ''}! Te paso pedido de reposición:`,
      ...selectedItems.map((s) => {
        const qty = qtyMap[s.productId] ?? s.suggestedQuantity;
        return `• ${s.name}${s.sku ? ` (${s.sku})` : ''}: ${qty} u.`;
      }),
    ];
    const url = phoneDigits
      ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(lines.join('\n'))}`
      : `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleGenerateOrder = async () => {
    if (selectedItems.length === 0) {
      toast.error('Seleccioná al menos un producto');
      return;
    }
    if (!supplierId) {
      toast.error('Elegí un proveedor antes de generar la orden');
      return;
    }
    setGenerating(true);
    try {
      await api.post('/auto-purchases/generate', {
        supplierId,
        items: selectedItems.map((s) => ({
          productId: s.productId,
          quantity: Math.max(1, qtyMap[s.productId] ?? s.suggestedQuantity),
          unitCost: Math.max(0, costMap[s.productId] ?? s.lastCost),
        })),
      });
      toast.success(`Orden de reposición registrada para ${activeSupplier?.name ?? 'el proveedor'} y stock actualizado`);
      setSelected(new Set());
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al generar la orden');
    } finally {
      setGenerating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-7 h-7 text-gold animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Header limpio */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-gold" />
            Reposición de Stock
          </h1>
          <p className="text-xs text-ivory/50 mt-0.5">
            {suggestions.length} producto(s) bajo stock mínimo · {trackedCount} con mínimo configurado
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/proveedores"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 transition-colors"
          >
            Proveedores <ExternalLink className="w-3 h-3" />
          </Link>
          <Link
            href="/compras"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 transition-colors"
          >
            Ver Compras <ExternalLink className="w-3 h-3" />
          </Link>
          <button
            type="button"
            onClick={load}
            title="Actualizar"
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Aviso discreto si hay productos sin stock mínimo configurado */}
      {unconfiguredCount > 0 && (
        <div className="rounded-xl bg-navy-light border border-ivory/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-gold shrink-0" />
            <p className="text-xs text-ivory/75">
              Tenés <strong className="text-ivory">{unconfiguredCount}</strong> producto(s) sin stock mínimo configurado (en <span className="font-mono">0</span>). También podés definirlo individualmente desde Inventario.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-ivory/50">Fijar mínimo en:</span>
            <input
              type="number"
              min="1"
              max="1000"
              value={defaultThreshold}
              onChange={(e) => setDefaultThreshold(e.target.value)}
              className="w-16 bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory text-center tabular-nums outline-none"
            />
            <button
              type="button"
              disabled={applyingThreshold}
              onClick={applyDefaultMinStock}
              className="px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50 transition-colors"
            >
              {applyingThreshold ? 'Aplicando...' : 'Aplicar'}
            </button>
          </div>
        </div>
      )}

      {/* Barra de proveedor + acciones de pedido */}
      {suggestions.length > 0 && (
        <div className="rounded-xl bg-navy-light border border-ivory/10 p-3.5 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3 flex-1 min-w-[260px]">
            <div className="w-56">
              <label className="block text-[11px] text-ivory/50 mb-1">Proveedor para esta orden *</label>
              {suppliers.length > 0 ? (
                <CustomSelect
                  value={supplierId}
                  onChange={setSupplierId}
                  placeholder="Elegir proveedor..."
                  buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                  options={suppliers.map((sup) => ({
                    value: sup.id,
                    label: sup.name,
                  }))}
                />
              ) : (
                <Link
                  href="/proveedores"
                  className="block py-2 px-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold"
                >
                  + Cargar primer proveedor
                </Link>
              )}
            </div>

            {suppliers.length > 0 && (
              <div className="w-48">
                <label className="block text-[11px] text-ivory/50 mb-1">Filtrar por proveedor habitual</label>
                <CustomSelect
                  value={filterSupplierId}
                  onChange={(v) => {
                    setFilterSupplierId(v);
                    setSelected(new Set());
                  }}
                  buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                  options={[
                    { value: 'ALL', label: 'Todos los productos' },
                    { value: 'NONE', label: 'Sin proveedor asignado' },
                    ...suppliers.map((sup) => ({ value: sup.id, label: sup.name })),
                  ]}
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {selectedItems.length > 0 && (
              <span className="text-xs text-ivory/60 mr-1 tabular-nums">
                Est.: <strong className="text-ivory">{formatCurrency(selectedTotal)}</strong>
              </span>
            )}
            <button
              type="button"
              disabled={selectedItems.length === 0}
              onClick={handleSendWhatsApp}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-emerald-300 font-bold text-xs disabled:opacity-40 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Pedir por WhatsApp
            </button>
            <button
              type="button"
              disabled={selectedItems.length === 0 || !supplierId || generating}
              onClick={handleGenerateOrder}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-40 transition-colors"
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {generating ? 'Registrando...' : `Registrar compra (${selectedItems.length})`}
            </button>
          </div>
        </div>
      )}

      {/* Tabla de productos bajo stock mínimo */}
      {visibleSuggestions.length === 0 ? (
        <div className="bg-navy-light border border-ivory/10 rounded-2xl p-10 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
          <p className="text-sm font-semibold text-ivory">Todo en orden</p>
          <p className="text-xs text-ivory/50">
            {trackedCount === 0
              ? 'Todavía no tenés productos con stock mínimo configurado. Usá el control de arriba o editalos en Inventario.'
              : 'No hay productos por debajo de su stock mínimo con el filtro actual.'}
          </p>
        </div>
      ) : (
        <div className="bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-ivory/10 text-ivory/45 text-left">
                  <th className="px-4 py-3 w-10">
                    <input
                      type="checkbox"
                      checked={selected.size === visibleSuggestions.length && visibleSuggestions.length > 0}
                      onChange={toggleAll}
                      className="accent-gold cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-3 font-semibold">Producto</th>
                  <th className="px-3 py-3 font-semibold text-center">Stock / Mín.</th>
                  <th className="px-3 py-3 font-semibold text-right">Venta diaria</th>
                  <th className="px-3 py-3 font-semibold text-center">Pedir (u.)</th>
                  <th className="px-3 py-3 font-semibold text-right">Costo unit. ($)</th>
                  <th className="px-4 py-3 font-semibold text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory/8">
                {visibleSuggestions.map((s) => {
                  const isChecked = selected.has(s.productId);
                  const qty = qtyMap[s.productId] ?? s.suggestedQuantity;
                  const unitCost = costMap[s.productId] ?? s.lastCost;
                  return (
                    <tr
                      key={s.productId}
                      className={`transition-colors ${isChecked ? 'bg-gold/5' : 'hover:bg-white/[0.02]'}`}
                    >
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggle(s.productId)}
                          className="accent-gold cursor-pointer"
                        />
                      </td>
                      <td className="px-3 py-2.5 cursor-pointer" onClick={() => toggle(s.productId)}>
                        <p className="font-bold text-ivory">{s.name}</p>
                        <p className="text-[11px] text-ivory/40">
                          {s.category}
                          {s.defaultSupplierName && (
                            <> · <span className="text-gold/80">{s.defaultSupplierName}</span></>
                          )}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-center tabular-nums">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 font-bold">
                          <AlertTriangle className="w-3 h-3" /> {s.stock}
                        </span>
                        <span className="text-ivory/40 ml-1">/ {s.minStock}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-ivory/55 tabular-nums">
                        {s.dailyAvg} u/día
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="number"
                          min="1"
                          value={qty}
                          onChange={(e) =>
                            setQtyMap((m) => ({ ...m, [s.productId]: Math.max(1, parseInt(e.target.value) || 1) }))
                          }
                          className="w-16 bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory text-center font-bold tabular-nums outline-none"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <DecimalInput
                          min="0"
                          value={unitCost}
                          onChange={(e) =>
                            setCostMap((m) => ({ ...m, [s.productId]: Math.max(0, Number(e.target.value) || 0) }))
                          }
                          className="w-24 bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-xs text-ivory text-right tabular-nums outline-none"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-ivory tabular-nums">
                        {formatCurrency(qty * unitCost)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
