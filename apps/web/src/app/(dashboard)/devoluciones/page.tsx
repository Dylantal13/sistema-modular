'use client';

import { useState, useEffect, useCallback } from 'react';
import { RotateCcw, Plus, Package } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';

const REASONS = [
  { value: 'DEFECTIVE',       label: 'Producto defectuoso',  color: 'text-red-400',    bg: 'bg-red-500/10' },
  { value: 'WRONG_ITEM',      label: 'Producto equivocado',  color: 'text-orange-400', bg: 'bg-orange-500/10' },
  { value: 'CUSTOMER_CHANGE', label: 'Cambio de decisión',   color: 'text-blue-400',   bg: 'bg-blue-500/10' },
  { value: 'OTHER',           label: 'Otro motivo',          color: 'text-ivory/50',   bg: 'bg-white/5' },
];
const reasonMap = Object.fromEntries(REASONS.map((r) => [r.value, r]));
const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

interface ReturnItem { productId: string; quantity: number; unitPrice: number; productName?: string; }
interface ReturnRecord {
  id: string; reason: string; refundAmount: string; notes?: string; createdAt: string;
  user: { name: string };
  items: { quantity: number; unitPrice: string; subtotal: string; product: { name: string; sku?: string } }[];
}
interface Product { id: string; name: string; sku?: string; price: string; }

export default function DevolucionesPage() {
  const [returns,    setReturns]    = useState<ReturnRecord[]>([]);
  const [products,   setProducts]   = useState<Product[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [showForm,   setShowForm]   = useState(false);
  const [expanded,   setExpanded]   = useState<string | null>(null);

  const [reason, setReason] = useState('OTHER');
  const [saleId, setSaleId] = useState('');
  const [notes,  setNotes]  = useState('');
  const [items,  setItems]  = useState<ReturnItem[]>([{ productId: '', quantity: 1, unitPrice: 0 }]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, p] = await Promise.all([
        api.get<ReturnRecord[]>('/returns'),
        api.get<Product[]>('/products', { params: { forSale: 'true' } }),
      ]);
      setReturns(r.data);
      setProducts(p.data);
    } catch { toast.error('Error al cargar devoluciones'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const addItem = () => setItems((prev) => [...prev, { productId: '', quantity: 1, unitPrice: 0 }]);
  const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));
  const updateItem = (idx: number, key: keyof ReturnItem, value: string | number) => {
    setItems((prev) => prev.map((item, i) => {
      if (i !== idx) return item;
      const updated = { ...item, [key]: value };
      if (key === 'productId') {
        const prod = products.find((p) => p.id === value);
        if (prod) updated.unitPrice = Number(prod.price);
      }
      return updated;
    }));
  };

  const handleCreate = async () => {
    const validItems = items.filter((i) => i.productId && i.quantity > 0 && i.unitPrice > 0);
    if (!validItems.length) { toast.error('Agregá al menos un producto'); return; }
    setSaving(true);
    try {
      await api.post('/returns', {
        reason, saleId: saleId || undefined, notes: notes || undefined, items: validItems,
      });
      toast.success('Devolución registrada. Stock repuesto automáticamente.');
      setShowForm(false); setReason('OTHER'); setSaleId(''); setNotes('');
      setItems([{ productId: '', quantity: 1, unitPrice: 0 }]);
      load();
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al registrar';
      toast.error(msg);
    } finally { setSaving(false); }
  };

  const total = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-gold" /> Devoluciones
          </h2>
          <p className="text-xs text-ivory/40 mt-0.5">Registrá devoluciones — el stock se repone automáticamente</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-2 px-3.5 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light transition-colors">
          <Plus className="w-4 h-4" /> Nueva devolución
        </button>
      </div>

      {/* Form */}
      {showForm && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 space-y-4 animate-fade-in">
          <h3 className="text-sm font-semibold text-ivory">Nueva devolución</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Motivo</label>
              <CustomSelect
                value={reason}
                onChange={setReason}
                options={REASONS.map((r) => ({ value: r.value, label: r.label }))}
              />
            </div>
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">N° Venta original (opcional)</label>
              <input type="text" value={saleId} onChange={(e) => setSaleId(e.target.value)} placeholder="ID de venta"
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
          </div>

          {/* Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs text-ivory/40">Productos a devolver</label>
              <button onClick={addItem} className="text-xs text-gold hover:text-gold-light flex items-center gap-1">
                <Plus className="w-3 h-3" /> Agregar
              </button>
            </div>
            {items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5">
                  <CustomSelect
                    value={item.productId}
                    onChange={(val) => updateItem(idx, 'productId', val)}
                    placeholder="Seleccioná producto de venta"
                    searchable={products.length > 5}
                    options={products.map((p) => ({
                      value: p.id,
                      label: p.name,
                      sublabel: p.sku ? `SKU: ${p.sku}` : undefined,
                      badge: fmt(Number(p.price)),
                    }))}
                  />
                </div>
                <div className="col-span-2">
                  <input type="number" min={1} value={item.quantity} onChange={(e) => updateItem(idx, 'quantity', parseInt(e.target.value) || 1)}
                    className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40 text-center" />
                </div>
                <div className="col-span-3">
                  <input type="number" value={item.unitPrice} onChange={(e) => updateItem(idx, 'unitPrice', parseFloat(e.target.value) || 0)}
                    className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
                </div>
                <div className="col-span-2 text-right text-xs text-ivory/50">
                  {fmt(item.quantity * item.unitPrice)}
                  {items.length > 1 && (
                    <button onClick={() => removeItem(idx)} className="ml-1 text-red-400/50 hover:text-red-400">✕</button>
                  )}
                </div>
              </div>
            ))}
            <div className="text-right text-sm font-semibold text-ivory">
              Total a devolver: <span className="text-gold">{fmt(total)}</span>
            </div>
          </div>

          <div>
            <label className="text-xs text-ivory/40 mb-1 block">Notas</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional"
              className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-ivory/50 hover:text-ivory">Cancelar</button>
            <button onClick={handleCreate} disabled={saving}
              className="px-4 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light disabled:opacity-50 transition-colors">
              {saving ? 'Procesando…' : 'Registrar devolución'}
            </button>
          </div>
        </div>
      )}

      {/* List */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10">
          <h3 className="text-sm font-semibold text-ivory">Historial de devoluciones</h3>
        </div>
        {loading ? (
          <div className="px-5 py-8 text-center text-sm text-ivory/30">Cargando…</div>
        ) : !returns.length ? (
          <div className="px-5 py-8 text-center">
            <Package className="w-8 h-8 text-ivory/10 mx-auto mb-2" />
            <p className="text-sm text-ivory/30">Sin devoluciones registradas</p>
          </div>
        ) : (
          <div className="divide-y divide-gold/5">
            {returns.map((ret) => {
              const r = reasonMap[ret.reason];
              const isOpen = expanded === ret.id;
              return (
                <div key={ret.id}>
                  <button onClick={() => setExpanded(isOpen ? null : ret.id)}
                    className="w-full px-5 py-3.5 flex items-center gap-4 hover:bg-white/3 transition-colors text-left">
                    <div className={`px-2 py-0.5 rounded-lg text-xs font-medium ${r?.bg ?? ''} ${r?.color ?? ''}`}>
                      {r?.label ?? ret.reason}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-ivory truncate">
                        {ret.items.map((i) => i.product.name).join(', ')}
                      </p>
                      <p className="text-xs text-ivory/30">{new Date(ret.createdAt).toLocaleString('es-AR')} · {ret.user.name}</p>
                    </div>
                    <span className="text-sm font-semibold text-gold">{fmt(Number(ret.refundAmount))}</span>
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-3.5 pt-1 bg-white/2">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-ivory/30">
                            <th className="text-left py-1">Producto</th>
                            <th className="text-center py-1">Cant.</th>
                            <th className="text-right py-1">P. Unit</th>
                            <th className="text-right py-1">Subtotal</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ret.items.map((item, i) => (
                            <tr key={i} className="border-t border-gold/5">
                              <td className="py-1 text-ivory/70">{item.product.name}</td>
                              <td className="py-1 text-center text-ivory/50">{item.quantity}</td>
                              <td className="py-1 text-right text-ivory/50">{fmt(Number(item.unitPrice))}</td>
                              <td className="py-1 text-right text-ivory/70">{fmt(Number(item.subtotal))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {ret.notes && <p className="text-xs text-ivory/30 mt-2">Nota: {ret.notes}</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
