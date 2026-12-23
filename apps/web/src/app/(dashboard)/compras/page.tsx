'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  ShoppingBag, Plus, ChevronDown, ChevronUp, X, Check,
  Trash2, Package,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface Supplier { id: string; name: string; }
interface Product  { id: string; name: string; sku: string | null; price: string; costPrice: string | null; category: { name: string }; }
interface PurchaseItemInput { productId: string; name: string; quantity: number; unitCost: number; }
interface PurchaseItem { id: string; quantity: number; unitCost: string; subtotal: string; product: { name: string; sku: string | null }; }
interface Purchase {
  id: string; total: string; notes: string | null; createdAt: string;
  supplier: { name: string }; user: { name: string };
  items: PurchaseItem[];
}

const fmt = (n: number | string) =>
  `$${Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ComprasPage() {
  const { subscription } = useAuth();

  const [purchases,  setPurchases]  = useState<Purchase[]>([]);
  const [suppliers,  setSuppliers]  = useState<Supplier[]>([]);
  const [products,   setProducts]   = useState<Product[]>([]);
  const [isLoading,  setIsLoading]  = useState(true);
  const [expanded,   setExpanded]   = useState<string | null>(null);

  // ── New purchase modal ────────────────────────────────────────────────────
  const [modal,        setModal]        = useState(false);
  const [supplierId,   setSupplierId]   = useState('');
  const [notes,        setNotes]        = useState('');
  const [items,        setItems]        = useState<PurchaseItemInput[]>([]);
  const [updateCost,   setUpdateCost]   = useState(true);
  const [invoiceType, setInvoiceType]     = useState<'FA' | 'FB' | 'FC' | 'REMITO'>('FA');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'PAID' | 'PARTIAL' | 'UNPAID'>('PAID');
  const [paidAmount, setPaidAmount]       = useState('');
  const [dueDate, setDueDate]             = useState('');
  const [saving,       setSaving]       = useState(false);
  const [formError,    setFormError]    = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const [pRes, sRes, prRes] = await Promise.all([
        api.get<Purchase[]>('/purchases'),
        api.get<Supplier[]>('/suppliers'),
        api.get<Product[]>('/products'),
      ]);
      setPurchases(pRes.data);
      setSuppliers(sRes.data);
      setProducts(prRes.data);
    } catch {
      toast.error('No se pudieron cargar las compras');
    } finally { setIsLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openModal = () => {
    setSupplierId(suppliers[0]?.id ?? '');
    setNotes(''); setItems([]); setFormError(null); setProductSearch('');
    setInvoiceNumber(''); setPaymentStatus('PAID'); setPaidAmount(''); setDueDate('');
    setModal(true);
  };

  const addItem = (p: Product) => {
    if (items.find((i) => i.productId === p.id)) return;
    setItems((prev) => [...prev, {
      productId: p.id,
      name:      p.name,
      quantity:  1,
      unitCost:  p.costPrice ? parseFloat(p.costPrice) : parseFloat(p.price),
    }]);
    setProductSearch('');
  };

  const updateItem = (idx: number, field: 'quantity' | 'unitCost', val: number) =>
    setItems((prev) => prev.map((it, i) => i === idx ? { ...it, [field]: val } : it));

  const removeItem = (idx: number) =>
    setItems((prev) => prev.filter((_, i) => i !== idx));

  const total = items.reduce((s, i) => s + i.quantity * i.unitCost, 0);

  const handleSubmit = async () => {
    if (!supplierId || items.length === 0) {
      setFormError('Seleccioná un proveedor y agregá al menos un producto.'); return;
    }
    setSaving(true); setFormError(null);
    try {
      await api.post('/purchases', {
        supplierId,
        notes: notes || undefined,
        items: items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitCost: i.unitCost })),
        updateCostPrice: updateCost,
        invoiceType,
        invoiceNumber: invoiceNumber.trim() || undefined,
        paymentStatus,
        paidAmount: paymentStatus === 'PARTIAL' ? (parseFloat(paidAmount) || 0) : undefined,
        dueDate: paymentStatus !== 'PAID' && dueDate ? dueDate : undefined,
      });
      setModal(false);
      toast.success('Compra registrada correctamente');
      load();
    } catch (err: unknown) {
      setFormError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al registrar compra.');
    } finally { setSaving(false); }
  };

  const filteredProducts = products.filter((p) =>
    (p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
     p.sku?.toLowerCase().includes(productSearch.toLowerCase())) &&
    !items.find((i) => i.productId === p.id)
  ).slice(0, 8);

  if (!subscription?.hasSuppliers) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs space-y-3">
          <ShoppingBag className="w-12 h-12 text-ivory/20 mx-auto" />
          <p className="text-ivory/40 text-sm">El módulo de Compras no está habilitado en tu plan.</p>
        </div>
      </div>
    );
  }

  const fmtDate = (d: string) =>
    new Date(d).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="h-full flex flex-col p-6 gap-6">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center">
            <ShoppingBag className="w-5 h-5 text-gold" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ivory">Compras</h2>
            <p className="text-xs text-ivory/40">{purchases.length} órdenes registradas</p>
          </div>
        </div>
        <button onClick={openModal} className="flex items-center gap-2 bg-gold hover:bg-gold-light text-navy text-sm font-bold px-4 py-2 rounded-xl transition-colors shadow-lg shadow-gold/20">
          <Plus className="w-4 h-4" /> Nueva Compra
        </button>
      </div>

      {/* ── List ── */}
      <div className="flex-1 overflow-y-auto space-y-2">
        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
          </div>
        ) : purchases.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3 text-ivory/25">
            <ShoppingBag className="w-10 h-10" />
            <p className="text-sm">No hay compras registradas</p>
            <button onClick={openModal} className="text-xs text-gold hover:underline">Registrar primera compra</button>
          </div>
        ) : (
          purchases.map((p) => (
            <div key={p.id} className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
              <button
                className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/3 transition-colors"
                onClick={() => setExpanded(expanded === p.id ? null : p.id)}
              >
                <div className="flex items-center gap-4 text-left">
                  <div className="w-8 h-8 bg-gold/10 rounded-xl flex items-center justify-center flex-shrink-0">
                    <ShoppingBag className="w-4 h-4 text-gold" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-ivory">{p.supplier.name}</p>
                    <p className="text-xs text-ivory/40">{fmtDate(p.createdAt)} · {p.user.name}</p>
                  </div>
                  <div className="flex gap-3 ml-4">
                    <span className="text-xs bg-white/5 text-ivory/50 px-2 py-0.5 rounded-lg">{p.items.length} producto{p.items.length !== 1 ? 's' : ''}</span>
                    {p.notes && <span className="text-xs text-ivory/30 italic truncate max-w-48">{p.notes}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-base font-bold text-gold tabular-nums">{fmt(p.total)}</span>
                  {expanded === p.id ? <ChevronUp className="w-4 h-4 text-ivory/30" /> : <ChevronDown className="w-4 h-4 text-ivory/30" />}
                </div>
              </button>

              {expanded === p.id && (
                <div className="border-t border-gold/10 px-5 py-3">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-ivory/30 uppercase">
                        <th className="text-left py-2">Producto</th>
                        <th className="text-center py-2">Cantidad</th>
                        <th className="text-right py-2">Costo unitario</th>
                        <th className="text-right py-2">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gold/5">
                      {p.items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2">
                            <div>
                              <p className="text-ivory">{it.product.name}</p>
                              {it.product.sku && <p className="text-xs text-ivory/30 font-mono">{it.product.sku}</p>}
                            </div>
                          </td>
                          <td className="py-2 text-center text-ivory/70">{it.quantity}</td>
                          <td className="py-2 text-right text-ivory/70 tabular-nums">{fmt(it.unitCost)}</td>
                          <td className="py-2 text-right font-semibold text-ivory tabular-nums">{fmt(it.subtotal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* ── New purchase modal ── */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-2xl p-6 space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">Nueva Orden de Compra</h3>
              <button onClick={() => setModal(false)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl"><X className="w-4 h-4" /></button>
            </div>

            {/* Supplier + Notes */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Proveedor *</label>
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory text-sm rounded-xl px-4 py-2.5 outline-none">
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Notas</label>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observaciones opcionales..."
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none" />
              </div>
            </div>

            {/* Product search */}
            <div>
              <label className="block text-xs text-ivory/50 mb-1">Agregar productos</label>
              <div className="relative">
                <input
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Buscar por nombre o SKU..."
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none"
                />
                {productSearch && filteredProducts.length > 0 && (
                  <div className="absolute z-10 top-full mt-1 w-full bg-navy-muted border border-gold/20 rounded-xl overflow-hidden shadow-xl max-h-48 overflow-y-auto">
                    {filteredProducts.map((p) => (
                      <button key={p.id} onClick={() => addItem(p)}
                        className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-white/5 transition-colors text-left">
                        <div>
                          <p className="text-sm text-ivory">{p.name}</p>
                          <p className="text-xs text-ivory/40">{p.category?.name ?? 'Sin categoría'}{p.sku ? ` · ${p.sku}` : ''}</p>
                        </div>
                        <span className="text-xs text-gold tabular-nums">{fmt(p.price)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Items list */}
            {items.length > 0 && (
              <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gold/10">
                      <th className="text-left px-4 py-2.5 text-xs text-ivory/40">Producto</th>
                      <th className="text-center px-3 py-2.5 text-xs text-ivory/40">Cantidad</th>
                      <th className="text-right px-3 py-2.5 text-xs text-ivory/40">Costo unit.</th>
                      <th className="text-right px-4 py-2.5 text-xs text-ivory/40">Subtotal</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gold/5">
                    {items.map((it, idx) => (
                      <tr key={it.productId}>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <Package className="w-3.5 h-3.5 text-ivory/20 flex-shrink-0" />
                            <span className="text-ivory text-xs">{it.name}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <input type="number" min={1} value={it.quantity}
                            onChange={(e) => updateItem(idx, 'quantity', parseInt(e.target.value) || 1)}
                            className="w-16 bg-white/5 border border-gold/15 text-ivory text-xs text-center rounded-lg px-2 py-1 outline-none" />
                        </td>
                        <td className="px-3 py-2.5">
                          <input type="number" min={0} step={0.01} value={it.unitCost}
                            onChange={(e) => updateItem(idx, 'unitCost', parseFloat(e.target.value) || 0)}
                            className="w-24 bg-white/5 border border-gold/15 text-ivory text-xs text-right rounded-lg px-2 py-1 outline-none" />
                        </td>
                        <td className="px-4 py-2.5 text-right text-xs font-semibold text-ivory tabular-nums">
                          {fmt(it.quantity * it.unitCost)}
                        </td>
                        <td className="pr-3 py-2.5">
                          <button onClick={() => removeItem(idx)} className="p-1 text-ivory/30 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-gold/10">
                      <td colSpan={3} className="px-4 py-2.5 text-right text-xs font-semibold text-ivory/50">Total:</td>
                      <td className="px-4 py-2.5 text-right text-sm font-bold text-gold tabular-nums">{fmt(total)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* Condición de pago y comprobante (para Cta. Cte. y Libro IVA Compras) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] text-ivory/50 mb-1">Condición de pago</label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as any)}
                  className="w-full bg-navy-light border border-ivory/15 rounded-xl px-2.5 py-2 text-xs text-ivory outline-none focus:border-gold/50"
                >
                  <option value="PAID">Pagada ahora</option>
                  <option value="UNPAID">Cuenta corriente (pendiente)</option>
                  <option value="PARTIAL">Pago parcial / Seña</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-ivory/50 mb-1">Comprobante (opc.)</label>
                <div className="flex gap-1">
                  <select
                    value={invoiceType}
                    onChange={(e) => setInvoiceType(e.target.value as any)}
                    className="w-16 bg-navy-light border border-ivory/15 rounded-xl px-1.5 py-2 text-xs text-ivory outline-none"
                  >
                    <option value="FA">FA</option>
                    <option value="FB">FB</option>
                    <option value="FC">FC</option>
                    <option value="REMITO">Rem</option>
                  </select>
                  <input
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    placeholder="0001-000123"
                    className="flex-1 min-w-0 bg-navy-light border border-ivory/15 rounded-xl px-2.5 py-2 text-xs font-mono text-ivory placeholder-ivory/25 outline-none focus:border-gold/50"
                  />
                </div>
              </div>
              {paymentStatus === 'PARTIAL' ? (
                <div>
                  <label className="block text-[11px] text-ivory/50 mb-1">Monto abonado ($)</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    placeholder="0"
                    className="w-full bg-navy-light border border-ivory/15 rounded-xl px-2.5 py-2 text-xs text-ivory tabular-nums outline-none focus:border-gold/50"
                  />
                </div>
              ) : paymentStatus === 'UNPAID' ? (
                <div>
                  <label className="block text-[11px] text-ivory/50 mb-1">Vencimiento (opc.)</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full bg-navy-light border border-ivory/15 rounded-xl px-2.5 py-2 text-xs text-ivory outline-none focus:border-gold/50"
                  />
                </div>
              ) : (
                <div className="flex items-end pb-2 text-[11px] text-ivory/40">
                  Queda registrada como saldada.
                </div>
              )}
            </div>

            {/* Update cost price toggle */}
            <label className="flex items-center gap-3 cursor-pointer select-none">
              <div
                onClick={() => setUpdateCost((v) => !v)}
                className={`w-9 h-5 rounded-full transition-colors relative flex-shrink-0 ${updateCost ? 'bg-gold' : 'bg-white/10'}`}
              >
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${updateCost ? 'translate-x-4' : 'translate-x-0.5'}`} />
              </div>
              <span className="text-xs text-ivory/60">Actualizar precio de costo de los productos automáticamente</span>
            </label>

            {formError && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{formError}</p>}

            <div className="flex gap-2 pt-1">
              <button onClick={() => setModal(false)} className="flex-1 py-2.5 text-sm text-ivory/50 hover:text-ivory bg-white/5 border border-white/10 rounded-xl">Cancelar</button>
              <button onClick={handleSubmit} disabled={saving || items.length === 0}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl">
                {saving ? <div className="w-4 h-4 border-2 border-navy/30 border-t-navy rounded-full animate-spin" /> : <Check className="w-4 h-4" />}
                Registrar Compra {items.length > 0 && `· ${fmt(total)}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
