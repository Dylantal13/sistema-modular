'use client';

import { useState, useEffect, useCallback } from 'react';
import { ClipboardList, Plus, Check, Send, X, Clock, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

const STATUS_CFG = {
  DRAFT:    { label: 'Borrador',  color: 'text-ivory/50',   bg: 'bg-white/5',         icon: Clock },
  SENT:     { label: 'Enviada',   color: 'text-blue-400',   bg: 'bg-blue-500/10',     icon: Send },
  ACCEPTED: { label: 'Aceptada',  color: 'text-green-400',  bg: 'bg-green-500/10',    icon: Check },
  REJECTED: { label: 'Rechazada', color: 'text-red-400',    bg: 'bg-red-500/10',      icon: X },
  EXPIRED:  { label: 'Vencida',   color: 'text-orange-400', bg: 'bg-orange-500/10',   icon: Clock },
};
type StatusKey = keyof typeof STATUS_CFG;

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

interface QItem { productId: string; quantity: number; unitPrice: number; }
interface Product { id: string; name: string; sku?: string; price: string; }
interface Quote {
  id: string; clientName: string; clientEmail?: string; clientPhone?: string;
  status: StatusKey; total: string; discount: string; notes?: string; validUntil?: string;
  createdAt: string; user: { name: string };
  items: { quantity: number; unitPrice: string; subtotal: string; product: { name: string } }[];
}

export default function CotizacionesPage() {
  const [quotes,   setQuotes]   = useState<Quote[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const [form, setForm] = useState({
    clientName: '', clientEmail: '', clientPhone: '', discount: '0', notes: '', validUntil: '',
  });
  const [items, setItems] = useState<QItem[]>([{ productId: '', quantity: 1, unitPrice: 0 }]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [q, p] = await Promise.all([
        api.get<Quote[]>('/quotes'),
        api.get<Product[]>('/products'),
      ]);
      setQuotes(q.data);
      setProducts(p.data);
    } catch { toast.error('Error al cargar cotizaciones'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const addItem = () => setItems((prev) => [...prev, { productId: '', quantity: 1, unitPrice: 0 }]);
  const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));
  const updateItem = (idx: number, key: keyof QItem, value: string | number) => {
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
    if (!form.clientName) { toast.error('Ingresá el nombre del cliente'); return; }
    const validItems = items.filter((i) => i.productId && i.quantity > 0 && i.unitPrice > 0);
    if (!validItems.length) { toast.error('Agregá al menos un producto'); return; }
    setSaving(true);
    try {
      await api.post('/quotes', {
        clientName:  form.clientName,
        clientEmail: form.clientEmail || undefined,
        clientPhone: form.clientPhone || undefined,
        discount:    parseFloat(form.discount) || 0,
        notes:       form.notes || undefined,
        validUntil:  form.validUntil || undefined,
        items:       validItems,
      });
      toast.success('Cotización creada');
      setShowForm(false);
      setForm({ clientName: '', clientEmail: '', clientPhone: '', discount: '0', notes: '', validUntil: '' });
      setItems([{ productId: '', quantity: 1, unitPrice: 0 }]);
      load();
    } catch { toast.error('Error al crear cotización'); }
    finally { setSaving(false); }
  };

  const handleStatusChange = async (id: string, status: StatusKey) => {
    try {
      await api.patch(`/quotes/${id}/status`, { status });
      toast.success('Estado actualizado');
      setQuotes((prev) => prev.map((q) => q.id === id ? { ...q, status } : q));
    } catch { toast.error('Error al actualizar estado'); }
  };

  const subtotal = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const total = subtotal - (parseFloat(form.discount) || 0);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-gold" /> Cotizaciones
          </h2>
          <p className="text-xs text-ivory/40 mt-0.5">Presupuestos para clientes</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-2 px-3.5 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light transition-colors">
          <Plus className="w-4 h-4" /> Nueva cotización
        </button>
      </div>

      {/* Form */}
      {showForm && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 space-y-4 animate-fade-in">
          <h3 className="text-sm font-semibold text-ivory">Nueva cotización</h3>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Cliente *</label>
              <input type="text" value={form.clientName} onChange={(e) => setForm((f) => ({ ...f, clientName: e.target.value }))}
                placeholder="Nombre del cliente"
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Email</label>
              <input type="email" value={form.clientEmail} onChange={(e) => setForm((f) => ({ ...f, clientEmail: e.target.value }))}
                placeholder="cliente@mail.com"
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Teléfono</label>
              <input type="text" value={form.clientPhone} onChange={(e) => setForm((f) => ({ ...f, clientPhone: e.target.value }))}
                placeholder="+54 11 ..."
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
          </div>

          {/* Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs text-ivory/40">Productos</label>
              <button onClick={addItem} className="text-xs text-gold hover:text-gold-light flex items-center gap-1">
                <Plus className="w-3 h-3" /> Agregar
              </button>
            </div>
            <div className="grid grid-cols-12 gap-2 text-xs text-ivory/30 px-1">
              <div className="col-span-5">Producto</div>
              <div className="col-span-2 text-center">Cant.</div>
              <div className="col-span-3">P. Unitario</div>
              <div className="col-span-2 text-right">Subtotal</div>
            </div>
            {items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5">
                  <select value={item.productId} onChange={(e) => updateItem(idx, 'productId', e.target.value)}
                    className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40">
                    <option value="">Seleccioná</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  <input type="number" min={1} value={item.quantity}
                    onChange={(e) => updateItem(idx, 'quantity', parseInt(e.target.value) || 1)}
                    className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40 text-center" />
                </div>
                <div className="col-span-3">
                  <input type="number" value={item.unitPrice}
                    onChange={(e) => updateItem(idx, 'unitPrice', parseFloat(e.target.value) || 0)}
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
            <div className="flex justify-end gap-4 items-center text-sm pt-1">
              <span className="text-ivory/40">Descuento:</span>
              <input type="number" value={form.discount} onChange={(e) => setForm((f) => ({ ...f, discount: e.target.value }))}
                className="w-28 bg-white/5 border border-gold/15 rounded-xl px-3 py-1.5 text-sm text-ivory outline-none focus:border-gold/40 text-right" />
              <span className="text-ivory font-semibold">Total: <span className="text-gold">{fmt(total)}</span></span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Válida hasta</label>
              <input type="date" value={form.validUntil} onChange={(e) => setForm((f) => ({ ...f, validUntil: e.target.value }))}
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Notas</label>
              <input type="text" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Opcional"
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-ivory/50 hover:text-ivory">Cancelar</button>
            <button onClick={handleCreate} disabled={saving}
              className="px-4 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light disabled:opacity-50 transition-colors">
              {saving ? 'Creando…' : 'Crear cotización'}
            </button>
          </div>
        </div>
      )}

      {/* List */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10">
          <h3 className="text-sm font-semibold text-ivory">Cotizaciones ({quotes.length})</h3>
        </div>
        {loading ? (
          <div className="px-5 py-8 text-center text-sm text-ivory/30">Cargando…</div>
        ) : !quotes.length ? (
          <div className="px-5 py-8 text-center">
            <ClipboardList className="w-8 h-8 text-ivory/10 mx-auto mb-2" />
            <p className="text-sm text-ivory/30">Sin cotizaciones creadas</p>
          </div>
        ) : (
          <div className="divide-y divide-gold/5">
            {quotes.map((q) => {
              const cfg = STATUS_CFG[q.status] ?? STATUS_CFG.DRAFT;
              const StatusIcon = cfg.icon;
              const isOpen = expanded === q.id;
              return (
                <div key={q.id}>
                  <div className="px-5 py-3.5 flex items-center gap-4 hover:bg-white/2 transition-colors">
                    <button onClick={() => setExpanded(isOpen ? null : q.id)} className="flex-1 flex items-center gap-4 text-left">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-ivory">{q.clientName}</p>
                        <p className="text-xs text-ivory/30">
                          {new Date(q.createdAt).toLocaleDateString('es-AR')} · {q.user.name}
                          {q.clientEmail && <> · {q.clientEmail}</>}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-gold">{fmt(Number(q.total))}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-ivory/30 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {/* Status selector */}
                    <select value={q.status}
                      onChange={(e) => handleStatusChange(q.id, e.target.value as StatusKey)}
                      className={`text-xs font-medium px-2 py-1 rounded-lg border outline-none cursor-pointer ${cfg.bg} ${cfg.color} border-current/20`}>
                      {Object.entries(STATUS_CFG).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </select>
                  </div>
                  {isOpen && (
                    <div className="px-5 pb-4 pt-1 bg-white/2">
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
                          {q.items.map((item, i) => (
                            <tr key={i} className="border-t border-gold/5">
                              <td className="py-1 text-ivory/70">{item.product.name}</td>
                              <td className="py-1 text-center text-ivory/50">{item.quantity}</td>
                              <td className="py-1 text-right text-ivory/50">{fmt(Number(item.unitPrice))}</td>
                              <td className="py-1 text-right">{fmt(Number(item.subtotal))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {Number(q.discount) > 0 && (
                        <div className="flex justify-end text-xs mt-1 text-ivory/40">
                          Descuento: -{fmt(Number(q.discount))}
                        </div>
                      )}
                      {q.notes && <p className="text-xs text-ivory/30 mt-1">Nota: {q.notes}</p>}
                      {q.validUntil && (
                        <p className="text-xs text-ivory/30 mt-0.5">
                          Válida hasta: {new Date(q.validUntil).toLocaleDateString('es-AR')}
                        </p>
                      )}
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
